import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  api,
  getToken,
  setToken,
  type AuthUser,
  type LoginResponse,
  type ProfileResponse,
} from '../lib/api';

const USER_KEY = 'caro_user';

interface AuthState {
  user: AuthUser | null;
  loading: boolean;
}

interface AuthContextValue extends AuthState {
  login(identifier: string, password: string): Promise<void>;
  register(input: { email: string; username: string; password: string }): Promise<void>;
  logout(): void;
  refresh(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function persistUser(user: AuthUser | null) {
  if (user) {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(USER_KEY);
  }
}

function readPersistedUser(): AuthUser | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(() => ({
    user: getToken() ? readPersistedUser() : null,
    loading: false,
  }));

  const finalizeAuth = useCallback((response: LoginResponse) => {
    setToken(response.token);
    const user: AuthUser = {
      user_id: response.user_id,
      username: response.username,
      email: response.email ?? null,
      rating: response.rating,
      avatar_url: response.avatar_url ?? null,
    };
    persistUser(user);
    setState({ user, loading: false });
  }, []);

  const login = useCallback(
    async (identifier: string, password: string) => {
      setState((s) => ({ ...s, loading: true }));
      try {
        const res = await api.post<LoginResponse>('/api/login', {
          username: identifier,
          password,
        });
        finalizeAuth(res);
      } catch (err) {
        setState((s) => ({ ...s, loading: false }));
        throw err;
      }
    },
    [finalizeAuth],
  );

  const register = useCallback(
    async ({ email, username, password }: { email: string; username: string; password: string }) => {
      setState((s) => ({ ...s, loading: true }));
      try {
        const res = await api.post<LoginResponse>('/api/register', {
          email,
          username,
          password,
        });
        finalizeAuth(res);
      } catch (err) {
        setState((s) => ({ ...s, loading: false }));
        throw err;
      }
    },
    [finalizeAuth],
  );

  const logout = useCallback(() => {
    setToken(null);
    persistUser(null);
    setState({ user: null, loading: false });
  }, []);

  const refresh = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setState({ user: null, loading: false });
      return;
    }
    const cached = readPersistedUser();
    if (!cached) {
      setState({ user: null, loading: false });
      return;
    }
    try {
      const profile = await api.get<ProfileResponse>(
        `/api/profile/${encodeURIComponent(cached.username)}`,
      );
      const user: AuthUser = {
        user_id: profile.user_id,
        username: profile.username,
        email: profile.email ?? null,
        rating: profile.rating,
        avatar_url: profile.avatar_url ?? null,
      };
      persistUser(user);
      setState({ user, loading: false });
    } catch {
      // If the profile fetch fails we keep the cached identity so the user
      // is not bounced back to /login just because the backend hiccuped.
      setState({ user: cached, loading: false });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const value = useMemo<AuthContextValue>(
    () => ({ ...state, login, register, logout, refresh }),
    [state, login, register, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within <AuthProvider>');
  }
  return ctx;
}
