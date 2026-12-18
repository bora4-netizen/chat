import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Logo } from '../components/Logo';
import { useTheme } from '../context/ThemeContext';
import { Moon, Sun, ArrowLeft, Mail } from 'lucide-react';

export function ForgotPasswordPage() {
  const { theme, toggle } = useTheme();
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [devLink, setDevLink] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setMessage(''); setDevLink('');
    if (!/^[a-zA-Z0-9._%+-]+@gmail\.com$/i.test(email.trim())) {
      setError('Please use a valid Gmail address (example@gmail.com).');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/auth/forgot-password', { email });
      setMessage(res.data.message || 'If the account exists, a reset link was created.');
      if (res.data.devResetLink) setDevLink(res.data.devResetLink);
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[var(--bg)] px-4 py-6 sm:py-10">
      <div className="mx-auto flex min-h-[calc(100dvh-3rem)] max-w-5xl items-center justify-center">
        <div className="grid w-full max-w-4xl overflow-hidden rounded-3xl border border-slate-200/80 bg-white/95 shadow-panel backdrop-blur dark:border-slate-800/80 dark:bg-[#151C2E] lg:grid-cols-2">
          <div className="relative hidden overflow-hidden bg-gradient-to-br from-bora-600 via-violet-500 to-accent-500 p-10 text-white lg:flex lg:flex-col lg:justify-between">
            <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10 blur-2xl" />
            <div className="relative">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20"><Mail size={22} /></div>
              <h1 className="mt-10 text-4xl font-bold leading-tight">Reset access, securely.</h1>
              <p className="mt-4 max-w-md text-sm leading-6 text-indigo-100">We’ll help you get back into your account with a secure password reset link.</p>
            </div>
            <p className="relative text-sm text-indigo-100/90">Tip: use the email address associated with your Chattera account.</p>
          </div>
          <div className="p-6 sm:p-8 md:p-10">
            <div className="flex items-start justify-between gap-3">
              <Logo />
              <button onClick={toggle} className="btn-secondary inline-flex min-h-[44px] min-w-[44px] !px-3 !py-2" aria-label="Toggle theme">
                {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              </button>
            </div>
            <p className="mt-8 text-xs font-semibold uppercase tracking-[0.18em] text-bora-600 dark:text-bora-300">Account recovery</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">Reset your password</h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Enter your email and we'll generate a reset link.</p>
            {message && <div className="mt-6 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700 dark:border-green-900/50 dark:bg-green-950/40 dark:text-green-300">{message}</div>}
            {devLink && <div className="mt-3 rounded-xl border border-bora-200 bg-bora-50 px-4 py-3 text-sm text-bora-800 dark:border-bora-900/50 dark:bg-bora-950/30 dark:text-bora-200">Dev reset link: <a className="underline break-all" href={devLink}>{devLink}</a></div>}
            {error && <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">{error}</div>}
            <form onSubmit={onSubmit} className="mt-8 space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">Gmail address</label>
                <input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="you@gmail.com" required />
              </div>
              <button className="btn-primary w-full" disabled={loading}>{loading ? 'Sending...' : 'Send reset link'}</button>
            </form>
            <p className="mt-6 text-center text-sm">
              <Link to="/login" className="inline-flex items-center gap-2 font-semibold text-bora-600 hover:text-bora-700 dark:text-bora-300"><ArrowLeft size={14} /> Back to sign in</Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
