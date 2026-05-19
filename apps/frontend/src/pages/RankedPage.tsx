import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Trophy, Zap, Hourglass, Loader2, X as XIcon } from 'lucide-react';
import Shell from '../components/Layout/Shell';
import { useGameSocket, type ServerMessage } from '../lib/GameSocket';

type Status = 'idle' | 'queuing' | 'matched' | 'error';

export default function RankedPage() {
  const navigate = useNavigate();
  const { ready, send, subscribe, currentMatch } = useGameSocket();
  const [status, setStatus] = useState<Status>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = subscribe((msg: ServerMessage) => {
      switch (msg.action) {
        case 'queue_joined':
          if (msg.ranked) setStatus('queuing');
          break;
        case 'queue_left':
          setStatus('idle');
          break;
        case 'matched':
          setStatus('matched');
          navigate(`/play/online/${msg.room_id}`);
          break;
        case 'error':
          setStatus('error');
          setError((msg.message as string) || 'Server error.');
          break;
        default:
          break;
      }
    });
    return unsubscribe;
  }, [navigate, subscribe]);

  // If a ranked match already started somewhere else, jump straight in.
  useEffect(() => {
    if (currentMatch?.ranked && currentMatch.roomId) {
      navigate(`/play/online/${currentMatch.roomId}`);
    }
  }, [currentMatch, navigate]);

  const handleFind = () => {
    setError(null);
    setStatus('queuing');
    send({ action: 'find_match', ranked: true });
  };

  const handleCancel = () => {
    send({ action: 'cancel_match' });
    setStatus('idle');
  };

  return (
    <Shell>
      <div className="space-y-12">
        <header className="space-y-2">
          <p className="text-primary-container font-mono text-xs uppercase tracking-[0.2em]">
            Ranked Queue
          </p>
          <h1 className="font-display text-5xl font-bold tracking-tight text-white">
            CLIMB THE LADDER
          </h1>
          <div className="h-1 w-32 bg-gradient-to-r from-primary-container to-transparent" />
        </header>

        {error && (
          <div className="glass-panel border border-red-500/40 bg-red-500/10 text-red-200 px-4 py-3 rounded-lg flex items-center gap-3 text-sm">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStatus('idle');
              }}
              className="ml-auto text-red-300 hover:text-white"
            >
              <XIcon size={16} />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="glass-panel p-8 rounded-xl border border-primary-container/30 bg-primary-container/5">
            <div className="flex items-center gap-3 mb-4">
              <Trophy className="text-primary-container" size={28} />
              <h2 className="font-display text-2xl font-bold text-primary-container uppercase">
                Find Ranked Match
              </h2>
            </div>
            <p className="text-on-surface-variant text-sm mb-6 leading-relaxed">
              Get paired with an opponent within ±400 ELO. Wins, losses and
              draws all update your global rating.
            </p>

            {status === 'queuing' ? (
              <div className="space-y-4">
                <div className="flex items-center justify-center gap-3 py-6 text-on-surface-variant">
                  <Loader2 className="animate-spin text-primary-container" size={24} />
                  <span className="text-sm font-mono uppercase tracking-widest">
                    Searching for opponent…
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCancel}
                  className="w-full py-3 border border-outline-variant/40 text-on-surface-variant font-bold text-xs uppercase rounded-lg hover:border-white/40"
                >
                  Cancel Search
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleFind}
                disabled={!ready}
                className="w-full py-4 bg-primary-container text-black font-bold rounded-lg disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 font-display"
              >
                <Zap size={18} /> FIND MATCH
              </button>
            )}
          </div>

          <div className="glass-panel p-8 rounded-xl border border-outline-variant/20">
            <div className="flex items-center gap-3 mb-4">
              <Hourglass className="text-secondary-container" size={28} />
              <h2 className="font-display text-2xl font-bold text-white uppercase">
                How It Works
              </h2>
            </div>
            <ul className="text-on-surface-variant text-sm leading-relaxed space-y-2 list-disc list-inside">
              <li>The server queues you and pairs against players within ±400 ELO.</li>
              <li>Sides (X / O) are randomly assigned at match start.</li>
              <li>Forfeiting counts as a loss; closing the tab is a forfeit.</li>
              <li>
                Looking for casual play instead? Try{' '}
                <span className="text-primary-container">Lobby → Unranked</span>.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </Shell>
  );
}
