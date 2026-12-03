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
  Store,
  Ticket,
  Users,
} from 'lucide-react';
import { formatInr } from '@dezzlr/shared';
import { AdminSession, ApiError, apiFetch, getAdminSession, setAdminSession } from './lib/api';
import { AdminLoginPage } from './pages/AdminLoginPage';

type TabKey =
  | 'overview'
  | 'merchants'
  | 'listings'
  | 'orders'
  | 'tickets'
  | 'users'
  | 'audit';

export function App() {
  const [session, setSession] = useState<AdminSession | null>(() => getAdminSession());
  const [tab, setTab] = useState<TabKey>('overview');
  const [analytics, setAnalytics] = useState<any>(null);
  const [merchants, setMerchants] = useState<any[]>([]);
  const [listings, setListings] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [tickets, setTickets] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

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
      } else if (target === 'tickets') {
        setTickets(await apiFetch('/admin/tickets'));
      } else if (target === 'users') {
        setUsers(await apiFetch('/admin/users'));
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
    try {
      await apiFetch(`/admin/merchants/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ status, notes }),
      });
      setMsg(`Merchant updated to ${status}`);
      await refreshTab('merchants');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Action failed');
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
    const reason = window.prompt('Refund reason:', 'Customer support approved refund');
    if (!reason) return;
    try {
      await apiFetch(`/orders/${orderId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setMsg('Refund processed cleanly');
      await refreshTab('orders');
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'Refund failed');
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

  const runSettlementBatch = async () => {
    const res = await apiFetch<{ generatedCount: number }>('/admin/settlements/generate', {
      method: 'POST',
    });
    setMsg(`Generated ${res.generatedCount} merchant settlement batch(es).`);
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
              <div className="text-[11px] text-stone-500">{session.user.email}</div>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1">
            {navBtn('overview', 'Analytics & Jobs', Activity)}
            {navBtn('merchants', 'Merchants KYC', Store)}
            {navBtn('listings', 'Moderation', Package)}
            {navBtn('orders', 'Orders & Refunds', ClipboardList)}
            {navBtn('tickets', 'Support Desk', Ticket)}
            {navBtn('users', 'Users', Users)}
            {navBtn('audit', 'Audit Logs', Shield)}
            <button
              type="button"
              onClick={() => {
                setAdminSession(null);
                setSession(null);
              }}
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
                <div className="text-xs font-semibold text-stone-500">Platform GMV</div>
                <div className="mt-1 text-2xl font-extrabold">
                  {formatInr(analytics.orders.gmvPaise)}
                </div>
                <div className="text-xs text-emerald-800">
                  Commission: {formatInr(analytics.orders.commissionPaise)}
                </div>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <div className="text-xs font-semibold text-stone-500">Merchants</div>
                <div className="mt-1 text-2xl font-extrabold">
                  {analytics.merchants.verified} verified
                </div>
                <div className="text-xs text-amber-700">
                  {analytics.merchants.pendingReview} pending KYC review
                </div>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <div className="text-xs font-semibold text-stone-500">Orders</div>
                <div className="mt-1 text-2xl font-extrabold">
                  {analytics.orders.collected} collected
                </div>
                <div className="text-xs text-stone-500">
                  {analytics.orders.total} total · {analytics.orders.expired} expired
                </div>
              </div>
              <div className="rounded-2xl bg-emerald-950 p-4 text-white">
                <div className="text-xs text-emerald-200">Food Waste Prevented</div>
                <div className="mt-1 text-2xl font-extrabold">
                  {analytics.listings.estimatedFoodSavedKg} kg
                </div>
                <div className="text-xs text-emerald-200">
                  {analytics.listings.estimatedCo2AvoidedKg} kg CO₂e avoided
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white p-4">
              <div className="text-xs">
                <strong>Operations Queue:</strong> {analytics.operations.openTickets} open
                tickets · {analytics.operations.pendingJobs} pending jobs ·{' '}
                <span className="text-red-700 font-bold">
                  {analytics.operations.deadLetterJobs} dead-letter jobs
                </span>
              </div>
              <button
                type="button"
                onClick={() => void runSettlementBatch()}
                className="rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white"
              >
                Run Merchant Settlement Batch
              </button>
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
                className="rounded-2xl border border-stone-200 bg-white p-4 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-base font-extrabold text-stone-900">
                      {m.businessName}{' '}
                      <span className="text-xs font-semibold text-stone-500">
                        ({m.businessType})
                      </span>
                    </div>
                    <div className="text-xs text-stone-600">
                      Owner: {m.ownerName} ({m.ownerEmail}) · FSSAI:{' '}
                      <strong>{m.fssaiLicenseNo}</strong>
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
                      <span
                        key={d.id}
                        className="rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1"
                      >
                        {d.docType}: <strong>{d.documentNumber}</strong> ({d.status})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'listings' && (
          <div className="rounded-2xl border border-stone-200 bg-white p-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500">
                <tr>
                  <th className="py-2 pr-3">Listing</th>
                  <th className="py-2 pr-3">Merchant</th>
                  <th className="py-2 pr-3">Price</th>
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
          <div className="rounded-2xl border border-stone-200 bg-white p-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500">
                <tr>
                  <th className="py-2 pr-3">Order</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Merchant</th>
                  <th className="py-2 pr-3">Total</th>
                  <th className="py-2 pr-3">Status</th>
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
                    <td className="py-2.5 pr-3 font-semibold">{formatInr(o.totalPaise)}</td>
                    <td className="py-2.5 pr-3 font-bold">{o.status}</td>
                    <td className="py-2.5">
                      {(o.status === 'CONFIRMED' || o.status === 'REFUND_REQUIRED') && (
                        <button
                          type="button"
                          onClick={() => void refundOrder(o.id)}
                          className="rounded-lg bg-amber-100 px-2.5 py-1 font-bold text-amber-900"
                        >
                          Issue Refund
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'tickets' && (
          <div className="space-y-3">
            {tickets.map((t) => (
              <div
                key={t.id}
                className="rounded-2xl border border-stone-200 bg-white p-4 text-xs space-y-2"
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
          <div className="rounded-2xl border border-stone-200 bg-white p-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500">
                <tr>
                  <th className="py-2 pr-3">Name</th>
                  <th className="py-2 pr-3">Email</th>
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

        {tab === 'audit' && (
          <div className="rounded-2xl border border-stone-200 bg-white p-4 overflow-x-auto">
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
                    <td className="py-2 pr-3 whitespace-nowrap">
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
