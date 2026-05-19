import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Settings as SettingsIcon,
  RefreshCcw,
  History,
  BrainCircuit,
  Users,
  Wifi,
  Loader2,
  AlertTriangle,
  Handshake,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../../lib/utils';
import { useAuth } from '../../auth/AuthContext';
import { useGameSocket, type ServerMessage } from '../../lib/GameSocket';
import { api, type ProfileResponse } from '../../lib/api';
import AIConfigModal from './AIConfigModal';

export type ArenaMode = 'ai' | 'offline' | 'online';

interface ArenaProps {
  mode: ArenaMode;
  onExit: () => void;
  /** Set for online mode; matches the :roomId URL segment. */
  roomId?: string;
}

type Player = 'X' | 'O';
type Cell = Player | null;
type Outcome = Player | 'DRAW';

const BOARD_SIZE = 15;
const TOTAL_CELLS = BOARD_SIZE * BOARD_SIZE;

function emptyBoard(): Cell[] {
  return Array(TOTAL_CELLS).fill(null);
}

function idx(x: number, y: number): number {
  return y * BOARD_SIZE + x;
}

function checkWinner(
  board: Cell[],
  lastIndex: number,
): { winner: Outcome; line: number[] } | null {
  const piece = board[lastIndex];
  if (!piece) return null;
  const cx = lastIndex % BOARD_SIZE;
  const cy = Math.floor(lastIndex / BOARD_SIZE);
  const dirs: [number, number][] = [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ];
  for (const [dx, dy] of dirs) {
    const line: number[] = [lastIndex];
    for (let i = 1; i < 5; i++) {
      const nx = cx + dx * i;
      const ny = cy + dy * i;
      if (nx < 0 || nx >= BOARD_SIZE || ny < 0 || ny >= BOARD_SIZE) break;
      const ni = idx(nx, ny);
      if (board[ni] !== piece) break;
      line.push(ni);
    }
    for (let i = 1; i < 5; i++) {
      const nx = cx - dx * i;
      const ny = cy - dy * i;
      if (nx < 0 || nx >= BOARD_SIZE || ny < 0 || ny >= BOARD_SIZE) break;
      const ni = idx(nx, ny);
      if (board[ni] !== piece) break;
      line.unshift(ni);
    }
    if (line.length >= 5) return { winner: piece, line };
  }
  if (!board.includes(null)) return { winner: 'DRAW', line: [] };
  return null;
}

interface AIGameState {
  difficulty: string;
  humanFirst: boolean;
  mySide: Player;
  aiSide: Player;
}

interface OnlineGameState {
  roomId: string;
  side: Player;
  playerX: string;
  playerO: string;
  ranked: boolean;
}

interface OfflineSnapshot {
  board: Cell[];
  turn: Player;
  lastMove: number | null;
}

function initials(name: string | null | undefined): string {
  if (!name) return '??';
  return name.slice(0, 2).toUpperCase();
}

function PlayerAvatar({
  src,
  name,
  className,
}: {
  src?: string | null;
  name: string;
  className: string;
}) {
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={cn('object-cover', className)}
        referrerPolicy="no-referrer"
      />
    );
  }
  return (
    <div
      className={cn(
        'flex items-center justify-center bg-surface-container/70 font-display font-bold text-primary-container',
        className,
      )}
    >
      {initials(name)}
    </div>
  );
}

export default function Arena({ mode, onExit, roomId }: ArenaProps) {
  const { user, refresh } = useAuth();
  const {
    ready: wsReady,
    send,
    subscribe,
    currentMatch,
    setCurrentMatch,
  } = useGameSocket();

  // ── Shared game state ────────────────────────────────────────────────
  const [board, setBoard] = useState<Cell[]>(emptyBoard());
  const [turn, setTurn] = useState<Player>('X');
  const [lastMove, setLastMove] = useState<number | null>(null);
  const [pendingMove, setPendingMove] = useState<number | null>(null);
  const [winner, setWinner] = useState<Outcome | null>(null);
  const [winningLine, setWinningLine] = useState<number[]>([]);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [eloDelta, setEloDelta] = useState<number | null>(null);

  // ── AI mode ──────────────────────────────────────────────────────────
  const [aiGame, setAiGame] = useState<AIGameState | null>(null);
  const [showAIModal, setShowAIModal] = useState(mode === 'ai');
  const [aiThinking, setAiThinking] = useState(false);
  const aiGameRef = useRef<AIGameState | null>(null);
  aiGameRef.current = aiGame;
  const queuedPlayAI = useRef<{ difficulty: string; humanFirst: boolean } | null>(
    null,
  );

  // ── Offline mode ─────────────────────────────────────────────────────
  const [offlineHistory, setOfflineHistory] = useState<OfflineSnapshot[]>([]);

  // ── Online mode ──────────────────────────────────────────────────────
  const [onlineGame, setOnlineGame] = useState<OnlineGameState | null>(() => {
    if (mode === 'online' && currentMatch && currentMatch.roomId === roomId) {
      return {
        roomId: currentMatch.roomId,
        side: currentMatch.side,
        playerX: currentMatch.playerX,
        playerO: currentMatch.playerO,
        ranked: currentMatch.ranked,
      };
    }
    return null;
  });
  const onlineGameRef = useRef<OnlineGameState | null>(null);
  onlineGameRef.current = onlineGame;

  const [opponentLeft, setOpponentLeft] = useState(false);
  const [drawOfferIncoming, setDrawOfferIncoming] = useState<string | null>(null);
  const [drawOfferOutgoing, setDrawOfferOutgoing] = useState(false);
  const [rematchOfferIncoming, setRematchOfferIncoming] = useState<string | null>(
    null,
  );
  const [rematchOfferOutgoing, setRematchOfferOutgoing] = useState(false);
  const autoExitTimerRef = useRef<number | null>(null);
  const [onlineAvatars, setOnlineAvatars] = useState<{
    playerX: string | null;
    playerO: string | null;
  }>({ playerX: null, playerO: null });

  const flashToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2200);
  }, []);

  const clearAutoExit = useCallback(() => {
    if (autoExitTimerRef.current !== null) {
      window.clearTimeout(autoExitTimerRef.current);
      autoExitTimerRef.current = null;
    }
  }, []);

  const scheduleAutoExit = useCallback(
    (message: string) => {
      if (mode !== 'online') return;
      if (autoExitTimerRef.current !== null) return;
      flashToast(message);
      autoExitTimerRef.current = window.setTimeout(() => {
        autoExitTimerRef.current = null;
        send({ action: 'leave_room' });
        setCurrentMatch(null);
        onExit();
      }, 30_000);
    },
    [flashToast, mode, onExit, send, setCurrentMatch],
  );

  // ── Subscribe to the shared socket for AI + online game messages ─────
  useEffect(() => {
    if (mode === 'offline') return;
    const unsubscribe = subscribe((msg: ServerMessage) => {
      const action = msg.action;
      switch (action) {
        case 'game_start': {
          clearAutoExit();
          setEloDelta(null);
          const serverMode = msg.mode;
          if (mode === 'ai' && serverMode === 'vs_ai') {
            const mySide = (msg.side as Player) || 'X';
            const humanFirst = !!msg.human_first;
            setAiGame({
              difficulty: (msg.difficulty as string) || 'medium',
              humanFirst,
              mySide,
              aiSide: mySide === 'X' ? 'O' : 'X',
            });
            setBoard(emptyBoard());
            setTurn('X');
            setLastMove(null);
            setPendingMove(null);
            setWinner(null);
            setWinningLine([]);
            setAiThinking(!humanFirst);
          } else if (mode === 'online' && serverMode !== 'vs_ai') {
            const side = (msg.side as Player) || 'X';
            setOnlineGame({
              roomId: String(msg.room_id ?? roomId ?? ''),
              side,
              playerX: String(msg.player_x ?? ''),
              playerO: String(msg.player_o ?? ''),
              ranked: !!msg.ranked,
            });
            setOnlineAvatars({ playerX: null, playerO: null });
            setBoard(emptyBoard());
            setTurn('X');
            setLastMove(null);
            setPendingMove(null);
            setWinner(null);
            setWinningLine([]);
            setOpponentLeft(false);
            setDrawOfferIncoming(null);
            setDrawOfferOutgoing(false);
            setRematchOfferIncoming(null);
            setRematchOfferOutgoing(false);
          }
          break;
        }
        case 'move_made': {
          const x = Number(msg.x);
          const y = Number(msg.y);
          const player = msg.player as Player;
          const nextTurn = msg.turn as Player;
          const i = idx(x, y);
          setBoard((prev) => {
            if (prev[i] === player) return prev;
            const next = [...prev];
            next[i] = player;
            const win = checkWinner(next, i);
            if (win) setWinningLine(win.line);
            return next;
          });
          setLastMove(i);
          setTurn(nextTurn);
          setPendingMove(null);
          if (mode === 'ai') {
            const ai = aiGameRef.current;
            if (ai) setAiThinking(nextTurn !== ai.mySide);
          }
          break;
        }
        case 'undo_done': {
          setEloDelta(null);
          const undone =
            (msg.undone as Array<{ x: number; y: number; player: Player }>) ||
            [];
          setBoard((prev) => {
            const next = [...prev];
            for (const u of undone) next[idx(u.x, u.y)] = null;
            return next;
          });
          const nextTurn = (msg.turn as Player) || 'X';
          setTurn(nextTurn);
          setLastMove(null);
          setPendingMove(null);
          setWinner(null);
          setWinningLine([]);
          if (mode === 'ai') {
            const ai = aiGameRef.current;
            if (ai) setAiThinking(nextTurn !== ai.mySide);
          }
          break;
        }
        case 'replay_done': {
          setEloDelta(null);
          const nextTurn = (msg.turn as Player) || 'X';
          setBoard(emptyBoard());
          setTurn(nextTurn);
          setLastMove(null);
          setPendingMove(null);
          setWinner(null);
          setWinningLine([]);
          if (mode === 'ai') {
            const ai = aiGameRef.current;
            if (ai) setAiThinking(nextTurn !== ai.mySide);
          }
          break;
        }
        case 'game_over': {
          setAiThinking(false);
          if (msg.is_draw) {
            setWinner('DRAW');
          } else if (msg.winner) {
            setWinner(msg.winner as Player);
          }
          if (mode === 'online') {
            const og = onlineGameRef.current;
            if (og?.ranked) {
              const delta =
                og.side === 'X'
                  ? Number(msg.elo_change_x ?? 0)
                  : Number(msg.elo_change_o ?? 0);
              const sign = delta >= 0 ? '+' : '';
              flashToast(`ELO ${sign}${delta}`);
              setEloDelta(Number.isNaN(delta) ? 0 : delta);
              refresh();
            }
          }
          // Clear pending offers — game is over.
          setDrawOfferIncoming(null);
          setDrawOfferOutgoing(false);
          // If the opponent forfeited (closed the tab), mark them as gone so
          // we don't try to invite them to a rematch.
          if (mode === 'online' && msg.forfeit) {
            const og = onlineGameRef.current;
            const winnerSide = msg.winner as Player | null;
            if (og && winnerSide === og.side) setOpponentLeft(true);
          }
          break;
        }
        // ── Online: draw flow ─────────────────────────────────────────
        case 'draw_offered':
          setDrawOfferIncoming(String(msg.from_username ?? 'Opponent'));
          break;
        case 'draw_offer_sent':
          setDrawOfferOutgoing(true);
          break;
        case 'draw_cancelled':
          setDrawOfferIncoming(null);
          setDrawOfferOutgoing(false);
          break;
        case 'draw_declined':
          setDrawOfferOutgoing(false);
          flashToast('Opponent declined the draw offer.');
          break;
        // ── Online: rematch flow ──────────────────────────────────────
        case 'rematch_offered':
          setRematchOfferIncoming(String(msg.from_username ?? 'Opponent'));
          break;
        case 'rematch_offer_sent':
          setRematchOfferOutgoing(true);
          break;
        case 'rematch_declined':
          setRematchOfferOutgoing(false);
          flashToast('Opponent declined the rematch.');
          scheduleAutoExit('Leaving in 30s.');
          break;
        case 'rematch_cancelled':
          setRematchOfferOutgoing(false);
          setRematchOfferIncoming(null);
          setOpponentLeft(true);
          flashToast('Opponent left — rematch cancelled.');
          scheduleAutoExit('Opponent left. Leaving in 30s.');
          break;
        case 'rematch_unavailable':
          setRematchOfferOutgoing(false);
          setOpponentLeft(true);
          flashToast(
            (msg.message as string) || 'Opponent left — rematch unavailable.',
          );
          scheduleAutoExit('Opponent left. Leaving in 30s.');
          break;
        case 'opponent_disconnected':
          setOpponentLeft(true);
          scheduleAutoExit('Opponent disconnected. Leaving in 30s.');
          break;
        case 'error':
          setErrorBanner((msg.message as string) || 'Server error.');
          setAiThinking(false);
          break;
        default:
          break;
      }
    });
    return unsubscribe;
  }, [
    mode,
    roomId,
    subscribe,
    flashToast,
    scheduleAutoExit,
    clearAutoExit,
  ]);

  useEffect(() => {
    if (mode !== 'online' || !onlineGame) return;
    let cancelled = false;
    const loadAvatars = async () => {
      const usernames = [onlineGame.playerX, onlineGame.playerO].filter(Boolean);
      if (usernames.length === 0) return;
      try {
        const [xProfile, oProfile] = await Promise.all([
          onlineGame.playerX
            ? api.get<ProfileResponse>(
                `/api/profile/${encodeURIComponent(onlineGame.playerX)}`,
              )
            : Promise.resolve(null),
          onlineGame.playerO
            ? api.get<ProfileResponse>(
                `/api/profile/${encodeURIComponent(onlineGame.playerO)}`,
              )
            : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setOnlineAvatars({
          playerX: xProfile?.avatar_url ?? null,
          playerO: oProfile?.avatar_url ?? null,
        });
      } catch {
        if (!cancelled) {
          setOnlineAvatars({ playerX: null, playerO: null });
        }
      }
    };
    loadAvatars();
    return () => {
      cancelled = true;
    };
  }, [mode, onlineGame]);

  useEffect(() => () => clearAutoExit(), [clearAutoExit]);

  // ── Kick off AI match once the socket is ready & user opted in ───────
  useEffect(() => {
    if (mode !== 'ai') return;
    if (!wsReady || !queuedPlayAI.current) return;
    const { difficulty, humanFirst } = queuedPlayAI.current;
    queuedPlayAI.current = null;
    send({ action: 'play_ai', difficulty, human_first: humanFirst });
  }, [wsReady, mode, send]);

  // ── Online: if we land on the page without a match, bail out ─────────
  useEffect(() => {
    if (mode !== 'online') return;
    if (!onlineGame) {
      // Either the user hit F5 directly on /play/online/:roomId or the URL
      // doesn't match what's in context. Either way, send them back to lobby.
      const timer = window.setTimeout(() => onExit(), 50);
      return () => window.clearTimeout(timer);
    }
  }, [mode, onlineGame, onExit]);

  // ── Cell click — two-click confirm ───────────────────────────────────
  const handleCellClick = (i: number) => {
    if (winner) return;
    if (board[i] !== null) return;

    if (mode === 'ai') {
      if (!aiGame || aiThinking) return;
      if (turn !== aiGame.mySide) return;
    } else if (mode === 'online') {
      if (!onlineGame || !wsReady) return;
      if (turn !== onlineGame.side) return;
      if (opponentLeft) return;
    }

    if (pendingMove !== i) {
      setPendingMove(i);
      return;
    }

    setPendingMove(null);

    if (mode === 'offline') {
      setOfflineHistory((prev) => [...prev, { board, turn, lastMove }]);
      const next = [...board];
      next[i] = turn;
      setBoard(next);
      setLastMove(i);
      const win = checkWinner(next, i);
      if (win) {
        setWinner(win.winner);
        setWinningLine(win.line);
      } else {
        setTurn(turn === 'X' ? 'O' : 'X');
      }
      return;
    }

    if (mode === 'ai') {
      const x = i % BOARD_SIZE;
      const y = Math.floor(i / BOARD_SIZE);
      send({ action: 'move', x, y });
      setAiThinking(true);
      return;
    }

    if (mode === 'online') {
      const x = i % BOARD_SIZE;
      const y = Math.floor(i / BOARD_SIZE);
      send({ action: 'move', x, y });
    }
  };

  // ── Undo / Replay (AI + offline only) ────────────────────────────────
  const canUndo = (() => {
    if (winner) return false;
    if (mode === 'offline') return offlineHistory.length > 0;
    if (mode === 'ai') {
      if (!aiGame || aiThinking) return false;
      const placed = board.filter((c) => c !== null).length;
      if (placed === 0) return false;
      if (!aiGame.humanFirst && placed <= 1) return false;
      return true;
    }
    return false;
  })();

  const handleUndo = () => {
    if (!canUndo) return;
    if (mode === 'offline') {
      setOfflineHistory((prev) => {
        const next = [...prev];
        const last = next.pop();
        if (last) {
          setBoard(last.board);
          setTurn(last.turn);
          setLastMove(last.lastMove);
          setPendingMove(null);
        }
        return next;
      });
      return;
    }
    if (mode === 'ai') send({ action: 'undo' });
  };

  const handleReplay = () => {
    if (mode === 'offline') {
      setBoard(emptyBoard());
      setTurn('X');
      setLastMove(null);
      setPendingMove(null);
      setWinner(null);
      setWinningLine([]);
      setOfflineHistory([]);
      return;
    }
    if (mode === 'ai' && aiGame) send({ action: 'replay' });
  };

  // ── Online action handlers ───────────────────────────────────────────
  const handleOfferDraw = () => {
    if (mode !== 'online' || winner || drawOfferOutgoing) return;
    send({ action: 'offer_draw' });
  };
  const handleAcceptDraw = () => {
    send({ action: 'accept_draw' });
    setDrawOfferIncoming(null);
  };
  const handleDeclineDraw = () => {
    send({ action: 'decline_draw' });
    setDrawOfferIncoming(null);
  };
  const handleRequestRematch = () => {
    if (mode !== 'online' || !winner) return;
    if (opponentLeft) return;
    if (onlineGame?.ranked) return;
    send({ action: 'request_rematch' });
  };
  const handleAcceptRematch = () => {
    send({ action: 'accept_rematch' });
    setRematchOfferIncoming(null);
    clearAutoExit();
  };
  const handleDeclineRematch = () => {
    send({ action: 'decline_rematch' });
    setRematchOfferIncoming(null);
  };

  const handleExit = () => {
    clearAutoExit();
    if (mode === 'online') {
      send({ action: 'leave_room' });
      setCurrentMatch(null);
    }
    onExit();
  };

  // ── Settings reopen (AI mode only) ───────────────────────────────────
  const openSettings = () => {
    if (mode === 'ai') setShowAIModal(true);
  };

  const handleAIStart = (difficulty: string, firstMove: 'user' | 'ai') => {
    const humanFirst = firstMove === 'user';
    setShowAIModal(false);
    if (wsReady) {
      send({ action: 'play_ai', difficulty, human_first: humanFirst });
    } else {
      queuedPlayAI.current = { difficulty, humanFirst };
    }
  };

  // ── Pretty match meta for the matchup panel ──────────────────────────
  const playerXName = (() => {
    if (mode === 'ai' && aiGame) {
      return aiGame.mySide === 'X'
        ? user?.username || 'You'
        : `AI (${aiGame.difficulty.toUpperCase()})`;
    }
    if (mode === 'online' && onlineGame) return onlineGame.playerX;
    return 'Player 1';
  })();
  const playerOName = (() => {
    if (mode === 'ai' && aiGame) {
      return aiGame.mySide === 'O'
        ? user?.username || 'You'
        : `AI (${aiGame.difficulty.toUpperCase()})`;
    }
    if (mode === 'online' && onlineGame) return onlineGame.playerO;
    return 'Player 2';
  })();

  // ── Win modal copy ───────────────────────────────────────────────────
  const winText = (() => {
    if (!winner) return '';
    if (winner === 'DRAW') return 'Draw — well played.';
    if (mode === 'ai' && aiGame) {
      if (winner === aiGame.aiSide) return `Player ${winner} (AI) wins!`;
      return `Player ${winner} wins!`;
    }
    if (mode === 'online' && onlineGame) {
      return winner === onlineGame.side ? 'You won!' : 'You lost.';
    }
    return `Player ${winner} wins!`;
  })();

  // Whether to show the rematch / play-again button in the gameover modal.
  // AI + offline always show it; online only when it's unranked and the
  // opponent is still around to respond.
  const showRematchButton =
    mode === 'online'
      ? !!onlineGame && !onlineGame.ranked && !opponentLeft
      : true;

  return (
    <div className="min-h-screen flex flex-col items-center bg-surface-dim pt-4 pb-12 overflow-y-auto no-scrollbar">
      <AIConfigModal
        isOpen={showAIModal}
        onClose={() => {
          // Closing the modal _before_ a match has been configured leaves the
          // player stuck on an empty board. In that case, exit back to the
          // menu instead. If the modal was reopened mid-match via the
          // settings icon, just dismiss it without quitting.
          if (!aiGame) {
            onExit();
            return;
          }
          setShowAIModal(false);
        }}
        onStart={handleAIStart}
      />

      <header className="w-full max-w-6xl flex justify-between items-center gap-6 mb-4 px-6">
        <button
          onClick={handleExit}
          className="glass-panel p-3 text-on-surface-variant hover:text-white transition-all flex items-center gap-2 font-mono text-xs font-bold px-4 uppercase"
        >
          <ArrowLeft size={18} /> EXIT
        </button>

        {mode === 'ai' && (
          <button
            onClick={openSettings}
            className="glass-panel p-3 text-on-surface-variant hover:text-primary-container transition-all"
            title="Match settings"
          >
            <SettingsIcon size={18} />
          </button>
        )}

        {mode === 'online' && onlineGame && (
          <div className="glass-panel px-4 py-2 rounded-full border border-primary-container/30 flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest">
            <span className="text-on-surface-variant">Room</span>
            <span className="text-primary-container font-bold">
              {onlineGame.roomId}
            </span>
            {onlineGame.ranked && (
              <span className="ml-2 text-primary-container/80 border-l border-white/10 pl-2">
                Ranked
              </span>
            )}
          </div>
        )}
      </header>

      {errorBanner && (
        <div className="w-full max-w-6xl mb-4 px-6">
          <div className="glass-panel border border-red-500/40 bg-red-500/10 text-red-200 px-4 py-3 rounded-lg flex items-center gap-3 text-sm">
            <AlertTriangle size={18} className="shrink-0" />
            <span>{errorBanner}</span>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="ml-auto text-red-300 hover:text-white text-xs uppercase"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="w-full max-w-6xl mb-4 px-6">
          <div className="glass-panel border border-primary-container/30 bg-primary-container/10 text-white px-4 py-3 rounded-lg text-sm">
            {toast}
          </div>
        </div>
      )}

      <div className="flex flex-col lg:flex-row items-center lg:items-start justify-center gap-8 w-full max-w-7xl px-6">
        {/* Player Matchup (Left) */}
        <div className="w-full lg:w-64 space-y-6 order-2 lg:order-1">
          <div className="glass-panel p-6 rounded-xl border border-white/10 bg-surface-container-high/10 space-y-8">
            <h3 className="text-[10px] font-mono text-primary-container uppercase tracking-[0.2em] font-bold border-b border-primary-container/20 pb-2">
              Arena Matchup
            </h3>

            <div className="space-y-4">
              <div
                className={cn(
                  'flex items-center gap-4 p-4 rounded-xl border transition-all duration-300',
                  turn === 'X' && !winner
                    ? 'bg-primary-container/10 border-primary-container/50 scale-105 shadow-[0_0_20px_rgba(0,242,255,0.1)]'
                    : 'bg-transparent border-transparent opacity-40 grayscale',
                )}
              >
                <div className="w-12 h-12 rounded-lg border-2 border-primary-container overflow-hidden shrink-0 flex items-center justify-center bg-surface-variant/30">
                  {mode === 'online' && onlineGame ? (
                    <PlayerAvatar
                      src={onlineAvatars.playerX}
                      name={playerXName}
                      className="w-full h-full"
                    />
                  ) : (
                    <img
                      src="/asset/X_caro.png"
                      alt="X"
                      className="w-9 h-9 object-contain"
                    />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-display font-black text-sm text-white leading-none uppercase truncate">
                    {playerXName}
                  </p>
                  <p className="font-mono text-[9px] text-primary-container tracking-wider mt-1.5 uppercase">
                    Player X
                    {mode === 'online' && onlineGame?.side === 'X' && ' (You)'}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-center py-2">
                <div className="h-[1px] flex-1 bg-outline-variant/20" />
                <span className="px-4 font-display text-base font-black text-outline/30 italic">
                  VS
                </span>
                <div className="h-[1px] flex-1 bg-outline-variant/20" />
              </div>

              <div
                className={cn(
                  'flex items-center gap-4 p-4 rounded-xl border transition-all duration-300',
                  turn === 'O' && !winner
                    ? 'bg-secondary-container/10 border-secondary-container/50 scale-105 shadow-[0_0_20px_rgba(255,0,229,0.1)]'
                    : 'bg-transparent border-transparent opacity-40 grayscale',
                )}
              >
                <div className="w-12 h-12 rounded-lg border-2 border-secondary-container overflow-hidden shrink-0 flex items-center justify-center bg-surface-variant/30">
                  {mode === 'online' && onlineGame ? (
                    <PlayerAvatar
                      src={onlineAvatars.playerO}
                      name={playerOName}
                      className="w-full h-full"
                    />
                  ) : (
                    <img
                      src="/asset/O_caro.png"
                      alt="O"
                      className="w-9 h-9 object-contain"
                    />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-display font-black text-sm text-white leading-none uppercase truncate">
                    {playerOName}
                  </p>
                  <p className="font-mono text-[9px] text-secondary-container tracking-wider mt-1.5 uppercase">
                    Player O
                    {mode === 'online' && onlineGame?.side === 'O' && ' (You)'}
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-white/5 flex items-center gap-2 text-[10px] font-mono uppercase tracking-widest text-on-surface-variant/70">
              {mode === 'ai' && (
                <>
                  <BrainCircuit size={12} /> AI Battle
                </>
              )}
              {mode === 'offline' && (
                <>
                  <Users size={12} /> Local Duel
                </>
              )}
              {mode === 'online' && (
                <>
                  <Wifi size={12} />{' '}
                  {onlineGame?.ranked ? 'Ranked Match' : 'Unranked Match'}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Game Stage (Center) */}
        <div className="relative order-1 lg:order-2">
          {mode === 'ai' && aiThinking && (
            <div className="absolute top-2 right-2 z-20 flex items-center gap-2 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-full border border-primary-container/30 shadow-lg">
              <Loader2 className="text-primary-container animate-spin" size={14} />
              <span className="text-[9px] font-mono text-primary-container uppercase tracking-widest font-black">
                AI THINKING…
              </span>
            </div>
          )}

          {mode === 'online' && onlineGame && turn !== onlineGame.side && !winner && (
            <div className="absolute top-2 right-2 z-20 flex items-center gap-2 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-full border border-secondary-container/30 shadow-lg">
              <Loader2 className="text-secondary-container animate-spin" size={14} />
              <span className="text-[9px] font-mono text-secondary-container uppercase tracking-widest font-black">
                OPPONENT'S TURN
              </span>
            </div>
          )}

          <div className="relative p-2 md:p-3 bg-surface-container-high/20 rounded-xl glass-panel shadow-[inset_0_0_50px_rgba(0,0,0,0.4)]">
            <div className="absolute -inset-2 rounded-2xl pointer-events-none opacity-70 blur-2xl bg-[radial-gradient(circle_at_30%_20%,rgba(0,242,255,0.35),transparent_55%),radial-gradient(circle_at_80%_70%,rgba(255,36,228,0.3),transparent_55%)]" />
            <div
              className="grid gap-0 bg-outline-variant/80 p-[2px] shadow-[0_0_40px_rgba(0,0,0,0.6)] relative"
              style={{
                gridTemplateColumns: `repeat(${BOARD_SIZE}, minmax(0, 1fr))`,
              }}
            >
              {board.map((cell, i) => {
                const isPending = pendingMove === i && cell === null;
                const isLast = lastMove === i;
                const isInWin = winningLine.includes(i);
                const cellDisabled =
                  winner ||
                  (mode === 'ai' && aiThinking) ||
                  (mode === 'online' &&
                    (!onlineGame || turn !== onlineGame.side || opponentLeft));
                return (
                  <div
                    key={i}
                    onClick={() => handleCellClick(i)}
                    className={cn(
                      'w-[22px] h-[22px] sm:w-8 sm:h-8 md:w-10 md:h-10 lg:w-[42px] lg:h-[42px] flex items-center justify-center transition-all duration-200 relative overflow-hidden select-none border border-outline-variant/70 shadow-[inset_0_0_6px_rgba(0,0,0,0.6)]',
                      cell === null
                        ? cellDisabled
                          ? 'bg-surface-dim/95 cursor-not-allowed'
                          : 'bg-surface-dim/90 hover:bg-surface-variant/40 cursor-pointer'
                        : 'bg-surface-container-high/80',
                      isInWin &&
                        (winner === 'X'
                          ? 'bg-primary-container/20'
                          : 'bg-secondary-container/20'),
                    )}
                  >
                    <AnimatePresence>
                      {cell === 'X' && (
                        <motion.img
                          key="x"
                          src="/asset/X_caro.png"
                          alt="X"
                          initial={{ scale: 0.2, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          className="w-full h-full p-1 object-contain pointer-events-none drop-shadow-[0_0_12px_rgba(0,242,255,0.55)]"
                        />
                      )}
                      {cell === 'O' && (
                        <motion.img
                          key="o"
                          src="/asset/O_caro.png"
                          alt="O"
                          initial={{ scale: 0.2, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          className="w-full h-full p-1 object-contain pointer-events-none drop-shadow-[0_0_12px_rgba(255,36,228,0.55)]"
                        />
                      )}
                    </AnimatePresence>

                    {isPending && (
                      <img
                        src={`/asset/${turn}_caro.png`}
                        alt="pending"
                        className="absolute inset-0 w-full h-full p-1 object-contain opacity-40 pointer-events-none animate-pulse [animation-duration:600ms]"
                      />
                    )}

                    {isLast && cell !== null && !isInWin && (
                      <div
                        className={cn(
                          'absolute inset-0 ring-2 pointer-events-none shadow-[0_0_14px_rgba(0,0,0,0.5)]',
                          cell === 'X'
                            ? 'ring-primary-container/70'
                            : 'ring-secondary-container/70',
                        )}
                      />
                    )}

                    {isInWin && (
                      <div
                        className={cn(
                          'absolute inset-0 animate-pulse border-2 z-10 pointer-events-none',
                          winner === 'X'
                            ? 'border-primary-container'
                            : 'border-secondary-container',
                        )}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Battle Controls (Right) */}
        <div className="w-full lg:w-64 space-y-4 order-3">
          <div className="glass-panel p-6 rounded-xl border border-white/10 bg-surface-container-high/10 space-y-6">
            <h3 className="text-[10px] font-mono text-primary-container uppercase tracking-[0.2em] font-bold border-b border-primary-container/20 pb-2">
              Battle Controls
            </h3>

            <div className="flex flex-col gap-3">
              {mode !== 'online' && (
                <>
                  <button
                    onClick={handleUndo}
                    disabled={!canUndo}
                    className="w-full py-4 rounded-xl glass-panel bg-gradient-to-r from-primary-container/10 via-white/5 to-transparent border border-primary-container/30 text-white flex items-center justify-center gap-3 transition-all hover:shadow-[0_0_20px_rgba(0,242,255,0.2)] disabled:opacity-20 disabled:cursor-not-allowed group"
                    title="Take back the last move"
                  >
                    <RefreshCcw
                      className="group-hover:rotate-[-90deg] transition-transform"
                      size={18}
                    />
                    <span className="font-display font-bold text-[11px] tracking-[0.2em] uppercase">
                      Undo Move
                    </span>
                  </button>

                  <button
                    onClick={handleReplay}
                    className="w-full py-4 rounded-xl glass-panel bg-gradient-to-r from-green-500/10 via-white/5 to-transparent border border-green-500/40 text-white flex items-center justify-center gap-3 transition-all hover:shadow-[0_0_20px_rgba(34,197,94,0.25)] group"
                    title="Reset the board and start a new match"
                  >
                    <History
                      className="group-hover:scale-110 transition-transform"
                      size={18}
                    />
                    <span className="font-display font-bold text-[11px] tracking-[0.2em] uppercase">
                      New Match
                    </span>
                  </button>
                </>
              )}

              {mode === 'online' && (
                <button
                  onClick={handleOfferDraw}
                  disabled={
                    !!winner ||
                    drawOfferOutgoing ||
                    !!drawOfferIncoming ||
                    opponentLeft
                  }
                  className="w-full py-4 rounded-xl glass-panel bg-gradient-to-r from-yellow-400/10 via-white/5 to-transparent border border-yellow-400/40 text-white flex items-center justify-center gap-3 transition-all hover:shadow-[0_0_20px_rgba(250,204,21,0.25)] disabled:opacity-20 disabled:cursor-not-allowed group"
                  title="Offer a draw"
                >
                  <Handshake
                    className="group-hover:scale-110 transition-transform"
                    size={18}
                  />
                  <span className="font-display font-bold text-[11px] tracking-[0.2em] uppercase">
                    {drawOfferOutgoing ? 'Waiting…' : 'Offer Draw'}
                  </span>
                </button>
              )}
            </div>

            <div className="pt-2 border-t border-white/5 text-[10px] font-mono uppercase tracking-widest text-on-surface-variant/60 leading-relaxed">
              Click an empty cell to select, then click the same cell again to
              confirm your move.
            </div>
          </div>
        </div>
      </div>

      {/* Incoming draw offer modal */}
      <AnimatePresence>
        {drawOfferIncoming && (
          <motion.div
            className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-surface-dim/85 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="glass-panel w-full max-w-md rounded-2xl border border-white/10 p-8 text-center"
            >
              <Handshake
                className="mx-auto text-yellow-400 mb-3"
                size={48}
              />
              <h2 className="font-display text-2xl font-bold uppercase text-white">
                Draw Offer
              </h2>
              <p className="text-on-surface-variant mt-3 text-sm">
                <span className="text-primary-container font-bold">
                  {drawOfferIncoming}
                </span>{' '}
                offered a draw. Accept?
              </p>
              <div className="flex items-center justify-center gap-6 mt-8">
                <button
                  onClick={handleAcceptDraw}
                  title="Accept draw"
                  aria-label="Accept draw"
                  className="px-8 py-3 rounded-full bg-emerald-400/10 border border-emerald-300/40 text-emerald-200 font-mono text-xs uppercase tracking-[0.3em] shadow-[0_0_20px_rgba(16,185,129,0.35)] hover:bg-emerald-400/20 hover:shadow-[0_0_30px_rgba(16,185,129,0.55)] transition-all"
                >
                  ACCEPT
                </button>
                <button
                  onClick={handleDeclineDraw}
                  title="Decline draw"
                  aria-label="Decline draw"
                  className="px-8 py-3 rounded-full bg-rose-500/10 border border-rose-300/40 text-rose-200 font-mono text-xs uppercase tracking-[0.3em] shadow-[0_0_20px_rgba(244,63,94,0.35)] hover:bg-rose-500/20 hover:shadow-[0_0_30px_rgba(244,63,94,0.55)] transition-all"
                >
                  DECLINE
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Incoming rematch offer modal */}
      <AnimatePresence>
        {rematchOfferIncoming && (
          <motion.div
            className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-surface-dim/85 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="glass-panel w-full max-w-md rounded-2xl border border-white/10 p-8 text-center"
            >
              <RefreshCcw className="mx-auto text-primary-container mb-3" size={48} />
              <h2 className="font-display text-2xl font-bold uppercase text-white">
                Rematch?
              </h2>
              <p className="text-on-surface-variant mt-3 text-sm">
                <span className="text-primary-container font-bold">
                  {rematchOfferIncoming}
                </span>{' '}
                wants a rematch. Accept?
              </p>
              <div className="flex items-center justify-center gap-6 mt-8">
                <button
                  onClick={handleAcceptRematch}
                  title="Accept rematch"
                  aria-label="Accept rematch"
                  className="px-8 py-3 rounded-full bg-primary-container/10 border border-primary-container/40 text-primary-container font-mono text-xs uppercase tracking-[0.3em] shadow-[0_0_20px_rgba(0,242,255,0.35)] hover:bg-primary-container/20 hover:shadow-[0_0_30px_rgba(0,242,255,0.55)] transition-all"
                >
                  ACCEPT
                </button>
                <button
                  onClick={handleDeclineRematch}
                  title="Decline rematch"
                  aria-label="Decline rematch"
                  className="px-8 py-3 rounded-full bg-secondary-container/10 border border-secondary-container/40 text-secondary-container font-mono text-xs uppercase tracking-[0.3em] shadow-[0_0_20px_rgba(255,36,228,0.35)] hover:bg-secondary-container/20 hover:shadow-[0_0_30px_rgba(255,36,228,0.55)] transition-all"
                >
                  DECLINE
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Win modal */}
      <AnimatePresence>
        {winner && (
          <motion.div
            className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-surface-dim/85 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.85, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 220, damping: 22 }}
              className="glass-panel w-full max-w-md rounded-2xl overflow-hidden border-t border-l border-white/20 shadow-[0_0_60px_rgba(0,0,0,0.8)]"
            >
              <div className="p-8 flex flex-col items-center gap-6 text-center">
                {winner === 'DRAW' ? (
                  <div className="flex items-center gap-3">
                    <img
                      src="/asset/X_caro.png"
                      alt="X"
                      className="w-16 h-16 object-contain"
                    />
                    <img
                      src="/asset/O_caro.png"
                      alt="O"
                      className="w-16 h-16 object-contain"
                    />
                  </div>
                ) : (
                  <img
                    src={`/asset/${winner}_caro.png`}
                    alt={winner}
                    className="w-24 h-24 object-contain"
                  />
                )}

                <h2 className="font-display text-3xl font-black uppercase tracking-tight text-white">
                  {winText}
                </h2>

                {mode === 'online' && opponentLeft && (
                  <p className="text-on-surface-variant text-xs uppercase tracking-widest">
                    Opponent left the match.
                  </p>
                )}
                {mode === 'online' && onlineGame?.ranked && eloDelta !== null && (
                  <p
                    className={cn(
                      'text-xs uppercase tracking-widest font-mono',
                      eloDelta >= 0 ? 'text-emerald-300' : 'text-red-400',
                    )}
                  >
                    ELO {eloDelta >= 0 ? '+' : ''}
                    {eloDelta}
                  </p>
                )}
                {mode === 'online' &&
                  rematchOfferOutgoing &&
                  !opponentLeft && (
                    <p className="text-primary-container text-xs uppercase tracking-widest flex items-center gap-2">
                      <Loader2 className="animate-spin" size={14} />
                      Waiting for opponent to respond…
                    </p>
                  )}

                <div className="flex items-center gap-6 pt-2">
                  {showRematchButton && (
                    <button
                      onClick={
                        mode === 'online'
                          ? handleRequestRematch
                          : handleReplay
                      }
                      className="px-8 py-3 rounded-full bg-primary-container/10 border border-primary-container/40 text-primary-container font-mono text-xs uppercase tracking-[0.3em] shadow-[0_0_20px_rgba(0,242,255,0.35)] hover:bg-primary-container/20 hover:shadow-[0_0_30px_rgba(0,242,255,0.55)] transition-all disabled:opacity-50"
                      title="Play again"
                      aria-label="Play again"
                      disabled={rematchOfferOutgoing}
                    >
                      {mode === 'online' ? 'REMATCH' : 'REPLAY'}
                    </button>
                  )}
                  <button
                    onClick={handleExit}
                    className="px-8 py-3 rounded-full bg-rose-500/10 border border-rose-300/40 text-rose-200 font-mono text-xs uppercase tracking-[0.3em] shadow-[0_0_20px_rgba(244,63,94,0.35)] hover:bg-rose-500/20 hover:shadow-[0_0_30px_rgba(244,63,94,0.55)] transition-all"
                    title="Exit to menu"
                    aria-label="Exit to menu"
                  >
                    EXIT
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
