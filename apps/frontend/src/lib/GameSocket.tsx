import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { getToken } from './api';
import { useAuth } from '../auth/AuthContext';

export type ServerMessage = {
  action: string;
  [key: string]: unknown;
};

export interface CurrentMatch {
  roomId: string;
  side: 'X' | 'O';
  playerX: string;
  playerO: string;
  mode: 'pvp_online';
  ranked: boolean;
  /** Player who is _not_ this client. Useful for display. */
  opponent: string;
}

type Listener = (msg: ServerMessage) => void;

interface GameSocketContextValue {
  ready: boolean;
  error: string | null;
  /** Send a JSON message. Returns false if the socket isn't open yet. */
  send: (msg: object) => boolean;
  /** Subscribe to every server message. Returns an unsubscribe function. */
  subscribe: (listener: Listener) => () => void;
  /** The current active online match (set when a game_start / matched arrives). */
  currentMatch: CurrentMatch | null;
  setCurrentMatch: (m: CurrentMatch | null) => void;
}

const GameSocketContext = createContext<GameSocketContextValue | null>(null);

export function GameSocketProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentMatch, setCurrentMatch] = useState<CurrentMatch | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const listenersRef = useRef<Set<Listener>>(new Set());
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const sendQueueRef = useRef<string[]>([]);
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = user?.user_id ?? null;

  const flushQueue = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    while (sendQueueRef.current.length > 0) {
      const payload = sendQueueRef.current.shift()!;
      ws.send(payload);
    }
  }, []);

  const send = useCallback((msg: object) => {
    const payload = JSON.stringify(msg);
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
      return true;
    }
    // Queue while we're still connecting / authenticating.
    sendQueueRef.current.push(payload);
    return false;
  }, []);

  const subscribe = useCallback((listener: Listener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  // Tear down any existing connection.
  const closeSocket = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      try {
        ws.close();
      } catch {
        // ignore
      }
    }
    setReady(false);
  }, []);

  // Open a connection (and authenticate it).
  const openSocket = useCallback(() => {
    const token = getToken();
    if (!token || !userIdRef.current) return;

    closeSocket();

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      reconnectAttemptsRef.current = 0;
      ws.send(JSON.stringify({ action: 'auth', token }));
    };

    ws.onmessage = (evt) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(evt.data) as ServerMessage;
      } catch {
        return;
      }
      if (msg.action === 'auth_ok') {
        setReady(true);
        setError(null);
        flushQueue();
      } else if (msg.action === 'auth_error') {
        setError('Authentication failed.');
      }
      // Capture the active match so other pages can read it after navigation.
      if (msg.action === 'game_start' && msg.mode !== 'vs_ai') {
        setCurrentMatch({
          roomId: String(msg.room_id ?? ''),
          side: (msg.side as 'X' | 'O') || 'X',
          playerX: String(msg.player_x ?? ''),
          playerO: String(msg.player_o ?? ''),
          mode: 'pvp_online',
          ranked: !!msg.ranked,
          opponent: String(msg.opponent ?? ''),
        });
      } else if (msg.action === 'matched') {
        // For matched, we only know our side + opponent name; player_x/o
        // names are filled in once Arena receives the subsequent game_start.
        const side = (msg.side as 'X' | 'O') || 'X';
        const opponent = String(msg.opponent ?? '');
        setCurrentMatch({
          roomId: String(msg.room_id ?? ''),
          side,
          playerX: side === 'X' ? (user?.username ?? 'You') : opponent,
          playerO: side === 'O' ? (user?.username ?? 'You') : opponent,
          mode: 'pvp_online',
          ranked: !!msg.ranked,
          opponent,
        });
      }
      // Fan out to subscribers.
      listenersRef.current.forEach((l) => {
        try {
          l(msg);
        } catch (err) {
          console.error('[GameSocket] listener threw', err);
        }
      });
    };

    ws.onerror = () => {
      setError('Connection error.');
    };

    ws.onclose = () => {
      setReady(false);
      wsRef.current = null;
      // Only auto-reconnect while we still have a logged-in user.
      if (!userIdRef.current) return;
      const attempt = Math.min(reconnectAttemptsRef.current, 5);
      const delay = Math.min(1000 * 2 ** attempt, 10_000);
      reconnectAttemptsRef.current = attempt + 1;
      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        if (userIdRef.current) openSocket();
      }, delay);
    };
  }, [closeSocket, flushQueue, user?.username]);

  // Connect when authenticated, disconnect on logout.
  useEffect(() => {
    if (user) {
      openSocket();
    } else {
      closeSocket();
      setCurrentMatch(null);
      sendQueueRef.current = [];
    }
    return () => {
      // Don't close on every render — only when the user reference truly
      // changes. React strict mode will fire this once in development; the
      // reconnect handler will recover.
    };
  }, [user, openSocket, closeSocket]);

  const value = useMemo<GameSocketContextValue>(
    () => ({ ready, error, send, subscribe, currentMatch, setCurrentMatch }),
    [ready, error, send, subscribe, currentMatch],
  );

  return (
    <GameSocketContext.Provider value={value}>
      {children}
    </GameSocketContext.Provider>
  );
}

export function useGameSocket(): GameSocketContextValue {
  const ctx = useContext(GameSocketContext);
  if (!ctx) {
    throw new Error('useGameSocket must be used inside <GameSocketProvider>');
  }
  return ctx;
}
