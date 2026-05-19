

class Board(object):
    """ Board for the game Caro """

    def __init__(self, rows: int = 15, cols: int = 15, winning_condition: int = 5, XO: int = 1):

        """ 
        Parameters
        ----------
        rows: int
            Number of rows of the board (default is 15)
        cols: int
            Number of columns of the board (default is 15)
        winning_condition: int
            Number of pieces in a row needed to win the game (default is 5)
        XO: int
            The player who will start the game, 1 for X and -1 for O (default is 1/X)
        """

        self.rows = rows
        self.cols = cols
        self.grid = [[0 for _ in range(cols)] for _ in range(rows)]

        self.winning_condition = winning_condition

        self.originXO = XO
        self.turn = XO
        self.your_turn = XO
        self.AI_turn = -XO
        """ default: the human player starts first """

        self.hardness = 0
        self.is_use_AI = False
        """ default: the game is played between two human players """

        self.move_history = []  # List to store the history of move

    def reset(self):
        """ Reset the board to the initial state """
        self.grid = [[0 for _ in range(self.cols)] for _ in range(self.rows)]
        self.turn = self.originXO

        self.your_turn = self.originXO
        self.AI_turn = -self.originXO
        
        self.move_history = []  # Clear the move history

    def get_possible_moves(self):
        """ Get a list of all possible moves (empty cells) on the board """
        possible_move = []
        for i in range(self.rows):
            for j in range(self.cols):
                if self.grid[i][j] == 0:
                    possible_move.append((i, j))
    
        return possible_move
    
    def is_draw(self):

        """ Check if the game is a draw (no more possible moves) """

        for i in range(self.rows):
            for j in range(self.cols):
                if self.grid[i][j] == 0:
                    return False
                
        return True
    
    def make_move(self, x : int, y : int):
        """ Make a move on the board at the specified coordinates (x, y) for the current player """
        
        if self.grid[x][y] != 0:
            return False
        
        self.grid[x][y] = self.turn
        self.move_history.append((x, y, self.turn))  # Add the move to the history
        self.turn = -self.turn  # Switch turns  

        return True
    
    def undo_move(self):
        """ Undo the last move made on the board """
        if not self.move_history:
            return False  # No moves to undo
        
        last_move = self.move_history.pop()  # Get the last move
        x, y, player = last_move
        self.grid[x][y] = 0  # Clear the cell
        self.turn = player  # Switch back to the player who made the move

        return True
    
    def getRow(self, x: int):
        """ Get entire row at index x """
        return self.grid[x]
    
    def getCol(self, y: int):
        """ Get entire column at index y """
        return [self.grid[i][y] for i in range(self.rows)]
    
    def getMainDiagonal(self, x: int, y: int):
        diag = []
        for i in range(-self.winning_condition + 1, self.winning_condition):
            new_x = x + i
            new_y = y + i
            if 0 <= new_x < self.rows and 0 <= new_y < self.cols:
                diag.append(self.grid[new_x][new_y])
        
        return diag
    
    def getAntiDiagonal(self, x: int, y: int):
        anti_diag = []
        for i in range(-self.winning_condition + 1, self.winning_condition):
            new_x = x + i
            new_y = y - i
            if 0 <= new_x < self.rows and 0 <= new_y < self.cols:
                anti_diag.append(self.grid[new_x][new_y])
        
        return anti_diag
    
    def count_consecutive(self, line: list, player: int):
        max_count = 0
        current_count = 0

        for cell in line:
            if cell == player:
                current_count += 1
                max_count = max(max_count, current_count)
            else:
                current_count = 0

        return max_count

    def check_winning(self, x: int, y: int, player: int) -> bool:
        """
        Check if placing a piece at (x, y) for the given player results in a win.
        Only checks 4 directions around (x, y)
        """
        directions = [(1, 0), (0, 1), (1, 1), (1, -1)]
        for dx, dy in directions:
            count = 1
            # Forward
            i = 1
            while (0 <= x + i * dx < self.rows and
                   0 <= y + i * dy < self.cols and
                   self.grid[x + i * dx][y + i * dy] == player):
                count += 1
                i += 1
            # Backward
            i = 1
            while (0 <= x - i * dx < self.rows and
                   0 <= y - i * dy < self.cols and
                   self.grid[x - i * dx][y - i * dy] == player):
                count += 1
                i += 1
            if count >= self.winning_condition:
                return True
        return False

    def get_winner(self):
        """
        Return the winner of the current board state
            1 if the winner is X
            -1 if the winner is O
            0 if there is no winner yet
            2 if the game is a draw
        """

        if not self.move_history:
            return 0  # No moves made yet, so no winner
        
        last_move = self.move_history[-1]  # Get the last move
        x, y, player = last_move

        if self.check_winning(x, y, player):
            return player
        
        if self.is_draw():
            return 2  # Game is a draw
        
        return 0  # No winner yet
    
    def set_AI_move_first(self):
        """ Set the AI to move first in the game """
        self.your_turn = -self.originXO
        self.AI_turn = self.originXO

    def setHardAI(self, hardness: int):
        """ Set the hardness level of the AI (0 for easy, 1 for medium, 2 for hard) """
        self.hardness = hardness
        self.is_use_AI = True

    def set_use_AI(self, use_AI: bool):
        """ Set whether to use AI in the game or not """
        self.is_use_AI = use_AI

    def set_Human_vs_Human(self):
        """ Set the game mode to human vs human """
        self.is_use_AI = False

    def get_current_XO_for_AI(self):
        return self.AI_turn
    
    # ==================== Các hàm hỗ trợ cho RL/MCTS ====================
    
    def copy(self):
        """Tạo một bản copy của board hiện tại (cho phép test các nước đi mà không ảnh hưởng bản gốc)"""
        import copy as copy_module
        new_board = Board(self.rows, self.cols, self.winning_condition, self.originXO)
        new_board.grid = copy_module.deepcopy(self.grid)
        new_board.turn = self.turn
        new_board.move_history = copy_module.deepcopy(self.move_history)
        return new_board
    
    def get_valid_moves(self):
        """Tương tự get_possible_moves nhưng tối ưu hơn cho MCTS - trả về list[(x, y)]"""
        valid_moves = []
        for i in range(self.rows):
            for j in range(self.cols):
                if self.grid[i][j] == 0:
                    valid_moves.append((i, j))
        return valid_moves
    
    def get_valid_moves_optimized(self):
        """
        Tối ưu cho MCTS: Trả về các nước đi gần TẤT CẢ quân cờ đã có.
        Nếu bàn cờ trống, trả về vài nước đi quanh tâm.
        """
        if not self.move_history:
            center = self.rows // 2
            moves = []
            for i in range(max(0, center-2), min(self.rows, center+3)):
                for j in range(max(0, center-2), min(self.cols, center+3)):
                    if self.grid[i][j] == 0:
                        moves.append((i, j))
            return moves

        moves = set()
        search_range = 2

        for i in range(self.rows):
            for j in range(self.cols):
                if self.grid[i][j] != 0:
                    for di in range(-search_range, search_range + 1):
                        for dj in range(-search_range, search_range + 1):
                            ni, nj = i + di, j + dj
                            if 0 <= ni < self.rows and 0 <= nj < self.cols \
                               and self.grid[ni][nj] == 0:
                                moves.add((ni, nj))

        if len(moves) < 5:
            for i in range(self.rows):
                for j in range(self.cols):
                    if self.grid[i][j] == 0:
                        moves.add((i, j))

        return list(moves)

    def find_winning_move(self, player):
        """
        Tìm nước đi thắng ngay cho player.
        Trả về (row, col) nếu có, None nếu không.
        """
        candidates = self.get_valid_moves_optimized()
        for i, j in candidates:
            self.grid[i][j] = player
            if self.check_winning(i, j, player):
                self.grid[i][j] = 0
                return (i, j)
            self.grid[i][j] = 0
        return None

    def find_open_three_moves(self, player):
        """
        Tìm nước đi tạo thành open-3 (3 quân liên tiếp với 2 đầu trống).
        Bao gồm cả gapped patterns (2 quân + 1 gap trong 3 ô, 2 đầu mở).
        Trả về list các (row, col) threat moves.
        """
        directions = [(0, 1), (1, 0), (1, 1), (1, -1)]
        threat_moves = set()

        for i in range(self.rows):
            for j in range(self.cols):
                if self.grid[i][j] not in (player, 0):
                    continue
                for dr, dc in directions:
                    if self.grid[i][j] == player:
                        self._check_open_three_at(
                            i, j, dr, dc, player, threat_moves
                        )
                    self._check_gapped_open_three_at(
                        i, j, dr, dc, player, threat_moves
                    )

        return list(threat_moves)

    def _check_open_three_at(self, r, c, dr, dc, player, threat_moves):
        """
        Kiểm tra mẫu open-3 bắt đầu từ (r, c) theo hướng (dr, dc).
        """
        pieces = []
        for k in range(3):
            nr = r + k * dr
            nc = c + k * dc
            if not (0 <= nr < self.rows and 0 <= nc < self.cols):
                return
            if self.grid[nr][nc] != player:
                return
            pieces.append((nr, nc))

        # Cần cả 3 ô phải là quân của player, và 2 đầu phải trống để tạo open-3
        # End before the first piece
        before_r = r - dr
        before_c = c - dc
        # End after the third piece
        after_r = r + 3 * dr
        after_c = c + 3 * dc

        before_open = (0 <= before_r < self.rows
                       and 0 <= before_c < self.cols
                       and self.grid[before_r][before_c] == 0)
        after_open = (0 <= after_r < self.rows
                      and 0 <= after_c < self.cols
                      and self.grid[after_r][after_c] == 0)

        if before_open and after_open:
            threat_moves.add((before_r, before_c))
            threat_moves.add((after_r, after_c))

    def _check_gapped_open_three_at(self, r, c, dr, dc, player, threat_moves):
        """Check gapped open-3: 2 player pieces + 1 gap in 3-cell span,
        both outer ends open. Filling gap creates open-3 (_XXX_).
        Patterns: _X_X_, _XX__, __XX_
        """
        cells = []
        for k in range(3):
            nr = r + k * dr
            nc = c + k * dc
            if not (0 <= nr < self.rows and 0 <= nc < self.cols):
                return
            cells.append((nr, nc, self.grid[nr][nc]))

        player_count = 0
        gap_pos = None
        for nr, nc, val in cells:
            if val == player:
                player_count += 1
            elif val == 0:
                if gap_pos is not None:
                    return
                gap_pos = (nr, nc)
            else:
                return
        if player_count != 2 or gap_pos is None:
            return

        before_r = r - dr
        before_c = c - dc
        after_r = r + 3 * dr
        after_c = c + 3 * dc

        before_open = (0 <= before_r < self.rows
                       and 0 <= before_c < self.cols
                       and self.grid[before_r][before_c] == 0)
        after_open = (0 <= after_r < self.rows
                      and 0 <= after_c < self.cols
                      and self.grid[after_r][after_c] == 0)

        if before_open and after_open:
            threat_moves.add(gap_pos)

    def find_open_four_moves(self, player):
        """
        Tìm nước đi tạo thành open-4 (nguy hiểm không thể chặn).
        Quét 4 ô liên tiếp để tìm 3 quân của player + 1 ô trống,
        với cả 2 đầu đều trống. Đánh vào ô trống tạo thành open-4
        (4 quân liên tiếp, cả 2 đầu trống) sẽ thắng lượt sau.

        Patterns detected (. = empty, X = player):
          ..XXX.  .X.XX.  .XX.X.  .XXX..

        Returns list of (row, col) gap positions to fill.
        """
        directions = [(0, 1), (1, 0), (1, 1), (1, -1)]
        threat_moves = set()

        for i in range(self.rows):
            for j in range(self.cols):
                if self.grid[i][j] not in (player, 0):
                    continue  # skip opponent cells
                for dr, dc in directions:
                    self._check_open_four_at(
                        i, j, dr, dc, player, threat_moves
                    )

        return list(threat_moves)

    def _check_open_four_at(self, r, c, dr, dc, player, threat_moves):
        """
        Kiểm tra mẫu open-4 bắt đầu từ (r, c) theo hướng (dr, dc).
         """
        
        # Look at 4 consecutive cells: positions 0..3
        # Need exactly 3 player pieces and 1 empty gap
        cells = []
        for k in range(4):
            nr = r + k * dr
            nc = c + k * dc
            if not (0 <= nr < self.rows and 0 <= nc < self.cols):
                return
            cells.append((nr, nc, self.grid[nr][nc]))

        player_count = 0
        gap_pos = None
        for nr, nc, val in cells:
            if val == player:
                player_count += 1
            elif val == 0:
                if gap_pos is not None:
                    return  # more than 1 gap
                gap_pos = (nr, nc)
            else:
                return  # opponent piece blocks

        if player_count != 3 or gap_pos is None:
            return

        # Both ends outside the 4-cell span must be open
        before_r = r - dr
        before_c = c - dc
        after_r = r + 4 * dr
        after_c = c + 4 * dc

        before_open = (0 <= before_r < self.rows
                       and 0 <= before_c < self.cols
                       and self.grid[before_r][before_c] == 0)
        after_open = (0 <= after_r < self.rows
                      and 0 <= after_c < self.cols
                      and self.grid[after_r][after_c] == 0)

        if before_open and after_open:
            threat_moves.add(gap_pos)

    def find_fork_moves(self, player):
        """
        Find moves that create 2+ simultaneous threats (fork).
        A fork is a single move that creates two or more of:
          - open-3 (3 consecutive, both ends open)
          - 4-in-a-row (with at least one open end)
        The opponent can only block one, so a fork is a forced win.

        Returns list of (row, col) fork moves.
        """
        candidates = self.get_valid_moves_optimized()
        fork_moves = []

        for r, c in candidates:
            self.grid[r][c] = player
            threat_count = self._count_threats_through(r, c, player)
            self.grid[r][c] = 0

            if threat_count >= 2:
                fork_moves.append((r, c))

        return fork_moves

    def _count_threats_through(self, r, c, player):
        """Count threat lines through (r,c) for player.
        A threat is:
          - open-3: 3 consecutive, both ends open
          - 4+ consecutive with at least one open end
          - gapped open-4: 3 pieces + 1 gap in 4-cell span, both ends open
        """
        directions = [(0, 1), (1, 0), (1, 1), (1, -1)]
        threats = 0

        for dx, dy in directions:
            count = 1

            # Forward consecutive
            i = 1
            while (0 <= r + i * dx < self.rows and
                   0 <= c + i * dy < self.cols and
                   self.grid[r + i * dx][c + i * dy] == player):
                count += 1
                i += 1
            open_fwd = (0 <= r + i * dx < self.rows and
                        0 <= c + i * dy < self.cols and
                        self.grid[r + i * dx][c + i * dy] == 0)

            # Backward consecutive
            i = 1
            while (0 <= r - i * dx < self.rows and
                   0 <= c - i * dy < self.cols and
                   self.grid[r - i * dx][c - i * dy] == player):
                count += 1
                i += 1
            open_bwd = (0 <= r - i * dx < self.rows and
                        0 <= c - i * dy < self.cols and
                        self.grid[r - i * dx][c - i * dy] == 0)

            if count >= 4 and (open_fwd or open_bwd):
                threats += 1
                continue
            if count == 3 and open_fwd and open_bwd:
                threats += 1
                continue

            # Check gapped open-4: 4-cell window with 3 player + 1 gap,
            # both outer ends open. (r,c) must be one of the player pieces.
            for start in range(-3, 1):
                cells_ok = True
                p_count = 0
                g_count = 0
                for k in range(4):
                    nr = r + (start + k) * dx
                    nc = c + (start + k) * dy
                    if not (0 <= nr < self.rows and 0 <= nc < self.cols):
                        cells_ok = False
                        break
                    val = self.grid[nr][nc]
                    if val == player:
                        p_count += 1
                    elif val == 0:
                        g_count += 1
                    else:
                        cells_ok = False
                        break
                if not cells_ok or p_count != 3 or g_count != 1:
                    continue
                br = r + (start - 1) * dx
                bc = c + (start - 1) * dy
                ar = r + (start + 4) * dx
                ac = c + (start + 4) * dy
                b_open = (0 <= br < self.rows and 0 <= bc < self.cols
                          and self.grid[br][bc] == 0)
                a_open = (0 <= ar < self.rows and 0 <= ac < self.cols
                          and self.grid[ar][ac] == 0)
                if b_open and a_open:
                    threats += 1
                    break

        return threats

    def get_state_for_nn(self):
        """
        Chuyển đổi board thành định dạng đầu vào cho Neural Network
        Trả về: numpy array shape [4, rows, cols]
        - Layer 0: Quân của player hiện tại
        - Layer 1: Quân của đối thủ
        - Layer 2: Vị trí của nước đi cuối cùng (one-hot)
        - Layer 3: Chỉ số lượt đi (normalized)
        """
        import numpy as np
        
        state = np.zeros((4, self.rows, self.cols), dtype=np.float32)
        
        current_player = self.turn
        opponent_player = -self.turn
        
        # Layer 0: Quân của player hiện tại
        for i in range(self.rows):
            for j in range(self.cols):
                if self.grid[i][j] == current_player:
                    state[0, i, j] = 1
        
        # Layer 1: Quân của đối thủ
        for i in range(self.rows):
            for j in range(self.cols):
                if self.grid[i][j] == opponent_player:
                    state[1, i, j] = 1
        
        # Layer 2: Vị trí nước đi cuối cùng
        if self.move_history:
            last_x, last_y, _ = self.move_history[-1]
            state[2, last_x, last_y] = 1
        
        # Layer 3: Chỉ số lượt đi (normalized)
        move_count = len(self.move_history)
        state[3, :, :] = (move_count % 16) / 15.0  # Sử dụng modulo để normalize
        
        return state
    
    def get_board_dict(self):
        """
        Trả về state của board dưới dạng dict (để lưu vào replay buffer)
        """
        return {
            'grid': [row[:] for row in self.grid],
            'move_history': self.move_history[:],
            'turn': self.turn,
            'move_count': len(self.move_history)
        }
    
    def get_game_ended(self):
        """
        Kiểm tra trò chơi đã kết thúc chưa
        Trả về: 
            - 0: Trò chơi tiếp tục
            - 1: Quân thứ nhất thắng
            - -1: Quân thứ hai thắng
            - 0.5: Hòa (bàn cờ đầy)
        """
        if not self.move_history:
            return 0
        
        last_move = self.move_history[-1]
        x, y, player = last_move
        
        if self.check_winning(x, y, player):
            return 1 if player == self.originXO else -1
        
        if self.is_draw():
            return 0.5  # Draw
        
        return 0  # Game continues
    
    def get_symmetries(self, state):
        """
        Data augmentation: Sinh ra 8 version của board (4 rotations × 2 flips)
        Trả về list gồm (state, policy_probs) cặp đối xứng
        """
        import numpy as np
        
        # Rotation 90, 180, 270
        rotations = [state]
        for _ in range(3):
            rotations.append(np.rot90(rotations[-1], axes=(1, 2)))
        
        # Mỗi rotation, cộng thêm flip horizontal
        symmetries = []
        for rot in rotations:
            symmetries.append(rot)
            symmetries.append(np.fliplr(rot))
        
        return symmetries