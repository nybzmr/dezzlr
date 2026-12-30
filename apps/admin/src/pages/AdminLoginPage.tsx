import { useState } from 'react';
import { Shield } from 'lucide-react';
import { AsyncButton } from '@dezzlr/shared-ui';
import { AdminSession, ApiError, apiFetch } from '../lib/api';

export function AdminLoginPage({
  onLogin,
}: {
  onLogin: (session: AdminSession) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const loginWith = async (em: string, pw: string) => {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<AdminSession>('/auth/login', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ email: em.trim(), password: pw, authenticatorCode: code || undefined }),
      });
      if (res.user.role !== 'ADMIN') {
        setError('Access denied: ADMIN role required.');
        return;
      }
      setPassword('');
      onLogin(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed');
    } finally {
      setCode('');
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F6F1E7] p-4">
      <div className="w-full max-w-md rounded-3xl border border-[#E4DDD0] bg-white p-6 shadow-md">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0B5D3B] text-[#F3C64F]">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-[#18221D]">
              Dezzlr Operations Console
            </h1>
            <p className="text-xs text-stone-500">
              KYC verification, payouts, moderation & dispute governance
            </p>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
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
            disabled={loading}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Admin Email"
            className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 disabled:opacity-60"
          />
          <input
            type="password"
            required
            disabled={loading}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 disabled:opacity-60"
          />
          <input
            aria-label="Authenticator code"
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            disabled={loading}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="6-digit authenticator code"
            className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 disabled:opacity-60"
          />
          <AsyncButton
            type="submit"
            busy={loading}
            busyLabel="Signing in..."
            className="w-full rounded-xl bg-[#0B5D3B] py-2.5 font-bold text-white hover:bg-[#084A2E]"
          >
            Sign in to Admin
          </AsyncButton>
        </form>
      </div>
    </div>
  );
}
