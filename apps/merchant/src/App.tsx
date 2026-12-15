import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Bell,
  Clock,
  KeyRound,
  Landmark,
  LogOut,
  Mail,
  Menu,
  Package,
  QrCode,
  ShieldCheck,
  Store,
  Users,
  X,
} from 'lucide-react';
import { formatStaffRoleLabel } from '@dezzlr/shared';
import { AsyncButton, ConfirmDialog, ToastProvider } from '@dezzlr/shared-ui';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useNavigate } from 'react-router-dom';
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
import { AccountSecurityPage } from './pages/AccountSecurityPage';
import { AuthMerchantPage } from './pages/AuthMerchantPage';
import { KycVerificationPage } from './pages/KycVerificationPage';
import { ListingEditorPage } from './pages/ListingEditorPage';
import { ListingsPage } from './pages/ListingsPage';
import { NoShowsPage } from './pages/NoShowsPage';
import { OverviewAnalyticsPage } from './pages/OverviewAnalyticsPage';
import { PayoutsPage } from './pages/PayoutsPage';
import { ScannerOrdersPage } from './pages/ScannerOrdersPage';
import { StaffManagementPage } from './pages/StaffManagementPage';
import { StoreProfilePage } from './pages/StoreProfilePage';

interface ConfirmedOrderSummary {
  id: string;
  orderNumber: string;
  items?: Array<{ title: string; quantity: number }>;
}

function MerchantShellInner() {
  const { toggleLocale, t } = useMerchantI18n();
  const navigate = useNavigate();
  const [bootstrapping, setBootstrapping] = useState(true);
  const [session, setSession] = useState<MerchantSession | null>(() =>
    getMerchantSession(),
  );
  const [profile, setProfile] = useState<any>(null);
  const [profileError, setProfileError] = useState('');
  const [retryingProfile, setRetryingProfile] = useState(false);

  const [confirmedCount, setConfirmedCount] = useState(0);
  const [pendingNoShowCount, setPendingNoShowCount] = useState(0);
  const [newOrderToast, setNewOrderToast] = useState<string | null>(null);
  const [emailBannerDismissed, setEmailBannerDismissed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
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

  const userId = session?.user?.id ?? null;

  const loadProfile = useCallback(async () => {
    if (!userId) return;
    setProfileError('');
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
            curr.user.email !== me.email ||
            (curr.user.phone ?? null) !== (me.phone ?? null) ||
            curr.user.hasPasswordSet !== me.hasPasswordSet)
        ) {
          setMerchantSession({
            ...curr,
            user: {
              ...curr.user,
              email: me.email ?? curr.user.email,
              emailVerified: me.emailVerified,
              phone: me.phone ?? null,
              phoneVerified: me.phoneVerified,
              hasPasswordSet: me.hasPasswordSet,
            },
          });
        }
      }
    } catch (error: any) {
      setProfileError(error?.message || 'Unable to load store details. Please retry.');
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setProfileError('');
      setConfirmedCount(0);
      setPendingNoShowCount(0);
      knownConfirmedIdsRef.current = null;
      document.title = 'Dezzlr Partner';
      return;
    }
    void loadProfile();
  }, [userId, loadProfile]);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileDrawerOpen]);

  const currentStaffRole: string | null =
    session && profile?.staff
      ? (profile.staff.find((s: any) => s.userId === session.user.id)
          ?.staffRole ?? null)
      : null;

  const canManageFinance = Boolean(
    session &&
      (session.user.role === 'MERCHANT_OWNER' || currentStaffRole === 'MANAGER'),
  );

  const refreshOrderBadges = useCallback(async () => {
    if (!userId) return;
    try {
      const [list, noShowRes] = await Promise.all([
        apiFetch<ConfirmedOrderSummary[]>('/merchant/orders?status=CONFIRMED'),
        canManageFinance
          ? apiFetch<{ orders: unknown[] }>('/merchant/no-shows?state=pending').catch(() => null)
          : Promise.resolve(null),
      ]);
      setConfirmedCount(list.length);
      document.title = `(${list.length}) Dezzlr Partner`;
      knownConfirmedIdsRef.current = new Set(list.map((o) => o.id));
      if (noShowRes) setPendingNoShowCount(noShowRes.orders.length);
    } catch {
      // Ignore transient errors
    }
  }, [userId, canManageFinance]);

  // Poll CONFIRMED orders every 20 seconds for live audio + browser alerts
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
        document.title = `(${list.length}) Dezzlr Partner`;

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
            title: `New confirmed order: ${summary}`,
            body: `${list.length} order(s) awaiting pickup.`,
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
      <div className="flex min-h-screen items-center justify-center bg-[#F6F1E7] text-xs font-semibold text-stone-600">
        Restoring partner session...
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

  const sideLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold transition ${
      isActive
        ? 'bg-[#F6F1E7] text-[#0B5D3B] shadow-xs'
        : 'text-emerald-100/90 hover:bg-white/10 hover:text-white'
    }`;

  const requestBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission().catch(() => 'denied');
    setNotifPerm(perm);
  };

  const renderSidebarNav = (onNavigate?: () => void) => (
    <div className="space-y-5">
      <div>
        <div className="px-3 pb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-200/70">
          {t('navGroupOperations')}
        </div>
        <nav className="space-y-1">
          <NavLink to="/" end onClick={onNavigate} className={sideLinkClass}>
            <span className="inline-flex items-center gap-2">
              <BarChart3 className="h-4 w-4" /> {t('navOverview')}
            </span>
          </NavLink>
          <NavLink to="/scan" onClick={onNavigate} className={sideLinkClass}>
            <span className="inline-flex items-center gap-2">
              <QrCode className="h-4 w-4" /> {t('navScan')}
            </span>
            {confirmedCount > 0 && (
              <span className="rounded-full bg-[#F3C64F] px-2 py-0.5 text-[10px] font-extrabold text-[#18221D]">
                {confirmedCount}
              </span>
            )}
          </NavLink>
          <NavLink to="/listings" onClick={onNavigate} className={sideLinkClass}>
            <span className="inline-flex items-center gap-2">
              <Package className="h-4 w-4" /> {t('navListings')}
            </span>
          </NavLink>
          {canManageFinance && (
            <NavLink to="/no-shows" onClick={onNavigate} className={sideLinkClass}>
              <span className="inline-flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" /> {t('navNoShows')}
              </span>
              {pendingNoShowCount > 0 && (
                <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                  {pendingNoShowCount}
                </span>
              )}
            </NavLink>
          )}
        </nav>
      </div>

      {canManageFinance && (
        <div>
          <div className="px-3 pb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-200/70">
            {t('navGroupFinance')}
          </div>
          <nav className="space-y-1">
            <NavLink to="/payouts" onClick={onNavigate} className={sideLinkClass}>
              <span className="inline-flex items-center gap-2">
                <Landmark className="h-4 w-4" /> {t('navPayouts')}
              </span>
            </NavLink>
          </nav>
        </div>
      )}

      <div>
        <div className="px-3 pb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-200/70">
          {t('navGroupStore')}
        </div>
        <nav className="space-y-1">
          {session.user.role === 'MERCHANT_OWNER' && (
            <>
              <NavLink to="/store/profile" onClick={onNavigate} className={sideLinkClass}>
                <span className="inline-flex items-center gap-2">
                  <Store className="h-4 w-4" /> {t('navStoreProfile')}
                </span>
              </NavLink>
              <NavLink to="/store/kyc" onClick={onNavigate} className={sideLinkClass}>
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4" /> {t('navKyc')}
                </span>
              </NavLink>
              <NavLink to="/store/staff" onClick={onNavigate} className={sideLinkClass}>
                <span className="inline-flex items-center gap-2">
                  <Users className="h-4 w-4" /> {t('navStaff')}
                </span>
              </NavLink>
            </>
          )}
          <NavLink to="/security" onClick={onNavigate} className={sideLinkClass}>
            <span className="inline-flex items-center gap-2">
              <KeyRound className="h-4 w-4" /> {t('navSecurity')}
            </span>
            {!session.user.emailVerified && (
              <span className="rounded-full bg-[#F3C64F] px-1.5 py-0.5 text-[10px] font-extrabold text-[#18221D]">
                Verify
              </span>
            )}
          </NavLink>
        </nav>
      </div>
    </div>
  );

  const renderStoreFallback = () => {
    if (profileError) {
      return (
        <div className="rounded-2xl border border-red-200 bg-white p-6 text-xs text-red-900">
          <div className="font-extrabold">Could not load store profile</div>
          <p className="mt-1 text-red-700">{profileError}</p>
          <AsyncButton
            type="button"
            busy={retryingProfile}
            busyLabel="Retrying..."
            onClick={async () => {
              setRetryingProfile(true);
              try {
                await loadProfile();
              } finally {
                setRetryingProfile(false);
              }
            }}
            className="mt-3 rounded-xl bg-[#0B5D3B] px-3.5 py-2 font-bold text-white hover:bg-[#08452B]"
          >
            Retry Loading Store
          </AsyncButton>
        </div>
      );
    }
    return <div className="h-32 animate-pulse rounded-2xl bg-white" />;
  };

  return (
    <div className="min-h-screen bg-[#F6F1E7] lg:flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-[#08452B] bg-[#0B5D3B] text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:overflow-y-auto">
        <div className="space-y-6 p-4">
          <div className="flex items-center gap-2.5 rounded-2xl bg-[#08452B] p-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3C64F] text-[#0B5D3B]">
              <Store className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold">
                {profile?.merchant?.businessName ?? 'Dezzlr Partner'}
              </div>
              <div className="truncate text-[11px] text-emerald-100/80">
                {session.user.fullName} ·{' '}
                {formatStaffRoleLabel(currentStaffRole ?? session.user.role)}
              </div>
            </div>
          </div>

          {renderSidebarNav()}
        </div>

        <div className="space-y-2 border-t border-white/10 p-4 text-xs">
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

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Partner navigation"
        >
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col justify-between bg-[#0B5D3B] p-4 text-white shadow-xl">
            <div className="space-y-5 overflow-y-auto">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F3C64F] text-[#0B5D3B]">
                    <Store className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-extrabold">
                      {profile?.merchant?.businessName ?? 'Dezzlr Partner'}
                    </div>
                    <div className="truncate text-[11px] text-emerald-100/80">
                      {formatStaffRoleLabel(currentStaffRole ?? session.user.role)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="rounded-lg p-1.5 text-emerald-100 hover:bg-white/10"
                  aria-label="Close navigation menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {renderSidebarNav(() => setMobileDrawerOpen(false))}
            </div>
            <div className="space-y-2 border-t border-white/10 pt-3 text-xs">
              <button
                type="button"
                onClick={toggleLocale}
                className="flex w-full items-center justify-between rounded-xl bg-white/10 px-3 py-2 font-bold text-[#F3C64F]"
              >
                <span>Language</span>
                <span>{t('langToggle')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  setConfirmSignOut(true);
                }}
                className="flex w-full items-center gap-2 rounded-xl border border-white/15 px-3 py-2 font-semibold text-emerald-50"
              >
                <LogOut className="h-3.5 w-3.5" /> {t('logout')}
              </button>
            </div>
          </aside>
        </div>
      )}

      <div className="min-w-0 flex-1">
        {/* Top Live Operations Bar */}
        <header className="sticky top-0 z-30 border-b border-emerald-900/15 bg-[#08452B] px-4 py-2.5 text-xs text-emerald-100">
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 lg:px-4">
            <div className="flex items-center gap-2.5 font-semibold">
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                className="inline-flex items-center justify-center rounded-lg bg-white/10 p-1.5 text-white lg:hidden"
                aria-label="Open menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              <Clock className="hidden h-3.5 w-3.5 text-[#F3C64F] sm:block" />
              <span className="hidden sm:inline">{t('keepTabOpenBanner')}</span>
              <span className="font-extrabold text-white lg:hidden">
                {profile?.merchant?.businessName ?? 'Dezzlr Partner'}
              </span>
              <span className="rounded-full bg-[#0B5D3B] px-2.5 py-0.5 text-[11px] font-bold text-[#F3C64F]">
                {t('readyOrdersPill')}: {confirmedCount}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {notifPerm === 'default' && (
                <button
                  type="button"
                  onClick={() => void requestBrowserNotifications()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#F3C64F] px-2.5 py-1 text-[11px] font-extrabold text-[#18221D]"
                >
                  <Bell className="h-3 w-3" /> {t('enableNotificationsBtn')}
                </button>
              )}
              {notifPerm === 'granted' && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-[#0B5D3B] px-2 py-0.5 text-[11px] font-semibold text-emerald-100">
                  <Bell className="h-3 w-3" /> {t('notificationsEnabledBadge')}
                </span>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1440px] space-y-5 p-4 lg:px-8 lg:py-6">
          {newOrderToast && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-400 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-950 shadow-xs">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#0B5D3B]" />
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

          {!session.user.emailVerified && !emailBannerDismissed && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Verify your account email (<strong>{session.user.email}</strong>) to protect your login and enable Email OTP password recovery.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => navigate('/security')}
                  className="rounded-xl bg-[#0B5D3B] px-3.5 py-1.5 font-bold text-white hover:bg-[#08452B]"
                >
                  Verify Email
                </button>
                <button
                  type="button"
                  onClick={() => setEmailBannerDismissed(true)}
                  aria-label="Dismiss email verification reminder"
                  className="rounded-lg px-2 py-1 font-semibold text-amber-800 hover:bg-amber-100"
                >
                  ×
                </button>
              </div>
            </div>
          )}

          {verificationStatus !== 'VERIFIED' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
              <div className="flex items-center gap-3">
                <AlertCircle className="h-5 w-5 shrink-0 text-amber-600" />
                <div>
                  <strong>
                    {t('verificationStatusPrefix')} {verificationStatus}.
                  </strong>{' '}
                  {t('verificationStatusBody')}
                </div>
              </div>
              {session.user.role === 'MERCHANT_OWNER' && (
                <button
                  type="button"
                  onClick={() => navigate('/store/kyc')}
                  className="rounded-xl border border-amber-400 bg-white px-3.5 py-1.5 font-bold text-amber-950 hover:bg-amber-100"
                >
                  View KYC & Compliance
                </button>
              )}
            </div>
          )}

          <Routes>
            <Route
              path="/"
              element={
                <OverviewAnalyticsPage
                  confirmedCount={confirmedCount}
                  canManageFinance={canManageFinance}
                />
              }
            />
            <Route
              path="/listings"
              element={
                <ListingsPage
                  locations={profile?.locations ?? []}
                  verificationStatus={verificationStatus}
                />
              }
            />
            <Route
              path="/listings/new"
              element={
                <ListingEditorPage
                  locations={profile?.locations ?? []}
                  verificationStatus={verificationStatus}
                />
              }
            />
            <Route
              path="/listings/:id"
              element={
                <ListingEditorPage
                  locations={profile?.locations ?? []}
                  verificationStatus={verificationStatus}
                />
              }
            />
            <Route
              path="/scan"
              element={
                <ScannerOrdersPage
                  onOrdersChanged={() => {
                    void refreshOrderBadges();
                  }}
                />
              }
            />
            <Route
              path="/no-shows"
              element={
                canManageFinance ? (
                  <NoShowsPage onPendingCountChange={setPendingNoShowCount} />
                ) : (
                  <div className="rounded-2xl border border-[#E4DDD0] bg-white p-6 text-xs text-stone-700">
                    <div className="font-extrabold text-[#18221D]">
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
                  <div className="rounded-2xl border border-[#E4DDD0] bg-white p-6 text-xs text-stone-700">
                    <div className="font-extrabold text-[#18221D]">
                      {t('accessRestrictedTitle')}
                    </div>
                    <p className="mt-1">{t('accessRestrictedBody')}</p>
                  </div>
                )
              }
            />
            <Route path="/store" element={<Navigate to="/store/profile" replace />} />
            <Route path="/store/settings" element={<Navigate to="/store/profile" replace />} />
            <Route
              path="/store/profile"
              element={
                session.user.role !== 'MERCHANT_OWNER' ? (
                  <div className="rounded-2xl border border-[#E4DDD0] bg-white p-6 text-xs text-stone-700">
                    <div className="font-extrabold text-[#18221D]">
                      {t('accessRestrictedTitle')}
                    </div>
                    <p className="mt-1">{t('accessRestrictedBody')}</p>
                  </div>
                ) : profile ? (
                  <StoreProfilePage profile={profile} onReload={loadProfile} />
                ) : (
                  renderStoreFallback()
                )
              }
            />
            <Route
              path="/store/kyc"
              element={
                session.user.role !== 'MERCHANT_OWNER' ? (
                  <div className="rounded-2xl border border-[#E4DDD0] bg-white p-6 text-xs text-stone-700">
                    <div className="font-extrabold text-[#18221D]">
                      {t('accessRestrictedTitle')}
                    </div>
                    <p className="mt-1">{t('accessRestrictedBody')}</p>
                  </div>
                ) : profile ? (
                  <KycVerificationPage profile={profile} onReload={loadProfile} />
                ) : (
                  renderStoreFallback()
                )
              }
            />
            <Route
              path="/store/staff"
              element={
                session.user.role !== 'MERCHANT_OWNER' ? (
                  <div className="rounded-2xl border border-[#E4DDD0] bg-white p-6 text-xs text-stone-700">
                    <div className="font-extrabold text-[#18221D]">
                      {t('accessRestrictedTitle')}
                    </div>
                    <p className="mt-1">{t('accessRestrictedBody')}</p>
                  </div>
                ) : profile ? (
                  <StaffManagementPage profile={profile} onReload={loadProfile} />
                ) : (
                  renderStoreFallback()
                )
              }
            />
            <Route
              path="/security"
              element={<AccountSecurityPage onVerified={loadProfile} />}
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>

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
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <MerchantLocaleProvider>
        <BrowserRouter>
          <MerchantShellInner />
        </BrowserRouter>
      </MerchantLocaleProvider>
    </ToastProvider>
  );
}
