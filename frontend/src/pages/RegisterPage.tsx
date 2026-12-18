import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Logo } from '../components/Logo';
import { useTheme } from '../context/ThemeContext';
import { Moon, Sun, WifiOff, UserPlus, Shield, Sparkles } from 'lucide-react';

function formatCambodianLocalPhone(value: string) {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('855') && digits.length > 9) digits = digits.slice(3);
  return digits.slice(0, 10);
}

function toInternationalCambodianPhone(localValue: string) {
  let digits = localValue.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = digits.slice(1);
  return `+855${digits}`;
}

function isValidCambodianLocalPhone(localValue: string) {
  const digits = localValue.replace(/\D/g, '');
  const normalized = digits.startsWith('0') ? digits.slice(1) : digits;
  return /^\d{8,9}$/.test(normalized);
}

export function RegisterPage() {
  const { register } = useAuth();
  const { theme, toggle } = useTheme();
  const nav = useNavigate();
  const [form, setForm] = useState({ displayName: '', username: '', email: '', phoneLocal: '', password: '' });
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
    if (!/^[a-zA-Z0-9._%+-]+@gmail\.com$/i.test(form.email.trim())) {
      setError('Please use a valid Gmail address (example@gmail.com).');
      return;
    }
    if (!isValidCambodianLocalPhone(form.phoneLocal)) {
      setError('Please enter a valid Cambodian phone number (8–9 digits).');
      return;
    }
    setLoading(true);
    try {
      await register({
        displayName: form.displayName,
        username: form.username,
        email: form.email,
        phone: toInternationalCambodianPhone(form.phoneLocal),
        password: form.password,
      });
      nav('/');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] px-4 py-6 sm:py-10">
      <div className="mx-auto max-w-6xl">
        <div className="grid overflow-hidden rounded-3xl border border-slate-200/80 bg-white/95 shadow-panel backdrop-blur dark:border-slate-800/80 dark:bg-[#151C2E] lg:grid-cols-[1.05fr_1.4fr]">
          <div className="relative hidden overflow-hidden bg-gradient-to-br from-bora-600 via-violet-500 to-accent-500 p-10 text-white lg:flex lg:flex-col lg:justify-between">
            <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
            <div className="absolute -bottom-20 -left-10 h-64 w-64 rounded-full bg-cyan-300/20 blur-3xl" />
            <div className="relative">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20"><UserPlus size={22} /></div>
              <p className="mt-10 inline-flex rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-white/90 ring-1 ring-white/15">Join Chattera</p>
              <h1 className="mt-5 text-4xl font-bold leading-tight">Create space for better conversations.</h1>
              <p className="mt-4 max-w-md text-sm leading-6 text-indigo-100">Set up your account in minutes and start connecting with friends, groups, and calls in one modern workspace.</p>
            </div>
            <div className="relative space-y-3 text-sm text-indigo-100">
              <div className="flex items-center gap-3"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15"><Sparkles size={15} /></span> Clean, modern messaging experience</div>
              <div className="flex items-center gap-3"><span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15"><Shield size={15} /></span> Your account stays protected with secure sign-in</div>
            </div>
          </div>

          <div className="p-6 sm:p-8 md:p-10">
            <div className="flex items-start justify-between gap-3">
              <Logo />
              <button onClick={toggle} className="btn-secondary inline-flex min-h-[44px] min-w-[44px] !px-3 !py-2" aria-label="Toggle theme">
                {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              </button>
            </div>
            <p className="mt-8 text-xs font-semibold uppercase tracking-[0.18em] text-bora-600 dark:text-bora-300">Get started</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">Create your account</h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Join Chattera and start chatting securely.</p>

            {!online && (
              <div className="mt-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                <WifiOff size={18} className="mt-0.5 shrink-0" />
                <div><span className="font-medium">You're offline.</span> An internet connection is needed to create an account.</div>
              </div>
            )}
            {error && <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">{error}</div>}

            <form onSubmit={onSubmit} className="mt-8 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">Full name</label>
                <input className="input" value={form.displayName} onChange={e => set('displayName', e.target.value)} placeholder="Your name" required />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">Username</label>
                <input className="input" value={form.username} onChange={e => set('username', e.target.value)} placeholder="chattera_user" autoComplete="username" required />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">Phone number</label>
                <div className="flex min-h-[46px] items-stretch overflow-hidden rounded-xl border border-slate-200/90 bg-white/90 transition focus-within:border-bora-500 focus-within:ring-4 focus-within:ring-bora-100 dark:border-slate-700/70 dark:bg-[#1B2438] dark:focus-within:ring-bora-900/40">
                  <span className="inline-flex shrink-0 select-none items-center border-r border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-600 dark:border-slate-700 dark:bg-[#24304A] dark:text-slate-300" aria-label="Cambodia country code">+855</span>
                  <input
                    className="w-full min-w-0 bg-transparent px-4 py-3 text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
                    value={form.phoneLocal}
                    onChange={e => set('phoneLocal', formatCambodianLocalPhone(e.target.value))}
                    placeholder="12 345 678"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    aria-label="Phone number without country code"
                    required
                  />
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">Cambodian number only. You can type with or without the leading 0.</p>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">Gmail address</label>
                <input className="input" type="email" value={form.email} onChange={e => set('email', e.target.value)} placeholder="you@gmail.com" autoComplete="email" required />
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">Use a real Gmail address (must end with @gmail.com).</p>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">Password</label>
                <input className="input" type="password" value={form.password} onChange={e => set('password', e.target.value)} placeholder="At least 8 characters" minLength={8} autoComplete="new-password" required />
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">Use at least 8 characters for a strong password.</p>
              </div>
              <div className="sm:col-span-2 mt-2">
                <button className="btn-primary w-full" disabled={loading}>{loading ? 'Creating account...' : 'Create account'}</button>
              </div>
            </form>

            <p className="mt-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Already have an account? <Link to="/login" className="font-semibold text-bora-600 hover:text-bora-700 dark:text-bora-300">Sign in</Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
