"""
Two-phase training pipeline for Gomoku AI.

Phase 1 - Learn from MiniMax (Adaptive Curriculum):
    Play against MiniMax agents. Depth increases adaptively
    based on agent's win rate (must reach threshold before
    advancing). This ensures solid learning at each level.

Phase 2 - Self-play refinement:
    Once the network is strong enough, switch to self-play
    to push beyond MiniMax's level.

Designed to run on Google Colab (GPU) in < 1 day.
"""

import sys
import os
import time
import random
import numpy as np
import torch
import torch.nn as nn
import torch.optim as optim
from collections import deque

repo_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, repo_root)

from packages.ai.neural_net.architecture import GomokuNet
from packages.ai.mcts.mcts_alpha_zero import MCTS
from packages.pipeline.collect_data import (
    collect_vs_minimax_data, collect_self_play_data,
    generate_tactical_data, generate_open_three_data
)
from packages.game.board import Board
from packages.ai.models.agentMiniMax import AgentMiniMax


class AlphaZeroTrainer:
    """
    Two-phase training pipeline with adaptive curriculum learning.

    Key improvements:
      - Adaptive depth: only increases MiniMax depth when win rate >= threshold
      - Balanced loss: separate logging + configurable value_loss weight
      - Stable LR: CosineAnnealingLR without warm restarts
      - More games per iter for better data coverage
      - More eval games for reliable win rate measurement
    """

    def __init__(self, board_size=15, device=None,
                 num_res_blocks=5, channels=128,
                 c_puct=2.5,
                 lr=0.001, weight_decay=1e-4,
                 replay_buffer_size=100000,
                 batch_size=256, epochs_per_iter=5,
                 value_loss_weight=1.0,
                 max_batches_per_epoch=200,
                 # Phase 1: vs MiniMax
                 phase1_iterations=20,
                 phase1_games=100,
                 phase1_simulations=100,
                 promotion_win_rate=0.3,
                 # Phase 2: Self-play
                 phase2_iterations=15,
                 phase2_games=50,
                 phase2_simulations=150,
                 # Evaluation
                 eval_games=4,
                 eval_interval=5,
                 eval_simulations=200,
                 checkpoint_dir=None):
        self.board_size = board_size
        self.device = device or ('cuda' if torch.cuda.is_available() else 'cpu')

        self.net = GomokuNet(
            in_channels=4,
            num_res_blocks=num_res_blocks,
            channels=channels,
        ).to(self.device)

        self.lr = lr
        self.weight_decay = weight_decay
        self.batch_size = batch_size
        self.epochs_per_iter = epochs_per_iter
        self.value_loss_weight = value_loss_weight
        self.max_batches_per_epoch = max_batches_per_epoch
        self.c_puct = c_puct

        self.phase1_iterations = phase1_iterations
        self.phase1_games = phase1_games
        self.phase1_simulations = phase1_simulations
        self.promotion_win_rate = promotion_win_rate
        self.phase2_iterations = phase2_iterations
        self.phase2_games = phase2_games
        self.phase2_simulations = phase2_simulations

        self.eval_games = eval_games
        self.eval_interval = eval_interval
        self.eval_simulations = eval_simulations

        self.replay_buffer = deque(maxlen=replay_buffer_size)

        self.checkpoint_dir = checkpoint_dir or os.path.join(
            repo_root, 'packages', 'ai', 'neural_net'
        )
        os.makedirs(checkpoint_dir, exist_ok=True)

        self.optimizer = optim.Adam(
            self.net.parameters(), lr=lr, weight_decay=weight_decay,
        )

        # Stable LR schedule: smooth decay without warm restarts
        total_iters = phase1_iterations + phase2_iterations
        self.scheduler = optim.lr_scheduler.CosineAnnealingLR(
            self.optimizer, T_max=total_iters, eta_min=lr * 0.01,
        )

        # Best model tracking
        self.best_win_rate = -1.0

        # Mixed precision scaler for GPU
        self.use_amp = (self.device == 'cuda')
        if self.use_amp:
            self.scaler = torch.amp.GradScaler('cuda')

    def train(self):
        """Run the full two-phase training loop."""
        total_iterations = self.phase1_iterations + self.phase2_iterations

        print(f"{'='*60}")
        print(f"Two-Phase Training for Gomoku {self.board_size}x{self.board_size}")
        print(f"Device: {self.device}")
        print(f"Mixed precision: {self.use_amp}")
        print(f"Network: {sum(p.numel() for p in self.net.parameters()):,} params")
        print(f"Phase 1: {self.phase1_iterations} iters vs MiniMax "
              f"({self.phase1_games} games, {self.phase1_simulations} sims)")
        print(f"  Adaptive curriculum: promote depth when "
              f"win rate >= {self.promotion_win_rate:.0%}")
        print(f"Phase 2: {self.phase2_iterations} iters self-play "
              f"({self.phase2_games} games, {self.phase2_simulations} sims)")
        print(f"LR: {self.lr}, Batch: {self.batch_size}, "
              f"Epochs/iter: {self.epochs_per_iter}, "
              f"Max batches/epoch: {self.max_batches_per_epoch}")
        print(f"Value loss weight: {self.value_loss_weight}")
        print(f"Replay buffer: {self.replay_buffer.maxlen}")
        print(f"Eval: {self.eval_games} games every {self.eval_interval} iters (sims={self.eval_simulations})")
        print(f"{'='*60}")

        total_start = time.time()

        # Pre-fill buffer with tactical data (winning/blocking patterns)
        print("\n[Tactical] Generating winning/blocking patterns...")
        tactical_data = generate_tactical_data(
            board_size=self.board_size, num_examples=1000
        )
        open3_data = generate_open_three_data(
            board_size=self.board_size, num_examples=500
        )
        self.replay_buffer.extend(tactical_data)
        self.replay_buffer.extend(open3_data)
        print(f"  +{len(tactical_data)} tactical (4-in-a-row) examples")
        print(f"  +{len(open3_data)} open-3 threat examples")

        # ============================================================
        # PHASE 1: Learn from MiniMax (Adaptive Curriculum)
        # ============================================================
        print(f"\n{'#'*60}")
        print(f"# PHASE 1: Learning from MiniMax (Adaptive Curriculum)")
        print(f"{'#'*60}")

        current_depth = 2
        max_depth = 4
        depth_sequence = [2, 3, 4]
        depth_idx = 0
        iters_at_depth = 0
        min_iters_at_depth = 3  # stay at each depth for at least 3 iters

        for iteration in range(1, self.phase1_iterations + 1):
            iter_start = time.time()

            print(f"\n{'='*40}")
            print(f"Phase 1 - Iter {iteration}/{self.phase1_iterations} "
                  f"(MiniMax depth={current_depth})")
            print(f"{'='*40}")

            # Collect data
            print(f"\n[Data] {self.phase1_games} games vs "
                  f"MiniMax (depth={current_depth}, "
                  f"sims={self.phase1_simulations})...")
            self.net.eval()
            new_data = collect_vs_minimax_data(
                self.net,
                num_games=self.phase1_games,
                minimax_depth=current_depth,
                board_size=self.board_size,
                num_simulations=self.phase1_simulations,
                verbose=True,
            )

            # Refresh tactical data each iteration
            tactical_refresh = generate_tactical_data(
                board_size=self.board_size, num_examples=200
            )
            open3_refresh = generate_open_three_data(
                board_size=self.board_size, num_examples=100
            )
            new_data.extend(tactical_refresh)
            new_data.extend(open3_refresh)

            self.replay_buffer.extend(new_data)
            print(f"  +{len(new_data)} examples "
                  f"(+{len(tactical_refresh)} tactical, "
                  f"+{len(open3_refresh)} open-3), "
                  f"buffer: {len(self.replay_buffer)}")

            # Train
            print("\n[Train] Updating network...")
            losses = self._train_network()
            print(f"  Total: {losses['total']:.4f} | "
                  f"Policy: {losses['policy']:.4f} | "
                  f"Value: {losses['value']:.4f} | "
                  f"LR: {self.optimizer.param_groups[0]['lr']:.6f}")

            iters_at_depth += 1

            # Evaluate and check for depth promotion
            if iteration % self.eval_interval == 0 or iteration == 1:
                win_rate = self._evaluate_vs_minimax(
                    num_games=self.eval_games,
                    minimax_depth=current_depth,
                )
                print(f"\n[Eval] vs MiniMax depth={current_depth}: "
                      f"{win_rate:.1%} ({int(win_rate * self.eval_games)}"
                      f"/{self.eval_games})")

                # Save checkpoint only if model improved or matched best
                self._save_best_checkpoint(win_rate, iteration, 'phase1')

                # Adaptive promotion
                if (win_rate >= self.promotion_win_rate
                        and iters_at_depth >= min_iters_at_depth
                        and depth_idx < len(depth_sequence) - 1):
                    depth_idx += 1
                    current_depth = depth_sequence[depth_idx]
                    iters_at_depth = 0
                    self.best_win_rate = -1.0
                    print(f"  >>> PROMOTED to depth={current_depth} "
                          f"(win rate {win_rate:.0%} >= "
                          f"{self.promotion_win_rate:.0%})")
                    print(f"  >>> Reset best_win_rate for new depth")
            else:
                # Non-eval iteration: save periodic backup only
                self._save_periodic_checkpoint(iteration, 'phase1')

            self.scheduler.step()
            self._print_time_stats(iter_start, total_start, iteration,
                                   total_iterations)

        # ============================================================
        # PHASE 2: Self-play refinement
        # ============================================================
        print(f"\n{'#'*60}")
        print(f"# PHASE 2: Self-play Refinement")
        print(f"{'#'*60}")

        # Lower LR for fine-tuning
        self.optimizer = optim.Adam(
            self.net.parameters(), lr=self.lr * 0.3,
            weight_decay=self.weight_decay,
        )
        self.scheduler = optim.lr_scheduler.CosineAnnealingLR(
            self.optimizer, T_max=self.phase2_iterations,
            eta_min=self.lr * 0.01,
        )

        for iteration in range(1, self.phase2_iterations + 1):
            iter_start = time.time()
            global_iter = self.phase1_iterations + iteration

            print(f"\n{'='*40}")
            print(f"Phase 2 - Iter {iteration}/{self.phase2_iterations} "
                  f"(Self-play)")
            print(f"{'='*40}")

            print(f"\n[Data] {self.phase2_games} self-play games "
                  f"(sims={self.phase2_simulations})...")
            self.net.eval()
            new_data = collect_self_play_data(
                self.net,
                num_games=self.phase2_games,
                board_size=self.board_size,
                num_simulations=self.phase2_simulations,
                verbose=True,
            )
            self.replay_buffer.extend(new_data)
            print(f"  +{len(new_data)} examples, "
                  f"buffer: {len(self.replay_buffer)}")

            print("\n[Train] Updating network...")
            losses = self._train_network()
            print(f"  Total: {losses['total']:.4f} | "
                  f"Policy: {losses['policy']:.4f} | "
                  f"Value: {losses['value']:.4f} | "
                  f"LR: {self.optimizer.param_groups[0]['lr']:.6f}")

            if iteration % self.eval_interval == 0:
                win_rate = self._run_evaluation()
                self._save_best_checkpoint(win_rate, global_iter, 'phase2')
            else:
                self._save_periodic_checkpoint(global_iter, 'phase2')

            self.scheduler.step()
            self._print_time_stats(iter_start, total_start, global_iter,
                                   total_iterations)

        # ============================================================
        # Final evaluation
        # ============================================================
        print(f"\n{'='*60}")
        print("FINAL EVALUATION")
        print(f"{'='*60}")
        for depth in [1, 3, 5]:
            win_rate = self._evaluate_vs_minimax(
                num_games=self.eval_games, minimax_depth=depth
            )
            print(f"  vs MiniMax depth={depth}: {win_rate:.1%} "
                  f"({int(win_rate * self.eval_games)}/{self.eval_games})")

        total_time = time.time() - total_start
        print(f"\nTotal training time: {total_time/3600:.2f} hours")

        # Final eval to decide whether to save
        final_win_rate = self._evaluate_vs_minimax(
            num_games=self.eval_games, minimax_depth=1
        )
        final_path = os.path.join(self.checkpoint_dir, 'model_checkpoint.pth')
        if final_win_rate >= self.best_win_rate:
            self.net.save_checkpoint(final_path)
            print(f"Final model saved (win rate {final_win_rate:.1%} "
                  f">= best {self.best_win_rate:.1%}): {final_path}")
        else:
            print(f"Final model NOT saved (win rate {final_win_rate:.1%} "
                  f"< best {self.best_win_rate:.1%}). "
                  f"Best model already at: {final_path}")

    def _train_network(self):
        """
        Train with balanced policy/value loss and batch limiting.

        Returns dict with 'total', 'policy', 'value' loss values.
        """
        self.net.train()

        if len(self.replay_buffer) < self.batch_size:
            return {'total': 0.0, 'policy': 0.0, 'value': 0.0}

        total_loss = 0.0
        total_policy_loss = 0.0
        total_value_loss = 0.0
        num_batches = 0

        for epoch in range(self.epochs_per_iter):
            data = list(self.replay_buffer)
            random.shuffle(data)

            batches_this_epoch = 0
            for batch_start in range(0, len(data), self.batch_size):
                if batches_this_epoch >= self.max_batches_per_epoch:
                    break

                batch = data[batch_start:batch_start + self.batch_size]
                if len(batch) < self.batch_size // 2:
                    continue

                states = torch.FloatTensor(
                    np.array([d[0] for d in batch])
                ).to(self.device)
                target_policies = torch.FloatTensor(
                    np.array([d[1] for d in batch])
                ).to(self.device)
                target_values = torch.FloatTensor(
                    np.array([d[2] for d in batch])
                ).unsqueeze(1).to(self.device)

                self.optimizer.zero_grad()

                if self.use_amp:
                    with torch.amp.autocast('cuda'):
                        log_policy, value = self.net(states)
                        policy_loss = -torch.sum(
                            target_policies * log_policy
                        ) / len(batch)
                        value_loss = nn.MSELoss()(value, target_values)
                        loss = policy_loss + self.value_loss_weight * value_loss

                    self.scaler.scale(loss).backward()
                    self.scaler.unscale_(self.optimizer)
                    torch.nn.utils.clip_grad_norm_(
                        self.net.parameters(), max_norm=1.0
                    )
                    self.scaler.step(self.optimizer)
                    self.scaler.update()
                else:
                    log_policy, value = self.net(states)
                    policy_loss = -torch.sum(
                        target_policies * log_policy
                    ) / len(batch)
                    value_loss = nn.MSELoss()(value, target_values)
                    loss = policy_loss + self.value_loss_weight * value_loss

                    loss.backward()
                    torch.nn.utils.clip_grad_norm_(
                        self.net.parameters(), max_norm=1.0
                    )
                    self.optimizer.step()

                total_loss += loss.item()
                total_policy_loss += policy_loss.item()
                total_value_loss += value_loss.item()
                num_batches += 1
                batches_this_epoch += 1

        n = max(num_batches, 1)
        return {
            'total': total_loss / n,
            'policy': total_policy_loss / n,
            'value': total_value_loss / n,
        }

    def _evaluate_vs_minimax(self, num_games=10, minimax_depth=3):
        """Evaluate current network against MiniMax agent."""
        self.net.eval()
        mcts = MCTS(self.net, num_simulations=self.eval_simulations,
                     c_puct=self.c_puct)

        wins = 0
        draws = 0

        for game_idx in range(num_games):
            board = Board(rows=self.board_size, cols=self.board_size,
                          winning_condition=5)
            minimax = AgentMiniMax(board, max_depth=minimax_depth)

            # RL always player 1, MiniMax always player -1
            # (MiniMax heuristic is hardcoded for player -1)
            rl_player = 1

            move_count = 0
            while True:
                if board.turn == rl_player:
                    action, _ = mcts.get_action(board, temperature=0)
                    row, col = action
                else:
                    move = minimax.get_move()
                    if move is None:
                        break
                    row, col = move

                board.make_move(row, col)
                move_count += 1

                result = board.get_game_ended()
                if result != 0:
                    if result == 0.5:
                        draws += 1
                    elif (result == 1 and rl_player == board.originXO) or \
                         (result == -1 and rl_player != board.originXO):
                        wins += 1
                    break

                if move_count >= board.rows * board.cols:
                    draws += 1
                    break

        return wins / num_games

    def _save_best_checkpoint(self, win_rate, iteration, phase):
        """Save main checkpoint only if model improved or matched best."""
        checkpoint_path = os.path.join(
            self.checkpoint_dir, 'model_checkpoint.pth'
        )
        if win_rate >= self.best_win_rate:
            self.net.save_checkpoint(checkpoint_path)
            print(f"  Saved BEST model (win rate {win_rate:.1%} "
                  f">= prev best {self.best_win_rate:.1%}): "
                  f"{checkpoint_path}")
            self.best_win_rate = win_rate
        else:
            print(f"  Model NOT saved (win rate {win_rate:.1%} "
                  f"< best {self.best_win_rate:.1%})")

        # Always save periodic backup
        self._save_periodic_checkpoint(iteration, phase)

    def _save_periodic_checkpoint(self, iteration, phase):
        """Save periodic backup checkpoint (every 5 iters)."""
        if iteration % 5 == 0:
            iter_path = os.path.join(
                self.checkpoint_dir, f'model_{phase}_iter_{iteration}.pth'
            )
            self.net.save_checkpoint(iter_path)
            print(f"  Periodic backup: {iter_path}")

    def _run_evaluation(self):
        """Run evaluation against MiniMax at multiple depths.

        Returns the win rate vs depth=1 (used for best-model gating).
        """
        print(f"\n[Eval] vs MiniMax ({self.eval_games} games each)...")
        depth1_win_rate = 0.0
        for depth in [1, 3]:
            win_rate = self._evaluate_vs_minimax(
                num_games=self.eval_games, minimax_depth=depth
            )
            print(f"  depth={depth}: {win_rate:.1%} "
                  f"({int(win_rate * self.eval_games)}/{self.eval_games})")
            if depth == 1:
                depth1_win_rate = win_rate
        return depth1_win_rate

    def _print_time_stats(self, iter_start, total_start, current_iter,
                          total_iters):
        """Print timing statistics."""
        iter_time = time.time() - iter_start
        total_time = time.time() - total_start
        avg_iter_time = total_time / current_iter
        remaining = avg_iter_time * (total_iters - current_iter)
        print(f"\n  Time: {iter_time:.0f}s | "
              f"Total: {total_time/3600:.1f}h | "
              f"ETA: {remaining/3600:.1f}h")


if __name__ == '__main__':
    import argparse

    parser = argparse.ArgumentParser(
        description='Two-Phase Training for Gomoku AI'
    )
    parser.add_argument('--phase1-iterations', type=int, default=20,
                        help='Phase 1 iterations (vs MiniMax, default: 20)')
    parser.add_argument('--phase1-games', type=int, default=100,
                        help='Games per Phase 1 iteration (default: 100)')
    parser.add_argument('--phase1-simulations', type=int, default=100,
                        help='MCTS sims for Phase 1 (default: 100)')
    parser.add_argument('--phase2-iterations', type=int, default=15,
                        help='Phase 2 iterations (self-play, default: 15)')
    parser.add_argument('--phase2-games', type=int, default=50,
                        help='Games per Phase 2 iteration (default: 50)')
    parser.add_argument('--phase2-simulations', type=int, default=200,
                        help='MCTS sims for Phase 2 (default: 200)')
    parser.add_argument('--batch-size', type=int, default=256,
                        help='Training batch size (default: 256)')
    parser.add_argument('--lr', type=float, default=0.001,
                        help='Learning rate (default: 0.001)')
    parser.add_argument('--promotion-win-rate', type=float, default=0.3,
                        help='Win rate to promote depth (default: 0.3)')
    parser.add_argument(
        '--checkpoint-dir',
        type=str,
        default=os.path.join('packages', 'ai', 'neural_net'),
        help='Checkpoint directory (default: packages/ai/neural_net)'
    )
    parser.add_argument('--resume', type=str, default=None,
                        help='Path to checkpoint to resume from')
    parser.add_argument('--skip-phase1', action='store_true',
                        help='Skip Phase 1 (resume directly to self-play)')

    args = parser.parse_args()

    trainer = AlphaZeroTrainer(
        phase1_iterations=args.phase1_iterations,
        phase1_games=args.phase1_games,
        phase1_simulations=args.phase1_simulations,
        phase2_iterations=args.phase2_iterations,
        phase2_games=args.phase2_games,
        phase2_simulations=args.phase2_simulations,
        batch_size=args.batch_size,
        lr=args.lr,
        promotion_win_rate=args.promotion_win_rate,
        checkpoint_dir=args.checkpoint_dir,
    )

    if args.resume and os.path.exists(args.resume):
        print(f"Resuming from checkpoint: {args.resume}")
        trainer.net.load_checkpoint(args.resume, device=trainer.device)

    if args.skip_phase1:
        print("Skipping Phase 1 (vs MiniMax), starting Phase 2 (self-play)")
        trainer.phase1_iterations = 0

    trainer.train()
