import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  LogOut,
  Package,
  QrCode,
  Settings,
  Store,
} from 'lucide-react';
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom';
import {
  apiFetch,
  bindMerchantSessionListener,
  getMerchantSession,
  logoutMerchantSession,
  MerchantSession,
  refreshMerchantCookie,
  setMerchantSession,
} from './lib/api';
import { AuthMerchantPage } from './pages/AuthMerchantPage';
import { ListingsPage } from './pages/ListingsPage';
import { OverviewAnalyticsPage } from './pages/OverviewAnalyticsPage';
import { ScannerOrdersPage } from './pages/ScannerOrdersPage';
import { StoreSettingsPage } from './pages/StoreSettingsPage';

export function App() {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [session, setSession] = useState<MerchantSession | null>(() =>
    getMerchantSession(),
  );
  const [profile, setProfile] = useState<any>(null);

  useEffect(() => {
    bindMerchantSessionListener((next) => setSession(next));
    void refreshMerchantCookie().finally(() => setBootstrapping(false));
    return () => bindMerchantSessionListener(() => {});
  }, []);

  const loadProfile = async () => {
    if (!session) return;
    try {
      const p = await apiFetch('/merchant/me');
      setProfile(p);
    } catch {
      setProfile(null);
    }
  };

  useEffect(() => {
    void loadProfile();
  }, [session]);

  if (bootstrapping) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 text-xs font-semibold text-stone-500">
        Restoring merchant session...
      </div>
    );
  }

  if (!session) {
    return (
      <AuthMerchantPage
        onAuth={(s) => {
          setMerchantSession(s);
          setSession(s);
        }}
      />
    );
  }

  const verificationStatus =
    profile?.merchant?.verificationStatus ??
    session.user.merchantVerificationStatus ??
    'PENDING';

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
      isActive
        ? 'bg-emerald-800 text-white'
        : 'text-stone-600 hover:bg-stone-100'
    }`;

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-stone-50">
        <header className="border-b border-stone-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-900 text-amber-300">
                <Store className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-stone-900">
                  {profile?.merchant?.businessName ?? 'Dezzlr Merchant'}
                </div>
                <div className="text-[11px] text-stone-500">
                  {session.user.fullName} · {session.user.role} · Direct-Pay Pickup Portal
                </div>
              </div>
            </div>

            <nav className="flex flex-wrap items-center gap-1">
              <NavLink to="/" end className={linkClass}>
                <BarChart3 className="h-4 w-4" /> Overview
              </NavLink>
              <NavLink to="/listings" className={linkClass}>
                <Package className="h-4 w-4" /> Listings
              </NavLink>
              <NavLink to="/scan" className={linkClass}>
                <QrCode className="h-4 w-4" /> QR Scan & Orders
              </NavLink>
              {session.user.role === 'MERCHANT_OWNER' && (
                <NavLink to="/store" className={linkClass}>
                  <Settings className="h-4 w-4" /> Store, KYC & Staff
                </NavLink>
              )}
              <button
                type="button"
                onClick={() => void logoutMerchantSession()}
                className="ml-2 inline-flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-100"
              >
                <LogOut className="h-3.5 w-3.5" /> Logout
              </button>
            </nav>
          </div>
        </header>

        <main className="mx-auto max-w-6xl space-y-5 p-4">
          {verificationStatus !== 'VERIFIED' && (
            <div className="flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
              <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <strong>Account Verification Status: {verificationStatus}.</strong>{' '}
                Upload your FSSAI certificate and ID proof in{' '}
                <strong>Store, KYC & Staff</strong>. Admin verification and active FSSAI
                validity are required before listings can go live.
              </div>
            </div>
          )}

          <Routes>
            <Route path="/" element={<OverviewAnalyticsPage />} />
            <Route
              path="/listings"
              element={
                <ListingsPage
                  locations={profile?.locations ?? []}
                  verificationStatus={verificationStatus}
                />
              }
            />
            <Route path="/scan" element={<ScannerOrdersPage />} />
            <Route
              path="/store"
              element={
                profile ? (
                  <StoreSettingsPage profile={profile} onReload={loadProfile} />
                ) : (
                  <div className="h-32 animate-pulse rounded-2xl bg-white" />
                )
              }
            />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}
