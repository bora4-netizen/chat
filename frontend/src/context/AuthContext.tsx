import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { connectSocket, disconnectSocket } from '../lib/socket';
import type { User } from '../types';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (identifier: string, password: string) => Promise<void>;
  register: (data: { displayName: string; username: string; email: string; phone: string; password: string }) => Promise<void>;
  logout: () => void;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>(null as any);

const USER_CACHE_KEY = 'bora_user_cache';

function readCachedUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function writeCachedUser(user: User | null) {
  try {
    if (user) localStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_CACHE_KEY);
  } catch {
    /* ignore */
  }
}

function isNetworkError(err: any) {
  return !err?.response;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(() => readCachedUser());
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('bora_token'));
  const [loading, setLoading] = useState(true);

  async function refreshMe() {
    const res = await api.get('/auth/me');
    setUser(res.data.user);
    writeCachedUser(res.data.user);
  }

  useEffect(() => {
    (async () => {
      if (!token) { setLoading(false); return; }
      // Optimistically keep cached user so the app works offline immediately.
      const cached = readCachedUser();
      if (cached) setUser(cached);
      try {
        await refreshMe();
        if (navigator.onLine) connectSocket(token);
      } catch (err: any) {
        // Only clear session on explicit auth rejection. Network/server hiccups should keep the local session.
        if (err?.response?.status === 401) {
          localStorage.removeItem('bora_token');
          writeCachedUser(null);
          setToken(null);
          setUser(null);
        } else if (cached) {
          // Offline or transient error: keep cached session and continue.
          setUser(cached);
        } else {
          // No cached user and cannot verify; keep token but mark as logged out to be safe.
          setUser(null);
        }
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function login(identifier: string, password: string) {
    const res = await api.post('/auth/login', { identifier, password });
    localStorage.setItem('bora_token', res.data.token);
    writeCachedUser(res.data.user);
    setToken(res.data.token);
    setUser(res.data.user);
    connectSocket(res.data.token);
  }

  async function register(data: { displayName: string; username: string; email: string; phone: string; password: string }) {
    const res = await api.post('/auth/register', data);
    localStorage.setItem('bora_token', res.data.token);
    writeCachedUser(res.data.user);
    setToken(res.data.token);
    setUser(res.data.user);
    connectSocket(res.data.token);
  }

  function logout() {
    localStorage.removeItem('bora_token');
    writeCachedUser(null);
    setToken(null);
    setUser(null);
    disconnectSocket();
  }

  // Reconnect socket when coming back online (session stays local-first).
  useEffect(() => {
    if (!token) return;
    const onOnline = () => {
      connectSocket(token);
      refreshMe().catch(() => {});
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [token]);

  return <AuthContext.Provider value={{ user, token, loading, login, register, logout, refreshMe }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
