import { useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  CheckCircle2,
  ClipboardList,
  LogOut,
  Package,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sliders,
  Store,
  Ticket,
  Users,
} from 'lucide-react';
import { formatInr, TAX_MODES, TaxMode } from '@dezzlr/shared';
import {
  AdminSession,
  ApiError,
  apiFetch,
  bindAdminSessionListener,
  fetchProtectedBlob,
  getAdminSession,
  logoutAdminSession,
  refreshAdminCookie,
  setAdminSession,
} from './lib/api';
import { AdminLoginPage } from './pages/AdminLoginPage';

type TabKey =
  | 'overview'
  | 'merchants'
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
  const [merchants, setMerchants] = useState<any[]>([]);
  const [listings, setListings] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [settingsForm, setSettingsForm] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    bindAdminSessionListener((next) => setSession(next));
    void refreshAdminCookie().finally(() => setBootstrapping(false));
    return () => bindAdminSessionListener(() => {});
  }, []);

  const refreshTab = async (target = tab) => {
    if (!session) return;
    setErr('');
    try {
      if (target === 'overview') {
        const [a, j] = await Promise.all([
          apiFetch('/admin/analytics'),
          apiFetch<any[]>('/admin/jobs'),
        ]);
        setAnalytics(a);
        setJobs(j);
      } else if (target === 'merchants') {
        setMerchants(await apiFetch('/admin/merchants'));
      } else if (target === 'listings') {
        setListings(await apiFetch('/admin/listings'));
      } else if (target === 'orders') {
        setOrders(await apiFetch('/admin/orders'));
      } else if (target === 'incidents') {
        setIncidents(await apiFetch('/admin/incidents'));
      } else if (target === 'tickets') {
        setTickets(await apiFetch('/admin/tickets'));
      } else if (target === 'users') {
        setUsers(await apiFetch('/admin/users'));
      } else if (target === 'settings') {
        setSettingsForm(await apiFetch('/admin/settings'));
      } else if (target === 'audit') {
        setAuditLogs(await apiFetch('/admin/audit-logs'));
      }
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Failed to load admin data');
    }
  };

  useEffect(() => {
    if (session) void refreshTab(tab);
  }, [session, tab]);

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

  const verifyMerchant = async (id: string, status: 'VERIFIED' | 'REJECTED' | 'SUSPENDED') => {
    const notes = window.prompt(`Enter ${status} review notes:`, `${status} by admin review`);
    if (!notes) return;
    let fssaiValidUntil: string | undefined;
    if (status === 'VERIFIED') {
      const dateInput = window.prompt(
        'Confirm FSSAI expiry date (YYYY-MM-DD, optional):',
        '2028-12-31',
      );
      if (dateInput && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
        fssaiValidUntil = dateInput.trim();
      }
    }
    try {
      await apiFetch(`/admin/merchants/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ status, notes, fssaiValidUntil }),
      });
      setMsg(`Merchant updated to ${status}`);
      await refreshTab('merchants');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Action failed');
    }
  };

  const viewKycDocument = async (docId: string) => {
    setErr('');
    try {
      const blob = await fetchProtectedBlob(`/admin/documents/${docId}/file`);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Unable to view KYC document');
    }
  };

  const moderateListing = async (id: string, action: 'BLOCK' | 'RESTORE') => {
    const reason = window.prompt(`Reason to ${action} listing:`, `${action} by moderation`);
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
      'Reservation fee refund reason:',
      'Customer support approved reservation fee refund',
    );
    if (!reason) return;
    try {
      await apiFetch(`/orders/${orderId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setMsg('Reservation fee refund processed cleanly');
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
        body: JSON.stringify({ status, actionTaken: actionTaken.trim(), blockListing }),
      });
      setMsg(`Incident updated (${status})`);
      await refreshTab('incidents');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Incident update failed');
    }
  };

  const resolveTicket = async (id: string, status: 'IN_REVIEW' | 'RESOLVED' | 'CLOSED') => {
    const resolutionNotes = window.prompt(`Resolution notes for ${status}:`, 'Reviewed and resolved');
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

  const toggleUserStatus = async (id: string, status: 'ACTIVE' | 'SUSPENDED') => {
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
      const updated = await apiFetch('/admin/settings', {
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
          cancellationPolicyText: settingsForm.cancellationPolicyText,
          noShowPolicyText: settingsForm.noShowPolicyText,
          grievanceOfficerName: settingsForm.grievanceOfficerName,
          grievanceOfficerEmail: settingsForm.grievanceOfficerEmail,
          grievanceOfficerPhone: settingsForm.grievanceOfficerPhone,
        }),
      });
      setSettingsForm(updated);
      setMsg('Platform reservation fee & policy settings updated (applies to new reservations).');
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Failed to save settings');
    }
  };

  const retryJob = async (jobId: string) => {
    await apiFetch(`/admin/jobs/${jobId}/retry`, { method: 'POST' });
    setMsg('Job requeued.');
    await refreshTab('overview');
  };

  const navBtn = (key: TabKey, label: string, Icon: typeof Activity) => (
    <button
      key={key}
      type="button"
      onClick={() => setTab(key)}
      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${
        tab === key
          ? 'bg-stone-900 text-white'
          : 'text-stone-600 hover:bg-stone-100'
      }`}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );

  return (
    <div className="min-h-screen bg-stone-50">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-stone-900 text-amber-400">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-stone-900">Dezzlr Admin</div>
              <div className="text-[11px] text-stone-500">
                {session.user.email} · Reservation-Fee Marketplace Governance
              </div>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1">
            {navBtn('overview', 'Analytics & Jobs', Activity)}
            {navBtn('merchants', 'Merchants KYC', Store)}
            {navBtn('listings', 'Moderation', Package)}
            {navBtn('orders', 'Reservations & Fees', ClipboardList)}
            {navBtn('incidents', 'Food Safety', ShieldAlert)}
            {navBtn('tickets', 'Support Desk', Ticket)}
            {navBtn('users', 'Users', Users)}
            {navBtn('settings', 'Fee & Policy', Sliders)}
            {navBtn('audit', 'Audit Logs', Shield)}
            <button
              type="button"
              onClick={() => void logoutAdminSession()}
              className="ml-2 inline-flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-600"
            >
              <LogOut className="h-3.5 w-3.5" /> Logout
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 p-4">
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
                  Dezzlr Reservation Fee Revenue
                </div>
                <div className="mt-1 text-2xl font-extrabold text-emerald-900">
                  {formatInr(analytics.dezzlrRevenue.reservationFeeRevenuePaise)}
                </div>
                <div className="text-xs text-stone-600">
                  Tax: {formatInr(analytics.dezzlrRevenue.reservationFeeTaxPaise)} · Refunded:{' '}
                  {formatInr(analytics.dezzlrRevenue.refundedFeePaise)}
                </div>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
                <div className="text-xs font-semibold text-amber-900">
                  Direct Food Value (Merchant Reported)
                </div>
                <div className="mt-1 text-2xl font-extrabold text-stone-900">
                  {formatInr(analytics.merchantDirectFoodMetrics.merchantReportedCollectedPaise)}
                </div>
                <div className="text-[11px] text-amber-900">
                  Reserved basket:{' '}
                  {formatInr(analytics.merchantDirectFoodMetrics.reservedFoodBasketValuePaise)}{' '}
                  (paid offline, never held by Dezzlr)
                </div>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <div className="text-xs font-semibold text-stone-500">Merchants & FSSAI</div>
                <div className="mt-1 text-2xl font-extrabold">
                  {analytics.merchants.verified} verified
                </div>
                <div className="text-xs text-amber-700">
                  {analytics.merchants.pendingReview} pending KYC ·{' '}
                  {analytics.merchants.fssaiAttentionNeeded} FSSAI attention
                </div>
              </div>
              <div className="rounded-2xl bg-emerald-950 p-4 text-white">
                <div className="text-xs text-emerald-200">Pickups & Waste Prevented</div>
                <div className="mt-1 text-2xl font-extrabold">
                  {analytics.orders.collected} collected ({analytics.listings.estimatedFoodSavedKg} kg)
                </div>
                <div className="text-xs text-emerald-200">
                  {analytics.orders.total} total · {analytics.orders.expired} expired ·{' '}
                  {analytics.listings.estimatedCo2AvoidedKg} kg CO₂e
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white p-4">
              <div className="text-xs">
                <strong>Operations Queue:</strong> {analytics.operations.openTickets} open
                tickets · {analytics.operations.openIncidents} open safety incidents ·{' '}
                {analytics.operations.pendingJobs} pending jobs ·{' '}
                <span className="font-bold text-red-700">
                  {analytics.operations.deadLetterJobs} dead-letter jobs
                </span>
              </div>
              <div className="text-[11px] font-semibold text-stone-500">
                Merchant food-order payouts & commission settlements are permanently retired.
              </div>
            </div>

            <div className="rounded-2xl border border-stone-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold">Background Job Queue</h3>
                <button
                  type="button"
                  onClick={() => void refreshTab('overview')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-stone-600"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </button>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-stone-200 text-stone-500">
                    <tr>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Dedupe Key</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Attempts</th>
                      <th className="py-2 pr-3">Run At</th>
                      <th className="py-2">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {jobs.map((j) => (
                      <tr key={j.id}>
                        <td className="py-2 pr-3 font-semibold">{j.jobType}</td>
                        <td className="py-2 pr-3 font-mono">{j.dedupeKey ?? '—'}</td>
                        <td className="py-2 pr-3 font-bold">{j.status}</td>
                        <td className="py-2 pr-3">
                          {j.attempts}/{j.maxAttempts}
                        </td>
                        <td className="py-2 pr-3">
                          {new Date(j.runAt).toLocaleString()}
                        </td>
                        <td className="py-2">
                          {(j.status === 'DEAD_LETTER' || j.status === 'FAILED') && (
                            <button
                              type="button"
                              onClick={() => void retryJob(j.id)}
                              className="rounded bg-amber-100 px-2 py-1 font-bold text-amber-900"
                            >
                              Retry
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'merchants' && (
          <div className="space-y-3">
            {merchants.map((m) => (
              <div
                key={m.id}
                className="space-y-2 rounded-2xl border border-stone-200 bg-white p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-base font-extrabold text-stone-900">
                      {m.businessName}{' '}
                      <span className="text-xs font-semibold text-stone-500">
                        ({m.businessType})
                      </span>
                      {m.isDemoFixture && (
                        <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          DEMO FIXTURE
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-stone-600">
                      Owner: {m.ownerName} ({m.ownerEmail}) · FSSAI:{' '}
                      <strong>{m.fssaiLicenseNo}</strong> ({m.fssaiStatus}
                      {m.fssaiValidUntil
                        ? ` · expires ${String(m.fssaiValidUntil).slice(0, 10)}`
                        : ''}
                      )
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-bold">
                      {m.verificationStatus}
                    </span>
                    {m.verificationStatus !== 'VERIFIED' && (
                      <button
                        type="button"
                        onClick={() => void verifyMerchant(m.id, 'VERIFIED')}
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Verify
                      </button>
                    )}
                    {m.verificationStatus === 'VERIFIED' && (
                      <button
                        type="button"
                        onClick={() => void verifyMerchant(m.id, 'SUSPENDED')}
                        className="inline-flex items-center gap-1 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        <Ban className="h-3.5 w-3.5" /> Suspend
                      </button>
                    )}
                    {m.verificationStatus !== 'REJECTED' && (
                      <button
                        type="button"
                        onClick={() => void verifyMerchant(m.id, 'REJECTED')}
                        className="rounded-xl border border-stone-300 px-3 py-1.5 text-xs font-semibold"
                      >
                        Reject
                      </button>
                    )}
                  </div>
                </div>

                {m.documents.length > 0 && (
                  <div className="flex flex-wrap gap-2 text-xs">
                    {m.documents.map((d: any) => (
                      <div
                        key={d.id}
                        className="flex items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1"
                      >
                        <span>
                          {d.docType}: <strong>{d.documentNumber}</strong> ({d.status})
                        </span>
                        {d.hasPrivateFile && (
                          <button
                            type="button"
                            onClick={() => void viewKycDocument(d.id)}
                            className="font-bold text-emerald-800 underline"
                          >
                            View File
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'listings' && (
          <div className="overflow-x-auto rounded-2xl border border-stone-200 bg-white p-4">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500">
                <tr>
                  <th className="py-2 pr-3">Listing</th>
                  <th className="py-2 pr-3">Merchant</th>
                  <th className="py-2 pr-3">Food Price (Store)</th>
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
                      {l.businessName} ({l.neighborhood})
                    </td>
                    <td className="py-2.5 pr-3">{formatInr(l.discountedPricePaise)}</td>
                    <td className="py-2.5 pr-3 font-mono">
                      {l.availableQty}/{l.reservedQty}/{l.collectedQty}
                    </td>
                    <td className="py-2.5 pr-3 font-bold">{l.status}</td>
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
                  <th className="py-2 pr-3">Reservation</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Merchant</th>
                  <th className="py-2 pr-3">Pay at Store</th>
                  <th className="py-2 pr-3">Dezzlr Fee + Tax</th>
                  <th className="py-2 pr-3">Receipt</th>
                  <th className="py-2 pr-3">Status / Store Pay</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="py-2.5 pr-3 font-mono font-bold">{o.orderNumber}</td>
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
                      <span className="font-bold">{o.status}</span>
                      <div className="text-[10px] text-stone-500">
                        Fee: {o.reservationFeePaymentStatus} · Food: {o.merchantPaymentStatus}
                        {o.merchantConfirmedPaymentMethod
                          ? ` (${o.merchantConfirmedPaymentMethod})`
                          : ''}
                      </div>
                    </td>
                    <td className="py-2.5">
                      {(o.status === 'CONFIRMED' || o.status === 'REFUND_REQUIRED') && (
                        <button
                          type="button"
                          onClick={() => void refundOrder(o.id)}
                          className="rounded-lg bg-amber-100 px-2.5 py-1 font-bold text-amber-900"
                        >
                          Refund Fee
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
                        {inc.severity}
                      </span>{' '}
                      <strong>{inc.businessName}</strong>
                      {inc.listingTitle ? ` · ${inc.listingTitle}` : ''}
                      {inc.orderNumber ? ` (${inc.orderNumber})` : ''}
                      <div className="mt-1 text-stone-500">Reported by {inc.reporterName}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-stone-100 px-2.5 py-0.5 font-bold">
                        {inc.status}
                      </span>
                      {inc.status !== 'CLOSED' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void resolveIncident(inc.id, 'ACTION_TAKEN', true)}
                            className="rounded-lg bg-red-700 px-2.5 py-1 font-bold text-white"
                          >
                            Block Listing & Act
                          </button>
                          <button
                            type="button"
                            onClick={() => void resolveIncident(inc.id, 'CLOSED', false)}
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
                    <span className="font-bold text-stone-900">{t.subject}</span> ·{' '}
                    <span className="text-stone-500">{t.category}</span>
                    <div className="text-stone-500">
                      {t.userName} ({t.userEmail})
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-stone-100 px-2.5 py-0.5 font-bold">
                      {t.status}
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
                        <span className="text-emerald-700 font-bold">✓</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3">{u.role}</td>
                    <td className="py-2.5 pr-3 font-bold">{u.status}</td>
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
          <form
            onSubmit={saveSettings}
            className="space-y-4 rounded-2xl border border-stone-200 bg-white p-6 text-xs"
          >
            <div>
              <h2 className="text-base font-extrabold text-stone-900">
                Reservation Fee Formula, Tax & Cancellation Policies
              </h2>
              <p className="text-stone-500">
                Changes apply strictly to newly created reservations; existing orders retain
                their creation-time snapshot. Obtain CA/legal review before enabling GST.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="font-bold text-stone-700">Fee Percent (bps, 500 = 5%)</label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={settingsForm.feePercentBps}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, feePercentBps: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                />
              </div>
              <div>
                <label className="font-bold text-stone-700">Min Fee (paise, 500 = ₹5)</label>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  value={settingsForm.feeMinPaise}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, feeMinPaise: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                />
              </div>
              <div>
                <label className="font-bold text-stone-700">Max Fee (paise, 1500 = ₹15)</label>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  value={settingsForm.feeMaxPaise}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, feeMaxPaise: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="font-bold text-stone-700">Tax Mode (Pending CA Sign-Off)</label>
                <select
                  value={settingsForm.taxMode}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, taxMode: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                >
                  {TAX_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold text-stone-700">Tax Rate (bps, 1800 = 18%)</label>
                <input
                  type="number"
                  min={0}
                  max={2800}
                  value={settingsForm.taxRateBps}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, taxRateBps: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                />
              </div>
              <div>
                <label className="font-bold text-stone-700">
                  Cancellation Refund Cutoff (minutes before pickup)
                </label>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={settingsForm.cancellationRefundCutoffMinutes}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      cancellationRefundCutoffMinutes: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="font-bold text-stone-700">Cancellation Policy Copy</label>
                <textarea
                  rows={2}
                  value={settingsForm.cancellationPolicyText}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      cancellationPolicyText: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                />
              </div>
              <div>
                <label className="font-bold text-stone-700">No-Show Policy Copy</label>
                <textarea
                  rows={2}
                  value={settingsForm.noShowPolicyText}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, noShowPolicyText: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="font-bold text-stone-700">Grievance Officer Name</label>
                <input
                  value={settingsForm.grievanceOfficerName}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      grievanceOfficerName: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                />
              </div>
              <div>
                <label className="font-bold text-stone-700">Grievance Officer Email</label>
                <input
                  type="email"
                  value={settingsForm.grievanceOfficerEmail}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      grievanceOfficerEmail: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                />
              </div>
              <div>
                <label className="font-bold text-stone-700">Grievance Officer Phone</label>
                <input
                  value={settingsForm.grievanceOfficerPhone}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      grievanceOfficerPhone: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-stone-300 p-2"
                />
              </div>
            </div>

            <button
              type="submit"
              className="rounded-xl bg-stone-900 px-5 py-2.5 font-bold text-white"
            >
              Save Platform Policy Settings
            </button>
          </form>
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
                      {new Date(a.createdAt).toLocaleString()}
                    </td>
                    <td className="py-2 pr-3">
                      {a.actorEmail ?? a.actorRole} ({a.actorRole})
                    </td>
                    <td className="py-2 pr-3 font-mono font-bold">{a.action}</td>
                    <td className="py-2 pr-3 font-mono">
                      {a.entityType}:{String(a.entityId).slice(0, 8)}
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
  );
}
