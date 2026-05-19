# Caro AI

A 15x15 Caro / Gomoku game with a Python backend (FastAPI + WebSockets) and a
React frontend. Play locally against a friend on the same device, online
against another player, or against a built-in AI that can play with Minimax
heuristics or an AlphaZero-style policy/value network. A standalone Pygame
desktop client is also included for offline play.

> **Stack at a glance**
>
> - **Backend** – Python 3.10+, FastAPI, Uvicorn, WebSockets, MongoDB (async via
>   Motor), JWT auth.
> - **Frontend** – React 19, Vite, TypeScript, Tailwind CSS 4, React Router 7.
> - **AI** – Minimax with alpha-beta pruning (Easy / Medium) and a PyTorch
>   policy/value network + MCTS (Hard, falls back to Minimax depth 5 if no
>   checkpoint is available).
> - **Desktop client (optional)** – Pygame.

---

## Table of contents

- [Repository layout](#repository-layout)
- [Prerequisites](#prerequisites)
- [Quick start — development](#quick-start--development)
- [Production build](#production-build)
- [Environment variables](#environment-variables)
- [Available routes](#available-routes)
- [Running MongoDB](#running-mongodb)
- [Pygame desktop client (optional)](#pygame-desktop-client-optional)
- [Training the AI (optional)](#training-the-ai-optional)
- [Troubleshooting](#troubleshooting)

---

## Repository layout

```text
Caro-AI/
├── apps/
│   ├── frontend/          # React + Vite + TypeScript app (web client)
│   └── backend/           # FastAPI backend: HTTP API, WebSocket, auth, DB
├── packages/
│   ├── game/              # Pygame desktop client + core board
│   ├── ai/                # AI agents, MCTS, neural net
│   └── pipeline/          # Training pipeline (self-play, collect data)
├── assets/                # Game art (X/O pieces, button icons, GIF demos)
├── uploads/               # Avatar uploads served by the backend
├── docs/                  # Report + project notes
├── requirements.txt       # Python dependencies
└── .env.example           # Backend env template
```

The React frontend lives under `apps/frontend/`. In development, Vite proxies API
and WebSocket traffic to the FastAPI server. In production, `apps/frontend/dist/`
is built once and FastAPI serves the bundle as a SPA (including a catch-all
route for client-side routing).

---

## Prerequisites

- **Python** 3.10 or newer
- **Node.js** 20 or newer (Node 22 is what we test against) + npm
- **MongoDB** 6+ (local install **or** Docker — see
  [Running MongoDB](#running-mongodb))
- Optional: a CUDA-capable GPU + PyTorch with CUDA support if you intend to
  retrain the AI

The backend will start without MongoDB but auth, match history, and the
leaderboard will be disabled. Single-player vs AI and local 2-player still
work in that mode.

---

## Quick start — development

This is the recommended workflow when you are iterating on either side of the
app. It runs the FastAPI server and the Vite dev server side by side; Vite
proxies `/api`, `/ws`, `/asset`, and `/uploads` to FastAPI, and you get hot
module reload for the React code.

### 1. Clone and install Python dependencies

```bash
git clone https://github.com/VanLam05/Caro-AI.git
cd Caro-AI

python3 -m venv venv
source venv/bin/activate         # Windows: venv\Scripts\activate
pip install -r requirements.txt
```

### 2. Start MongoDB

The fastest, cross-platform option is Docker:

```bash
docker run -d --name caro-mongo -p 27017:27017 mongo:7
```

Alternative installs are described in [Running MongoDB](#running-mongodb).

### 3. Start the backend

```bash
cp .env.example .env             # optional; see Environment variables
python -m uvicorn apps.backend.main:app --host 0.0.0.0 --port 8000 --reload
```

When it is ready you should see:

```text
[DB] MongoDB connected successfully
[RL Agent] ✓ Loaded trained model from .../packages/ai/neural_net/model_checkpoint.pth
INFO:     Uvicorn running on http://0.0.0.0:8000
```

Smoke test it:

```bash
curl http://localhost:8000/api/health
# → {"status":"ok","db":true,"rl_agent":{"available":true,"error":""}}
```

### 4. Start the frontend dev server (separate terminal)

```bash
cd apps/frontend
npm install
npm run dev
```

This serves the React app at <http://localhost:3000>. API and WebSocket
requests are transparently proxied to the FastAPI server on port 8000.

```text
VITE v6.x ready in 250 ms
➜ Local: http://localhost:3000/
```

Open <http://localhost:3000> in your browser and you should land on the login
screen.

---

## Production build

In production the FastAPI process serves both the API/WebSocket and the
React bundle from the same origin, so you only need one process running.

```bash
# 1. Build the React app
cd apps/frontend
npm install
npm run build                    # writes apps/frontend/dist/

# 2. Run FastAPI on its own — it serves /, /asset, /api, /ws and the SPA
cd ..
python -m uvicorn apps.backend.main:app --host 0.0.0.0 --port 8000
```

Then open <http://localhost:8000>. Any unknown path (e.g. `/menu`,
`/play/ai`, `/play/online/abc123`) is routed to the React bundle, so a hard
refresh on any screen Just Works.

For a production deploy you typically want to put this behind a reverse
proxy (nginx, Caddy, …) and run uvicorn under a process manager such as
systemd. WebSocket upgrade headers must be forwarded by the proxy — for
nginx that means setting `proxy_http_version 1.1`, `Upgrade` and
`Connection "upgrade"`.

---

## Environment variables

### Backend (`.env` in repo root)

```env
# MongoDB
MONGO_URL=mongodb://localhost:27017
DB_NAME=caro_ai

# JWT — change this to a long random string in production
JWT_SECRET=replace-me

# Optional: SMTP for password reset emails. If left blank the backend logs
# the reset code to stdout (and exposes it in the API response when the
# server is running in DEBUG mode).
# SMTP_HOST=
# SMTP_PORT=587
# SMTP_USER=
# SMTP_PASSWORD=
# SMTP_FROM=
```

If the file is missing the defaults above are used (Mongo on localhost,
`caro_ai` database, a static JWT secret suitable only for local development).

### Frontend (`apps/frontend/.env`)

```env
# Leave empty in development (Vite proxies to localhost:8000) and in
# production when FastAPI serves the React bundle from the same origin.
# Set this to e.g. https://api.example.com when frontend and backend live
# on different hosts.
VITE_API_BASE_URL=
```

A template is provided at `apps/frontend/.env.example`.

---

## Available routes

The React client uses real URLs (`history.pushState`-based routing); a hard
refresh on any of them keeps you on that page.

| Path                   | Purpose                               | Auth required |
| ---------------------- | ------------------------------------- | ------------- |
| `/login`               | Sign in (username **or** email)       | guest only    |
| `/register`            | Create an account                     | guest only    |
| `/forgot-password`     | Request + confirm an OTP reset        | guest only    |
| `/menu`                | Main menu                             | yes           |
| `/play/ai`             | Single-player vs the AI               | yes           |
| `/play/offline`        | Local duel (two players, one device)  | yes           |
| `/play/online/:roomId` | Online match                          | yes           |
| `/lobby`               | Unranked online lobby                 | yes           |
| `/ranked`              | Ranked matchmaking                    | yes           |
| `/leaderboard`         | ELO leaderboard                       | yes           |
| `/settings`            | Profile / avatar / password / history | yes           |

Backend HTTP endpoints live under `/api/*`, the WebSocket lives at `/ws`,
static assets are at `/asset/*`, and uploaded avatars at `/uploads/*`.

---

## Running MongoDB

The backend talks to MongoDB through the async [Motor] driver. Any local
install works; pick whichever is easiest for you.

**Docker (recommended for development)**

```bash
docker run -d --name caro-mongo -p 27017:27017 mongo:7
# Stop / start later with:
docker stop caro-mongo
docker start caro-mongo
```

**macOS (Homebrew)**

```bash
brew tap mongodb/brew
brew install mongodb-community
brew services start mongodb-community
```

**Ubuntu / Debian** — see the [official guide][mongo-ubuntu]; the short
version is `sudo apt-get install -y mongodb-org && sudo systemctl start mongod`.

**Windows** — download MongoDB Community Server from the [official
website][mongo-download] and install it as a service.

The backend connects on startup; if it can't reach the database it logs
`[DB] MongoDB connection failed — running without database` and keeps
running with auth/history disabled.

[Motor]: https://motor.readthedocs.io/
[mongo-ubuntu]: https://www.mongodb.com/docs/manual/tutorial/install-mongodb-on-ubuntu/
[mongo-download]: https://www.mongodb.com/try/download/community

---

## Pygame desktop client (optional)

A standalone Pygame client is included for offline play and is independent
of the web stack. It does not need MongoDB or the FastAPI server.

```bash
pip install pygame
python -m packages.game.main
```

Use `python -m packages.game.main` (not `python packages/game/main.py`) — the entry point
relies on relative imports.

---

## Training the AI (optional)

Training is GPU-friendly but not required for playing. A pre-trained
checkpoint ships at `packages/ai/neural_net/model_checkpoint.pth`.

```bash
# Smoke test (a few games, fast)
python -m packages.pipeline.train \
  --phase1-iterations 1 --phase1-games 2 --phase1-simulations 20 \
  --phase2-iterations 1 --phase2-games 2 --phase2-simulations 20 \
  --batch-size 32

# Full training run
python -m packages.pipeline.train

# Resume from a checkpoint
python -m packages.pipeline.train --resume packages/ai/neural_net/model_checkpoint.pth

# Skip phase-1 supervised pre-training
python -m packages.pipeline.train --resume packages/ai/neural_net/model_checkpoint.pth --skip-phase1
```

The pipeline has two phases:

1. **Supervised pre-training** — the network learns from Minimax with a
   curriculum that raises Minimax depth as the win rate climbs.
2. **Self-play refinement** — the network plays itself and is updated from
   the resulting games via MCTS targets.

Training is heavy on MCTS rollouts and self-play; expect to run a full
training session on a GPU or in Google Colab.

---

## Troubleshooting

**`Address already in use` when starting uvicorn**

```bash
# macOS / Linux — find and kill the stale process
lsof -i :8000
kill -9 <pid>

# Or just pick a different port
python -m uvicorn apps.backend.main:app --host 0.0.0.0 --port 8001
```

**`MongoDB connection failed`**

Make sure MongoDB is actually running and reachable on
`mongodb://localhost:27017`. If you used Docker, `docker ps` should list a
container called `caro-mongo`. Auth and leaderboard features are disabled
while the database is unreachable but everything else still works.

**The frontend can't reach the backend**

In development you should run both `npm run dev` (port 3000) **and** uvicorn
(port 8000); Vite proxies API/WebSocket traffic to the backend. If you only
want one process, run `npm run build` and point your browser at
<http://localhost:8000> instead.

**"AI thinking…" never finishes**

This usually means the WebSocket connection dropped. Check the browser
DevTools network tab — `/ws` should be in the `Upgraded` state. Behind a
reverse proxy, make sure the upgrade headers are being forwarded.

**RL agent fails to load on startup**

You'll see `[RL Agent] ✗ Checkpoint not found` or a stack trace. The
backend still starts and Hard mode falls back to Minimax depth 5; you can
either retrain (see above) or download a fresh checkpoint into
`packages/ai/neural_net/`.
