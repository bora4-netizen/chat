import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { Logo } from '../components/Logo';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [devLink, setDevLink] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setMessage(''); setDevLink('');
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
    <div className="min-h-[100dvh] bg-[#F8FAFC] px-4 py-6 dark:bg-[#0F172A] sm:py-10">
      <div className="mx-auto max-w-md">
        <div className="card p-6 sm:p-8">
          <Logo />
          <h2 className="mt-8 text-2xl font-bold">Reset your password</h2>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">Enter your email and we'll generate a reset link.</p>
          {message && <div className="mt-6 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700 dark:border-green-900/50 dark:bg-green-950/40 dark:text-green-300">{message}</div>}
          {devLink && <div className="mt-3 rounded-xl border border-bora-200 bg-bora-50 px-4 py-3 text-sm text-bora-800 dark:border-bora-900/50 dark:bg-bora-950/30 dark:text-bora-200">Dev reset link: <a className="underline break-all" href={devLink}>{devLink}</a></div>}
          {error && <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
          <form onSubmit={onSubmit} className="mt-8 space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium">Email</label>
              <input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
            </div>
            <button className="btn-primary w-full" disabled={loading}>{loading ? 'Sending...' : 'Send reset link'}</button>
          </form>
          <p className="mt-6 text-center text-sm"><Link to="/login" className="font-semibold text-bora-600">Back to sign in</Link></p>
        </div>
      </div>
    </div>
  );
}
