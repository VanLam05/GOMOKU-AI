from packages.game.board import Board
import math
import random

""" Agent that uses the Minimax algorithm with alpha-beta pruning to select the best move based on the current board state """

class AgentMiniMax:
    def __init__(self, board: Board, max_depth: int = 3):
        self.board = board
        self.max_depth = max_depth
        self.killer_moves = [set() for _ in range(max_depth + 2)]  # Killer move heuristic
        self.transposition_table = {}  # Transposition table for memoization
        self.evaluation_count = 0  # Statistics

    def get_candidate_moves(self):
        """Get a list of candidate moves with larger radius for better play"""
        candidate_move = set()
        
        if not self.board.move_history:
            # First move - play in center
            center = self.board.rows // 2
            return [(center, center)]
        
        # Look at last 20 moves with larger radius for more strategic options
        for move in self.board.move_history[-20:]:
            if isinstance(move, (tuple, list)):
                x, y = move[0], move[1]
            else:
                continue
                
            for dx in range(-3, 4):  # Expanded from -2:3 to -3:4
                for dy in range(-3, 4):
                    new_x, new_y = x + dx, y + dy
                    if 0 <= new_x < self.board.rows and 0 <= new_y < self.board.cols and self.board.grid[new_x][new_y] == 0:
                        candidate_move.add((new_x, new_y))

        return list(candidate_move)
    
    def score_move(self, x: int, y: int, player: int):
        """Score a move based on minimax evaluation"""
        # Clear killer moves for fresh search
        self.killer_moves = [set() for _ in range(self.max_depth + 2)]
        self.evaluation_count = 0
        
        # Temporarily place the piece on the board
        self.board.grid[x][y] = player
        self.board.move_history.append((x, y, player))
        prev_turn = self.board.turn
        self.board.turn = -player

        score = self.minimax(self.max_depth - 1, False, -math.inf, math.inf, player)

        # Undo the move
        self.board.move_history.pop()
        self.board.grid[x][y] = 0
        self.board.turn = prev_turn

        return score

    def minimax(self, depth: int, is_maximizing: bool, alpha: int, beta: int, player: int):
        """Minimax algorithm with alpha-beta pruning and enhancements"""
        
        # Check terminal states first
        winner = self.board.get_winner()
        if winner == player:  # Current player wins
            return 1000000 + (self.max_depth - depth) * 100000  # Bonus for quick wins
        elif winner == -player:  # Opponent wins
            return -1000000 - (self.max_depth - depth) * 100000  # Penalty for quick losses
        elif winner == 2:  # Draw
            return 0
        
        if depth == 0:
            self.evaluation_count += 1
            return self.get_heuristic(player)
        
        valid_moves = self.get_candidate_moves()
        if not valid_moves:
            return 0
        
        # Aggressive move ordering: killer moves + heuristic
        sorted_moves = self._order_moves(valid_moves, depth, is_maximizing)
        # Limit branching factor based on depth
        branch_limit = 12 if depth > 2 else 15
        sorted_moves = sorted_moves[:branch_limit]
        
        if is_maximizing:
            max_eval = -math.inf
            best_move = None
            for move in sorted_moves:
                x, y = move
                self.board.grid[x][y] = player
                self.board.move_history.append((x, y, player))
                prev_turn = self.board.turn
                self.board.turn = -player

                eval_score = self.minimax(depth - 1, False, alpha, beta, player)

                self.board.move_history.pop()
                self.board.grid[x][y] = 0
                self.board.turn = prev_turn

                if eval_score > max_eval:
                    max_eval = eval_score
                    best_move = move
                    # Update killer moves for good move
                    if depth <= len(self.killer_moves) - 1:
                        self.killer_moves[depth].add(move)
                
                alpha = max(alpha, eval_score)
                if beta <= alpha:
                    break  # Beta cut-off

            return max_eval
        else:
            min_eval = math.inf
            best_move = None
            for move in sorted_moves:
                x, y = move
                self.board.grid[x][y] = -player
                self.board.move_history.append((x, y, -player))
                prev_turn = self.board.turn
                self.board.turn = player

                eval_score = self.minimax(depth - 1, True, alpha, beta, player)

                self.board.move_history.pop()
                self.board.grid[x][y] = 0
                self.board.turn = prev_turn

                if eval_score < min_eval:
                    min_eval = eval_score
                    best_move = move
                    # Update killer moves for good move
                    if depth <= len(self.killer_moves) - 1:
                        self.killer_moves[depth].add(move)
                
                beta = min(beta, eval_score)
                if beta <= alpha:
                    break  # Alpha cut-off

            return min_eval
        
    def get_heuristic(self, player: int):
        """ Get a heuristic score for the current board state """
        return self._heuristic()
    
    def _heuristic(self):
        """Calculate comprehensive heuristic score for board state"""
        score = 0
        score += self._evaluate_lines(True)   # Horizontal
        score += self._evaluate_lines(False)  # Vertical
        score += self._evaluate_diagonals()   # Diagonals
        return score
    
    def _evaluate_lines(self, is_horizontal):
        """Evaluate horizontal or vertical lines"""
        score = 0
        for i in range(self.board.rows):
            for j in range(self.board.cols - 4):
                if is_horizontal:
                    window = self.board.grid[i][j:j + 5]
                else:
                    window = [self.board.grid[j + k][i] for k in range(5)]
                score += self._evaluate_window(window)
        return score
    
    def _evaluate_diagonals(self):
        """Evaluate diagonal lines"""
        score = 0
        
        # Top-left to bottom-right diagonals
        for i in range(self.board.rows - 4):
            for j in range(self.board.cols - 4):
                diagonal = [self.board.grid[i + k][j + k] for k in range(5)]
                score += self._evaluate_window(diagonal)
        
        # Top-right to bottom-left diagonals
        for i in range(self.board.rows - 4):
            for j in range(4, self.board.cols):
                diagonal = [self.board.grid[i + k][j - k] for k in range(5)]
                score += self._evaluate_window(diagonal)
        
        return score
    
    def _evaluate_window(self, window):
        """Enhanced window evaluation with open-ends awareness.
        Key principle: blocked-both-ends patterns score very low.
        4-blocked-both < 3-open-one.
        """
        ai_pattern = self._get_line_pattern(window, -1)  # -1 for AI
        player_pattern = self._get_line_pattern(window, 1)  # 1 for Player

        ai_count, ai_open = ai_pattern
        player_count, player_open = player_pattern

        # AI patterns (maximize)
        if ai_count == 5:
            return 100000
        if ai_count == 4:
            if ai_open == 2:
                return 80000   # Open 4: guaranteed win
            elif ai_open == 1:
                return 50000   # Semi-open 4: can still win
            else:
                return 8000    # Gap pattern (X_XXX): fill = win
        if ai_count == 3:
            if ai_open == 2:
                return 5000    # Open 3: very dangerous
            elif ai_open == 1:
                return 800     # Semi-open 3
            else:
                return 40      # Dead 3: very low
        if ai_count == 2:
            if ai_open == 2:
                return 200
            elif ai_open == 1:
                return 30
            else:
                return 2       # Dead 2
        if ai_count == 1:
            if ai_open == 2:
                return 5

        # Player patterns (minimize) - defense priority
        if player_count == 5:
            return -100000
        if player_count == 4:
            if player_open == 2:
                return -90000  # Open 4: must block NOW
            elif player_open == 1:
                return -50000  # Semi-open 4: urgent
            else:
                return -8000   # Gap pattern: opponent fill = loss
        if player_count == 3:
            if player_open == 2:
                return -6000   # Open 3: very dangerous
            elif player_open == 1:
                return -1500   # Semi-open 3
            else:
                return -60     # Dead 3: low threat
        if player_count == 2:
            if player_open == 2:
                return -400
            elif player_open == 1:
                return -60
            else:
                return -3      # Dead 2
        if player_count == 1:
            if player_open == 2:
                return -8

        return 0
    
    def _get_line_pattern(self, window, player):
        """Analyze pattern in 5-cell window"""
        count = 0
        open_ends = 0
        
        for cell in window:
            if cell == player:
                count += 1
            elif cell != 0:
                return (0, 0)  # Blocked
        
        if count == 0:
            return (0, 0)
        
        # Count open ends
        if window[0] == 0:
            open_ends += 1
        if window[4] == 0:
            open_ends += 1
        
        return (count, open_ends)
    
    def _evaluate_move(self, row, col):
        """Quick move evaluation with open-ends awareness.
        Blocked-both-ends patterns score very low.
        """
        score_ai = 0
        score_player = 0

        directions = [(0, 1), (1, 0), (1, 1), (1, -1)]

        for dx, dy in directions:
            # --- AI pieces (-1) ---
            count_ai = 1
            open_fwd_ai = False
            for i in range(1, 5):
                nx, ny = row + i * dx, col + i * dy
                if 0 <= nx < self.board.rows and 0 <= ny < self.board.cols:
                    if self.board.grid[nx][ny] == -1:
                        count_ai += 1
                    elif self.board.grid[nx][ny] == 0:
                        open_fwd_ai = True
                        break
                    else:
                        break
                else:
                    break
            open_bwd_ai = False
            for i in range(1, 5):
                nx, ny = row - i * dx, col - i * dy
                if 0 <= nx < self.board.rows and 0 <= ny < self.board.cols:
                    if self.board.grid[nx][ny] == -1:
                        count_ai += 1
                    elif self.board.grid[nx][ny] == 0:
                        open_bwd_ai = True
                        break
                    else:
                        break
                else:
                    break
            open_ai = (1 if open_fwd_ai else 0) + (1 if open_bwd_ai else 0)

            if count_ai >= 5:
                score_ai += 100000
            elif count_ai == 4:
                if open_ai >= 2:
                    score_ai += 100000
                elif open_ai == 1:
                    score_ai += 50000
                else:
                    score_ai += 50      # Dead 4: nearly worthless
            elif count_ai == 3:
                if open_ai == 2:
                    score_ai += 5000
                elif open_ai == 1:
                    score_ai += 800
                else:
                    score_ai += 10      # Dead 3
            elif count_ai == 2:
                if open_ai == 2:
                    score_ai += 300
                elif open_ai == 1:
                    score_ai += 30
                else:
                    score_ai += 2       # Dead 2

            # --- Player pieces (1) ---
            count_pl = 1
            open_fwd_pl = False
            for i in range(1, 5):
                nx, ny = row + i * dx, col + i * dy
                if 0 <= nx < self.board.rows and 0 <= ny < self.board.cols:
                    if self.board.grid[nx][ny] == 1:
                        count_pl += 1
                    elif self.board.grid[nx][ny] == 0:
                        open_fwd_pl = True
                        break
                    else:
                        break
                else:
                    break
            open_bwd_pl = False
            for i in range(1, 5):
                nx, ny = row - i * dx, col - i * dy
                if 0 <= nx < self.board.rows and 0 <= ny < self.board.cols:
                    if self.board.grid[nx][ny] == 1:
                        count_pl += 1
                    elif self.board.grid[nx][ny] == 0:
                        open_bwd_pl = True
                        break
                    else:
                        break
                else:
                    break
            open_pl = (1 if open_fwd_pl else 0) + (1 if open_bwd_pl else 0)

            if count_pl >= 5:
                score_player += 100000
            elif count_pl == 4:
                if open_pl >= 2:
                    score_player += 100000
                elif open_pl == 1:
                    score_player += 50000
                else:
                    score_player += 50  # Dead 4
            elif count_pl == 3:
                if open_pl == 2:
                    score_player += 5000
                elif open_pl == 1:
                    score_player += 800
                else:
                    score_player += 10  # Dead 3
            elif count_pl == 2:
                if open_pl == 2:
                    score_player += 300
                elif open_pl == 1:
                    score_player += 30
                else:
                    score_player += 2   # Dead 2

        center = self.board.rows // 2
        distance_from_center = abs(row - center) + abs(col - center)
        center_bonus = max(0, 50 - distance_from_center)

        return score_ai + score_player * 1.5 + center_bonus
    
    def _sort_moves_by_heuristic(self, moves):
        """Sort moves by heuristic evaluation (best first)"""
        move_scores = []
        for x, y in moves:
            score = self._evaluate_move(x, y)
            move_scores.append((score, x, y))
        
        move_scores.sort(reverse=True)
        return [(x, y) for score, x, y in move_scores]
    
    def _order_moves(self, moves, depth, is_maximizing):
        """Order moves using heuristics: killer moves + evaluation"""
        # Start with killer moves if available
        ordered = []
        killer_set = self.killer_moves[depth] if depth < len(self.killer_moves) else set()
        
        # Add killer moves first
        killer_list = [(m[0] * 1000000 + m[1], m) for m in killer_set if m in moves]
        killer_list.sort(reverse=True)
        for _, move in killer_list:
            ordered.append(move)
        
        # Add remaining moves sorted by heuristic
        remaining = [m for m in moves if m not in killer_set]
        other_scores = []
        for x, y in remaining:
            score = self._evaluate_move(x, y)
            other_scores.append((score, x, y))
        
        other_scores.sort(reverse=True)
        for _, x, y in other_scores:
            ordered.append((x, y))
        
        return ordered
    
    def get_move(self):
        """Get the best move using optimized minimax with killer moves"""
        valid_moves = self.get_candidate_moves()
        if not valid_moves:
            return None
        
        best_score = -math.inf
        best_move = []  # To handle multiple equally good moves

        # Sort moves by heuristic for better alpha-beta pruning
        sorted_moves = self._sort_moves_by_heuristic(valid_moves)
        
        # Evaluate top candidates

        num_candidates = 10 if len(sorted_moves) > 12 else 12
        for move in sorted_moves[:num_candidates]:
            x, y = move
            score = self.score_move(x, y, player=self.board.turn)
            if score > best_score:
                best_score = score
                best_move = [move]
            elif score == best_score:
                best_move.append(move)

        return random.choice(best_move) 
