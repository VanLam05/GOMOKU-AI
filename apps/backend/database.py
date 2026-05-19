import motor.motor_asyncio
from .config import MONGO_URL, DB_NAME

client = motor.motor_asyncio.AsyncIOMotorClient(
    MONGO_URL, serverSelectionTimeoutMS=5000
)
db = client[DB_NAME]

users_col = db["users"]
matches_col = db["matches"]

db_available = False


async def init_db():
    """Create indexes for efficient queries. Gracefully skip if DB unavailable."""
    global db_available
    try:
        await client.admin.command("ping")
        db_available = True
        await users_col.create_index("username", unique=True)
        # Email is optional, but must be unique when present.
        await users_col.create_index(
            "email",
            unique=True,
            partialFilterExpression={"email": {"$type": "string"}},
        )
        await matches_col.create_index("player_x")
        await matches_col.create_index("player_o")
        await matches_col.create_index("start_time")
        print("[DB] MongoDB connected successfully")
    except Exception as e:
        db_available = False
        print(f"[DB] MongoDB not available: {e}")
        print("[DB] Server running without database — auth/history disabled")
