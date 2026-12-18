import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { Logo } from '../components/Logo';
import { useTheme } from '../context/ThemeContext';
import { Moon, Sun, ArrowLeft, KeyRound } from 'lucide-react';

export function ResetPasswordPage() {
  const { theme, toggle } = useTheme();
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setError(''); setMessage('');
    setLoading(true);
    try {
      const res = await api.post('/auth/reset-password', { token, password });
      setMessage(res.data.message || 'Password updated successfully.');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Reset failed.');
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
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20"><KeyRound size={22} /></div>
              <h1 className="mt-10 text-4xl font-bold leading-tight">Choose a strong new password.</h1>
              <p className="mt-4 max-w-md text-sm leading-6 text-indigo-100">Secure your account and get back to your conversations.</p>
            </div>
            <p className="relative text-sm text-indigo-100/90">Your new password must be at least 8 characters.</p>
          </div>
          <div className="p-6 sm:p-8 md:p-10">
            <div className="flex items-start justify-between gap-3">
              <Logo />
              <button onClick={toggle} className="btn-secondary inline-flex min-h-[44px] min-w-[44px] !px-3 !py-2" aria-label="Toggle theme">
                {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              </button>
            </div>
            <p className="mt-8 text-xs font-semibold uppercase tracking-[0.18em] text-bora-600 dark:text-bora-300">Secure your account</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900 dark:text-white">Set a new password</h2>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Your new password must be at least 8 characters.</p>
            {message && <div className="mt-6 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700 dark:border-green-900/50 dark:bg-green-950/40 dark:text-green-300">{message}</div>}
            {error && <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">{error}</div>}
            {!message && (
              <form onSubmit={onSubmit} className="mt-8 space-y-4">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">New password</label>
                  <input className="input" type="password" value={password} onChange={e => setPassword(e.target.value)} minLength={8} required />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-300">Confirm password</label>
                  <input className="input" type="password" value={confirm} onChange={e => setConfirm(e.target.value)} minLength={8} required />
                </div>
                <button className="btn-primary w-full" disabled={loading || !token}>{loading ? 'Updating...' : 'Update password'}</button>
                {!token && <p className="text-xs text-amber-600">Missing reset token. Use the link from your reset email.</p>}
              </form>
            )}
            <p className="mt-6 text-center text-sm">
              <Link to="/login" className="inline-flex items-center gap-2 font-semibold text-bora-600 hover:text-bora-700 dark:text-bora-300"><ArrowLeft size={14} /> Back to sign in</Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
