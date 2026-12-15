import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BadgeCheck,
  BarChart3,
  Bell,
  Clock,
  KeyRound,
  Landmark,
  LogOut,
  Mail,
  Package,
  QrCode,
  Settings,
  Store,
  X,
} from 'lucide-react';
import { formatStaffRoleLabel } from '@dezzlr/shared';
import { ConfirmDialog } from '@dezzlr/shared-ui';
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom';
import { MerchantAccountSecurityCard } from './components/MerchantAccountSecurityCard';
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
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleConfirmSignOut = async () => {
    setSigningOut(true);
    try {
      await logoutMerchantSession();
    } finally {
      setSigningOut(false);
      setConfirmSignOut(false);
    }
  };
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
      const [p, me] = await Promise.all([
        apiFetch('/merchant/me'),
        apiFetch<{
          email?: string;
          emailVerified?: boolean;
          phone?: string | null;
          phoneVerified?: boolean;
          hasPasswordSet?: boolean;
        }>('/auth/me').catch(() => null),
      ]);
      setProfile(p);
      if (me) {
        const curr = getMerchantSession();
        if (
          curr &&
          (curr.user.emailVerified !== me.emailVerified ||
            curr.user.phoneVerified !== me.phoneVerified ||
            curr.user.email !== me.email)
        ) {
          setMerchantSession({
            ...curr,
            user: {
              ...curr.user,
              email: me.email ?? curr.user.email,
              emailVerified: me.emailVerified,
              phone: me.phone ?? curr.user.phone,
              phoneVerified: me.phoneVerified,
              hasPasswordSet: me.hasPasswordSet,
            },
          });
        }
      }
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

  const sideLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-bold transition ${
      isActive
        ? 'bg-[#F6F1E7] text-[#0B5D3B] shadow-xs'
        : 'text-emerald-100 hover:bg-white/10 hover:text-white'
    }`;

  const requestBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission().catch(() => 'denied');
    setNotifPerm(perm);
  };

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-[#F6F1E7] lg:flex">
        {/* Landscape Left Sidebar Navigation Rail */}
        <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-[#08452B] bg-[#0B5D3B] text-white lg:flex">
          <div className="space-y-6 p-4">
            <div className="flex items-center gap-2.5 rounded-2xl bg-[#08452B] p-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3C64F] text-[#0B5D3B]">
                <Store className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-extrabold">
                  {profile?.merchant?.businessName ?? 'Dezzlr Merchant'}
                </div>
                <div className="truncate text-[11px] text-emerald-100/80">
                  {session.user.fullName} ·{' '}
                  {formatStaffRoleLabel(currentStaffRole ?? session.user.role)}
                </div>
              </div>
            </div>

            <nav className="space-y-1">
              <NavLink to="/" end className={sideLinkClass}>
                <span className="inline-flex items-center gap-2">
                  <BarChart3 className="h-4 w-4" /> {t('navOverview')}
                </span>
              </NavLink>
              <NavLink to="/scan" className={sideLinkClass}>
                <span className="inline-flex items-center gap-2">
                  <QrCode className="h-4 w-4" /> {t('navScan')}
                </span>
                {confirmedCount > 0 && (
                  <span className="rounded-full bg-[#F3C64F] px-2 py-0.5 text-[10px] font-extrabold text-[#18221D]">
                    {confirmedCount}
                  </span>
                )}
              </NavLink>
              <NavLink to="/listings" className={sideLinkClass}>
                <span className="inline-flex items-center gap-2">
                  <Package className="h-4 w-4" /> {t('navListings')}
                </span>
              </NavLink>
              {canManageFinance && (
                <>
                  <NavLink to="/no-shows" className={sideLinkClass}>
                    <span className="inline-flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4" /> {t('navNoShows')}
                    </span>
                    {pendingNoShowCount > 0 && (
                      <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                        {pendingNoShowCount}
                      </span>
                    )}
                  </NavLink>
                  <NavLink to="/payouts" className={sideLinkClass}>
                    <span className="inline-flex items-center gap-2">
                      <Landmark className="h-4 w-4" /> {t('navPayouts')}
                    </span>
                  </NavLink>
                </>
              )}
              {session.user.role === 'MERCHANT_OWNER' && (
                <NavLink to="/store" className={sideLinkClass}>
                  <span className="inline-flex items-center gap-2">
                    <Settings className="h-4 w-4" /> {t('navStore')}
                  </span>
                </NavLink>
              )}
            </nav>
          </div>

          <div className="space-y-2 border-t border-white/10 p-4 text-xs">
            <button
              type="button"
              onClick={() => setSecurityModalOpen(true)}
              className="flex w-full items-center justify-between rounded-xl border border-white/15 px-3 py-2 font-semibold text-emerald-50 hover:bg-white/10"
            >
              <span className="inline-flex items-center gap-2">
                <KeyRound className="h-3.5 w-3.5" /> Account Security
              </span>
              {!session.user.emailVerified && (
                <span className="rounded-full bg-[#F3C64F] px-1.5 py-0.5 text-[10px] font-extrabold text-[#18221D]">
                  Verify
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={toggleLocale}
              className="flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 font-bold text-[#F3C64F] hover:bg-white/20"
            >
              <span>Language</span>
              <span>{t('langToggle')}</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmSignOut(true)}
              className="flex w-full items-center gap-2 rounded-xl border border-white/15 px-3 py-2 font-semibold text-emerald-50 hover:bg-white/10"
            >
              <LogOut className="h-3.5 w-3.5" /> {t('logout')}
            </button>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          {/* Persistent Pickup Hours Alert Banner */}
          <div className="border-b border-emerald-900/20 bg-emerald-950 px-4 py-2 text-xs text-emerald-100">
            <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 lg:px-4">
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
                  className="rounded-lg bg-emerald-800 px-2.5 py-1 text-[11px] font-bold text-amber-300 lg:hidden"
                >
                  {t('langToggle')}
                </button>
              </div>
            </div>
          </div>

          {/* Narrow / Portrait Fallback Header */}
          <header className="border-b border-stone-200 bg-white lg:hidden">
            <div className="mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-900 text-amber-300">
                  <Store className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-sm font-extrabold text-stone-900">
                    {profile?.merchant?.businessName ?? 'Dezzlr Merchant'}
                  </div>
                  <div className="text-[11px] text-stone-500">
                    {session.user.fullName} ·{' '}
                    {formatStaffRoleLabel(currentStaffRole ?? session.user.role)} ·{' '}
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
                  onClick={() => setConfirmSignOut(true)}
                  className="ml-2 inline-flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-100"
                >
                  <LogOut className="h-3.5 w-3.5" /> {t('logout')}
                </button>
              </nav>
            </div>
          </header>

          <main className="mx-auto max-w-[1440px] space-y-5 p-4 lg:px-8 lg:py-6">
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

          {!session.user.emailVerified && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Verify your account email (<strong>{session.user.email}</strong>) via OTP to secure your account and enable Email OTP password changes.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSecurityModalOpen(true)}
                className="rounded-xl bg-emerald-800 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-700"
              >
                Verify Email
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
      </div>

      {securityModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-2xl space-y-3 rounded-3xl bg-stone-50 p-4 shadow-xl">
            <div className="flex items-center justify-between px-1">
              <div className="flex flex-wrap items-center gap-1.5 text-sm font-extrabold text-stone-900">
                <span>Merchant Account Security ·</span>
                {session.user.emailVerified ? (
                  <BadgeCheck
                    className="h-4 w-4 shrink-0 text-emerald-700"
                    aria-label="Verified email"
                  />
                ) : (
                  <AlertCircle
                    className="h-4 w-4 shrink-0 text-amber-700"
                    aria-label="Unverified email"
                  />
                )}
                <span>{session.user.email}</span>
              </div>
              <button
                type="button"
                onClick={() => setSecurityModalOpen(false)}
                className="rounded-full p-1 text-stone-500 hover:bg-stone-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <MerchantAccountSecurityCard
              onVerified={() => {
                void loadProfile();
              }}
            />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmSignOut}
        title="Sign out of partner portal?"
        message="You will need to sign in again to manage listings or scan customer pickup codes."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        tone="danger"
        busy={signingOut}
        onConfirm={() => void handleConfirmSignOut()}
        onCancel={() => setConfirmSignOut(false)}
      />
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
