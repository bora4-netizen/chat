import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { Logo } from '../components/Logo';

export function ResetPasswordPage() {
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
    <div className="min-h-[100dvh] bg-[#F8FAFC] px-4 py-6 dark:bg-[#0F172A] sm:py-10">
      <div className="mx-auto max-w-md">
        <div className="card p-6 sm:p-8">
          <Logo />
          <h2 className="mt-8 text-2xl font-bold">Choose a new password</h2>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Your new password must be at least 8 characters.</p>
          {message && <div className="mt-6 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700 dark:bg-green-950/40 dark:text-green-300">{message}</div>}
          {error && <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
          {!message && (
            <form onSubmit={onSubmit} className="mt-8 space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-medium">New password</label>
                <input className="input" type="password" value={password} onChange={e => setPassword(e.target.value)} minLength={8} required />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium">Confirm password</label>
                <input className="input" type="password" value={confirm} onChange={e => setConfirm(e.target.value)} minLength={8} required />
              </div>
              <button className="btn-primary w-full" disabled={loading || !token}>{loading ? 'Updating...' : 'Update password'}</button>
              {!token && <p className="text-xs text-amber-600">Missing reset token. Use the link from your reset email.</p>}
            </form>
          )}
          <p className="mt-6 text-center text-sm"><Link to="/login" className="font-semibold text-bora-600">Back to sign in</Link></p>
        </div>
      </div>
    </div>
  );
}
