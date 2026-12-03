import { useState } from 'react';
import { LogOut, UserCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch, StoredSession } from '../lib/api';

export function AuthPage() {
  const { session, setSession, logout } = useAuthCart();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (session) {
    return (
      <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-100 text-emerald-800">
            <UserCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-extrabold text-stone-900">
              {session.user.fullName}
            </div>
            <div className="text-xs text-stone-500">{session.user.email}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 py-2.5 text-xs font-bold text-red-700"
        >
          <LogOut className="h-4 w-4" /> Sign Out
        </button>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const path = mode === 'login' ? '/auth/login' : '/auth/register/customer';
      const payload =
        mode === 'login'
          ? { email, password }
          : { email, password, fullName, phone: phone || undefined };
      const res = await apiFetch<StoredSession>(path, {
        method: 'POST',
        auth: false,
        body: JSON.stringify(payload),
      });
      setSession(res);
      navigate('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  const quickDemo = async () => {
    setEmail('customer@dezzlr.local');
    setPassword('CustomerPass123!');
    const res = await apiFetch<StoredSession>('/auth/login', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({
        email: 'customer@dezzlr.local',
        password: 'CustomerPass123!',
      }),
    });
    setSession(res);
    navigate('/');
  };

  return (
    <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex rounded-xl bg-stone-100 p-1 text-xs font-bold">
        <button
          type="button"
          onClick={() => setMode('login')}
          className={`flex-1 rounded-lg py-2 ${
            mode === 'login' ? 'bg-white shadow-xs' : 'text-stone-500'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => setMode('register')}
          className={`flex-1 rounded-lg py-2 ${
            mode === 'register' ? 'bg-white shadow-xs' : 'text-stone-500'
          }`}
        >
          Create Account
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-red-50 p-2.5 text-xs text-red-700">{error}</div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3 text-sm">
        {mode === 'register' && (
          <>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full Name"
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5"
            />
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone (+91...)"
              className="w-full rounded-xl border border-stone-300 px-3 py-2.5"
            />
          </>
        )}
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email address"
          className="w-full rounded-xl border border-stone-300 px-3 py-2.5"
        />
        <input
          type="password"
          required
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password (min 8 chars)"
          className="w-full rounded-xl border border-stone-300 px-3 py-2.5"
        />
        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-emerald-800 py-3 text-sm font-bold text-white"
        >
          {submitting ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Register'}
        </button>
      </form>

      <div className="border-t border-stone-100 pt-3">
        <button
          type="button"
          onClick={() => void quickDemo()}
          className="w-full rounded-xl border border-emerald-300 bg-emerald-50 py-2 text-xs font-bold text-emerald-900"
        >
          Demo Login (Diya Sharma · customer@dezzlr.local)
        </button>
      </div>
    </div>
  );
}
