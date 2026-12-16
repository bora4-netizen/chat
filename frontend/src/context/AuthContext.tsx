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

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('bora_token'));
  const [loading, setLoading] = useState(true);

  async function refreshMe() {
    const res = await api.get('/auth/me');
    setUser(res.data.user);
  }

  useEffect(() => {
    (async () => {
      if (!token) { setLoading(false); return; }
      try {
        await refreshMe();
        connectSocket(token);
      } catch {
        localStorage.removeItem('bora_token');
        setToken(null);
        setUser(null);
      } finally {
        setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function login(identifier: string, password: string) {
    const res = await api.post('/auth/login', { identifier, password });
    localStorage.setItem('bora_token', res.data.token);
    setToken(res.data.token);
    setUser(res.data.user);
    connectSocket(res.data.token);
  }

  async function register(data: { displayName: string; username: string; email: string; phone: string; password: string }) {
    const res = await api.post('/auth/register', data);
    localStorage.setItem('bora_token', res.data.token);
    setToken(res.data.token);
    setUser(res.data.user);
    connectSocket(res.data.token);
  }

  function logout() {
    localStorage.removeItem('bora_token');
    setToken(null);
    setUser(null);
    disconnectSocket();
  }

  return <AuthContext.Provider value={{ user, token, loading, login, register, logout, refreshMe }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
