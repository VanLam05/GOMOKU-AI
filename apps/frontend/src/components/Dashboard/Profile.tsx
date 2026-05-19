import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  History,
  Bot,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Loader2,
  CheckCircle2,
  XCircle,
  MinusCircle,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { api, ApiError, type MatchHistoryEntry, type ProfileResponse } from '../../lib/api';

type ModeFilter = 'all' | 'ranked' | 'unranked' | 'vs_ai';

const FILTER_OPTIONS: { value: ModeFilter; label: string }[] = [
  { value: 'all', label: 'All Modes' },
  { value: 'ranked', label: 'Ranked 1v1' },
  { value: 'unranked', label: 'Unranked Online' },
  { value: 'vs_ai', label: 'AI Practice' },
];

const PAGE_SIZE = 10;

function buildQuery(filter: ModeFilter): string {
  if (filter === 'vs_ai') return '?mode=vs_ai&limit=100';
  if (filter === 'ranked') return '?mode=pvp_online&ranked=true&limit=100';
  if (filter === 'unranked') return '?mode=pvp_online&ranked=false&limit=100';
  return '?limit=100';
}

function formatDateTime(value?: string | null): { date: string; time: string } {
  if (!value) return { date: '—', time: '' };
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return { date: value, time: '' };
  const date = d.toLocaleDateString(undefined, {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
  const time = d.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
  return { date, time };
}

function modeLabel(m: MatchHistoryEntry): { text: string; tone: 'cyan' | 'pink' | 'amber' } {
  if (m.mode === 'vs_ai') return { text: 'vs AI', tone: 'amber' };
  if (m.ranked) return { text: 'Ranked', tone: 'cyan' };
  return { text: 'Unranked', tone: 'pink' };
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

export default function Profile() {
  const params = useParams();
  const navigate = useNavigate();
  const username = params.username;

  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [filter, setFilter] = useState<ModeFilter>('all');
  const [page, setPage] = useState(1);
  const [matches, setMatches] = useState<MatchHistoryEntry[]>([]);
  const [matchLoading, setMatchLoading] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);

  useEffect(() => {
    if (!username) return;
    let cancelled = false;
    setProfileLoading(true);
    setProfileError(null);
    api
      .get<ProfileResponse>(`/api/profile/${encodeURIComponent(username)}`)
      .then((data) => {
        if (!cancelled) setProfile(data);
      })
      .catch((err) => {
        if (!cancelled) {
          const msg = err instanceof ApiError ? err.message : 'Could not load profile.';
          setProfileError(msg);
          setProfile(null);
        }
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [username]);

  useEffect(() => {
    if (!username) return;
    let cancelled = false;
    setMatchLoading(true);
    setMatchError(null);
    api
      .get<MatchHistoryEntry[]>(
        `/api/matches/${encodeURIComponent(username)}${buildQuery(filter)}`,
      )
      .then((data) => {
        if (!cancelled) {
          setMatches(Array.isArray(data) ? data : []);
          setPage(1);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const msg = err instanceof ApiError ? err.message : 'Could not load match history.';
          setMatchError(msg);
          setMatches([]);
        }
      })
      .finally(() => {
        if (!cancelled) setMatchLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [username, filter]);

  const totalPages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const pageStart = (page - 1) * PAGE_SIZE;
  const pageItems = useMemo(
    () => matches.slice(pageStart, pageStart + PAGE_SIZE),
    [matches, pageStart],
  );

  if (!username) {
    return (
      <div className="glass-panel p-8 rounded-xl text-on-surface-variant">
        Missing username.
      </div>
    );
  }

  const stats = profile?.stats;
  const winCount = stats?.wins ?? 0;
  const lossCount = stats?.losses ?? 0;
  const drawCount = stats?.draws ?? 0;

  return (
    <div className="space-y-12">
      {profileLoading ? (
        <div className="glass-panel rounded-xl p-12 flex items-center justify-center text-on-surface-variant font-mono text-xs uppercase tracking-widest">
          <Loader2 className="mr-2 animate-spin" size={16} /> Loading profile…
        </div>
      ) : profileError ? (
        <div className="glass-panel rounded-xl p-12 flex items-center justify-center text-red-400 font-mono text-xs uppercase tracking-widest">
          {profileError}
        </div>
      ) : profile ? (
        <div className="glass-panel p-8 rounded-xl border border-outline-variant/20">
          <div className="flex flex-col md:flex-row md:items-center gap-8">
            <div className="w-28 h-28 rounded-full border-2 border-primary-container overflow-hidden">
              <PlayerAvatar
                src={profile.avatar_url}
                name={profile.username}
                className="w-full h-full"
              />
            </div>
            <div className="flex-1">
              <p className="font-mono text-xs uppercase tracking-[0.3em] text-on-surface-variant">
                Profile
              </p>
              <h1 className="font-display text-4xl font-black text-white tracking-tight">
                {profile.username}
              </h1>
              <div className="mt-4 flex flex-wrap gap-4">
                <div className="bg-surface-container/60 border border-outline-variant/20 px-4 py-3 rounded-lg">
                  <p className="text-[10px] font-mono uppercase tracking-widest text-on-surface-variant">
                    ELO
                  </p>
                  <p className="font-display text-2xl font-black text-primary-container">
                    {profile.rating}
                  </p>
                </div>
                <div className="bg-surface-container/60 border border-outline-variant/20 px-4 py-3 rounded-lg">
                  <p className="text-[10px] font-mono uppercase tracking-widest text-on-surface-variant">
                    Wins / Losses / Draws
                  </p>
                  <p className="font-display text-lg text-white">
                    {winCount} / {lossCount} / {drawCount}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      <section className="glass-panel p-8 rounded-xl h-full flex flex-col border border-outline-variant/10">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-10">
          <div className="flex items-center gap-3">
            <History className="text-primary-fixed-dim" size={26} />
            <h2 className="font-display text-2xl font-bold text-white tracking-tight uppercase">
              Match History
            </h2>
          </div>

          <div className="flex items-center gap-4">
            <span className="font-mono text-[10px] text-on-surface-variant tracking-widest opacity-50 hidden sm:block">
              Filter by mode:
            </span>
            <div className="relative group min-w-[180px]">
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value as ModeFilter)}
                className="appearance-none bg-surface-variant border border-outline-variant/50 text-white px-5 py-2.5 rounded-lg w-full text-xs font-mono tracking-tighter focus:ring-1 focus:ring-primary-container outline-none cursor-pointer"
              >
                {FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <LayoutGrid
                className="absolute right-4 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none group-hover:text-primary-container transition-colors"
                size={14}
              />
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-x-auto no-scrollbar min-h-[280px]">
          {matchLoading ? (
            <div className="h-full flex items-center justify-center text-on-surface-variant font-mono text-xs uppercase tracking-widest">
              <Loader2 className="mr-2 animate-spin" size={16} /> Loading match history…
            </div>
          ) : matchError ? (
            <div className="h-full flex items-center justify-center text-red-400 font-mono text-xs uppercase tracking-widest">
              {matchError}
            </div>
          ) : matches.length === 0 ? (
            <div className="h-full flex items-center justify-center text-on-surface-variant font-mono text-xs uppercase tracking-widest">
              No matches yet for this filter.
            </div>
          ) : (
            <table className="w-full text-left border-separate border-spacing-y-4">
              <thead className="sticky top-0 bg-surface-dim z-10">
                <tr className="font-mono text-[10px] text-on-surface-variant uppercase tracking-[0.3em] h-10">
                  <th className="pl-6 font-medium">Date / Time</th>
                  <th className="font-medium">Mode</th>
                  <th className="font-medium">Opponent</th>
                  <th className="font-medium text-center">Result</th>
                </tr>
              </thead>
              <tbody className="space-y-4">
                {pageItems.map((m) => {
                  const isPlayerX = m.player_x === username;
                  const opponent = m.opponent ?? (isPlayerX ? m.player_o : m.player_x);
                  const opponentAvatar = m.opponent_avatar_url ?? null;
                  const dt = formatDateTime(m.end_time || m.start_time);
                  const mode = modeLabel(m);
                  const isAI = m.mode === 'vs_ai';
                  const result = m.outcome;
                  return (
                    <tr
                      key={m.match_id}
                      className="group hover:bg-surface-variant/20 transition-all duration-300"
                    >
                      <td className="bg-surface-container py-5 pl-6 rounded-l-xl border-y border-l border-outline-variant/10 group-hover:border-primary-container/20">
                        <div className="flex flex-col">
                          <span className="text-sm font-bold text-white tracking-tight">
                            {dt.date}
                          </span>
                          <span className="text-[10px] font-mono text-on-surface-variant uppercase tracking-widest opacity-60">
                            {dt.time}
                          </span>
                        </div>
                      </td>
                      <td className="bg-surface-container py-5 border-y border-outline-variant/10 group-hover:border-primary-container/20">
                        <span
                          className={cn(
                            'px-3 py-1 font-mono text-[9px] font-bold rounded border uppercase tracking-widest leading-none',
                            mode.tone === 'cyan' &&
                              'bg-primary-container/10 text-primary-container border-primary-container/30',
                            mode.tone === 'pink' &&
                              'bg-secondary-container/10 text-secondary-fixed-dim border-secondary-container/30',
                            mode.tone === 'amber' &&
                              'bg-amber-400/10 text-amber-300 border-amber-400/30',
                          )}
                        >
                          {mode.text}
                        </span>
                      </td>
                      <td className="bg-surface-container py-5 border-y border-outline-variant/10 group-hover:border-primary-container/20">
                        {isAI ? (
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-surface-dim border border-outline-variant/30 overflow-hidden flex items-center justify-center font-display font-bold text-primary-container text-sm">
                              <Bot size={18} />
                            </div>
                            <span className="text-sm font-bold text-on-surface tracking-tight group-hover:text-white transition-colors">
                              {opponent || 'AI'}
                            </span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (opponent) {
                                navigate(`/profile/${encodeURIComponent(opponent)}`);
                              }
                            }}
                            className="flex items-center gap-3 text-left"
                            aria-label={`View ${opponent || 'player'} profile`}
                          >
                            <div className="w-9 h-9 rounded-full bg-surface-dim border border-outline-variant/30 overflow-hidden flex items-center justify-center font-display font-bold text-primary-container text-sm">
                              <PlayerAvatar
                                src={opponentAvatar}
                                name={opponent || 'Unknown'}
                                className="w-full h-full"
                              />
                            </div>
                            <span className="text-sm font-bold text-on-surface tracking-tight group-hover:text-white transition-colors">
                              {opponent || 'Unknown'}
                            </span>
                          </button>
                        )}
                      </td>
                      <td className="bg-surface-container py-5 pr-6 rounded-r-xl border-y border-r border-outline-variant/10 group-hover:border-primary-container/20 text-center">
                        <div className="flex items-center justify-center gap-2">
                          {result === 'win' ? (
                            <CheckCircle2
                              className="text-primary-container drop-shadow-[0_0_8px_#00f2ff]"
                              size={16}
                            />
                          ) : result === 'loss' ? (
                            <XCircle className="text-red-400 drop-shadow-[0_0_8px_#f87171]" size={16} />
                          ) : (
                            <MinusCircle className="text-on-surface-variant" size={16} />
                          )}
                          <span
                            className={cn(
                              'font-display font-black text-sm tracking-widest uppercase',
                              result === 'win' && 'text-primary-container neon-text-cyan',
                              result === 'loss' && 'text-red-400',
                              result === 'draw' && 'text-on-surface-variant',
                            )}
                          >
                            {result}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="mt-auto pt-10 flex flex-col sm:flex-row items-center justify-between gap-6 border-t border-outline-variant/10">
          <span className="text-[10px] font-mono text-on-surface-variant uppercase tracking-[0.2em] font-bold">
            Showing {matches.length === 0 ? 0 : pageStart + 1}–
            {Math.min(matches.length, pageStart + PAGE_SIZE)} of {matches.length} matches
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="w-10 h-10 flex items-center justify-center rounded-lg glass-panel hover:bg-primary-container hover:text-black transition-all group disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-on-surface-variant"
              aria-label="Previous page"
            >
              <ChevronLeft
                className="group-hover:-translate-x-0.5 transition-transform"
                size={20}
              />
            </button>
            <div className="w-10 h-10 flex items-center justify-center rounded-lg bg-primary-container text-black font-black font-display text-sm tracking-tight shadow-[0_0_15px_rgba(0,242,255,0.4)]">
              {page}
            </div>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="w-10 h-10 flex items-center justify-center rounded-lg glass-panel hover:bg-primary-container hover:text-black transition-all group disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-on-surface-variant"
              aria-label="Next page"
            >
              <ChevronRight
                className="group-hover:translate-x-0.5 transition-transform"
                size={20}
              />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
