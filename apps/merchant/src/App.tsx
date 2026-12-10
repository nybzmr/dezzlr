import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Bell,
  Clock,
  Landmark,
  LogOut,
  Package,
  QrCode,
  Settings,
  Store,
} from 'lucide-react';
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom';
import { triggerOrderAlert } from './lib/alerts';
import {
  apiFetch,
  bindMerchantSessionListener,
  getMerchantSession,
  logoutMerchantSession,
  MerchantSession,
  refreshMerchantCookie,
  setMerchantSession,
} from './lib/api';
import { MerchantLocaleProvider, useMerchantI18n } from './lib/i18n';
import { AuthMerchantPage } from './pages/AuthMerchantPage';
import { ListingsPage } from './pages/ListingsPage';
import { NoShowsPage } from './pages/NoShowsPage';
import { OverviewAnalyticsPage } from './pages/OverviewAnalyticsPage';
import { PayoutsPage } from './pages/PayoutsPage';
import { ScannerOrdersPage } from './pages/ScannerOrdersPage';
import { StoreSettingsPage } from './pages/StoreSettingsPage';

interface ConfirmedOrderSummary {
  id: string;
  orderNumber: string;
  items?: Array<{ title: string; quantity: number }>;
}

function MerchantShell() {
  const { locale, toggleLocale, t } = useMerchantI18n();
  const [bootstrapping, setBootstrapping] = useState(true);
  const [session, setSession] = useState<MerchantSession | null>(() =>
    getMerchantSession(),
  );
  const [profile, setProfile] = useState<any>(null);

  const [confirmedCount, setConfirmedCount] = useState(0);
  const [pendingNoShowCount, setPendingNoShowCount] = useState(0);
  const [newOrderToast, setNewOrderToast] = useState<string | null>(null);
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );
  const knownConfirmedIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    bindMerchantSessionListener((next) => setSession(next));
    void refreshMerchantCookie().finally(() => setBootstrapping(false));
    return () => bindMerchantSessionListener(() => {});
  }, []);

  const loadProfile = useCallback(async () => {
    if (!session) return;
    try {
      const p = await apiFetch('/merchant/me');
      setProfile(p);
    } catch {
      setProfile(null);
    }
  }, [session]);

  useEffect(() => {
    if (!session) {
      setProfile(null);
      setConfirmedCount(0);
      setPendingNoShowCount(0);
      knownConfirmedIdsRef.current = null;
      document.title = 'Dezzlr Merchant';
      return;
    }
    void loadProfile();
  }, [session, loadProfile]);

  const currentStaffRole: string | null =
    session && profile?.staff
      ? (profile.staff.find((s: any) => s.userId === session.user.id)
          ?.staffRole ?? null)
      : null;

  const canManageFinance = Boolean(
    session &&
      (session.user.role === 'MERCHANT_OWNER' || currentStaffRole === 'MANAGER'),
  );

  // Poll CONFIRMED orders every 20 seconds for live audio + browser alerts & title count
  useEffect(() => {
    if (!session) return;
    let active = true;

    const pollConfirmedOrders = async () => {
      try {
        const list = await apiFetch<ConfirmedOrderSummary[]>(
          '/merchant/orders?status=CONFIRMED',
        );
        if (!active) return;
        setConfirmedCount(list.length);
        document.title = `(${list.length}) Dezzlr Merchant`;

        const currentIds = new Set(list.map((o) => o.id));
        if (knownConfirmedIdsRef.current === null) {
          knownConfirmedIdsRef.current = currentIds;
          return;
        }

        const newOrders = list.filter(
          (o) => !knownConfirmedIdsRef.current!.has(o.id),
        );
        knownConfirmedIdsRef.current = currentIds;

        if (newOrders.length > 0) {
          const first = newOrders[0]!;
          const summary =
            newOrders.length === 1
              ? first.orderNumber
              : `${first.orderNumber} +${newOrders.length - 1}`;
          setNewOrderToast(summary);
          await triggerOrderAlert({
            title: `New prepaid order: ${summary}`,
            body: `${list.length} order(s) ready for pickup.`,
          });
        }
      } catch {
        // Ignore transient poll errors
      }
    };

    void pollConfirmedOrders();
    const timer = setInterval(() => {
      void pollConfirmedOrders();
    }, 20_000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [session]);

  // Poll pending no-show count for nav badge when owner or MANAGER
  useEffect(() => {
    if (!session || !canManageFinance) {
      setPendingNoShowCount(0);
      return;
    }
    let active = true;

    const pollPendingNoShows = async () => {
      try {
        const res = await apiFetch<{ orders: unknown[] }>(
          '/merchant/no-shows?state=pending',
        );
        if (active) setPendingNoShowCount(res.orders.length);
      } catch {
        // Ignore transient errors
      }
    };

    void pollPendingNoShows();
    const timer = setInterval(() => {
      void pollPendingNoShows();
    }, 20_000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [session, canManageFinance]);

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

  const requestBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission().catch(() => 'denied');
    setNotifPerm(perm);
  };

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-stone-50">
        {/* Persistent Pickup Hours Alert Banner */}
        <div className="border-b border-emerald-900/20 bg-emerald-950 px-4 py-2 text-xs text-emerald-100">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <Clock className="h-3.5 w-3.5 text-amber-300" />
              <span>{t('keepTabOpenBanner')}</span>
              <span className="rounded-full bg-emerald-800 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                {t('readyOrdersPill')}: {confirmedCount}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {notifPerm === 'default' && (
                <button
                  type="button"
                  onClick={() => void requestBrowserNotifications()}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-extrabold text-emerald-950"
                >
                  <Bell className="h-3 w-3" /> {t('enableNotificationsBtn')}
                </button>
              )}
              {notifPerm === 'granted' && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-800 px-2 py-0.5 text-[11px] font-semibold text-emerald-200">
                  <Bell className="h-3 w-3" /> {t('notificationsEnabledBadge')}
                </span>
              )}
              <button
                type="button"
                onClick={toggleLocale}
                className="rounded-lg bg-emerald-800 px-2.5 py-1 text-[11px] font-bold text-amber-300"
              >
                {t('langToggle')}
              </button>
            </div>
          </div>
        </div>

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
                  {session.user.fullName} · {currentStaffRole ?? session.user.role} ·{' '}
                  {t('portalSubtitle')}
                </div>
              </div>
            </div>

            <nav className="flex flex-wrap items-center gap-1">
              <NavLink to="/" end className={linkClass}>
                <BarChart3 className="h-4 w-4" /> {t('navOverview')}
              </NavLink>
              <NavLink to="/listings" className={linkClass}>
                <Package className="h-4 w-4" /> {t('navListings')}
              </NavLink>
              <NavLink to="/scan" className={linkClass}>
                <QrCode className="h-4 w-4" /> {t('navScan')}
              </NavLink>
              {canManageFinance && (
                <>
                  <NavLink to="/no-shows" className={linkClass}>
                    <AlertTriangle className="h-4 w-4" /> {t('navNoShows')}
                    {pendingNoShowCount > 0 && (
                      <span className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                        {pendingNoShowCount}
                      </span>
                    )}
                  </NavLink>
                  <NavLink to="/payouts" className={linkClass}>
                    <Landmark className="h-4 w-4" /> {t('navPayouts')}
                  </NavLink>
                </>
              )}
              {session.user.role === 'MERCHANT_OWNER' && (
                <NavLink to="/store" className={linkClass}>
                  <Settings className="h-4 w-4" /> {t('navStore')}
                </NavLink>
              )}
              <button
                type="button"
                onClick={() => void logoutMerchantSession()}
                className="ml-2 inline-flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-100"
              >
                <LogOut className="h-3.5 w-3.5" /> {t('logout')}
              </button>
            </nav>
          </div>
        </header>

        <main className="mx-auto max-w-6xl space-y-5 p-4">
          {newOrderToast && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-400 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-950 shadow-xs">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-emerald-700" />
                <span>
                  {t('newOrderToastPrefix')} <strong>{newOrderToast}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setNewOrderToast(null)}
                className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-900"
              >
                ×
              </button>
            </div>
          )}

          {verificationStatus !== 'VERIFIED' && (
            <div className="flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
              <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <strong>
                  {t('verificationStatusPrefix')} {verificationStatus}.
                </strong>{' '}
                {t('verificationStatusBody')}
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
              path="/no-shows"
              element={
                canManageFinance ? (
                  <NoShowsPage onPendingCountChange={setPendingNoShowCount} />
                ) : (
                  <div className="rounded-2xl border border-stone-200 bg-white p-6 text-xs text-stone-700">
                    <div className="font-extrabold text-stone-900">
                      {t('accessRestrictedTitle')}
                    </div>
                    <p className="mt-1">{t('accessRestrictedBody')}</p>
                  </div>
                )
              }
            />
            <Route
              path="/payouts"
              element={
                canManageFinance ? (
                  <PayoutsPage isOwner={session.user.role === 'MERCHANT_OWNER'} />
                ) : (
                  <div className="rounded-2xl border border-stone-200 bg-white p-6 text-xs text-stone-700">
                    <div className="font-extrabold text-stone-900">
                      {t('accessRestrictedTitle')}
                    </div>
                    <p className="mt-1">{t('accessRestrictedBody')}</p>
                  </div>
                )
              }
            />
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

export function App() {
  return (
    <MerchantLocaleProvider>
      <MerchantShell />
    </MerchantLocaleProvider>
  );
}
