import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  ClipboardList,
  IndianRupee,
  LogOut,
  Package,
  Scale,
  Shield,
  ShieldAlert,
  Sliders,
  Store,
  Ticket,
  Users,
  Wallet,
} from 'lucide-react';
import {
  formatInr,
  formatIncidentSeverityLabel,
  formatIncidentStatusLabel,
  formatIstDateTime,
  formatListingStatusLabel,
  formatOrderStatusLabel,
  formatPaymentStatusLabel,
  formatSentenceCase,
  formatStaffRoleLabel,
  formatTicketCategoryLabel,
  formatTicketStatusLabel,
  LISTING_TYPE_LABELS,
  ListingType,
  NoShowDefaultOutcome,
  TaxMode,
} from '@dezzlr/shared';
import { ConfirmDialog } from '@dezzlr/shared-ui';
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
import { DisputesPage } from './pages/DisputesPage';
import { FinancePage } from './pages/FinancePage';
import { AdminJobItem, JobsPage } from './pages/JobsPage';
import { AdminMerchantItem, MerchantsPage } from './pages/MerchantsPage';
import { PayoutsPage } from './pages/PayoutsPage';
import { PlatformSettingsFormState, SettingsPage } from './pages/SettingsPage';

type TabKey =
  | 'overview'
  | 'payouts'
  | 'disputes'
  | 'merchants'
  | 'finance'
  | 'jobs'
  | 'listings'
  | 'orders'
  | 'incidents'
  | 'tickets'
  | 'users'
  | 'settings'
  | 'audit';

export function App() {
  const [bootstrapping, setBootstrapping] = useState(true);
  const [session, setSession] = useState<AdminSession | null>(() => getAdminSession());
  const [tab, setTab] = useState<TabKey>('overview');
  const [analytics, setAnalytics] = useState<any>(null);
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
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleConfirmSignOut = async () => {
    setSigningOut(true);
    try {
      await logoutAdminSession();
    } finally {
      setSigningOut(false);
      setConfirmSignOut(false);
    }
  };

  useEffect(() => {
    bindAdminSessionListener((next) => setSession(next));
    void refreshAdminCookie().finally(() => setBootstrapping(false));
    return () => bindAdminSessionListener(() => {});
  }, []);

  const refreshTab = useCallback(
    async (target = tab) => {
      if (!session) return;
      setErr('');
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
      } catch (e) {
        setErr(e instanceof ApiError ? e.message : 'Failed to load admin data');
      }
    },
    [session, tab],
  );

  useEffect(() => {
    if (session) void refreshTab(tab);
  }, [session, tab, refreshTab]);

  if (bootstrapping) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 text-xs font-semibold text-stone-500">
        Restoring admin session...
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

  const moderateListing = async (id: string, action: 'BLOCK' | 'RESTORE') => {
    const reason = window.prompt(
      `Reason to ${action} listing:`,
      `${action} by moderation`,
    );
    if (!reason) return;
    try {
      await apiFetch(`/admin/listings/${id}/moderate`, {
        method: 'POST',
        body: JSON.stringify({ action, reason }),
      });
      setMsg(`Listing ${action}ED`);
      await refreshTab('listings');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Moderation failed');
    }
  };

  const refundOrder = async (orderId: string) => {
    const reason = window.prompt(
      'Order refund reason:',
      'Customer support approved full order refund',
    );
    if (!reason) return;
    try {
      await apiFetch(`/orders/${orderId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason, kind: 'FULL' }),
      });
      setMsg('Full order refund queued/processed cleanly');
      await refreshTab('orders');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Refund failed');
    }
  };

  const resolveIncident = async (
    id: string,
    status: 'INVESTIGATING' | 'ACTION_TAKEN' | 'CLOSED',
    blockListing: boolean,
  ) => {
    const actionTaken = window.prompt(
      `Document action taken (${status}):`,
      blockListing
        ? 'Blocked unsafe listing and notified merchant'
        : 'Investigated food safety report and logged corrective action',
    );
    if (!actionTaken || actionTaken.trim().length < 5) return;
    try {
      await apiFetch(`/admin/incidents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          actionTaken: actionTaken.trim(),
          blockListing,
        }),
      });
      setMsg(`Incident updated (${status})`);
      await refreshTab('incidents');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Incident update failed');
    }
  };

  const resolveTicket = async (
    id: string,
    status: 'IN_REVIEW' | 'RESOLVED' | 'CLOSED',
  ) => {
    const resolutionNotes = window.prompt(
      `Resolution notes for ${status}:`,
      'Reviewed and resolved',
    );
    if (!resolutionNotes) return;
    try {
      await apiFetch(`/admin/tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, resolutionNotes }),
      });
      setMsg(`Ticket marked ${status}`);
      await refreshTab('tickets');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Ticket update failed');
    }
  };

  const toggleUserStatus = async (
    id: string,
    status: 'ACTIVE' | 'SUSPENDED',
  ) => {
    try {
      await apiFetch(`/admin/users/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setMsg(`User updated to ${status}`);
      await refreshTab('users');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'User update failed');
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settingsForm) return;
    setErr('');
    setMsg('');
    try {
      const updated = await apiFetch<PlatformSettingsFormState>(
        '/admin/settings',
        {
          method: 'PATCH',
          body: JSON.stringify({
            feePercentBps: Number(settingsForm.feePercentBps),
            feeMinPaise: Number(settingsForm.feeMinPaise),
            feeMaxPaise: Number(settingsForm.feeMaxPaise),
            taxMode: settingsForm.taxMode as TaxMode,
            taxRateBps: Number(settingsForm.taxRateBps),
            cancellationRefundCutoffMinutes: Number(
              settingsForm.cancellationRefundCutoffMinutes,
            ),
            refundFeeOnEarlyCancel: Boolean(
              settingsForm.refundFeeOnEarlyCancel,
            ),
            sellerDecisionHours: Number(settingsForm.sellerDecisionHours),
            noShowDefaultOutcome:
              settingsForm.noShowDefaultOutcome as NoShowDefaultOutcome,
            payoutHoldHours: Number(settingsForm.payoutHoldHours),
            maxOpenHoldsPerUser: Number(settingsForm.maxOpenHoldsPerUser),
            cancellationPolicyText: settingsForm.cancellationPolicyText,
            noShowPolicyText: settingsForm.noShowPolicyText,
            grievanceOfficerName: settingsForm.grievanceOfficerName,
            grievanceOfficerEmail: settingsForm.grievanceOfficerEmail,
            grievanceOfficerPhone: settingsForm.grievanceOfficerPhone,
          }),
        },
      );
      setSettingsForm(updated);
      setMsg(
        'Platform fee, no-show, payout hold & policy settings updated (applies to new orders).',
      );
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Failed to save settings');
    }
  };

  const navBtn = (
    key: TabKey,
    label: string,
    Icon: typeof Activity,
    badgeCount?: number,
  ) => (
    <button
      key={key}
      type="button"
      onClick={() => {
        setMsg('');
        setErr('');
        setTab(key);
      }}
      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${
        tab === key
          ? 'bg-stone-900 text-white'
          : 'text-stone-600 hover:bg-stone-100'
      }`}
    >
      <Icon className="h-4 w-4" />
      <span>{label}</span>
      {badgeCount !== undefined && badgeCount > 0 && (
        <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-white">
          {badgeCount}
        </span>
      )}
    </button>
  );

  const sideNavBtn = (
    key: TabKey,
    label: string,
    Icon: typeof Activity,
    badgeCount?: number,
  ) => (
    <button
      key={key}
      type="button"
      onClick={() => {
        setMsg('');
        setErr('');
        setTab(key);
      }}
      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
        tab === key
          ? 'bg-[#F6F1E7] text-[#0B5D3B] shadow-xs'
          : 'text-emerald-100 hover:bg-white/10 hover:text-white'
      }`}
    >
      <span className="inline-flex items-center gap-2">
        <Icon className="h-4 w-4" />
        <span>{label}</span>
      </span>
      {badgeCount !== undefined && badgeCount > 0 && (
        <span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-white">
          {badgeCount}
        </span>
      )}
    </button>
  );

  return (
    <div className="min-h-screen bg-[#F6F1E7] lg:flex">
      {/* Landscape-First Admin Left Sidebar Rail */}
      <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-[#082417] bg-[#0F2F20] text-white lg:flex">
        <div className="space-y-4 p-4">
          <div className="flex items-center gap-2.5 rounded-2xl bg-white/10 p-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3C64F] text-[#0F2F20]">
              <Shield className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold">Dezzlr Admin</div>
              <div className="truncate text-[11px] text-emerald-100/80">
                {session.user.email}
              </div>
            </div>
          </div>

          <nav className="space-y-1">
            {sideNavBtn('overview', 'Analytics', Activity)}
            {sideNavBtn('payouts', 'Payouts', IndianRupee)}
            {sideNavBtn('disputes', 'Disputes', Scale, openDisputesCount)}
            {sideNavBtn('merchants', 'Merchants', Store)}
            {sideNavBtn('finance', 'Finance', Wallet)}
            {sideNavBtn('jobs', 'Jobs', AlertOctagon, deadLetterCount)}
            {sideNavBtn('listings', 'Moderation', Package)}
            {sideNavBtn('orders', 'Orders & Refunds', ClipboardList)}
            {sideNavBtn('incidents', 'Food Safety', ShieldAlert)}
            {sideNavBtn('tickets', 'Support Desk', Ticket)}
            {sideNavBtn('users', 'Users', Users)}
            {sideNavBtn('settings', 'Settings', Sliders)}
            {sideNavBtn('audit', 'Audit Logs', Shield)}
          </nav>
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

      <div className="min-w-0 flex-1">
        {/* Compact Fallback Header for Smaller Screens */}
        <header className="border-b border-stone-200 bg-white lg:hidden">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-stone-900 text-amber-400">
                <Shield className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-stone-900">
                  Dezzlr Admin
                </div>
                <div className="text-[11px] text-stone-500">
                  {session.user.email} · Prepaid Marketplace & Payout Governance
                </div>
              </div>
            </div>

            <nav className="flex flex-wrap items-center gap-1">
              {navBtn('overview', 'Analytics', Activity)}
              {navBtn('payouts', 'Payouts', IndianRupee)}
              {navBtn('disputes', 'Disputes', Scale, openDisputesCount)}
              {navBtn('merchants', 'Merchants', Store)}
              {navBtn('finance', 'Finance', Wallet)}
              {navBtn('jobs', 'Jobs', AlertOctagon, deadLetterCount)}
              {navBtn('listings', 'Moderation', Package)}
              {navBtn('orders', 'Orders & Refunds', ClipboardList)}
              {navBtn('incidents', 'Food Safety', ShieldAlert)}
              {navBtn('tickets', 'Support Desk', Ticket)}
              {navBtn('users', 'Users', Users)}
              {navBtn('settings', 'Settings', Sliders)}
              {navBtn('audit', 'Audit Logs', Shield)}
              <button
                type="button"
                onClick={() => setConfirmSignOut(true)}
                className="ml-2 inline-flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-600"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign out
              </button>
            </nav>
          </div>
        </header>

        <main className="mx-auto max-w-[1480px] space-y-5 p-4 lg:px-8 lg:py-6">
        {msg && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
            {msg}
          </div>
        )}
        {err && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
            {err}
          </div>
        )}

        {tab === 'overview' && analytics && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <div className="text-xs font-semibold text-stone-500">
                  Dezzlr Platform Fee Revenue
                </div>
                <div className="mt-1 text-2xl font-extrabold text-emerald-900">
                  {formatInr(analytics.dezzlrRevenue.reservationFeeRevenuePaise)}
                </div>
                <div className="text-xs text-stone-600">
                  Tax: {formatInr(analytics.dezzlrRevenue.reservationFeeTaxPaise)}{' '}
                  · Refunded:{' '}
                  {formatInr(analytics.dezzlrRevenue.refundedFeePaise)}
                </div>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                <div className="text-xs font-semibold text-amber-900">
                  Prepaid Food Volume
                </div>
                <div className="mt-1 text-2xl font-extrabold text-stone-900">
                  {formatInr(
                    analytics.merchantDirectFoodMetrics
                      .merchantReportedCollectedPaise,
                  )}
                </div>
                <div className="text-[11px] text-amber-900">
                  Reserved / Confirmed food subtotal:{' '}
                  {formatInr(
                    analytics.merchantDirectFoodMetrics
                      .reservedFoodBasketValuePaise,
                  )}
                </div>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <div className="text-xs font-semibold text-stone-500">
                  Merchants & FSSAI
                </div>
                <div className="mt-1 text-2xl font-extrabold">
                  {analytics.merchants.verified} verified
                </div>
                <div className="text-xs text-amber-700">
                  {analytics.merchants.pendingReview} pending KYC ·{' '}
                  {analytics.merchants.fssaiAttentionNeeded} FSSAI attention
                </div>
              </div>
              <div className="rounded-2xl bg-emerald-950 p-4 text-white">
                <div className="text-xs text-emerald-200">
                  Pickups & Waste Prevented
                </div>
                <div className="mt-1 text-2xl font-extrabold">
                  {analytics.orders.collected} collected (
                  {analytics.listings.estimatedFoodSavedKg} kg)
                </div>
                <div className="text-xs text-emerald-200">
                  {analytics.orders.total} total · {analytics.orders.expired}{' '}
                  expired · {analytics.listings.estimatedCo2AvoidedKg} kg CO₂e
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white p-4">
              <div className="text-xs">
                <strong>Operations Queue:</strong>{' '}
                {analytics.operations.openTickets} open tickets ·{' '}
                {analytics.operations.openIncidents} open safety incidents ·{' '}
                {openDisputesCount} open disputes ·{' '}
                {analytics.operations.pendingJobs} pending jobs ·{' '}
                <button
                  type="button"
                  onClick={() => setTab('jobs')}
                  className="font-bold text-red-700 underline"
                >
                  {analytics.operations.deadLetterJobs} dead-letter jobs
                </button>
              </div>
              <div className="flex flex-wrap gap-2 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setTab('payouts')}
                  className="rounded-xl bg-stone-900 px-3 py-1.5 text-white"
                >
                  Manage Payouts
                </button>
                <button
                  type="button"
                  onClick={() => setTab('disputes')}
                  className="rounded-xl border border-stone-300 px-3 py-1.5 text-stone-800"
                >
                  Review Disputes
                </button>
                <button
                  type="button"
                  onClick={() => setTab('finance')}
                  className="rounded-xl border border-stone-300 px-3 py-1.5 text-stone-800"
                >
                  Finance Conservation Check
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'payouts' && (
          <PayoutsPage onMessage={setMsg} onError={setErr} />
        )}

        {tab === 'disputes' && (
          <DisputesPage
            onMessage={setMsg}
            onError={setErr}
            onOpenCountChange={setOpenDisputesCount}
          />
        )}

        {tab === 'merchants' && (
          <MerchantsPage
            merchants={merchants}
            onReload={() => refreshTab('merchants')}
            onMessage={setMsg}
            onError={setErr}
          />
        )}

        {tab === 'finance' && <FinancePage onError={setErr} />}

        {tab === 'jobs' && (
          <JobsPage
            jobs={jobs}
            onReload={() => refreshTab('jobs')}
            onMessage={setMsg}
            onError={setErr}
          />
        )}

        {tab === 'listings' && (
          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white p-4">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500">
                <tr>
                  <th className="py-2 pr-3">Listing</th>
                  <th className="py-2 pr-3">Type & Diet</th>
                  <th className="py-2 pr-3">Merchant</th>
                  <th className="py-2 pr-3">Food Price</th>
                  <th className="py-2 pr-3">Avail/Res/Coll</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Moderate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {listings.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 pr-3 font-semibold">{l.title}</td>
                    <td className="py-2.5 pr-3">
                      <span className="font-semibold">
                        {LISTING_TYPE_LABELS[l.listingType as ListingType] ??
                          l.listingType ??
                          'Item'}
                      </span>{' '}
                      <span
                        className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                          l.dietaryType === 'EGG'
                            ? 'bg-amber-100 text-amber-900'
                            : l.dietaryType === 'NON_VEG'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-emerald-100 text-emerald-900'
                        }`}
                      >
                        {l.dietaryType === 'EGG'
                          ? 'Egg'
                          : l.dietaryType === 'NON_VEG'
                            ? 'Non-Veg'
                            : 'Veg'}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3">
                      {l.businessName} ({l.neighborhood})
                    </td>
                    <td className="py-2.5 pr-3">
                      {formatInr(l.discountedPricePaise)}
                    </td>
                    <td className="py-2.5 pr-3 font-mono">
                      {l.availableQty}/{l.reservedQty}/{l.collectedQty}
                    </td>
                    <td className="py-2.5 pr-3 font-bold">
                      {formatListingStatusLabel(l.status)}
                    </td>
                    <td className="py-2.5">
                      {l.status !== 'MODERATED_BLOCKED' ? (
                        <button
                          type="button"
                          onClick={() => void moderateListing(l.id, 'BLOCK')}
                          className="rounded-lg bg-red-50 px-2.5 py-1 font-bold text-red-700"
                        >
                          Block
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void moderateListing(l.id, 'RESTORE')}
                          className="rounded-lg bg-emerald-50 px-2.5 py-1 font-bold text-emerald-800"
                        >
                          Restore
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'orders' && (
          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white p-4">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500">
                <tr>
                  <th className="py-2 pr-3">Order</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Merchant</th>
                  <th className="py-2 pr-3">Food Subtotal</th>
                  <th className="py-2 pr-3">Platform Fee + Tax</th>
                  <th className="py-2 pr-3">Receipt</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="py-2.5 pr-3 font-mono font-bold">
                      {o.orderNumber}
                    </td>
                    <td className="py-2.5 pr-3">{o.customerName}</td>
                    <td className="py-2.5 pr-3">
                      {o.businessName} · {o.locationName}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-amber-900">
                      {formatInr(o.foodSubtotalPaise)}
                    </td>
                    <td className="py-2.5 pr-3 font-bold text-emerald-900">
                      {formatInr(o.amountCollectedByDezzlrPaise)}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">
                      {o.dezzlrReceiptNumber ?? '—'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="font-bold">
                        {formatOrderStatusLabel(o.status)}
                      </span>
                      <div className="text-[10px] text-stone-500">
                        Payment: {formatPaymentStatusLabel(o.reservationFeePaymentStatus)}
                      </div>
                    </td>
                    <td className="py-2.5">
                      {(o.status === 'CONFIRMED' ||
                        o.status === 'REFUND_REQUIRED') && (
                        <button
                          type="button"
                          onClick={() => void refundOrder(o.id)}
                          className="rounded-lg bg-amber-100 px-2.5 py-1 font-bold text-amber-900"
                        >
                          Refund Full
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'incidents' && (
          <div className="space-y-3">
            {incidents.length === 0 ? (
              <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-xs text-stone-500">
                No food safety incidents reported.
              </div>
            ) : (
              incidents.map((inc) => (
                <div
                  key={inc.id}
                  className="space-y-2 rounded-2xl border border-stone-200 bg-white p-4 text-xs"
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <div>
                      <span className="rounded bg-red-100 px-2 py-0.5 font-bold text-red-800">
                        {formatIncidentSeverityLabel(inc.severity)}
                      </span>{' '}
                      <strong>{inc.businessName}</strong>
                      {inc.listingTitle ? ` · ${inc.listingTitle}` : ''}
                      {inc.orderNumber ? ` (${inc.orderNumber})` : ''}
                      <div className="mt-1 text-stone-500">
                        Reported by {inc.reporterName}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-stone-100 px-2.5 py-0.5 font-bold">
                        {formatIncidentStatusLabel(inc.status)}
                      </span>
                      {inc.status !== 'CLOSED' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              void resolveIncident(inc.id, 'ACTION_TAKEN', true)
                            }
                            className="rounded-lg bg-red-700 px-2.5 py-1 font-bold text-white"
                          >
                            Block Listing & Act
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void resolveIncident(inc.id, 'CLOSED', false)
                            }
                            className="rounded-lg bg-emerald-800 px-2.5 py-1 font-bold text-white"
                          >
                            Close Incident
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <p className="text-stone-700">{inc.summary}</p>
                  {inc.actionTaken && (
                    <p className="font-semibold text-emerald-900">
                      Action Taken: {inc.actionTaken}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'tickets' && (
          <div className="space-y-3">
            {tickets.map((t) => (
              <div
                key={t.id}
                className="space-y-2 rounded-2xl border border-stone-200 bg-white p-4 text-xs"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <span className="font-bold text-stone-900">
                      {t.subject}
                    </span>{' '}
                    · <span className="text-stone-500">{formatTicketCategoryLabel(t.category)}</span>
                    <div className="text-stone-500">
                      {t.userName} ({t.userEmail})
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-stone-100 px-2.5 py-0.5 font-bold">
                      {formatTicketStatusLabel(t.status)}
                    </span>
                    {t.status !== 'RESOLVED' && (
                      <button
                        type="button"
                        onClick={() => void resolveTicket(t.id, 'RESOLVED')}
                        className="rounded-lg bg-emerald-800 px-3 py-1 font-bold text-white"
                      >
                        Resolve
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-stone-700">{t.description}</p>
                {t.resolutionNotes && (
                  <p className="font-semibold text-emerald-900">
                    Resolution: {t.resolutionNotes}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'users' && (
          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white p-4">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500">
                <tr>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Email</th>
                  <th className="py-2 pr-3">Phone</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 pr-3 font-semibold">{u.fullName}</td>
                    <td className="py-2.5 pr-3">{u.email}</td>
                    <td className="py-2.5 pr-3">
                      {u.phone ?? '—'}{' '}
                      {u.phoneVerified && (
                        <span className="font-bold text-emerald-700">✓</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">{formatStaffRoleLabel(u.role)}</td>
                    <td className="py-2.5 pr-3 font-bold">
                      {formatSentenceCase(u.status)}
                    </td>
                    <td className="py-2.5">
                      {u.role !== 'ADMIN' && (
                        <button
                          type="button"
                          onClick={() =>
                            void toggleUserStatus(
                              u.id,
                              u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                            )
                          }
                          className="rounded-lg border border-stone-300 px-2.5 py-1 font-semibold"
                        >
                          {u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'settings' && settingsForm && (
          <SettingsPage
            settingsForm={settingsForm}
            setSettingsForm={setSettingsForm}
            onSave={saveSettings}
          />
        )}

        {tab === 'audit' && (
          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white p-4">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500">
                <tr>
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Entity</th>
                  <th className="py-2">Changes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {auditLogs.map((a) => (
                  <tr key={a.id}>
                    <td className="whitespace-nowrap py-2 pr-3">
                      {formatIstDateTime(a.createdAt)}
                    </td>
                    <td className="py-2 pr-3">
                      {a.actorEmail ?? formatStaffRoleLabel(a.actorRole)} (
                      {formatStaffRoleLabel(a.actorRole)})
                    </td>
                    <td className="py-2 pr-3 font-semibold">
                      {formatSentenceCase(a.action)}
                    </td>
                    <td className="py-2 pr-3">
                      {formatSentenceCase(a.entityType)} · {String(a.entityId).slice(0, 8)}
                    </td>
                    <td className="max-w-xs break-all py-2 font-mono text-[11px] text-stone-600">
                      {a.after ? JSON.stringify(a.after) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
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
