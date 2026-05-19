import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Shield,
  Sparkles,
  Key,
  Zap,
  PlusCircle,
  Loader2,
  Copy,
  X as XIcon,
} from 'lucide-react';
import { useGameSocket, type ServerMessage } from '../../lib/GameSocket';

type Modal =
  | { kind: 'create'; roomId: string | null }
  | { kind: 'join' }
  | { kind: 'quick' }
  | null;

export default function Lobby() {
  const navigate = useNavigate();
  const { ready, send, subscribe, currentMatch } = useGameSocket();

  const [modal, setModal] = useState<Modal>(null);
  const [joinId, setJoinId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Navigate to the arena as soon as the server tells us the match is on.
  useEffect(() => {
    const unsubscribe = subscribe((msg: ServerMessage) => {
      switch (msg.action) {
        case 'room_created':
          setModal({ kind: 'create', roomId: String(msg.room_id) });
          break;
        case 'game_start':
          if (msg.mode === 'vs_ai') return;
          navigate(`/play/online/${msg.room_id}`);
          break;
        case 'matched':
          navigate(`/play/online/${msg.room_id}`);
          break;
        case 'queue_joined':
          if (!msg.ranked) setModal({ kind: 'quick' });
          break;
        case 'queue_left':
          setModal(null);
          break;
        case 'error':
          setError((msg.message as string) || 'Server error.');
          setModal(null);
          break;
        default:
          break;
      }
    });
    return unsubscribe;
  }, [navigate, subscribe]);

  // If we already have an active match from a previous step, jump straight in.
  useEffect(() => {
    if (currentMatch?.roomId) {
      navigate(`/play/online/${currentMatch.roomId}`);
    }
  }, [currentMatch?.roomId, navigate]);

  const handleCreate = () => {
    setError(null);
    setModal({ kind: 'create', roomId: null });
    send({ action: 'create_room' });
  };

  const handleJoinSubmit = () => {
    const id = joinId.trim().toUpperCase();
    if (!id) return;
    setError(null);
    send({ action: 'join_room', room_id: id });
  };

  const handleQuickMatch = () => {
    setError(null);
    setModal({ kind: 'quick' });
    send({ action: 'find_match', ranked: false });
  };

  const handleCancelQueue = () => {
    send({ action: 'cancel_match' });
    setModal(null);
  };

  const handleCloseModal = () => {
    if (modal?.kind === 'quick') {
      send({ action: 'cancel_match' });
    } else if (modal?.kind === 'create') {
      send({ action: 'leave_room' });
    }
    setModal(null);
    setJoinId('');
  };

  const copyRoomId = async (roomId: string) => {
    try {
      await navigator.clipboard.writeText(roomId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard not available — fall back to selection */
    }
  };

  return (
    <div className="space-y-12">
      <header className="space-y-2">
        <p className="text-primary-container font-mono text-xs uppercase tracking-[0.2em]">
          Online Lobby
        </p>
        <h1 className="font-display text-5xl font-bold tracking-tighter text-white">
          PICK YOUR ARENA
        </h1>
        <p className="text-on-surface-variant font-sans text-base max-w-2xl">
          Create a private room, join one with an ID, or get auto-matched with
          another player.
        </p>
        <div className="h-1 w-32 bg-gradient-to-r from-primary-container to-transparent" />
      </header>

      {error && (
        <div className="glass-panel border border-red-500/40 bg-red-500/10 text-red-200 px-4 py-3 rounded-lg flex items-center gap-3 text-sm">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="ml-auto text-red-300 hover:text-white"
          >
            <XIcon size={16} />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Unranked card */}
        <section className="glass-panel p-8 rounded-xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-secondary-container/10 blur-[60px] group-hover:bg-secondary-container/20 transition-all" />
          <div className="relative z-10">
            <div className="flex items-center gap-4 mb-6">
              <Sparkles className="text-secondary-container" size={32} />
              <h2 className="font-display text-2xl text-secondary-container tracking-wide font-bold uppercase">
                Unranked
              </h2>
            </div>
            <p className="text-on-surface-variant mb-8 text-sm max-w-md leading-relaxed">
              Play casually with no ELO on the line. Create a room and share
              the ID with a friend, join one with an existing ID, or hit Quick
              Match to get paired automatically.
            </p>
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleCreate}
                  disabled={!ready}
                  className="w-full border border-secondary-container/50 text-secondary-container px-6 py-3 font-bold text-xs flex items-center justify-center gap-2 hover:bg-secondary-container/10 transition-all uppercase disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <PlusCircle size={16} /> Create Room
                </button>
                <button
                  type="button"
                  onClick={() => setModal({ kind: 'join' })}
                  disabled={!ready}
                  className="w-full border border-outline-variant/50 text-on-surface-variant px-6 py-3 font-bold text-xs flex items-center justify-center gap-2 hover:border-secondary-container/50 transition-all uppercase disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Key size={16} /> Join by ID
                </button>
              </div>
              <button
                type="button"
                onClick={handleQuickMatch}
                disabled={!ready}
                className="w-full bg-secondary-container text-black px-6 py-3 font-bold text-xs flex items-center justify-center gap-2 hover:shadow-[0_0_15px_#ff24e4] transition-all uppercase disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Zap size={16} /> Quick Match
              </button>
            </div>
          </div>
        </section>

        {/* Ranked card */}
        <section className="glass-panel p-8 rounded-xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 w-32 h-32 bg-primary-container/10 blur-[60px] group-hover:bg-primary-container/20 transition-all" />
          <div className="relative z-10">
            <div className="flex items-center gap-4 mb-6">
              <Shield className="text-primary-container" size={32} />
              <h2 className="font-display text-2xl text-primary-container tracking-wide font-bold uppercase">
                Ranked
              </h2>
            </div>
            <p className="text-on-surface-variant mb-8 text-sm max-w-md leading-relaxed">
              Auto-matched against an opponent within ±400 ELO. Wins, losses
              and draws all update your global rating.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => navigate('/ranked')}
                className="bg-primary-container text-black px-6 py-3 font-bold text-xs flex items-center gap-2 hover:shadow-[0_0_15px_#00f2ff] transition-all uppercase"
              >
                <Zap size={16} /> Find Ranked Match
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Modals */}
      {modal?.kind === 'create' && (
        <ModalShell title="Waiting for opponent" onClose={handleCloseModal}>
          {modal.roomId ? (
            <>
              <p className="text-sm text-on-surface-variant">
                Share this room ID with your friend so they can join.
              </p>
              <div className="flex items-center gap-3 mt-4">
                <code className="flex-1 glass-panel px-4 py-3 rounded-lg text-2xl font-mono font-bold tracking-[0.3em] text-primary-container text-center">
                  {modal.roomId}
                </code>
                <button
                  type="button"
                  onClick={() => copyRoomId(modal.roomId!)}
                  className="glass-panel p-3 rounded-lg text-on-surface-variant hover:text-white transition-all"
                  title="Copy"
                >
                  <Copy size={18} />
                </button>
              </div>
              {copied && (
                <p className="text-xs text-primary-container mt-2 font-mono uppercase tracking-widest">
                  Copied to clipboard
                </p>
              )}
              <div className="flex items-center justify-center gap-2 mt-8 text-on-surface-variant">
                <Loader2 className="animate-spin" size={16} />
                <span className="text-xs font-mono uppercase tracking-widest">
                  Waiting for opponent to join…
                </span>
              </div>
            </>
          ) : (
            <div className="flex items-center justify-center gap-2 py-6 text-on-surface-variant">
              <Loader2 className="animate-spin" size={16} />
              <span className="text-xs font-mono uppercase tracking-widest">
                Creating room…
              </span>
            </div>
          )}
        </ModalShell>
      )}

      {modal?.kind === 'join' && (
        <ModalShell title="Join by Room ID" onClose={handleCloseModal}>
          <p className="text-sm text-on-surface-variant">
            Ask your friend for their 6-character room ID and enter it below.
          </p>
          <input
            value={joinId}
            onChange={(e) => setJoinId(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleJoinSubmit();
            }}
            maxLength={6}
            placeholder="123456"
            className="w-full mt-4 glass-panel px-4 py-3 rounded-lg text-2xl font-mono font-bold tracking-[0.3em] text-center text-white bg-surface-variant/30 border border-outline-variant/30 focus:border-primary-container/60 focus:outline-none"
          />
          <div className="flex gap-3 mt-6">
            <button
              type="button"
              onClick={handleJoinSubmit}
              disabled={!ready || !joinId.trim()}
              className="flex-1 py-3 bg-primary-container text-black font-bold text-xs uppercase rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Join Room
            </button>
            <button
              type="button"
              onClick={handleCloseModal}
              className="px-6 py-3 border border-outline-variant/40 text-on-surface-variant font-bold text-xs uppercase rounded-lg hover:border-white/40"
            >
              Cancel
            </button>
          </div>
        </ModalShell>
      )}

      {modal?.kind === 'quick' && (
        <ModalShell title="Searching for opponent" onClose={handleCancelQueue}>
          <div className="flex flex-col items-center gap-4 py-6">
            <Loader2 className="text-secondary-container animate-spin" size={36} />
            <p className="text-sm text-on-surface-variant text-center">
              Matchmaking is looking for an unranked opponent. You can cancel
              at any time.
            </p>
            <button
              type="button"
              onClick={handleCancelQueue}
              className="mt-2 px-6 py-3 border border-outline-variant/40 text-on-surface-variant font-bold text-xs uppercase rounded-lg hover:border-white/40"
            >
              Cancel Search
            </button>
          </div>
        </ModalShell>
      )}
    </div>
  );
}

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-surface-dim/80 backdrop-blur-sm">
      <div className="glass-panel w-full max-w-md rounded-2xl border border-white/10 p-6 relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-3 right-3 text-on-surface-variant hover:text-white"
          title="Close"
        >
          <XIcon size={18} />
        </button>
        <h3 className="font-display text-xl font-bold uppercase tracking-wide text-white mb-4">
          {title}
        </h3>
        {children}
      </div>
    </div>
  );
}
