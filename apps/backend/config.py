import os

MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.getenv("DB_NAME", "caro_ai")
JWT_SECRET = os.getenv("JWT_SECRET", "caro-ai-secret-key-change-in-production")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = 24 * 7  # 1 week

BOARD_ROWS = 15
BOARD_COLS = 15
WINNING_CONDITION = 5

# ELO settings
ELO_K = 30  # K-factor for ELO calculation
ELO_DEFAULT = 1200
