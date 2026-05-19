import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, UserSearch, ChevronDown, Rocket, Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import { api, ApiError, type LeaderboardEntry } from '../../lib/api';
import { useAuth } from '../../auth/AuthContext';

function initials(name: string | null | undefined): string {
  if (!name) return '??';
  return name.slice(0, 2).toUpperCase();
}

function winRate(stats: { wins: number; losses: number; draws: number }): string {
  const total = stats.wins + stats.losses + stats.draws;
  if (total === 0) return '—';
  return `${((stats.wins / total) * 100).toFixed(1)}%`;
}

function PlayerAvatar({
  src,
  name,
  className,
  fallbackClassName,
}: {
  src?: string | null;
  name: string;
  className: string;
  fallbackClassName?: string;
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
        fallbackClassName,
      )}
    >
      {initials(name)}
    </div>
  );
}

export default function Rankings() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get<LeaderboardEntry[]>('/api/leaderboard?limit=100')
      .then((data) => {
        if (!cancelled) setEntries(Array.isArray(data) ? data : []);
      })
      .catch((err) => {
        if (!cancelled) {
          const msg =
            err instanceof ApiError ? err.message : 'Could not load leaderboard.';
          setError(msg);
          setEntries([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const trimmedQuery = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    if (!trimmedQuery) return entries;
    return entries.filter((p) =>
      p.username.toLowerCase().includes(trimmedQuery),
    );
  }, [entries, trimmedQuery]);

  // Show podium only when not searching.
  const showPodium = trimmedQuery === '';
  const podiumEntries = showPodium ? entries.slice(0, 3) : [];
  // List entries (rank ≥ 4) plus the current user row.
  const listEntries = showPodium ? filtered.slice(3) : filtered;

  // Render top-3 in podium order: 2nd, 1st, 3rd so the leader is centered.
  const podiumOrdered: (LeaderboardEntry | undefined)[] = showPodium
    ? [podiumEntries[1], podiumEntries[0], podiumEntries[2]]
    : [];

  const currentUserEntry = user
    ? entries.find((e) => e.username === user.username) ?? null
    : null;

  return (
    <div className="space-y-16">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
        <header className="space-y-2">
          <h1 className="font-display text-5xl font-black text-primary-fixed-dim tracking-tight shadow-[0_0_15px_rgba(0,242,255,0.2)]">
            RANKINGS
          </h1>
          <p className="font-mono text-xs text-on-surface-variant uppercase tracking-[0.2em] opacity-80">

          </p>
        </header>

        <div className="flex items-center bg-surface-container/50 border-b-2 border-primary-container px-4 py-2 w-full md:w-80 glass-panel">
          <Search className="text-primary-container mr-3" size={18} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="SEARCH PLAYERS..."
            className="bg-transparent border-none focus:ring-0 w-full font-mono text-sm p-0 placeholder:text-on-surface-variant/40 outline-none"
          />
        </div>
      </div>

      {loading ? (
        <div className="glass-panel rounded-xl p-16 flex items-center justify-center text-on-surface-variant font-mono text-xs uppercase tracking-widest">
          <Loader2 className="mr-3 animate-spin" size={18} /> Loading rankings…
        </div>
      ) : error ? (
        <div className="glass-panel rounded-xl p-16 flex items-center justify-center text-red-400 font-mono text-xs uppercase tracking-widest">
          {error}
        </div>
      ) : entries.length === 0 ? (
        <div className="glass-panel rounded-xl p-16 flex items-center justify-center text-on-surface-variant font-mono text-xs uppercase tracking-widest">
          No ranked pilots yet — play a ranked match to claim a spot.
        </div>
      ) : (
        <>
          {/* Podium */}
          {showPodium && podiumEntries.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-end px-4 lg:px-0">
              {podiumOrdered.map((p, idx) => {
                if (!p) {
                  return <div key={`empty-${idx}`} className="hidden lg:block" />;
                }
                const isFirst = p.rank === 1;
                const wr = winRate(p.stats);
                return (
                  <div
                    key={p.user_id}
                    className={cn(
                      'glass-panel rounded-xl flex flex-col items-center relative overflow-hidden transition-all duration-500',
                      isFirst
                        ? 'h-[440px] border-primary-container/40 neon-glow-cyan z-10 scale-105 p-10 bg-primary-container/5'
                        : 'h-[340px] border-secondary-container/20 neon-glow-pink p-8 bg-secondary-container/5',
                    )}
                    onClick={() =>
                      navigate(`/profile/${encodeURIComponent(p.username)}`)
                    }
                    role="button"
                    tabIndex={0}
                  >
                    <div
                      className={cn(
                        'absolute top-0 left-0 w-full h-1',
                        isFirst
                          ? 'bg-gradient-to-r from-transparent via-primary-container to-transparent'
                          : 'bg-gradient-to-r from-transparent via-secondary-container to-transparent opacity-50',
                      )}
                    />

                    {isFirst && (
                      <div className="absolute top-4 right-4 flex items-center gap-1.5 text-primary-container font-mono text-[10px] tracking-widest font-bold">
                        <Rocket size={12} fill="currentColor" />
                         CHAMPION
                      </div>
                    )}

                    <div className="relative mb-6">
                      <div
                        className={cn(
                          'rounded-full border-2 p-1 relative overflow-hidden',
                          isFirst
                            ? 'w-28 h-28 border-primary-container neon-glow-cyan'
                            : 'w-24 h-24 border-secondary-container/60',
                        )}
                      >
                        <PlayerAvatar
                          src={p.avatar_url}
                          name={p.username}
                          className="w-full h-full rounded-full filter saturate-[1.2] brightness-110"
                          fallbackClassName={isFirst ? 'text-3xl' : 'text-2xl'}
                        />
                      </div>
                      <div
                        className={cn(
                          'absolute -bottom-2 -right-2 px-3 py-1 font-black text-xl skew-x-[-15deg] shadow-lg',
                          isFirst
                            ? 'bg-primary-container text-black'
                            : 'bg-on-surface-variant text-black',
                        )}
                      >
                        #{p.rank}
                      </div>
                    </div>

                    <h3
                      className={cn(
                        'font-display text-2xl font-bold tracking-tight mb-2 text-center break-all',
                        isFirst
                          ? 'text-primary-container neon-text-cyan'
                          : 'text-on-surface',
                      )}
                    >
                      {p.username}
                    </h3>

                    <div className="mt-auto text-center space-y-1">
                      <span className="font-mono text-[10px] text-on-surface-variant tracking-[0.2em] block">
                        ELO RATING
                      </span>
                      <span
                        className={cn(
                          'font-display font-black leading-none block',
                          isFirst ? 'text-5xl text-white' : 'text-4xl text-on-surface/80',
                        )}
                      >
                        {p.rating}
                      </span>
                      {isFirst && (
                        <div className="flex items-center justify-center gap-4 text-[10px] font-mono text-primary-container/80 pt-2 uppercase tracking-widest">
                          <span>WIN RATE: {wr}</span>
                          <div className="w-1 h-1 rounded-full bg-primary-container" />
                          <span>WINS: {p.stats.wins}</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* List */}
          <div className="space-y-4">
            <div className="glass-panel border-b-2 border-primary-container/30 rounded-t-xl grid grid-cols-12 gap-4 px-8 py-4 items-center bg-surface-container/50">
              <div className="col-span-1 font-mono text-[10px] text-on-surface-variant uppercase tracking-widest opacity-50">
                RANK
              </div>
              <div className="col-span-5 font-mono text-[10px] text-on-surface-variant uppercase tracking-widest opacity-50">
                PLAYER
              </div>
              <div className="col-span-2 font-mono text-[10px] text-on-surface-variant uppercase tracking-widest opacity-50 text-right">
                ELO
              </div>
              <div className="col-span-2 font-mono text-[10px] text-on-surface-variant uppercase tracking-widest opacity-50 text-right">
                WIN RATE
              </div>
              <div className="col-span-2 font-mono text-[10px] text-on-surface-variant uppercase tracking-widest opacity-50 text-right">
                MATCHES
              </div>
            </div>

            <div className="space-y-1">
              {listEntries.length === 0 ? (
                <div className="glass-panel rounded-lg p-8 text-center text-on-surface-variant font-mono text-xs uppercase tracking-widest">
                  {trimmedQuery
                    ? `No pilots match "${query.trim()}"`
                    : 'Only top 3 pilots on the board so far — climb the ranks!'}
                </div>
              ) : (
                listEntries.map((p) => {
                  const isMe = user?.username === p.username;
                  const totalMatches = p.stats.wins + p.stats.losses + p.stats.draws;
                  return (
                    <div
                      key={p.user_id}
                      className={cn(
                        'glass-panel grid grid-cols-12 gap-4 px-8 items-center transition-all group',
                        isMe
                          ? 'border-2 border-primary-container/50 bg-primary-container/10 py-6 shadow-[0_0_20px_rgba(0,242,255,0.1)] relative z-10'
                          : 'border border-outline-variant/10 py-5 hover:bg-surface-variant/30 cursor-pointer',
                      )}
                      onClick={() =>
                        navigate(`/profile/${encodeURIComponent(p.username)}`)
                      }
                      role="button"
                      tabIndex={0}
                    >
                      <div
                        className={cn(
                          'col-span-1 font-display text-2xl font-black italic transition-colors',
                          isMe
                            ? 'text-primary-container'
                            : 'text-on-surface-variant group-hover:text-white opacity-60',
                        )}
                      >
                        {String(p.rank).padStart(2, '0')}
                      </div>
                      <div className="col-span-5 flex items-center gap-4">
                        <div
                          className={cn(
                            'rounded-sm overflow-hidden',
                            isMe
                              ? 'w-12 h-12 border-2 border-primary-container'
                              : 'w-10 h-10 border border-outline-variant/30',
                          )}
                        >
                          <PlayerAvatar
                            src={p.avatar_url}
                            name={p.username}
                            className={cn(
                              'w-full h-full',
                              isMe
                                ? ''
                                : 'grayscale group-hover:grayscale-0 transition-opacity duration-500',
                            )}
                            fallbackClassName="text-sm"
                          />
                        </div>
                        <div className="flex flex-col">
                          <span
                            className={cn(
                              'font-display font-bold tracking-tight transition-colors',
                              isMe
                                ? 'text-xl text-primary-container'
                                : 'text-lg group-hover:text-primary-container',
                            )}
                          >
                            {p.username}
                          </span>
                          {isMe && (
                            <span className="bg-primary-container text-black text-[9px] font-black w-fit px-1 leading-tight tracking-widest uppercase">
                              CURRENT PILOT
                            </span>
                          )}
                        </div>
                      </div>
                      <div
                        className={cn(
                          'col-span-2 font-mono text-right tracking-widest',
                          isMe
                            ? 'text-lg text-primary-container font-black'
                            : 'text-sm text-on-surface font-bold',
                        )}
                      >
                        {p.rating}
                      </div>
                      <div
                        className={cn(
                          'col-span-2 font-mono text-xs text-right tracking-widest',
                          isMe ? 'text-on-surface-variant/70' : 'text-on-surface-variant',
                        )}
                      >
                        {winRate(p.stats)}
                      </div>
                      <div className="col-span-2 flex items-center justify-end gap-3">
                        <span className="font-mono text-xs text-on-surface-variant/70 tracking-widest">
                          {totalMatches}
                        </span>
                        {isMe ? (
                          <ChevronDown
                            className="text-primary-container animate-bounce"
                            size={20}
                          />
                        ) : (
                          <button
                            type="button"
                            className="text-on-surface-variant hover:text-primary-container transition-colors"
                            aria-label={`Inspect ${p.username}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              navigate(`/profile/${encodeURIComponent(p.username)}`);
                            }}
                          >
                            <UserSearch size={20} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

              {/* If the current user isn't in the visible list/podium, append a pinned row. */}
              {showPodium &&
                currentUserEntry &&
                currentUserEntry.rank > 3 &&
                !listEntries.some((p) => p.username === currentUserEntry.username) && (
                  <div className="glass-panel border-2 border-primary-container/50 bg-primary-container/10 grid grid-cols-12 gap-4 px-8 py-6 items-center shadow-[0_0_20px_rgba(0,242,255,0.1)] relative z-20 translate-y-2">
                    <div className="col-span-1 font-display text-2xl font-black text-primary-container italic">
                      {String(currentUserEntry.rank).padStart(2, '0')}
                    </div>
                    <div className="col-span-5 flex items-center gap-4">
                      <div className="w-12 h-12 rounded-sm border-2 border-primary-container overflow-hidden">
                        <PlayerAvatar
                          src={currentUserEntry.avatar_url}
                          name={currentUserEntry.username}
                          className="w-full h-full"
                          fallbackClassName="text-sm"
                        />
                      </div>
                      <div className="flex flex-col">
                        <span className="font-display text-xl font-bold text-primary-container tracking-tight">
                          {currentUserEntry.username}
                        </span>
                        <span className="bg-primary-container text-black text-[9px] font-black w-fit px-1 leading-tight tracking-widest uppercase">
                          CURRENT PILOT
                        </span>
                      </div>
                    </div>
                    <div className="col-span-2 font-mono text-lg text-primary-container text-right font-black tracking-widest">
                      {currentUserEntry.rating}
                    </div>
                    <div className="col-span-2 font-mono text-xs text-on-surface-variant/70 text-right tracking-widest">
                      {winRate(currentUserEntry.stats)}
                    </div>
                    <div className="col-span-2 flex justify-end">
                      <ChevronDown
                        className="text-primary-container animate-bounce"
                        size={24}
                      />
                    </div>
                  </div>
                )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
