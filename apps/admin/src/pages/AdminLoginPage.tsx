import { useState } from 'react';
import { Shield } from 'lucide-react';
import { AdminSession, ApiError, apiFetch } from '../lib/api';

export function AdminLoginPage({
  onLogin,
}: {
  onLogin: (session: AdminSession) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const loginWith = async (em: string, pw: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<AdminSession>('/auth/login', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ email: em, password: pw }),
      });
      if (res.user.role !== 'ADMIN') {
        setError('Access denied: ADMIN role required.');
        return;
      }
      onLogin(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-stone-100 p-4">
      <div className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-6 shadow-md">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-stone-900 text-amber-400">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-stone-900">
              Dezzlr Admin Console
            </h1>
            <p className="text-xs text-stone-500">
              KYC verification, moderation, refunds & audit governance
            </p>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl bg-red-50 p-3 text-xs text-red-700">
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loginWith(email, password);
          }}
          className="mt-4 space-y-3 text-sm"
        >
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Admin Email"
            className="w-full rounded-xl border border-stone-300 px-3 py-2.5"
          />
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            className="w-full rounded-xl border border-stone-300 px-3 py-2.5"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-stone-900 py-2.5 font-bold text-white"
          >
            {loading ? 'Signing in...' : 'Sign In to Admin'}
          </button>
        </form>

        <p className="mt-3 text-center text-[11px] text-stone-500">
          Admin password resets are restricted to platform ops via{' '}
          <code className="rounded bg-stone-100 px-1 py-0.5 font-mono">
            db:reset-admin-password
          </code>
          .
        </p>

        {import.meta.env.DEV && (
          <div className="mt-4 border-t border-stone-100 pt-3">
            <button
              type="button"
              onClick={() => void loginWith('admin@dezzlr.local', 'AdminPass123!')}
              className="w-full rounded-xl border border-stone-300 bg-stone-50 py-2 text-xs font-bold text-stone-800"
            >
              Demo Admin Login (Dev Only)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
