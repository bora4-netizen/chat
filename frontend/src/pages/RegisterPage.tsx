import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Logo } from '../components/Logo';
import { WifiOff } from 'lucide-react';

export function RegisterPage() {
  const { register } = useAuth();
  const nav = useNavigate();
  const [form, setForm] = useState({ displayName: '', username: '', email: '', phone: '', password: '' });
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

  function set<K extends keyof typeof form>(key: K, val: string) { setForm(f => ({ ...f, [key]: val })); }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!navigator.onLine) { setError('You are offline. Connect to the internet to create an account.'); return; }
    setLoading(true);
    try {
      await register(form);
      nav('/');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-bora-50 via-white to-slate-100 px-4 py-6 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900 sm:py-10">
      <div className="mx-auto max-w-2xl">
        <div className="card p-5 sm:p-8 md:p-10">
          <Logo />
          <h2 className="mt-8 text-2xl font-bold">Create your BORA account</h2>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Join BORA Messenger and start chatting securely.</p>

          {!online && (
            <div className="mt-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              <WifiOff size={18} className="mt-0.5 shrink-0" />
              <div><span className="font-medium">You're offline.</span> An internet connection is needed to create an account.</div>
            </div>
          )}
          {error && <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">{error}</div>}

          <form onSubmit={onSubmit} className="mt-8 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-sm font-medium">Full name</label>
              <input className="input" value={form.displayName} onChange={e => set('displayName', e.target.value)} placeholder="Your name" required />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium">Username</label>
              <input className="input" value={form.username} onChange={e => set('username', e.target.value)} placeholder="bora_user" required />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium">Phone number</label>
              <input className="input" value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="+855..." required />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-sm font-medium">Email</label>
              <input className="input" type="email" value={form.email} onChange={e => set('email', e.target.value)} placeholder="you@example.com" required />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-sm font-medium">Password</label>
              <input className="input" type="password" value={form.password} onChange={e => set('password', e.target.value)} placeholder="At least 8 characters" minLength={8} required />
            </div>
            <div className="sm:col-span-2 mt-2">
              <button className="btn-primary w-full" disabled={loading}>{loading ? 'Creating account...' : 'Create account'}</button>
            </div>
          </form>

          <p className="mt-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Already have an account? <Link to="/login" className="font-semibold text-bora-600 hover:text-bora-700">Sign in</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
