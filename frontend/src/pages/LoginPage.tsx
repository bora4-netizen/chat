import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Logo } from '../components/Logo';
import { useTheme } from '../context/ThemeContext';
import { Moon, Sun, WifiOff, Shield, Zap, MessageCircle } from 'lucide-react';

export function LoginPage() {
  const { login } = useAuth();
  const { theme, toggle } = useTheme();
  const nav = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [online, setOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!navigator.onLine) {
      setError('You are offline. Connect to the internet to sign in for the first time.');
      return;
    }
    if (identifier.includes('@') && !/^[a-zA-Z0-9._%+-]+@gmail\.com$/i.test(identifier.trim())) {
      setError('Please use a valid Gmail address (example@gmail.com).');
      return;
    }
    setLoading(true);
    try {
      await login(identifier, password);
      nav('/');
    } catch (err: any) {
      setError(err?.response?.data?.message || (err?.message?.includes('Network') ? 'Network error. Please check your connection.' : 'Login failed. Please try again.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] px-4 py-6 sm:py-10">
      <div className="mx-auto flex min-h-[calc(100dvh-3rem)] max-w-6xl items-center justify-center">
        <div className="grid w-full max-w-5xl overflow-hidden rounded-3xl border border-slate-200/80 bg-white/95 shadow-panel backdrop-blur dark:border-slate-800/80 dark:bg-[#151C2E] lg:grid-cols-2">
          <div className="relative hidden overflow-hidden bg-gradient-to-br from-bora-600 via-violet-500 to-accent-500 p-10 text-white lg:flex lg:flex-col lg:justify-between">
            <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
            <div className="absolute -bottom-20 -left-10 h-64 w-64 rounded-full bg-cyan-300/20 blur-3xl" />
            <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, white 1px, transparent 0)', backgroundSize: '26px 26px' }} />
            <div className="relative">
              <div className="flex items-center gap-3">
                <div className="h-11 w-11 rounded-2xl bg-white/15 p-2 ring-1 ring-white/20 backdrop-blur">
                  <svg viewBox="0 0 24 24" fill="none" className="h-full w-full"><path d="M4 7.5A3.5 3.5 0 0 1 7.5 4h9A3.5 3.5 0 0 1 20 7.5V13a3.5 3.5 0 0 1-3.5 3.5H9l-4 3.5V16.5A3.5 3.5 0 0 1 4 13V7.5Z" fill="currentColor" /></svg>
                </div>
                <span className="text-2xl font-bold tracking-tight">Chattera</span>
              </div>
              <p className="mt-14 inline-flex rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/90 ring-1 ring-white/15">A calmer, smarter way to stay connected</p>
              <h1 className="mt-5 text-4xl font-bold leading-tight">Messaging that feels effortless.</h1>
              <p className="mt-4 max-w-md text-sm leading-6 text-indigo-100">Real-time chats, calls, and shared moments in a clean, secure space designed for everyday conversations.</p>
            </div>
            <div className="relative space-y-3 text-sm text-indigo-100">
              <div className="flex items-center gap-3"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15"><MessageCircle size={15} /></span> Real-time messaging with presence & read status</div>
              <div className="flex items-center gap-3"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15"><Zap size={15} /></span> Fast, responsive experience on desktop and mobile</div>
              <div className="flex items-center gap-3"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15"><Shield size={15} /></span> Secure sign-in and private conversations</div>
            </div>
          </div>
          <div className="p-6 sm:p-8 md:p-10">
            <div className="flex items-start justify-between gap-3">
              <Logo />
              <button onClick={toggle} className="btn-secondary inline-flex min-h-[44px] min-w-[44px] !px-3 !py-2" aria-label="Toggle theme">
                {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              </button>
            </div>
            <div className="mt-8 sm:mt-10">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-bora-600 dark:text-bora-300">Welcome back</p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">Sign in to Chattera</h2>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Continue your conversations where you left off.</p>
            </div>

            {!online && (
              <div className="mt-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <WifiOff size={18} className="mt-0.5 shrink-0" />
                <div><span className="font-medium">You're offline.</span> You can use Chattera after signing in once while online.</div>
              </div>
            )}
            {error && <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">{error}</div>}

            <form onSubmit={onSubmit} className="mt-8 space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">Gmail, username, or phone</label>
                <input className="input" value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder="you@gmail.com" autoComplete="username" required />
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">If using email, enter a real Gmail address.</p>
              </div>
              <div>
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Password</label>
                  <Link to="/forgot-password" className="text-sm font-medium text-bora-600 hover:text-bora-700 dark:text-bora-300">Forgot password?</Link>
                </div>
                <input className="input" type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" autoComplete="current-password" required />
              </div>
              <button className="btn-primary w-full" disabled={loading}>{loading ? 'Signing in...' : 'Sign in'}</button>
            </form>

            <p className="mt-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Don't have an account? <Link to="/register" className="font-semibold text-bora-600 hover:text-bora-700 dark:text-bora-300">Create one</Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
