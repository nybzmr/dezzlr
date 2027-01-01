import { SmsUsage } from './SmsUsage';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Image,
  IndianRupee,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Scale,
  Shield,
  ShieldAlert,
  Sliders,
  Store,
  Ticket,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  formatInr,
  TaxMode,
} from '@dezzlr/shared';
import { ConfirmDialog, ToastProvider, useToast } from '@dezzlr/shared-ui';
import {
  AdminSession,
  ApiError,
  apiFetch,
  bindAdminSessionListener,
  getAdminSession,
  logoutAdminSession,
  refreshAdminCookie,
  setAdminSession,
} from './lib/api';
import { AdminLoginPage } from './pages/AdminLoginPage';
import {
  AdminAuditLogsView,
  AdminIncidentsView,
  AdminModerationView,
  AdminOrdersView,
  AdminTicketsView,
  AdminUsersView,
} from './pages/AdminOpsPages';
import { DisputesPage } from './pages/DisputesPage';
import { FinancePage } from './pages/FinancePage';
import { AdminJobItem, JobsPage } from './pages/JobsPage';
import { AdminMerchantItem, MerchantsPage } from './pages/MerchantsPage';
import { PayoutsPage } from './pages/PayoutsPage';
import { ProfileRequestsPage } from './pages/ProfileRequestsPage';
import { PlatformSettingsFormState, SettingsPage } from './pages/SettingsPage';

type TabKey =
  | 'overview'
  | 'orders'
  | 'disputes'
  | 'payouts'
  | 'finance'
  | 'merchants'
  | 'profileRequests'
  | 'listings'
  | 'users'
  | 'incidents'
  | 'tickets'
  | 'jobs'
  | 'settings'
  | 'audit';

function AdminShell() {
  const toast = useToast();
  const [bootstrapping, setBootstrapping] = useState(true);
  const [session, setSession] = useState<AdminSession | null>(() => getAdminSession());
  const [tab, setTab] = useState<TabKey>('overview');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [analytics, setAnalytics] = useState<any>(null);
  const tabRequest = useRef(0);
  const [failedTab, setFailedTab] = useState<TabKey | null>(null);
  const [loadingTab, setLoadingTab] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [merchants, setMerchants] = useState<AdminMerchantItem[]>([]);
  const [listings, setListings] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [jobs, setJobs] = useState<AdminJobItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [settingsForm, setSettingsForm] =
    useState<PlatformSettingsFormState | null>(null);

  const [openDisputesCount, setOpenDisputesCount] = useState(0);
  const [deadLetterCount, setDeadLetterCount] = useState(0);
  const [pendingProfileRequestsCount, setPendingProfileRequestsCount] = useState(0);

  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleMessage = useCallback(
    (next: string) => {
      setMsg(next);
      if (next) toast.success(next);
    },
    [toast],
  );

  const handleError = useCallback(
    (next: string) => {
      setErr(next);
      if (next) toast.error(next);
    },
    [toast],
  );

  const handleConfirmSignOut = async () => {
    setSigningOut(true);
    try {
      await logoutAdminSession();
      setAnalytics(null);
      setMerchants([]);
      setListings([]);
      setOrders([]);
      setIncidents([]);
      setTickets([]);
      setUsers([]);
      setJobs([]);
      setAuditLogs([]);
      setSettingsForm(null);
      setOpenDisputesCount(0);
      setDeadLetterCount(0);
      setPendingProfileRequestsCount(0);
      setMsg('');
      setErr('');
      setTab('overview');
    } finally {
      setSigningOut(false);
      setConfirmSignOut(false);
    }
  };

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  useEffect(() => {
    bindAdminSessionListener((next) => setSession(next));
    void refreshAdminCookie().finally(() => setBootstrapping(false));
    return () => bindAdminSessionListener(() => {});
  }, []);

  const refreshBadgeCounts = useCallback(async () => {
    if (!session) return;
    try {
      const [a, j, openDisputes] = await Promise.all([
        apiFetch<any>('/admin/analytics'),
        apiFetch<AdminJobItem[]>('/admin/jobs'),
        apiFetch<{ disputes: Array<{ id: string }> }>('/admin/disputes?status=OPEN'),
      ]);
      setAnalytics(a);
      setDeadLetterCount(j.filter((job) => job.status === 'DEAD_LETTER').length);
      setOpenDisputesCount(openDisputes.disputes.length);
      setPendingProfileRequestsCount(
        Number(a?.operations?.pendingProfileRequests ?? 0),
      );
    } catch {
      // Ignore background count refresh errors
    }
  }, [session]);

  const refreshTab = useCallback(
    async (target = tab) => {
      if (!session) return;
      const request = ++tabRequest.current;
      setErr('');
      setLoadingTab(true);
      try {
        if (target === 'overview') {
          const [a, j, openDisputes] = await Promise.all([
            apiFetch<any>('/admin/analytics'),
            apiFetch<AdminJobItem[]>('/admin/jobs'),
            apiFetch<{ disputes: Array<{ id: string }> }>(
              '/admin/disputes?status=OPEN',
            ),
          ]);
          setAnalytics(a);
          setJobs(j);
          setDeadLetterCount(j.filter((job) => job.status === 'DEAD_LETTER').length);
          setOpenDisputesCount(openDisputes.disputes.length);
          setPendingProfileRequestsCount(
            Number(a?.operations?.pendingProfileRequests ?? 0),
          );
        } else if (target === 'jobs') {
          const j = await apiFetch<AdminJobItem[]>('/admin/jobs');
          setJobs(j);
          setDeadLetterCount(j.filter((job) => job.status === 'DEAD_LETTER').length);
        } else if (target === 'merchants') {
          setMerchants(await apiFetch<AdminMerchantItem[]>('/admin/merchants'));
        } else if (target === 'listings') {
          setListings(await apiFetch<any[]>('/admin/listings'));
        } else if (target === 'orders') {
          setOrders(await apiFetch<any[]>('/admin/orders'));
        } else if (target === 'incidents') {
          setIncidents(await apiFetch<any[]>('/admin/incidents'));
        } else if (target === 'tickets') {
          setTickets(await apiFetch<any[]>('/admin/tickets'));
        } else if (target === 'users') {
          setUsers(await apiFetch<any[]>('/admin/users'));
        } else if (target === 'settings') {
          setSettingsForm(
            await apiFetch<PlatformSettingsFormState>('/admin/settings'),
          );
        } else if (target === 'audit') {
          setAuditLogs(await apiFetch<any[]>('/admin/audit-logs'));
        }
        if (request === tabRequest.current) setFailedTab(null);
      } catch (e) {
        if (request !== tabRequest.current) return;
        setFailedTab(target);
        const text = e instanceof ApiError ? e.message : 'Unable to load admin data.';
        setErr(text);
        toast.error(text);
      } finally {
        if (request === tabRequest.current) setLoadingTab(false);
      }
    },
    [session, tab, toast],
  );

  useEffect(() => {
    if (session) void refreshTab(tab);
  }, [session, tab, refreshTab]);

  if (bootstrapping) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F1E7] text-xs font-semibold text-stone-600">
        Restoring administrator session...
      </div>
    );
  }

  if (!session) {
    return (
      <AdminLoginPage
        onLogin={(s) => {
          setAdminSession(s);
          setSession(s);
        }}
      />
    );
  }

  const saveSettings = async () => {
    if (!settingsForm || savingSettings) return;
    setSavingSettings(true);
    setErr('');
    setMsg('');
    try {
      const updated = await apiFetch<PlatformSettingsFormState>('/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          feePercentBps: Number(settingsForm.feePercentBps),
          feeMinPaise: Number(settingsForm.feeMinPaise),
          feeMaxPaise: Number(settingsForm.feeMaxPaise),
          taxMode: settingsForm.taxMode as TaxMode,
          taxRateBps: Number(settingsForm.taxRateBps),
          payoutHoldHours: Number(settingsForm.payoutHoldHours),
          maxOrderValuePaise: Number(settingsForm.maxOrderValuePaise),
          maxActiveShops: Number(settingsForm.maxActiveShops),
          maxDailyOrders: Number(settingsForm.maxDailyOrders),
          reservationsPaused: settingsForm.reservationsPaused,
          inviteOnly: settingsForm.inviteOnly,
          maxOpenHoldsPerUser: Number(settingsForm.maxOpenHoldsPerUser),
          grievanceOfficerName: settingsForm.grievanceOfficerName,
          grievanceOfficerEmail: settingsForm.grievanceOfficerEmail,
          grievanceOfficerPhone: settingsForm.grievanceOfficerPhone,
        }),
      });
      setSettingsForm(updated);
      handleMessage('Platform settings updated (applies cleanly to new orders).');
    } catch (e2) {
      handleError(e2 instanceof ApiError ? e2.message : 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const selectTab = (key: TabKey) => {
    setMsg('');
    setErr('');
    if (key !== tab) tabRequest.current++;
    setTab(key);
    setDrawerOpen(false);
  };

  const ops = analytics?.operations ?? {};

  const navGroups: Array<{
    title: string;
    items: Array<{
      key: TabKey;
      label: string;
      Icon: typeof Activity;
      badge?: number;
      tone?: 'red' | 'amber';
    }>;
  }> = [
    {
      title: 'Overview',
      items: [{ key: 'overview', label: 'Operations Dashboard', Icon: Activity }],
    },
    {
      title: 'Orders',
      items: [
        {
          key: 'orders',
          label: 'Orders & Refunds',
          Icon: ClipboardList,
          badge: Number(ops.refundRequiredOrders ?? 0),
          tone: 'amber',
        },
        {
          key: 'disputes',
          label: 'Disputes',
          Icon: Scale,
          badge: openDisputesCount,
          tone: 'red',
        },
      ],
    },
    {
      title: 'Finance',
      items: [
        {
          key: 'payouts',
          label: 'Payouts',
          Icon: IndianRupee,
          badge: Number(ops.eligiblePayablesCount ?? 0),
          tone: 'amber',
        },
        { key: 'finance', label: 'Settlements & Finance', Icon: Wallet },
      ],
    },
    {
      title: 'Marketplace',
      items: [
        {
          key: 'merchants',
          label: 'Merchants & KYC',
          Icon: Store,
          badge: Number(analytics?.merchants?.pendingReview ?? 0),
          tone: 'amber',
        },
        {
          key: 'profileRequests',
          label: 'Profile Requests',
          Icon: Image,
          badge: pendingProfileRequestsCount,
          tone: 'amber',
        },
        { key: 'listings', label: 'Listings Moderation', Icon: Package },
        { key: 'users', label: 'Users', Icon: Users },
      ],
    },
    {
      title: 'Trust & Safety',
      items: [
        {
          key: 'incidents',
          label: 'Food Safety',
          Icon: ShieldAlert,
          badge: Number(ops.openIncidents ?? 0),
          tone: 'red',
        },
        {
          key: 'tickets',
          label: 'Support Desk',
          Icon: Ticket,
          badge: Number(ops.openTickets ?? 0),
          tone: 'amber',
        },
      ],
    },
    {
      title: 'System',
      items: [
        {
          key: 'jobs',
          label: 'Background Jobs',
          Icon: AlertOctagon,
          badge: deadLetterCount,
          tone: 'red',
        },
        { key: 'audit', label: 'Audit Logs', Icon: Shield },
        { key: 'settings', label: 'Settings', Icon: Sliders },
      ],
    },
  ];

  const renderNavSections = () => (
    <div className="space-y-4">
      {navGroups.map((group) => (
        <div key={group.title}>
          <div className="px-3 pb-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-200/70">
            {group.title}
          </div>
          <nav className="space-y-0.5">
            {group.items.map(({ key, label, Icon, badge, tone }) => (
              <button
                key={key}
                type="button"
                onClick={() => selectTab(key)}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold transition ${
                  tab === key
                    ? 'bg-[#F6F1E7] text-[#0B5D3B] shadow-xs'
                    : 'text-emerald-100/90 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </span>
                {badge !== undefined && badge > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                      tone === 'red'
                        ? 'bg-red-600 text-white'
                        : 'bg-[#F3C64F] text-[#18221D]'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>
      ))}
    </div>
  );

  const attentionQueue = [
    {
      title: 'Pending Merchant KYC',
      count: Number(analytics?.merchants?.pendingReview ?? 0),
      subtitle: `${Number(analytics?.merchants?.fssaiAttentionNeeded ?? 0)} FSSAI attention`,
      target: 'merchants' as TabKey,
    },
    {
      title: 'Store Profile Requests',
      count: pendingProfileRequestsCount,
      subtitle: 'Name or photo changes awaiting approval',
      target: 'profileRequests' as TabKey,
    },
    {
      title: 'Payouts Awaiting Action',
      count: Number(ops.eligiblePayablesCount ?? 0) + Number(ops.openPayoutBatches ?? 0),
      subtitle: `${formatInr(Number(ops.eligiblePayablesPaise ?? 0))} eligible · ${Number(
        ops.unverifiedPayoutAccounts ?? 0,
      )} unverified accts`,
      target: 'payouts' as TabKey,
    },
    {
      title: 'Open Order Disputes',
      count: openDisputesCount,
      subtitle: 'Customer or merchant disputes awaiting review',
      target: 'disputes' as TabKey,
    },
    {
      title: 'Refunds',
      count: Number(ops.refundRequiredOrders ?? 0),
      subtitle: 'Orders awaiting refund',
      target: 'orders' as TabKey,
    },
    {
      title: 'Food Safety Cases',
      count: Number(ops.openIncidents ?? 0),
      subtitle: 'Freshness & safety complaints needing review',
      target: 'incidents' as TabKey,
    },
    {
      title: 'Support Desk Tickets',
      count: Number(ops.openTickets ?? 0),
      subtitle: 'Open customer and partner support requests',
      target: 'tickets' as TabKey,
    },
    {
      title: 'Failed / Pending Jobs',
      count: deadLetterCount,
      subtitle: `${Number(ops.pendingJobs ?? 0)} pending background job(s)`,
      target: 'jobs' as TabKey,
    },
  ];

  return (
    <div className="min-h-screen bg-[#F6F1E7] lg:flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-[#08452B] bg-[#0B5D3B] text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:overflow-y-auto">
        <div className="space-y-5 overflow-y-auto p-4">
          <div className="flex items-center gap-2.5 rounded-2xl bg-[#08452B] p-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3C64F] text-[#0B5D3B]">
              <Shield className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold">Dezzlr Operations</div>
              <div className="truncate text-[11px] text-emerald-100/80">
                {session.user.email}
              </div>
            </div>
          </div>

          {renderNavSections()}
        </div>

        <div className="border-t border-white/10 p-4">
          <button
            type="button"
            onClick={() => setConfirmSignOut(true)}
            className="flex w-full items-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-xs font-semibold text-emerald-50 hover:bg-white/10"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Admin navigation"
        >
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col justify-between bg-[#0B5D3B] p-4 text-white shadow-xl">
            <div className="space-y-5 overflow-y-auto">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F3C64F] text-[#0B5D3B]">
                    <Shield className="h-4 w-4" />
                  </div>
                  <div className="truncate text-sm font-extrabold">Dezzlr Admin</div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded-lg p-1 text-emerald-100 hover:bg-white/10"
                  aria-label="Close navigation menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {renderNavSections()}
            </div>
            <div className="border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  setConfirmSignOut(true);
                }}
                className="flex w-full items-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-xs font-semibold text-emerald-50"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign out
              </button>
            </div>
          </aside>
        </div>
      )}

      <div className="min-w-0 flex-1">
        {/* Mobile Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[#08452B] bg-[#08452B] px-4 py-2.5 text-white lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="rounded-lg bg-white/10 p-1.5"
              aria-label="Open admin menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-sm font-extrabold">Dezzlr Admin</span>
          </div>
          <span className="truncate text-[11px] text-emerald-100">{session.user.email}</span>
        </header>

        <main className="mx-auto max-w-[1480px] space-y-5 p-4 lg:px-8 lg:py-6">
          <SmsUsage />
          {msg && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-950">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0B5D3B]" />
              <span>{msg}</span>
            </div>
          )}
          {err && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-900">
              {err}
            </div>
          )}

          {failedTab === tab ? (
            <div role="alert" className="rounded-xl bg-white p-4">
              <p>This section could not be loaded.</p>
              <button type="button" className="mt-2 rounded-xl bg-emerald-900 px-4 py-2 text-white"
                disabled={loadingTab} onClick={() => void refreshTab()}>
                {loadingTab ? 'Loading…' : 'Retry'}
              </button>
            </div>
          ) : <>
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
                    Operations Dashboard
                  </h1>
                  <p className="text-xs text-stone-600">
                    Live verification queues, payout tasks, disputes, and marketplace health.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingTab}
                  onClick={() => void refreshTab('overview')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D0C2] bg-white px-3.5 py-2 text-xs font-bold text-[#18221D] hover:bg-stone-50 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingTab ? 'animate-spin' : ''}`} />
                  {loadingTab ? 'Refreshing...' : 'Refresh'}
                </button>
              </div>

              {!analytics && err ? (
                <div className="rounded-2xl border border-red-200 bg-white p-6 text-center text-xs">
                  <div className="font-extrabold text-[#18221D]">Unable to load dashboard</div>
                  <p className="mt-1 text-red-700">{err}</p>
                  <button
                    type="button"
                    disabled={loadingTab}
                    onClick={() => void refreshTab('overview')}
                    className="mt-3 rounded-xl bg-[#0B5D3B] px-4 py-2 font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
                  >
                    Retry
                  </button>
                </div>
              ) : !analytics ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className="h-28 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white"
                    />
                  ))}
                </div>
              ) : (
                <>
                  {/* Actionable Operations Queues */}
                  <section className="space-y-3">
                    <h2 className="text-sm font-extrabold uppercase tracking-wide text-stone-600">
                      Action Queue
                    </h2>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {attentionQueue.map((q) => (
                        <button
                          key={q.title}
                          type="button"
                          onClick={() => selectTab(q.target)}
                          className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition hover:border-[#0B5D3B] ${
                            q.count > 0
                              ? 'border-amber-300 bg-amber-50/70'
                              : 'border-[#E4DDD0] bg-white'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-bold text-stone-600">
                              {q.title}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-stone-400" />
                          </div>
                          <div className="mt-2 text-2xl font-extrabold text-[#18221D]">
                            {q.count}
                          </div>
                          <div className="mt-1 text-[11px] text-stone-600">{q.subtitle}</div>
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Financial & Marketplace Summary */}
                  <section className="space-y-3">
                    <h2 className="text-sm font-extrabold uppercase tracking-wide text-stone-600">
                      Marketplace & Financial Summary
                    </h2>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
                        <div className="text-xs font-semibold text-stone-500">
                          Platform Fee Revenue
                        </div>
                        <div className="mt-1.5 text-2xl font-extrabold text-[#0B5D3B]">
                          {formatInr(analytics.dezzlrRevenue.reservationFeeRevenuePaise)}
                        </div>
                        <div className="mt-1 text-xs text-stone-600">
                          Tax: {formatInr(analytics.dezzlrRevenue.reservationFeeTaxPaise)} · Refunded:{' '}
                          {formatInr(analytics.dezzlrRevenue.refundedFeePaise)}
                        </div>
                      </div>

                      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
                        <div className="text-xs font-semibold text-stone-500">
                          Prepaid Food Subtotal & Holds
                        </div>
                        <div className="mt-1.5 text-2xl font-extrabold text-[#18221D]">
                          {formatInr(
                            analytics.merchantDirectFoodMetrics.reservedFoodBasketValuePaise,
                          )}
                        </div>
                        <div className="mt-1 text-xs text-stone-600">
                          On payout hold: {formatInr(Number(ops.pendingHoldPayablesPaise ?? 0))}
                        </div>
                      </div>

                      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
                        <div className="text-xs font-semibold text-stone-500">
                          Orders & Collections
                        </div>
                        <div className="mt-1.5 text-2xl font-extrabold text-[#18221D]">
                          {analytics.orders.collected} collected
                        </div>
                        <div className="mt-1 text-xs text-stone-600">
                          {analytics.orders.confirmedPendingPickup} awaiting pickup ·{' '}
                          {analytics.orders.total} total order{analytics.orders.total === 1 ? '' : 's'}
                        </div>
                      </div>

                      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
                        <div className="text-xs font-semibold text-stone-500">
                          Active Marketplace Inventory
                        </div>
                        <div className="mt-1.5 text-2xl font-extrabold text-[#18221D]">
                          {analytics.merchants.verified} store{analytics.merchants.verified === 1 ? '' : 's'}
                        </div>
                        <div className="mt-1 text-xs text-stone-600">
                          {analytics.listings.active} live listing{analytics.listings.active === 1 ? '' : 's'} · {analytics.users.customers} customer{analytics.users.customers === 1 ? '' : 's'}
                        </div>
                      </div>
                    </div>
                  </section>
                </>
              )}
            </div>
          )}

          {tab === 'payouts' && (
            <PayoutsPage
              onMessage={(m) => {
                handleMessage(m);
                if (m) void refreshBadgeCounts();
              }}
              onError={handleError}
            />
          )}

          {tab === 'disputes' && (
            <DisputesPage
              onMessage={(m) => {
                handleMessage(m);
                if (m) void refreshBadgeCounts();
              }}
              onError={handleError}
              onOpenCountChange={setOpenDisputesCount}
            />
          )}

          {tab === 'merchants' && (
            <MerchantsPage
              merchants={merchants}
              loading={loadingTab}
              onReload={async () => {
                await refreshTab('merchants');
                void refreshBadgeCounts();
              }}
              onMessage={handleMessage}
              onError={handleError}
            />
          )}

          {tab === 'profileRequests' && (
            <ProfileRequestsPage
              onMessage={(m) => {
                handleMessage(m);
                if (m) void refreshBadgeCounts();
              }}
              onError={handleError}
              onPendingCountChange={setPendingProfileRequestsCount}
            />
          )}

          {tab === 'finance' && <FinancePage onError={handleError} />}

          {tab === 'jobs' && (
            <JobsPage
              jobs={jobs}
              loading={loadingTab}
              onReload={async () => {
                await refreshTab('jobs');
                void refreshBadgeCounts();
              }}
              onMessage={handleMessage}
              onError={handleError}
            />
          )}

          {tab === 'listings' && (
            <AdminModerationView
              listings={listings}
              loading={loadingTab}
              onReload={async () => {
                await refreshTab('listings');
                void refreshBadgeCounts();
              }}
              onMessage={handleMessage}
              onError={handleError}
            />
          )}

          {tab === 'orders' && (
            <AdminOrdersView
              orders={orders}
              loading={loadingTab}
              onReload={async () => {
                await refreshTab('orders');
                void refreshBadgeCounts();
              }}
              onMessage={handleMessage}
              onError={handleError}
            />
          )}

          {tab === 'incidents' && (
            <AdminIncidentsView
              incidents={incidents}
              loading={loadingTab}
              onReload={async () => {
                await refreshTab('incidents');
                void refreshBadgeCounts();
              }}
              onMessage={handleMessage}
              onError={handleError}
            />
          )}

          {tab === 'tickets' && (
            <AdminTicketsView
              tickets={tickets}
              loading={loadingTab}
              onReload={async () => {
                await refreshTab('tickets');
                void refreshBadgeCounts();
              }}
              onMessage={handleMessage}
              onError={handleError}
            />
          )}

          {tab === 'users' && (
            <AdminUsersView
              users={users}
              loading={loadingTab}
              onReload={async () => {
                await refreshTab('users');
                void refreshBadgeCounts();
              }}
              onMessage={handleMessage}
              onError={handleError}
            />
          )}

          {tab === 'settings' && (
            settingsForm ? (
              <SettingsPage
                settingsForm={settingsForm}
                setSettingsForm={setSettingsForm}
                saving={savingSettings}
                onError={handleError}
                onSave={saveSettings}
              />
            ) : err ? (
              <div className="rounded-2xl border border-red-200 bg-white p-6 text-center text-xs">
                <div className="font-extrabold text-[#18221D]">Unable to load settings</div>
                <p className="mt-1 text-red-700">{err}</p>
                <button
                  type="button"
                  disabled={loadingTab}
                  onClick={() => void refreshTab('settings')}
                  className="mt-3 rounded-xl bg-[#0B5D3B] px-4 py-2 font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
                >
                  Retry
                </button>
              </div>
            ) : (
              <div className="h-48 animate-pulse rounded-2xl border border-[#E4DDD0] bg-white" />
            )
          )}

          {tab === 'audit' && (
            <AdminAuditLogsView
              auditLogs={auditLogs}
              loading={loadingTab}
              onReload={() => refreshTab('audit')}
            />
          )}
          </>}
        </main>
      </div>

      <ConfirmDialog
        open={confirmSignOut}
        title="Sign out of Admin?"
        message="You will need to sign in again with your administrator email and password to access operations."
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
      <AdminShell />
    </ToastProvider>
  );
}
