/**
 * Thin REST helper for the FastAPI backend.
 *
 * - In dev: Vite proxies /api -> http://localhost:8000.
 * - In prod: the same FastAPI app serves the React bundle, so relative paths Just Work.
 * - VITE_API_BASE_URL can be set to override the base (useful for split deploys).
 */
const BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

const TOKEN_KEY = 'caro_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  const text = await res.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }

  if (!res.ok) {
    const detail =
      (payload && typeof payload === 'object' && 'detail' in payload
        ? String((payload as { detail: unknown }).detail)
        : null) ?? (typeof payload === 'string' ? payload : 'Request failed');
    throw new ApiError(res.status, detail);
  }

  return payload as T;
}

export const api = {
  get: <T>(path: string) => apiFetch<T>(path),
  post: <T>(path: string, body?: unknown) =>
    apiFetch<T>(path, {
      method: 'POST',
      body: body == null ? undefined : JSON.stringify(body),
    }),
};

export interface AuthUser {
  user_id: string;
  username: string;
  email?: string | null;
  rating?: number;
  avatar_url?: string | null;
}

export interface LoginResponse extends AuthUser {
  token: string;
}

export interface UserStats {
  wins: number;
  losses: number;
  draws: number;
}

export interface ProfileResponse {
  user_id: string;
  username: string;
  email?: string | null;
  rating: number;
  stats: UserStats;
  avatar_url?: string | null;
  created_at?: string;
}

export interface LeaderboardEntry {
  rank: number;
  user_id: string;
  username: string;
  rating: number;
  stats: UserStats;
  avatar_url?: string | null;
}

export interface MatchHistoryEntry {
  match_id: string;
  mode?: 'vs_ai' | 'pvp_online' | null;
  player_x: string;
  player_o: string;
  opponent?: string | null;
  opponent_avatar_url?: string | null;
  winner?: string | null;
  winner_name?: string | null;
  outcome: 'win' | 'loss' | 'draw';
  status: string;
  ranked: boolean;
  elo_change_x: number;
  elo_change_o: number;
  start_time?: string | null;
  end_time?: string | null;
}
