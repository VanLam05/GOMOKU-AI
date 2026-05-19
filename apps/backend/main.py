"""FastAPI server for Caro AI — PvP online, AI modes, auth, ELO."""

import asyncio
import json
import math
import os
import random
import re
import string
import time
import uuid
from datetime import datetime, timedelta, timezone
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import (
    FastAPI,
    WebSocket,
    WebSocketDisconnect,
    HTTPException,
    Depends,
    Request,
    Header,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel

from .config import (
    BOARD_ROWS,
    BOARD_COLS,
    WINNING_CONDITION,
    ELO_K,
    ELO_DEFAULT,
)
from .database import init_db, users_col, matches_col, db_available
from .auth import hash_password, verify_password, create_token, decode_token
from .game_engine import GameEngine, try_load_rl_agent, rl_status

EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
OTP_TTL_SECONDS = 10 * 60
OTP_DEV_REVEAL = os.getenv("CARO_OTP_DEV_REVEAL", "1") == "1"

# OTP store keyed by lowercase identifier (email or username):
# {identifier: {"code": str, "user_id": str, "expires_at": datetime}}
reset_codes: dict[str, dict] = {}


# ── Pydantic models ──────────────────────────────────────────────────────


class RegisterReq(BaseModel):
    username: str
    password: str
    email: Optional[str] = None


class LoginReq(BaseModel):
    username: str  # accepts either username or email for backwards compat
    password: str


class ForgotPasswordStartReq(BaseModel):
    identifier: str  # email or username


class ForgotPasswordConfirmReq(BaseModel):
    identifier: str
    code: str
    new_password: str


class ChangePasswordReq(BaseModel):
    old_password: str
    new_password: str


class AvatarReq(BaseModel):
    # data URL of the form "data:image/png;base64,...." (or jpeg/webp).
    avatar: str


# ── ELO helpers ──────────────────────────────────────────────────────────


def elo_expected(ra: float, rb: float) -> float:
    return 1.0 / (1.0 + 10 ** ((rb - ra) / 400))


def elo_update(ra: float, rb: float, score_a: float) -> tuple[float, float]:
    """Returns (new_ra, new_rb). score_a: 1=win, 0=loss, 0.5=draw."""
    ea = elo_expected(ra, rb)
    eb = 1.0 - ea
    new_ra = ra + ELO_K * (score_a - ea)
    new_rb = rb + ELO_K * ((1 - score_a) - eb)
    return round(new_ra), round(new_rb)


# ── Room / matchmaking state (in-memory) ─────────────────────────────────

rooms: dict[str, dict] = {}  # room_id → room data
matchmaking_queue: list[dict] = []  # [{user_id, username, elo, ws, ranked}]
active_connections: dict[str, WebSocket] = {}  # user_id → ws
user_room_map: dict[str, str] = {}  # user_id → room_id


def generate_room_id() -> str:
    while True:
        rid = "".join(random.choices(string.digits, k=6))
        if rid not in rooms:
            return rid


def create_room(
    room_id: str,
    mode: str,
    host_id: str,
    host_name: str,
    ranked: bool = False,
    ai_difficulty: str = None,
    human_first: bool = True,
) -> dict:
    room = {
        "id": room_id,
        "mode": mode,  # "pvp_online", "vs_ai"
        "ranked": ranked,
        "ai_difficulty": ai_difficulty,
        "human_first": human_first,  # vs_ai: who plays the first move
        "pending_draw_offer": None,  # pvp_online: user_id who offered draw
        "pending_rematch_offer": None,  # pvp_online unranked: user_id who offered rematch
        "players": {
            "X": {
                "user_id": host_id,
                "username": host_name,
                "ws": None,
                "elo": ELO_DEFAULT,
            },
            "O": None,
        },
        "engine": GameEngine(BOARD_ROWS, BOARD_COLS, WINNING_CONDITION),
        "status": "waiting",  # waiting / playing / completed
        "start_time": None,
        "moves_log": [],
    }
    rooms[room_id] = room
    return room


# ── App lifecycle ────────────────────────────────────────────────────────


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    try_load_rl_agent()
    yield


app = FastAPI(title="Caro AI", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


JWT_EXEMPT_PATHS = {"/api/login", "/api/register"}


@app.middleware("http")
async def require_jwt_for_api(request: Request, call_next):
    path = request.url.path
    if (
        not path.startswith("/api/")
        or path in JWT_EXEMPT_PATHS
        or request.method == "OPTIONS"
    ):
        return await call_next(request)

    authorization = request.headers.get("Authorization")
    if not authorization or not authorization.lower().startswith("bearer "):
        return JSONResponse(
            status_code=401, content={"detail": "Authentication required"}
        )

    token = authorization.split(" ", 1)[1].strip()
    payload = decode_token(token)
    if not payload:
        return JSONResponse(
            status_code=401, content={"detail": "Invalid or expired token"}
        )

    request.state.jwt_payload = payload
    return await call_next(request)


# ── Auth endpoints ───────────────────────────────────────────────────────


@app.get("/api/health")
async def health():
    from .database import db_available as _db

    return {"status": "ok", "db": _db, "rl_agent": rl_status()}


def _normalize_email(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    trimmed = value.strip().lower()
    return trimmed or None


async def _find_user_by_identifier(identifier: str) -> Optional[dict]:
    """Look up a user by either username or email."""
    if "@" in identifier:
        return await users_col.find_one({"email": identifier.strip().lower()})
    return await users_col.find_one({"username": identifier})


async def _current_user(authorization: Optional[str] = Header(None)) -> dict:
    """FastAPI dependency that returns the authenticated user document, or 401."""
    from .database import db_available as _db

    if not _db:
        raise HTTPException(503, "Database not available")
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Authentication required")
    token = authorization.split(" ", 1)[1].strip()
    payload = decode_token(token)
    if not payload:
        raise HTTPException(401, "Invalid or expired token")
    user = await users_col.find_one({"_id": payload.get("sub")})
    if not user:
        raise HTTPException(401, "User not found")
    return user


@app.post("/api/register")
async def register(req: RegisterReq):
    from .database import db_available as _db

    if not _db:
        raise HTTPException(503, "Database not available")
    if len(req.username) < 3:
        raise HTTPException(400, "Username must be at least 3 characters")
    if not re.match(r"^[a-zA-Z0-9_-]+$", req.username):
        raise HTTPException(400, "Username can only contain letters, numbers, _ and -")
    if len(req.password) < 4:
        raise HTTPException(400, "Password must be at least 4 characters")

    email = _normalize_email(req.email)
    if email is not None and not EMAIL_RE.match(email):
        raise HTTPException(400, "Invalid email address")

    if await users_col.find_one({"username": req.username}):
        raise HTTPException(409, "Username already taken")
    if email and await users_col.find_one({"email": email}):
        raise HTTPException(409, "Email already registered")

    user_id = f"user_{uuid.uuid4().hex[:12]}"
    doc = {
        "_id": user_id,
        "username": req.username,
        "email": email,
        "password_hash": hash_password(req.password),
        "rating": ELO_DEFAULT,
        "stats": {"wins": 0, "losses": 0, "draws": 0},
        "avatar_url": None,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await users_col.insert_one(doc)
    token = create_token(user_id, req.username)
    return {
        "token": token,
        "user_id": user_id,
        "username": req.username,
        "email": email,
        "rating": ELO_DEFAULT,
        "avatar_url": None,
    }


@app.post("/api/login")
async def login(req: LoginReq):
    from .database import db_available as _db

    if not _db:
        raise HTTPException(503, "Database not available")
    user = await _find_user_by_identifier(req.username)
    if not user or not verify_password(req.password, user["password_hash"]):
        raise HTTPException(401, "Invalid credentials")
    token = create_token(user["_id"], user["username"])
    return {
        "token": token,
        "user_id": user["_id"],
        "username": user["username"],
        "email": user.get("email"),
        "rating": user["rating"],
        "avatar_url": user.get("avatar_url"),
    }


# ── Forgot password (OTP) ────────────────────────────────────────────────


def _generate_otp() -> str:
    return "".join(random.choices(string.digits, k=6))


def _purge_expired_codes() -> None:
    now = datetime.now(timezone.utc)
    expired = [k for k, v in reset_codes.items() if v["expires_at"] <= now]
    for key in expired:
        reset_codes.pop(key, None)


@app.post("/api/forgot-password/start")
async def forgot_password_start(req: ForgotPasswordStartReq):
    from .database import db_available as _db

    if not _db:
        raise HTTPException(503, "Database not available")
    _purge_expired_codes()
    identifier = req.identifier.strip()
    if not identifier:
        raise HTTPException(400, "Email or username is required")

    user = await _find_user_by_identifier(identifier)
    # Always pretend the request succeeded so attackers cannot enumerate accounts,
    # but only actually persist a code (and reveal it in dev mode) when the user exists.
    payload: dict = {"delivered": True}
    if user:
        code = _generate_otp()
        reset_codes[identifier.lower()] = {
            "code": code,
            "user_id": user["_id"],
            "expires_at": datetime.now(timezone.utc)
            + timedelta(seconds=OTP_TTL_SECONDS),
        }
        target = user.get("email") or user["username"]
        print(
            f"[OTP] Password-reset code for {target}: {code} (valid {OTP_TTL_SECONDS//60} min)"
        )
        if OTP_DEV_REVEAL:
            payload["debug_code"] = code
    return payload


@app.post("/api/forgot-password/confirm")
async def forgot_password_confirm(req: ForgotPasswordConfirmReq):
    from .database import db_available as _db

    if not _db:
        raise HTTPException(503, "Database not available")
    _purge_expired_codes()
    identifier = req.identifier.strip().lower()
    record = reset_codes.get(identifier)
    if not record or record["code"] != req.code.strip():
        raise HTTPException(400, "Invalid or expired verification code")
    if record["expires_at"] <= datetime.now(timezone.utc):
        reset_codes.pop(identifier, None)
        raise HTTPException(400, "Invalid or expired verification code")
    if len(req.new_password) < 4:
        raise HTTPException(400, "Password must be at least 4 characters")

    await users_col.update_one(
        {"_id": record["user_id"]},
        {"$set": {"password_hash": hash_password(req.new_password)}},
    )
    reset_codes.pop(identifier, None)
    return {"ok": True}


# ── Profile / leaderboard / history ─────────────────────────────────────


@app.get("/api/profile/{username}")
async def get_profile(username: str):
    user = await users_col.find_one({"username": username})
    if not user:
        raise HTTPException(404, "User not found")
    return {
        "user_id": user["_id"],
        "username": user["username"],
        "email": user.get("email"),
        "rating": user["rating"],
        "stats": user["stats"],
        "avatar_url": user.get("avatar_url"),
        "created_at": user["created_at"],
    }


@app.get("/api/leaderboard")
async def leaderboard(limit: int = 50):
    cursor = users_col.find({}, {"password_hash": 0}).sort("rating", -1).limit(limit)
    results = []
    rank = 0
    async for u in cursor:
        rank += 1
        results.append(
            {
                "rank": rank,
                "user_id": u["_id"],
                "username": u["username"],
                "rating": u["rating"],
                "stats": u.get("stats", {"wins": 0, "losses": 0, "draws": 0}),
                "avatar_url": u.get("avatar_url"),
            }
        )
    return results


@app.get("/api/matches/{username}")
async def match_history(
    username: str,
    limit: int = 50,
    mode: Optional[str] = None,
    ranked: Optional[bool] = None,
):
    user = await users_col.find_one({"username": username})
    if not user:
        raise HTTPException(404, "User not found")
    uid = user["_id"]
    query: dict = {"$or": [{"player_x": uid}, {"player_o": uid}]}
    if mode in ("vs_ai", "pvp_online"):
        query["mode"] = mode
    if ranked is not None:
        query["ranked"] = bool(ranked)
    cursor = matches_col.find(query).sort("start_time", -1).limit(limit)
    docs = await cursor.to_list(length=limit)
    name_pool = set()
    for m in docs:
        name_pool.add(m.get("player_x_name", m.get("player_x")))
        name_pool.add(m.get("player_o_name", m.get("player_o")))
    name_pool = {n for n in name_pool if isinstance(n, str) and n}

    avatar_map: dict[str, str | None] = {}
    if name_pool:
        try:
            users = await users_col.find(
                {"username": {"$in": list(name_pool)}},
                {"username": 1, "avatar_url": 1},
            ).to_list(length=None)
            avatar_map = {
                u["username"]: u.get("avatar_url") for u in users if u.get("username")
            }
        except Exception:
            avatar_map = {}

    results = []
    for m in docs:
        # Compute the result from this user's perspective.
        winner = m.get("winner")
        if winner is None:
            outcome = "draw"
        elif winner == uid:
            outcome = "win"
        else:
            outcome = "loss"
        player_x_name = m.get("player_x_name", m.get("player_x"))
        player_o_name = m.get("player_o_name", m.get("player_o"))
        opponent_name = player_o_name if m.get("player_x") == uid else player_x_name
        results.append(
            {
                "match_id": m["_id"],
                "mode": m.get("mode"),
                "player_x": player_x_name,
                "player_o": player_o_name,
                "opponent": opponent_name,
                "opponent_avatar_url": avatar_map.get(opponent_name),
                "winner": winner,
                "winner_name": m.get("winner_name"),
                "outcome": outcome,
                "status": m["status"],
                "ranked": m.get("ranked", False),
                "elo_change_x": m.get("elo_change_x", 0),
                "elo_change_o": m.get("elo_change_o", 0),
                "start_time": m.get("start_time"),
                "end_time": m.get("end_time"),
                "moves": m.get("moves", []),
            }
        )
    return results


# ── Profile management (authenticated) ──────────────────────────────────


@app.post("/api/account/change-password")
async def change_password(req: ChangePasswordReq, user: dict = Depends(_current_user)):
    if not verify_password(req.old_password, user["password_hash"]):
        raise HTTPException(400, "Old password is incorrect")
    if len(req.new_password) < 4:
        raise HTTPException(400, "Password must be at least 4 characters")
    if req.new_password == req.old_password:
        raise HTTPException(400, "New password must be different from old password")
    await users_col.update_one(
        {"_id": user["_id"]},
        {"$set": {"password_hash": hash_password(req.new_password)}},
    )
    return {"ok": True}


# Allow ~256KB of base64 (≈190KB binary). The UI is expected to resize first.
AVATAR_MAX_LEN = 350_000
AVATAR_ALLOWED_TYPES = {"image/png", "image/jpeg", "image/webp", "image/gif"}
AVATAR_HEADER_RE = re.compile(r"^data:(image/[a-zA-Z0-9.+-]+);base64,")


@app.post("/api/account/avatar")
async def upload_avatar(req: AvatarReq, user: dict = Depends(_current_user)):
    avatar = (req.avatar or "").strip()
    if not avatar:
        # Empty string clears the avatar.
        await users_col.update_one({"_id": user["_id"]}, {"$set": {"avatar_url": None}})
        return {"ok": True, "avatar_url": None}
    if len(avatar) > AVATAR_MAX_LEN:
        raise HTTPException(413, "Avatar too large (max ~250KB after encoding)")
    match = AVATAR_HEADER_RE.match(avatar)
    if not match or match.group(1).lower() not in AVATAR_ALLOWED_TYPES:
        raise HTTPException(400, "Avatar must be a PNG/JPEG/WebP/GIF data URL")
    await users_col.update_one({"_id": user["_id"]}, {"$set": {"avatar_url": avatar}})
    return {"ok": True, "avatar_url": avatar}


# ── WebSocket game endpoint ──────────────────────────────────────────────


async def send_json(ws: WebSocket, data: dict):
    try:
        await ws.send_text(json.dumps(data))
    except Exception:
        pass


async def broadcast_room(room: dict, data: dict):
    for side in ("X", "O"):
        p = room["players"].get(side)
        if p and p.get("ws"):
            await send_json(p["ws"], data)


@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await ws.accept()
    user_id = None
    username = None
    current_room_id = None
    is_guest = False

    try:
        while True:
            raw = await ws.receive_text()
            msg = json.loads(raw)
            action = msg.get("action")

            # ── Auth ──
            if action == "auth":
                token = msg.get("token")
                payload = decode_token(token)
                if not payload:
                    await send_json(
                        ws, {"action": "auth_error", "message": "Invalid token"}
                    )
                    continue
                user_id = payload["sub"]
                username = payload["username"]
                active_connections[user_id] = ws
                elo = ELO_DEFAULT
                try:
                    user = await users_col.find_one({"_id": user_id})
                    if user:
                        elo = user["rating"]
                except Exception:
                    pass
                await send_json(
                    ws,
                    {
                        "action": "auth_ok",
                        "user_id": user_id,
                        "username": username,
                        "rating": elo,
                    },
                )

            # ── Guest auth (no DB needed) ──
            elif action == "guest_auth":
                guest_name = msg.get("username", "Khách")
                user_id = f"guest_{uuid.uuid4().hex[:8]}"
                username = guest_name
                is_guest = True
                active_connections[user_id] = ws
                await send_json(
                    ws,
                    {
                        "action": "auth_ok",
                        "user_id": user_id,
                        "username": username,
                        "rating": ELO_DEFAULT,
                    },
                )

            # ── Create room ──
            elif action == "create_room":
                if not user_id or is_guest:
                    await send_json(
                        ws,
                        {
                            "action": "error",
                            "message": "Bạn cần đăng nhập để chơi online",
                        },
                    )
                    continue
                room_id = generate_room_id()
                room = create_room(room_id, "pvp_online", user_id, username)
                room["players"]["X"]["ws"] = ws
                try:
                    user = await users_col.find_one({"_id": user_id})
                    if user:
                        room["players"]["X"]["elo"] = user["rating"]
                except Exception:
                    pass
                current_room_id = room_id
                await send_json(
                    ws,
                    {
                        "action": "room_created",
                        "room_id": room_id,
                        "side": "X",
                    },
                )

            # ── Join room ──
            elif action == "join_room":
                if not user_id or is_guest:
                    await send_json(
                        ws,
                        {
                            "action": "error",
                            "message": "Bạn cần đăng nhập để chơi online",
                        },
                    )
                    continue
                room_id = msg.get("room_id")
                room = rooms.get(room_id)
                if not room:
                    await send_json(
                        ws, {"action": "error", "message": "Room not found"}
                    )
                    continue
                if room["status"] != "waiting":
                    await send_json(
                        ws, {"action": "error", "message": "Room full or game started"}
                    )
                    continue
                if room["players"]["X"]["user_id"] == user_id:
                    await send_json(
                        ws, {"action": "error", "message": "Cannot join your own room"}
                    )
                    continue

                elo = ELO_DEFAULT
                try:
                    user = await users_col.find_one({"_id": user_id})
                    if user:
                        elo = user["rating"]
                except Exception:
                    pass

                # Randomly assign X and O between host (currently in slot "X")
                # and joiner. Each player has a 50/50 chance of being X.
                host = room["players"]["X"]
                joiner = {
                    "user_id": user_id,
                    "username": username,
                    "ws": ws,
                    "elo": elo,
                }
                if random.random() < 0.5:
                    room["players"]["X"] = joiner
                    room["players"]["O"] = host
                else:
                    room["players"]["O"] = joiner

                room["status"] = "playing"
                room["start_time"] = datetime.now(timezone.utc).isoformat()
                current_room_id = room_id
                user_room_map[host["user_id"]] = room_id
                user_room_map[user_id] = room_id

                # Notify each player of their assigned side.
                for side in ("X", "O"):
                    other_side = "O" if side == "X" else "X"
                    p = room["players"][side]
                    other = room["players"][other_side]
                    await send_json(
                        p["ws"],
                        {
                            "action": "game_start",
                            "room_id": room_id,
                            "side": side,
                            "opponent": other["username"],
                            "player_x": room["players"]["X"]["username"],
                            "player_o": room["players"]["O"]["username"],
                        },
                    )

            # ── Find match (auto-matching) ──
            elif action == "find_match":
                if not user_id or is_guest:
                    await send_json(
                        ws,
                        {
                            "action": "error",
                            "message": "Bạn cần đăng nhập để chơi online",
                        },
                    )
                    continue
                ranked = msg.get("ranked", False)
                elo = ELO_DEFAULT
                try:
                    user = await users_col.find_one({"_id": user_id})
                    if user:
                        elo = user["rating"]
                except Exception:
                    pass

                # Remove existing entries for this user
                matchmaking_queue[:] = [
                    e for e in matchmaking_queue if e["user_id"] != user_id
                ]

                # Try to find opponent in queue
                best_match = None
                best_diff = float("inf")
                for entry in matchmaking_queue:
                    if entry["ranked"] != ranked:
                        continue
                    diff = abs(entry["elo"] - elo)
                    if diff < best_diff:
                        best_diff = diff
                        best_match = entry

                if best_match and best_diff <= 400:
                    matchmaking_queue.remove(best_match)
                    room_id = generate_room_id()
                    room = create_room(
                        room_id,
                        "pvp_online",
                        best_match["user_id"],
                        best_match["username"],
                        ranked=ranked,
                    )

                    # Randomly assign X and O between the two matched players.
                    waiter = {
                        "user_id": best_match["user_id"],
                        "username": best_match["username"],
                        "ws": best_match["ws"],
                        "elo": best_match["elo"],
                    }
                    requester = {
                        "user_id": user_id,
                        "username": username,
                        "ws": ws,
                        "elo": elo,
                    }
                    if random.random() < 0.5:
                        room["players"]["X"] = waiter
                        room["players"]["O"] = requester
                    else:
                        room["players"]["X"] = requester
                        room["players"]["O"] = waiter

                    room["status"] = "playing"
                    room["start_time"] = datetime.now(timezone.utc).isoformat()
                    current_room_id = room_id
                    user_room_map[best_match["user_id"]] = room_id
                    user_room_map[user_id] = room_id

                    # Notify each player of their assigned side.
                    for side in ("X", "O"):
                        other_side = "O" if side == "X" else "X"
                        p = room["players"][side]
                        other = room["players"][other_side]
                        await send_json(
                            p["ws"],
                            {
                                "action": "matched",
                                "room_id": room_id,
                                "side": side,
                                "opponent": other["username"],
                                "opponent_elo": other["elo"],
                                "ranked": ranked,
                            },
                        )
                else:
                    matchmaking_queue.append(
                        {
                            "user_id": user_id,
                            "username": username,
                            "elo": elo,
                            "ws": ws,
                            "ranked": ranked,
                        }
                    )
                    await send_json(
                        ws,
                        {
                            "action": "queue_joined",
                            "message": "Waiting for opponent...",
                            "ranked": ranked,
                        },
                    )

            # ── Cancel matchmaking ──
            elif action == "cancel_match":
                matchmaking_queue[:] = [
                    e for e in matchmaking_queue if e["user_id"] != user_id
                ]
                await send_json(ws, {"action": "queue_left"})

            # ── Play vs AI ──
            elif action == "play_ai":
                if not user_id:
                    await send_json(
                        ws, {"action": "error", "message": "Not authenticated"}
                    )
                    continue
                difficulty = msg.get("difficulty", "medium")
                human_first = bool(msg.get("human_first", True))
                room_id = generate_room_id()
                ai_username = f"AI ({difficulty.upper()})"
                ai_user_id = f"AI_{difficulty}"
                # Human plays X if going first, otherwise plays O (AI plays X first).
                human_side = "X" if human_first else "O"
                ai_side = "O" if human_first else "X"

                room = create_room(
                    room_id,
                    "vs_ai",
                    user_id,
                    username,
                    ai_difficulty=difficulty,
                    human_first=human_first,
                )
                # Override default seating: place human on the chosen side.
                room["players"][human_side] = {
                    "user_id": user_id,
                    "username": username,
                    "ws": ws,
                    "elo": ELO_DEFAULT,
                }
                room["players"][ai_side] = {
                    "user_id": ai_user_id,
                    "username": ai_username,
                    "ws": None,
                    "elo": 0,
                }
                room["status"] = "playing"
                room["start_time"] = datetime.now(timezone.utc).isoformat()
                current_room_id = room_id
                user_room_map[user_id] = room_id

                game_start_msg = {
                    "action": "game_start",
                    "room_id": room_id,
                    "side": human_side,
                    "opponent": ai_username,
                    "player_x": room["players"]["X"]["username"],
                    "player_o": room["players"]["O"]["username"],
                    "mode": "vs_ai",
                    "human_first": human_first,
                    "difficulty": difficulty,
                }
                if difficulty == "hard":
                    status = rl_status()
                    game_start_msg["rl_agent"] = status["available"]
                    if not status["available"]:
                        game_start_msg["ai_fallback"] = "minimax_d5"
                        game_start_msg["rl_error"] = status["error"]
                await send_json(ws, game_start_msg)

                # If AI plays first, kick off its opening move.
                if not human_first:
                    engine = room["engine"]
                    ai_move, _ = await asyncio.to_thread(engine.get_ai_move, difficulty)
                    if ai_move:
                        ax, ay = ai_move
                        ai_result = engine.make_move(ax, ay)
                        move_time = datetime.now(timezone.utc).strftime("%H:%M:%S")
                        room["moves_log"].append(
                            {"turn": ai_side, "x": ax, "y": ay, "time": move_time}
                        )
                        await send_json(
                            ws,
                            {
                                "action": "move_made",
                                "x": ax,
                                "y": ay,
                                "player": ai_side,
                                "turn": "X" if engine.board.turn == 1 else "O",
                            },
                        )
                        if ai_result.get("game_over"):
                            await _handle_game_over(room, ai_result)

            # ── Make move ──
            elif action == "move":
                if not current_room_id and user_id:
                    current_room_id = user_room_map.get(user_id)
                room = rooms.get(current_room_id)
                if not room or room["status"] != "playing":
                    await send_json(
                        ws, {"action": "error", "message": "No active game"}
                    )
                    continue

                engine = room["engine"]
                x, y = msg["x"], msg["y"]

                # Determine player side
                my_side = None
                for side in ("X", "O"):
                    p = room["players"].get(side)
                    if p and p.get("user_id") == user_id:
                        my_side = side
                        break

                if not my_side:
                    await send_json(
                        ws, {"action": "error", "message": "Not in this game"}
                    )
                    continue

                expected_turn = 1 if my_side == "X" else -1
                if engine.board.turn != expected_turn:
                    await send_json(ws, {"action": "error", "message": "Not your turn"})
                    continue

                result = engine.make_move(x, y)
                if not result["valid"]:
                    await send_json(
                        ws, {"action": "error", "message": result["reason"]}
                    )
                    continue

                move_time = datetime.now(timezone.utc).strftime("%H:%M:%S")
                room["moves_log"].append(
                    {"turn": my_side, "x": x, "y": y, "time": move_time}
                )

                # A move cancels any pending draw offer.
                if room.get("pending_draw_offer"):
                    room["pending_draw_offer"] = None
                    await broadcast_room(room, {"action": "draw_cancelled"})

                await broadcast_room(
                    room,
                    {
                        "action": "move_made",
                        "x": x,
                        "y": y,
                        "player": my_side,
                        "turn": "X" if engine.board.turn == 1 else "O",
                    },
                )

                if result.get("game_over"):
                    await _handle_game_over(room, result)
                elif room["mode"] == "vs_ai" and not engine.game_over:
                    # AI's turn — run in thread to avoid blocking event loop
                    ai_side = "O" if room.get("human_first", True) else "X"
                    ai_move, ai_type = await asyncio.to_thread(
                        engine.get_ai_move, room["ai_difficulty"]
                    )
                    if ai_move:
                        ax, ay = ai_move
                        ai_result = engine.make_move(ax, ay)
                        move_time = datetime.now(timezone.utc).strftime("%H:%M:%S")
                        room["moves_log"].append(
                            {"turn": ai_side, "x": ax, "y": ay, "time": move_time}
                        )
                        await send_json(
                            ws,
                            {
                                "action": "move_made",
                                "x": ax,
                                "y": ay,
                                "player": ai_side,
                                "turn": "X" if engine.board.turn == 1 else "O",
                            },
                        )
                        if ai_result.get("game_over"):
                            await _handle_game_over(room, ai_result)

            # ── Undo (vs_ai only) ──
            elif action == "undo":
                if not current_room_id and user_id:
                    current_room_id = user_room_map.get(user_id)
                room = rooms.get(current_room_id)
                if not room or room["mode"] != "vs_ai":
                    await send_json(
                        ws, {"action": "error", "message": "Cannot undo in this mode"}
                    )
                    continue
                engine = room["engine"]
                # In AI-first games, refuse to undo the AI's lone opening
                # move — the player has not played anything yet, so there
                # is nothing of theirs to take back.
                if (
                    not room.get("human_first", True)
                    and len(engine.board.move_history) <= 1
                ):
                    await send_json(
                        ws,
                        {
                            "action": "error",
                            "message": "Hãy đánh ít nhất 1 nước trước khi hoàn tác",
                        },
                    )
                    continue
                # Undo two moves (player + AI). If only one move exists, undo
                # just that one; if none, no-op.
                undone = []
                target = 2
                # If the AI was the very last to move because it's currently
                # the human's turn, we still undo two so that it's the human's
                # turn again. If only the AI's opening move exists (human_first
                # = False, no human reply yet), just undo it once.
                while target > 0 and engine.board.move_history:
                    move = engine.board.move_history[-1]
                    engine.board.undo_move()
                    undone.append(
                        {
                            "x": move[0],
                            "y": move[1],
                            "player": "X" if move[2] == 1 else "O",
                        }
                    )
                    if room["moves_log"]:
                        room["moves_log"].pop()
                    target -= 1
                # Reopen the game if it had ended.
                engine.game_over = False
                engine.winner = None
                engine.is_draw = False
                if room["status"] == "completed":
                    room["status"] = "playing"
                await send_json(
                    ws,
                    {
                        "action": "undo_done",
                        "undone": undone,
                        "turn": "X" if engine.board.turn == 1 else "O",
                    },
                )
                # If after undo it's the AI's turn (most commonly when an
                # AI-first game has its opening AI move undone, leaving an
                # empty board with X-to-move and the AI as X), the human
                # would otherwise be stuck — they're not on turn and the
                # AI never gets prompted. Kick off the AI's move now.
                ai_side = "X" if not room.get("human_first", True) else "O"
                ai_turn_value = 1 if ai_side == "X" else -1
                if engine.board.turn == ai_turn_value and not engine.game_over:
                    ai_move, _ = await asyncio.to_thread(
                        engine.get_ai_move, room["ai_difficulty"]
                    )
                    if ai_move:
                        ax, ay = ai_move
                        ai_result = engine.make_move(ax, ay)
                        move_time = datetime.now(timezone.utc).strftime("%H:%M:%S")
                        room["moves_log"].append(
                            {"turn": ai_side, "x": ax, "y": ay, "time": move_time}
                        )
                        await send_json(
                            ws,
                            {
                                "action": "move_made",
                                "x": ax,
                                "y": ay,
                                "player": ai_side,
                                "turn": "X" if engine.board.turn == 1 else "O",
                            },
                        )
                        if ai_result.get("game_over"):
                            await _handle_game_over(room, ai_result)

            # ── Replay (reset board, keep settings) ──
            elif action == "replay":
                if not current_room_id and user_id:
                    current_room_id = user_room_map.get(user_id)
                room = rooms.get(current_room_id)
                if not room or room["mode"] != "vs_ai":
                    await send_json(
                        ws, {"action": "error", "message": "Cannot replay in this mode"}
                    )
                    continue
                engine = room["engine"]
                engine.reset()
                room["moves_log"] = []
                room["status"] = "playing"
                room["start_time"] = datetime.now(timezone.utc).isoformat()
                await send_json(
                    ws,
                    {
                        "action": "replay_done",
                        "turn": "X",
                    },
                )
                # If AI plays first, kick off its opening move.
                if not room.get("human_first", True):
                    ai_side = "X"
                    ai_move, _ = await asyncio.to_thread(
                        engine.get_ai_move, room["ai_difficulty"]
                    )
                    if ai_move:
                        ax, ay = ai_move
                        ai_result = engine.make_move(ax, ay)
                        move_time = datetime.now(timezone.utc).strftime("%H:%M:%S")
                        room["moves_log"].append(
                            {"turn": ai_side, "x": ax, "y": ay, "time": move_time}
                        )
                        await send_json(
                            ws,
                            {
                                "action": "move_made",
                                "x": ax,
                                "y": ay,
                                "player": ai_side,
                                "turn": "X" if engine.board.turn == 1 else "O",
                            },
                        )
                        if ai_result.get("game_over"):
                            await _handle_game_over(room, ai_result)

            # ── Offer draw (pvp_online only) ──
            elif action == "offer_draw":
                if not current_room_id and user_id:
                    current_room_id = user_room_map.get(user_id)
                room = rooms.get(current_room_id)
                if (
                    not room
                    or room["mode"] != "pvp_online"
                    or room["status"] != "playing"
                ):
                    await send_json(
                        ws, {"action": "error", "message": "Không thể yêu cầu hòa"}
                    )
                    continue
                my_side = None
                for side in ("X", "O"):
                    p = room["players"].get(side)
                    if p and p.get("user_id") == user_id:
                        my_side = side
                        break
                if not my_side:
                    continue
                if room.get("pending_draw_offer"):
                    await send_json(
                        ws,
                        {
                            "action": "error",
                            "message": "Đã có yêu cầu hòa đang chờ phản hồi",
                        },
                    )
                    continue
                room["pending_draw_offer"] = user_id
                other_side = "O" if my_side == "X" else "X"
                other = room["players"].get(other_side)
                if other and other.get("ws"):
                    await send_json(
                        other["ws"],
                        {
                            "action": "draw_offered",
                            "from_username": username,
                        },
                    )
                await send_json(ws, {"action": "draw_offer_sent"})

            # ── Accept draw ──
            elif action == "accept_draw":
                if not current_room_id and user_id:
                    current_room_id = user_room_map.get(user_id)
                room = rooms.get(current_room_id)
                if not room or not room.get("pending_draw_offer"):
                    continue
                if room["pending_draw_offer"] == user_id:
                    # Cannot accept your own offer
                    continue
                room["pending_draw_offer"] = None
                await _handle_game_over(
                    room,
                    {
                        "game_over": True,
                        "winner": 0,
                        "is_draw": True,
                        "draw_agreed": True,
                    },
                )

            # ── Request rematch (pvp_online unranked, after game over) ──
            elif action == "request_rematch":
                if not current_room_id and user_id:
                    current_room_id = user_room_map.get(user_id)
                room = rooms.get(current_room_id)
                if (
                    not room
                    or room["mode"] != "pvp_online"
                    or room["status"] != "completed"
                    or room.get("ranked")
                ):
                    await send_json(
                        ws, {"action": "error", "message": "Không thể yêu cầu chơi lại"}
                    )
                    continue
                my_side = None
                for side in ("X", "O"):
                    p = room["players"].get(side)
                    if p and p.get("user_id") == user_id:
                        my_side = side
                        break
                if not my_side:
                    continue
                if room.get("pending_rematch_offer"):
                    await send_json(
                        ws,
                        {
                            "action": "error",
                            "message": "Đã có yêu cầu chơi lại đang chờ phản hồi",
                        },
                    )
                    continue
                # Verify the opponent is still actually in this room and
                # reachable. They may have already navigated back to the
                # menu, closed the tab, or disconnected — in any of those
                # cases we cannot deliver the offer, so respond with a
                # dedicated "unavailable" status so the FE can clear its
                # pending state and surface a friendly toast.
                other_side = "O" if my_side == "X" else "X"
                other = room["players"].get(other_side)
                other_present = bool(
                    other
                    and other.get("ws")
                    and user_room_map.get(other.get("user_id")) == current_room_id
                )
                if not other_present:
                    await send_json(
                        ws,
                        {
                            "action": "rematch_unavailable",
                            "message": "Đối thủ đã rời, không thể chơi lại",
                        },
                    )
                    continue
                room["pending_rematch_offer"] = user_id
                await send_json(
                    other["ws"],
                    {
                        "action": "rematch_offered",
                        "from_username": username,
                    },
                )
                await send_json(ws, {"action": "rematch_offer_sent"})

            # ── Accept rematch ──
            elif action == "accept_rematch":
                if not current_room_id and user_id:
                    current_room_id = user_room_map.get(user_id)
                room = rooms.get(current_room_id)
                if not room or not room.get("pending_rematch_offer"):
                    continue
                offerer_id = room["pending_rematch_offer"]
                if offerer_id == user_id:
                    continue  # cannot accept your own offer
                # Make sure the original offerer is still in this room and
                # reachable. If they've left/disconnected since offering,
                # tell the accepter so the FE can show a friendly toast.
                offerer_present = False
                for side in ("X", "O"):
                    p = room["players"].get(side)
                    if (
                        p
                        and p.get("user_id") == offerer_id
                        and p.get("ws")
                        and user_room_map.get(offerer_id) == current_room_id
                    ):
                        offerer_present = True
                        break
                if not offerer_present:
                    room["pending_rematch_offer"] = None
                    await send_json(
                        ws,
                        {
                            "action": "rematch_unavailable",
                            "message": "Đối thủ đã rời, không thể chơi lại",
                        },
                    )
                    continue
                room["pending_rematch_offer"] = None
                room["pending_draw_offer"] = None

                # Reset board for a fresh round.
                room["engine"].reset()
                room["moves_log"] = []
                room["status"] = "playing"
                room["start_time"] = datetime.now(timezone.utc).isoformat()

                # Randomize X/O sides between the two existing players so the
                # rematch isn't a guaranteed side-swap.
                if random.random() < 0.5:
                    room["players"]["X"], room["players"]["O"] = (
                        room["players"]["O"],
                        room["players"]["X"],
                    )

                # Notify each player with their new side.
                for side in ("X", "O"):
                    other_side = "O" if side == "X" else "X"
                    p = room["players"].get(side)
                    other = room["players"].get(other_side)
                    if not p or not p.get("ws"):
                        continue
                    await send_json(
                        p["ws"],
                        {
                            "action": "game_start",
                            "room_id": current_room_id,
                            "side": side,
                            "opponent": other["username"] if other else "",
                            "player_x": room["players"]["X"]["username"],
                            "player_o": room["players"]["O"]["username"],
                            "mode": "pvp_online",
                            "ranked": room.get("ranked", False),
                        },
                    )

            # ── Decline rematch ──
            elif action == "decline_rematch":
                if not current_room_id and user_id:
                    current_room_id = user_room_map.get(user_id)
                room = rooms.get(current_room_id)
                if not room or not room.get("pending_rematch_offer"):
                    continue
                offerer_id = room["pending_rematch_offer"]
                if offerer_id == user_id:
                    continue
                room["pending_rematch_offer"] = None
                for side in ("X", "O"):
                    p = room["players"].get(side)
                    if p and p.get("user_id") == offerer_id and p.get("ws"):
                        await send_json(p["ws"], {"action": "rematch_declined"})
                        break

            # ── Decline draw ──
            elif action == "decline_draw":
                if not current_room_id and user_id:
                    current_room_id = user_room_map.get(user_id)
                room = rooms.get(current_room_id)
                if not room or not room.get("pending_draw_offer"):
                    continue
                offerer_id = room["pending_draw_offer"]
                if offerer_id == user_id:
                    continue
                room["pending_draw_offer"] = None
                for side in ("X", "O"):
                    p = room["players"].get(side)
                    if p and p.get("user_id") == offerer_id and p.get("ws"):
                        await send_json(p["ws"], {"action": "draw_declined"})
                        break

            # ── Leave room ──
            elif action == "leave_room":
                if not current_room_id and user_id:
                    current_room_id = user_room_map.get(user_id)
                if current_room_id and current_room_id in rooms:
                    room = rooms[current_room_id]
                    if room["status"] == "playing":
                        # Forfeit
                        for side in ("X", "O"):
                            p = room["players"].get(side)
                            if p and p.get("user_id") == user_id:
                                other_side = "O" if side == "X" else "X"
                                other = room["players"].get(other_side)
                                if other:
                                    winner_player = 1 if other_side == "X" else -1
                                    await _handle_game_over(
                                        room,
                                        {
                                            "game_over": True,
                                            "winner": winner_player,
                                            "forfeit": True,
                                        },
                                    )
                                break
                    # If a rematch offer was pending, cancel it and notify
                    # whoever is still in the room.
                    if room.get("pending_rematch_offer"):
                        room["pending_rematch_offer"] = None
                        for side in ("X", "O"):
                            p = room["players"].get(side)
                            if p and p.get("user_id") != user_id and p.get("ws"):
                                await send_json(
                                    p["ws"], {"action": "rematch_cancelled"}
                                )
                                break
                    # Mark this player's slot as unreachable so the other
                    # side's rematch button responds with rematch_unavailable
                    # instead of trying to deliver an offer to an empty
                    # game-over screen.
                    if room["mode"] == "pvp_online":
                        for side in ("X", "O"):
                            p = room["players"].get(side)
                            if p and p.get("user_id") == user_id:
                                p["ws"] = None
                                break
                    if room["status"] == "waiting":
                        del rooms[current_room_id]
                    if user_id:
                        user_room_map.pop(user_id, None)
                    current_room_id = None

            # ── Get game state ──
            elif action == "get_state":
                room = rooms.get(current_room_id)
                if room:
                    state = room["engine"].get_state()
                    state["action"] = "game_state"
                    await send_json(ws, state)

    except WebSocketDisconnect:
        pass
    except Exception as e:
        print(f"WebSocket error: {e}")
    finally:
        # Cleanup
        if not current_room_id and user_id:
            current_room_id = user_room_map.get(user_id)
        if user_id:
            active_connections.pop(user_id, None)
            user_room_map.pop(user_id, None)
            matchmaking_queue[:] = [
                e for e in matchmaking_queue if e["user_id"] != user_id
            ]
        if current_room_id and current_room_id in rooms:
            room = rooms[current_room_id]
            if room["status"] == "playing" and room["mode"] == "pvp_online":
                for side in ("X", "O"):
                    p = room["players"].get(side)
                    if p and p.get("user_id") == user_id:
                        other_side = "O" if side == "X" else "X"
                        other = room["players"].get(other_side)
                        if other and other.get("ws"):
                            # Treat the disconnect as a forfeit so the
                            # remaining player lands on a normal game-over
                            # state (status="completed") and can request a
                            # rematch — instead of being stuck with a
                            # half-finished game.
                            winner_player = 1 if other_side == "X" else -1
                            await _handle_game_over(
                                room,
                                {
                                    "game_over": True,
                                    "winner": winner_player,
                                    "forfeit": True,
                                },
                            )
                        # Mark this slot as unreachable so subsequent
                        # rematch attempts can detect we're gone.
                        p["ws"] = None
                        break
            elif room["mode"] == "pvp_online":
                # Already-completed room: just null this player's ws so any
                # later rematch attempt by the other side fails cleanly.
                for side in ("X", "O"):
                    p = room["players"].get(side)
                    if p and p.get("user_id") == user_id:
                        p["ws"] = None
                        break
            # Cancel any pending rematch offer when a player drops, and
            # notify whoever is still in the room.
            if room.get("pending_rematch_offer"):
                room["pending_rematch_offer"] = None
                for side in ("X", "O"):
                    p = room["players"].get(side)
                    if p and p.get("user_id") != user_id and p.get("ws"):
                        await send_json(p["ws"], {"action": "rematch_cancelled"})
                        break


async def _handle_game_over(room: dict, result: dict):
    winner_val = result.get("winner", 0)
    winner_side = "X" if winner_val == 1 else ("O" if winner_val == -1 else None)
    is_draw = winner_val == 0

    room["status"] = "completed"
    room["engine"].game_over = True

    px = room["players"]["X"]
    po = room["players"].get("O")

    winner_name = None
    elo_change_x = 0
    elo_change_o = 0

    if po and room["mode"] == "pvp_online" and room.get("ranked"):
        score_x = 0.5 if is_draw else (1.0 if winner_side == "X" else 0.0)
        old_elo_x = px.get("elo", ELO_DEFAULT)
        old_elo_o = po.get("elo", ELO_DEFAULT)
        new_elo_x, new_elo_o = elo_update(old_elo_x, old_elo_o, score_x)
        elo_change_x = new_elo_x - old_elo_x
        elo_change_o = new_elo_o - old_elo_o

        # Update DB
        try:
            await users_col.update_one(
                {"_id": px["user_id"]},
                {
                    "$set": {"rating": new_elo_x},
                    "$inc": {
                        "stats.wins": 1 if winner_side == "X" else 0,
                        "stats.losses": 1 if winner_side == "O" else 0,
                        "stats.draws": 1 if is_draw else 0,
                    },
                },
            )
        except Exception as e:
            print(f"ELO update failed for player X {px['user_id']}: {e}")
        try:
            await users_col.update_one(
                {"_id": po["user_id"]},
                {
                    "$set": {"rating": new_elo_o},
                    "$inc": {
                        "stats.wins": 1 if winner_side == "O" else 0,
                        "stats.losses": 1 if winner_side == "X" else 0,
                        "stats.draws": 1 if is_draw else 0,
                    },
                },
            )
        except Exception as e:
            print(f"ELO update failed for player O {po['user_id']}: {e}")

    if winner_side:
        wp = room["players"].get(winner_side)
        winner_name = wp["username"] if wp else None

    # Save match to DB
    match_doc = {
        "_id": f"match_{uuid.uuid4().hex[:12]}",
        "player_x": px["user_id"],
        "player_x_name": px["username"],
        "player_o": po["user_id"] if po else "unknown",
        "player_o_name": po["username"] if po else "unknown",
        "mode": room.get("mode"),
        "ai_difficulty": room.get("ai_difficulty"),
        "status": "completed",
        "winner": (
            px["user_id"]
            if winner_side == "X"
            else (po["user_id"] if winner_side == "O" and po else None)
        ),
        "winner_name": winner_name,
        "ranked": room.get("ranked", False),
        "elo_change_x": elo_change_x,
        "elo_change_o": elo_change_o,
        "moves": room["moves_log"],
        "start_time": room.get("start_time"),
        "end_time": datetime.now(timezone.utc).isoformat(),
    }
    try:
        await matches_col.insert_one(match_doc)
    except Exception:
        pass

    # Broadcast result
    game_over_msg = {
        "action": "game_over",
        "winner": winner_side,
        "winner_name": winner_name,
        "is_draw": is_draw,
        "forfeit": result.get("forfeit", False),
        "elo_change_x": elo_change_x,
        "elo_change_o": elo_change_o,
    }
    await broadcast_room(room, game_over_msg)


# ── Serve frontend ──────────────────────────────────────────────────────

_repo_root = os.path.dirname(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
)
frontend_dist = os.path.join(_repo_root, "apps", "frontend", "dist")
legacy_frontend = os.path.join(_repo_root, "apps", "frontend")
asset_dir = os.path.join(_repo_root, "assets")
uploads_dir = os.path.join(_repo_root, "uploads")

if os.path.isdir(asset_dir):
    # Existing game art (X/O pieces, button icons).
    app.mount("/asset", StaticFiles(directory=asset_dir), name="asset")

if os.path.isdir(uploads_dir):
    app.mount("/uploads", StaticFiles(directory=uploads_dir), name="uploads")


def _serve_index() -> FileResponse:
    """Return the built React index.html, or a helpful error page in dev."""
    index_path = os.path.join(frontend_dist, "index.html")
    if os.path.isfile(index_path):
        return FileResponse(index_path)
    # Fallback during local dev when the frontend has not been built yet.
    legacy_index = os.path.join(legacy_frontend, "index.html")
    if os.path.isfile(legacy_index):
        return FileResponse(legacy_index)
    return JSONResponse(
        status_code=503,
        content={
            "detail": (
                "Frontend bundle not found. Run `npm install && npm run build` "
                "inside apps/frontend/ or use `npm run dev` against the FastAPI server."
            )
        },
    )


if os.path.isdir(frontend_dist):
    # Vite emits hashed asset files into dist/assets — expose them at the same path.
    app.mount(
        "/assets",
        StaticFiles(directory=os.path.join(frontend_dist, "assets")),
        name="frontend-assets",
    )


@app.get("/", include_in_schema=False)
async def serve_root():
    return _serve_index()


@app.get("/{full_path:path}", include_in_schema=False)
async def spa_catch_all(full_path: str, request: Request):
    # API + websocket routes are matched before this, but guard regardless.
    if (
        full_path.startswith("api/")
        or full_path.startswith("ws")
        or full_path.startswith("asset/")
        or full_path.startswith("uploads/")
    ):
        raise HTTPException(status_code=404, detail="Not Found")

    # Serve real static files that live next to index.html (favicon, vite.svg, …).
    if os.path.isdir(frontend_dist):
        candidate = os.path.normpath(os.path.join(frontend_dist, full_path))
        if candidate.startswith(frontend_dist) and os.path.isfile(candidate):
            return FileResponse(candidate)

    # Anything else is a SPA route — let React Router handle it.
    return _serve_index()


# ── Run ──────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("apps.backend.main:app", host="0.0.0.0", port=8000, reload=True)
