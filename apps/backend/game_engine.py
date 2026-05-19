"""Server-side game engine wrapping Board + AI agents."""
import sys
import os
import logging
import random

_repo_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, _repo_root)

from packages.game.board import Board
from packages.ai.models.agentMiniMax import AgentMiniMax

logger = logging.getLogger(__name__)

# ── Global RL agent (loaded once at startup) ─────────────────────────────

_rl_net = None          # shared neural network (thread-safe for inference)
_rl_available = False   # whether RL agent loaded successfully
_rl_error = ""          # error message if RL failed to load


def try_load_rl_agent():
    """Attempt to load the RL neural network at server startup.
    Called once — the result is cached globally."""
    global _rl_net, _rl_available, _rl_error
    try:
        import torch
        from packages.ai.neural_net.architecture import GomokuNet

        default_path = os.path.join(
            _repo_root,
            'packages', 'ai', 'neural_net', 'model_checkpoint.pth'
        )
        if not os.path.exists(default_path):
            _rl_error = f"Checkpoint not found: {default_path}"
            logger.warning("[RL Agent] %s", _rl_error)
            print(f"[RL Agent] ✗ {_rl_error}")
            return

        device = 'cuda' if torch.cuda.is_available() else 'cpu'
        net = GomokuNet(board_size=15, in_channels=4, num_res_blocks=5, channels=128)
        net.to(device)
        net.load_checkpoint(default_path, device=device)
        net.eval()

        _rl_net = net
        _rl_available = True
        logger.info("[RL Agent] Loaded successfully from %s (device=%s)", default_path, device)
        print(f"[RL Agent] ✓ Loaded trained model from {default_path} (device={device})")
    except Exception as e:
        _rl_error = str(e)
        logger.warning("[RL Agent] Failed to load: %s", _rl_error)
        print(f"[RL Agent] ✗ Failed to load: {_rl_error}")


def rl_status() -> dict:
    """Return current RL agent status for the /api/health endpoint."""
    return {"available": _rl_available, "error": _rl_error if not _rl_available else ""}


class GameEngine:
    """Manages a single game session on the server."""

    def __init__(self, rows=15, cols=15, winning_condition=5):
        self.board = Board(rows=rows, cols=cols, winning_condition=winning_condition)
        self.winner = None
        self.is_draw = False
        self.game_over = False

    def make_move(self, x: int, y: int) -> dict:
        """Make a move. Returns result dict."""
        if self.game_over:
            return {"valid": False, "reason": "game_over"}

        if not (0 <= x < self.board.rows and 0 <= y < self.board.cols):
            return {"valid": False, "reason": "out_of_bounds"}

        player = self.board.turn
        if not self.board.make_move(x, y):
            return {"valid": False, "reason": "cell_occupied"}

        result = {"valid": True, "x": x, "y": y, "player": player}

        if self.board.check_winning(x, y, player):
            self.winner = player
            self.game_over = True
            result["game_over"] = True
            result["winner"] = player
        elif self.board.is_draw():
            self.is_draw = True
            self.game_over = True
            result["game_over"] = True
            result["winner"] = 0
        else:
            result["game_over"] = False

        return result

    def get_ai_move(self, difficulty: str) -> tuple:
        """Get AI move based on difficulty. Returns (move, ai_type)."""
        if difficulty == "easy":
            return self._easy_move(), "minimax_d2"
        elif difficulty == "medium":
            return self._medium_move(), "minimax_d4"
        else:
            return self._hard_move()

    def _easy_move(self) -> tuple:
        """MiniMax depth 2."""
        agent = AgentMiniMax(self.board, max_depth=2)
        return agent.get_move()

    def _medium_move(self) -> tuple:
        """MiniMax depth 4."""
        agent = AgentMiniMax(self.board, max_depth=4)
        return agent.get_move()

    def _hard_move(self) -> tuple:
        """RL agent (pre-loaded) or MiniMax depth 5 fallback.
        Returns (move, ai_type) tuple."""
        if _rl_available and _rl_net is not None:
            try:
                from packages.ai.mcts.mcts_alpha_zero import MCTS
                mcts = MCTS(neural_net=_rl_net, num_simulations=200, c_puct=2.5)
                action, _ = mcts.get_action(self.board, temperature=0)
                action = (int(action[0]), int(action[1]))
                logger.info("[Hard] RL agent move: %s", action)
                return action, "rl"
            except Exception as e:
                logger.warning("[Hard] RL agent failed during move: %s. Falling back to MiniMax.", e)

        if _rl_error:
            logger.info("[Hard] Using MiniMax fallback (RL unavailable: %s)", _rl_error)

        agent = AgentMiniMax(self.board, max_depth=5)
        return agent.get_move(), "minimax_d5"

    def get_state(self) -> dict:
        return {
            "grid": self.board.grid,
            "turn": self.board.turn,
            "game_over": self.game_over,
            "winner": self.winner,
            "is_draw": self.is_draw,
            "move_history": [(x, y, p) for x, y, p in self.board.move_history],
        }

    def reset(self):
        self.board.reset()
        self.winner = None
        self.is_draw = False
        self.game_over = False
