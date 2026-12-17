import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Logo } from '../components/Logo';
import { WifiOff } from 'lucide-react';

function formatCambodianLocalPhone(value: string) {
  // Keep digits only; user types local number (without +855).
  let digits = value.replace(/\D/g, '');
  // Handle pasted values like +85512345678 / 85512345678
  if (digits.startsWith('855') && digits.length > 9) digits = digits.slice(3);
  // Keep local digits (may include leading 0)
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
    <div className="min-h-[100dvh] bg-[#F8FAFC] px-4 py-6 dark:bg-[#0F172A] sm:py-10">
      <div className="mx-auto max-w-2xl">
        <div className="card p-6 sm:p-8 md:p-10">
          <Logo />
          <h2 className="mt-8 text-2xl font-bold">Create your Chattera account</h2>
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
              <label className="mb-1.5 block text-sm font-medium">Full name</label>
              <input className="input" value={form.displayName} onChange={e => set('displayName', e.target.value)} placeholder="Your name" required />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium">Username</label>
              <input className="input" value={form.username} onChange={e => set('username', e.target.value)} placeholder="chattera_user" required />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium">Phone number</label>
              <div className="flex min-h-[44px] items-stretch overflow-hidden rounded-xl border border-slate-200 bg-white transition focus-within:border-bora-500 focus-within:ring-4 focus-within:ring-bora-100 dark:border-slate-700 dark:bg-slate-900 dark:focus-within:ring-bora-900/40">
                <span className="inline-flex shrink-0 select-none items-center border-r border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300" aria-label="Cambodia country code">
                  +855
                </span>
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
