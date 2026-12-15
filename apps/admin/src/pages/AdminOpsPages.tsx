import { useMemo, useState } from 'react';
import {
  formatInr,
  formatIncidentSeverityLabel,
  formatIncidentStatusLabel,
  formatIstDate,
  formatIstDateTime,
  formatIstTimeRange,
  formatListingStatusLabel,
  formatOrderStatusLabel,
  formatPaymentStatusLabel,
  formatSentenceCase,
  formatStaffRoleLabel,
  formatTicketCategoryLabel,
  formatTicketStatusLabel,
  LISTING_TYPE_LABELS,
  ListingType,
  ORDER_FILTER_OPTIONS,
} from '@dezzlr/shared';
import { ActionDialog, ConfirmDialog } from '@dezzlr/shared-ui';
import { ApiError, apiFetch } from '../lib/api';

export function AdminModerationView({
  listings,
  onReload,
  onMessage,
  onError,
}: {
  listings: any[];
  onReload: () => Promise<void>;
  onMessage: (m: string) => void;
  onError: (e: string) => void;
}) {
  const [target, setTarget] = useState<{
    id: string;
    title: string;
    action: 'BLOCK' | 'RESTORE';
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const submitModeration = async (reason: string) => {
    if (!target) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/listings/${target.id}/moderate`, {
        method: 'POST',
        body: JSON.stringify({ action: target.action, reason }),
      });
      onMessage(
        target.action === 'BLOCK'
          ? `"${target.title}" blocked from customer discovery.`
          : `"${target.title}" restored.`,
      );
      setTarget(null);
      await onReload();
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'Moderation update failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
          Listings Moderation
        </h1>
        <p className="text-xs text-stone-600">
          Review active surplus listings and block or restore items for food safety or policy compliance.
        </p>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-[#E4DDD0] bg-white p-4">
        {listings.length === 0 ? (
          <div className="py-10 text-center text-xs text-stone-500">
            No marketplace listings found.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E4DDD0] text-stone-500">
              <tr>
                <th className="py-2.5 pr-3">Listing</th>
                <th className="py-2.5 pr-3">Type & Diet</th>
                <th className="py-2.5 pr-3">Partner</th>
                <th className="py-2.5 pr-3">Food Price</th>
                <th className="py-2.5 pr-3">Avail / Res / Coll</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5">Moderate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {listings.map((l) => (
                <tr key={l.id} className="hover:bg-[#FAF7F2]/60">
                  <td className="py-3 pr-3 font-bold text-[#18221D]">{l.title}</td>
                  <td className="py-3 pr-3">
                    <span className="font-semibold">
                      {LISTING_TYPE_LABELS[l.listingType as ListingType] ??
                        formatSentenceCase(l.listingType)}
                    </span>{' '}
                    <span
                      className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                        l.dietaryType === 'EGG'
                          ? 'bg-amber-100 text-amber-900'
                          : l.dietaryType === 'NON_VEG'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-emerald-100 text-[#0B5D3B]'
                      }`}
                    >
                      {l.dietaryType === 'EGG'
                        ? 'Contains Egg'
                        : l.dietaryType === 'NON_VEG'
                          ? 'Non-Veg'
                          : 'Veg'}
                    </span>
                  </td>
                  <td className="py-3 pr-3 text-stone-700">
                    {l.businessName} ({l.neighborhood})
                  </td>
                  <td className="py-3 pr-3 font-semibold text-[#0B5D3B]">
                    {formatInr(l.discountedPricePaise)}
                  </td>
                  <td className="py-3 pr-3 font-mono">
                    {l.availableQty} / {l.reservedQty} / {l.collectedQty}
                  </td>
                  <td className="py-3 pr-3">
                    <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-bold">
                      {formatListingStatusLabel(l.status)}
                    </span>
                  </td>
                  <td className="py-3">
                    {l.status !== 'MODERATED_BLOCKED' ? (
                      <button
                        type="button"
                        onClick={() =>
                          setTarget({ id: l.id, title: l.title, action: 'BLOCK' })
                        }
                        className="rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 font-bold text-red-700 hover:bg-red-100"
                      >
                        Block
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setTarget({ id: l.id, title: l.title, action: 'RESTORE' })
                        }
                        className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 font-bold text-[#0B5D3B] hover:bg-emerald-100"
                      >
                        Restore
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ActionDialog
        open={Boolean(target)}
        title={
          target?.action === 'BLOCK' ? 'Block marketplace listing?' : 'Restore listing?'
        }
        message={
          target?.action === 'BLOCK'
            ? `"${target.title}" will be hidden immediately from customers.`
            : `Restore "${target?.title ?? ''}" after resolving moderation concerns.`
        }
        inputLabel="Moderation Reason"
        initialValue={
          target?.action === 'BLOCK'
            ? 'Blocked during marketplace moderation review'
            : 'Restored after compliance verification'
        }
        minLength={4}
        required
        confirmLabel={target?.action === 'BLOCK' ? 'Block Listing' : 'Restore Listing'}
        tone={target?.action === 'BLOCK' ? 'danger' : 'primary'}
        busy={busy}
        onConfirm={(reason) => void submitModeration(reason)}
        onCancel={() => setTarget(null)}
      />
    </div>
  );
}

export function AdminOrdersView({
  orders,
  onReload,
  onMessage,
  onError,
}: {
  orders: any[];
  onReload: () => Promise<void>;
  onMessage: (m: string) => void;
  onError: (e: string) => void;
}) {
  const [refundTarget, setRefundTarget] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showStatusGuide, setShowStatusGuide] = useState(false);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const statuses = statusFilter
      ? statusFilter.split(',').map((s) => s.trim().toUpperCase())
      : [];

    return orders.filter((o) => {
      if (q) {
        const matches =
          String(o.orderNumber || '').toLowerCase().includes(q) ||
          String(o.customerName || '').toLowerCase().includes(q) ||
          String(o.customerEmail || '').toLowerCase().includes(q) ||
          String(o.businessName || '').toLowerCase().includes(q);
        if (!matches) return false;
      }

      if (statuses.length > 0) {
        const raw = String(o.status || '').toUpperCase();
        const origin = o.originStatus ? String(o.originStatus).toUpperCase() : '';
        const matchesStatus =
          statuses.includes(raw) ||
          ((raw === 'REFUNDED' || raw === 'REFUND_REQUIRED') &&
            Boolean(origin) &&
            statuses.includes(origin));
        if (!matchesStatus) return false;
      }

      if (fromDate || toDate) {
        const istDay = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Kolkata',
        }).format(new Date(o.createdAt));
        if (fromDate && istDay < fromDate) return false;
        if (toDate && istDay > toDate) return false;
      }

      return true;
    });
  }, [orders, searchQuery, statusFilter, fromDate, toDate]);

  const submitRefund = async (reason: string) => {
    if (!refundTarget) return;
    setBusy(true);
    try {
      await apiFetch(`/orders/${refundTarget.id}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason, kind: 'FULL' }),
      });
      onMessage(`Full refund queued/processed for ${refundTarget.orderNumber}.`);
      setRefundTarget(null);
      await onReload();
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'Unable to process order refund.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            Orders & Refunds
          </h1>
          <p className="text-xs text-stone-600">
            Monitor customer orders, confirmed IST pickup windows, receipts, and process support refunds.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowStatusGuide((prev) => !prev)}
          className="rounded-full border border-[#D8D0C2] bg-white px-3 py-1 text-xs font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
        >
          {showStatusGuide ? 'Hide status guide' : 'Status guide'}
        </button>
      </div>

      {showStatusGuide && (
        <div className="grid gap-2 rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2] p-3.5 text-xs sm:grid-cols-2">
          {ORDER_FILTER_OPTIONS.map((opt) => (
            <div key={opt.value}>
              <span className="font-extrabold text-[#18221D]">{opt.label}: </span>
              <span className="text-stone-600">{opt.description}</span>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 rounded-2xl border border-[#E4DDD0] bg-white p-3 sm:grid-cols-12">
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search customer name, email, order ID, or partner..."
          aria-label="Search customer, order ID, or partner"
          className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs sm:col-span-5"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter orders by status"
          className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold sm:col-span-3"
        >
          <option value="">All Statuses</option>
          {ORDER_FILTER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1.5 sm:col-span-4">
          <input
            type="date"
            value={fromDate}
            max={toDate || undefined}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="From order date (IST)"
            className="min-w-0 flex-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-2 text-xs"
          />
          <span className="text-xs text-stone-400">–</span>
          <input
            type="date"
            value={toDate}
            min={fromDate || undefined}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="To order date (IST)"
            className="min-w-0 flex-1 rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-2 text-xs"
          />
          {(searchQuery || statusFilter || fromDate || toDate) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('');
                setFromDate('');
                setToDate('');
              }}
              className="rounded-xl border border-[#D8D0C2] px-2.5 py-2 text-xs font-bold text-stone-600 hover:bg-stone-50"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-[#E4DDD0] bg-white p-4">
        {filteredOrders.length === 0 ? (
          <div className="py-10 text-center text-xs text-stone-500">
            No customer orders matched the selected filters.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E4DDD0] text-stone-500">
              <tr>
                <th className="py-2.5 pr-3">Order</th>
                <th className="py-2.5 pr-3">Customer</th>
                <th className="py-2.5 pr-3">Partner & Location</th>
                <th className="py-2.5 pr-3">Pickup Slot</th>
                <th className="py-2.5 pr-3">Food Subtotal</th>
                <th className="py-2.5 pr-3">Platform Fee + Tax</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredOrders.map((o) => {
                const shownStatus = o.displayStatus ?? o.status;
                return (
                  <tr key={o.id} className="hover:bg-[#FAF7F2]/60">
                    <td className="py-3 pr-3">
                      <div className="font-mono font-bold text-[#18221D]">{o.orderNumber}</div>
                      <div className="text-[10px] text-stone-500">
                        {formatIstDateTime(o.createdAt)}
                      </div>
                      {o.dezzlrReceiptNumber && (
                        <div className="font-mono text-[10px] text-stone-400">
                          {o.dezzlrReceiptNumber}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3">{o.customerName}</td>
                    <td className="py-3 pr-3">
                      <div className="font-semibold text-[#18221D]">{o.businessName}</div>
                      <div className="text-[11px] text-stone-500">{o.locationName}</div>
                      {o.itemsSummary && (
                        <div className="text-[11px] text-stone-600">{o.itemsSummary}</div>
                      )}
                    </td>
                    <td className="py-3 pr-3 text-stone-600">
                      {o.pickupSlotStart && o.pickupSlotEnd
                        ? `${formatIstDate(o.pickupSlotStart)}, ${formatIstTimeRange(
                            o.pickupSlotStart,
                            o.pickupSlotEnd,
                          )}`
                        : '—'}
                    </td>
                    <td className="py-3 pr-3 font-semibold text-amber-900">
                      {formatInr(o.foodSubtotalPaise)}
                    </td>
                    <td className="py-3 pr-3 font-bold text-[#0B5D3B]">
                      {formatInr(o.amountCollectedByDezzlrPaise)}
                    </td>
                    <td className="py-3 pr-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-bold">
                          {formatOrderStatusLabel(shownStatus)}
                        </span>
                        {o.refundBadge && shownStatus !== 'REFUNDED' && shownStatus !== 'REFUND_REQUIRED' && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-[#0B5D3B]">
                            {o.refundBadge}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-[10px] text-stone-500">
                        Payment: {formatPaymentStatusLabel(o.reservationFeePaymentStatus)}
                      </div>
                    </td>
                    <td className="py-3">
                      {(o.status === 'CONFIRMED' || o.status === 'REFUND_REQUIRED') && (
                        <button
                          type="button"
                          onClick={() => setRefundTarget(o)}
                          className="rounded-xl bg-amber-100 px-3 py-1.5 font-bold text-amber-950 hover:bg-amber-200"
                        >
                          Refund Full
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <ActionDialog
        open={Boolean(refundTarget)}
        title="Issue full customer refund?"
        message={
          refundTarget
            ? `Order ${refundTarget.orderNumber} will be refunded in full (food price + platform fee) and any open payable voided.`
            : ''
        }
        inputLabel="Refund Reason"
        initialValue="Customer support approved full order refund"
        minLength={5}
        required
        confirmLabel="Issue Full Refund"
        tone="danger"
        busy={busy}
        onConfirm={(reason) => void submitRefund(reason)}
        onCancel={() => setRefundTarget(null)}
      />
    </div>
  );
}

export function AdminIncidentsView({
  incidents,
  onReload,
  onMessage,
  onError,
}: {
  incidents: any[];
  onReload: () => Promise<void>;
  onMessage: (m: string) => void;
  onError: (e: string) => void;
}) {
  const [target, setTarget] = useState<{
    id: string;
    status: 'ACTION_TAKEN' | 'CLOSED';
    blockListing: boolean;
    businessName: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const submitIncidentAction = async (actionTaken: string) => {
    if (!target) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/incidents/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: target.status,
          actionTaken,
          blockListing: target.blockListing,
        }),
      });
      onMessage(`Food safety case updated (${formatIncidentStatusLabel(target.status)}).`);
      setTarget(null);
      await onReload();
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'Unable to update food safety case.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
          Food Safety Reports
        </h1>
        <p className="text-xs text-stone-600">
          Investigate freshness complaints, block affected listings immediately, and document resolution notes.
        </p>
      </div>

      {incidents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D8D0C2] bg-white p-10 text-center text-xs text-stone-500">
          No food safety incidents reported right now.
        </div>
      ) : (
        <div className="space-y-3">
          {incidents.map((inc) => (
            <div
              key={inc.id}
              className="space-y-2 rounded-2xl border border-[#E4DDD0] bg-white p-5 text-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-800">
                    {formatIncidentSeverityLabel(inc.severity)}
                  </span>{' '}
                  <strong className="text-sm text-[#18221D]">{inc.businessName}</strong>
                  {inc.listingTitle ? ` · ${inc.listingTitle}` : ''}
                  {inc.orderNumber ? ` (${inc.orderNumber})` : ''}
                  <div className="mt-1 text-stone-500">
                    Reported by {inc.reporterName}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#FAF7F2] px-2.5 py-0.5 font-bold text-[#18221D]">
                    {formatIncidentStatusLabel(inc.status)}
                  </span>
                  {inc.status !== 'CLOSED' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setTarget({
                            id: inc.id,
                            status: 'ACTION_TAKEN',
                            blockListing: true,
                            businessName: inc.businessName,
                          })
                        }
                        className="rounded-xl bg-red-700 px-3 py-1.5 font-bold text-white"
                      >
                        Block Listing & Act
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setTarget({
                            id: inc.id,
                            status: 'CLOSED',
                            blockListing: false,
                            businessName: inc.businessName,
                          })
                        }
                        className="rounded-xl bg-[#0B5D3B] px-3 py-1.5 font-bold text-white"
                      >
                        Close Case
                      </button>
                    </>
                  )}
                </div>
              </div>
              <p className="text-stone-700">{inc.summary}</p>
              {inc.actionTaken && (
                <p className="font-semibold text-[#0B5D3B]">
                  Action Taken: {inc.actionTaken}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      <ActionDialog
        open={Boolean(target)}
        title={
          target?.blockListing
            ? 'Block listing & record safety action'
            : 'Close food safety incident'
        }
        message={`Store: ${target?.businessName ?? ''}`}
        inputLabel="Action Taken"
        initialValue={
          target?.blockListing
            ? 'Blocked unsafe listing and notified store owner'
            : 'Reviewed food safety report and logged corrective notes'
        }
        minLength={5}
        required
        confirmLabel="Save Resolution"
        tone={target?.blockListing ? 'danger' : 'primary'}
        busy={busy}
        onConfirm={(val) => void submitIncidentAction(val)}
        onCancel={() => setTarget(null)}
      />
    </div>
  );
}

export function AdminTicketsView({
  tickets,
  onReload,
  onMessage,
  onError,
}: {
  tickets: any[];
  onReload: () => Promise<void>;
  onMessage: (m: string) => void;
  onError: (e: string) => void;
}) {
  const [target, setTarget] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);

  const submitResolve = async (resolutionNotes: string) => {
    if (!target) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/tickets/${target.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'RESOLVED', resolutionNotes }),
      });
      onMessage(`Support ticket marked resolved.`);
      setTarget(null);
      await onReload();
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'Unable to resolve ticket.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
          Support Desk
        </h1>
        <p className="text-xs text-stone-600">
          Respond to customer and merchant support tickets cleanly.
        </p>
      </div>

      {tickets.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D8D0C2] bg-white p-10 text-center text-xs text-stone-500">
          No support tickets found.
        </div>
      ) : (
        <div className="space-y-3">
          {tickets.map((t) => (
            <div
              key={t.id}
              className="space-y-2 rounded-2xl border border-[#E4DDD0] bg-white p-5 text-xs"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="text-sm font-extrabold text-[#18221D]">
                    {t.subject}
                  </span>{' '}
                  ·{' '}
                  <span className="font-semibold text-[#0B5D3B]">
                    {formatTicketCategoryLabel(t.category)}
                  </span>
                  <div className="mt-0.5 text-stone-500">
                    {t.userName} ({t.userEmail})
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[#FAF7F2] px-2.5 py-0.5 font-bold">
                    {formatTicketStatusLabel(t.status)}
                  </span>
                  {t.status !== 'RESOLVED' && (
                    <button
                      type="button"
                      onClick={() => setTarget(t)}
                      className="rounded-xl bg-[#0B5D3B] px-3.5 py-1.5 font-bold text-white"
                    >
                      Resolve
                    </button>
                  )}
                </div>
              </div>
              <p className="text-stone-700">{t.description}</p>
              {t.resolutionNotes && (
                <p className="font-semibold text-[#0B5D3B]">
                  Resolution: {t.resolutionNotes}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      <ActionDialog
        open={Boolean(target)}
        title="Resolve support ticket"
        message={target ? `Ticket: ${target.subject}` : ''}
        inputLabel="Resolution Note"
        initialValue="Reviewed and resolved"
        minLength={4}
        required
        confirmLabel="Mark Resolved"
        tone="primary"
        busy={busy}
        onConfirm={(notes) => void submitResolve(notes)}
        onCancel={() => setTarget(null)}
      />
    </div>
  );
}

export function AdminUsersView({
  users,
  onReload,
  onMessage,
  onError,
}: {
  users: any[];
  onReload: () => Promise<void>;
  onMessage: (m: string) => void;
  onError: (e: string) => void;
}) {
  const [confirmTarget, setConfirmTarget] = useState<{
    id: string;
    fullName: string;
    nextStatus: 'ACTIVE' | 'SUSPENDED';
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const submitStatus = async () => {
    if (!confirmTarget) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/users/${confirmTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: confirmTarget.nextStatus }),
      });
      onMessage(
        `${confirmTarget.fullName} updated to ${formatSentenceCase(
          confirmTarget.nextStatus,
        )}.`,
      );
      setConfirmTarget(null);
      await onReload();
    } catch (e) {
      onError(e instanceof ApiError ? e.message : 'User status update failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
          Marketplace Users
        </h1>
        <p className="text-xs text-stone-600">
          View customer, partner owner, and counter staff accounts.
        </p>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-[#E4DDD0] bg-white p-4">
        {users.length === 0 ? (
          <div className="py-10 text-center text-xs text-stone-500">No users found.</div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E4DDD0] text-stone-500">
              <tr>
                <th className="py-2.5 pr-3">Name</th>
                <th className="py-2.5 pr-3">Email</th>
                <th className="py-2.5 pr-3">Phone</th>
                <th className="py-2.5 pr-3">Role</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-[#FAF7F2]/60">
                  <td className="py-3 pr-3 font-bold text-[#18221D]">{u.fullName}</td>
                  <td className="py-3 pr-3">{u.email}</td>
                  <td className="py-3 pr-3">
                    {u.phone ?? '—'}{' '}
                    {u.phoneVerified && (
                      <span className="font-bold text-[#0B5D3B]">✓</span>
                    )}
                  </td>
                  <td className="py-3 pr-3">{formatStaffRoleLabel(u.role)}</td>
                  <td className="py-3 pr-3 font-bold">
                    {formatSentenceCase(u.status)}
                  </td>
                  <td className="py-3">
                    {u.role !== 'ADMIN' && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmTarget({
                            id: u.id,
                            fullName: u.fullName,
                            nextStatus: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                          })
                        }
                        className="rounded-xl border border-[#D8D0C2] px-3 py-1.5 font-bold text-[#18221D] hover:bg-[#FAF7F2]"
                      >
                        {u.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.nextStatus === 'SUSPENDED'
            ? 'Suspend user account?'
            : 'Reactivate user account?'
        }
        message={
          confirmTarget?.nextStatus === 'SUSPENDED'
            ? `${confirmTarget.fullName} will be signed out and blocked from placing orders.`
            : `${confirmTarget?.fullName ?? ''} will regain account access.`
        }
        confirmLabel={confirmTarget?.nextStatus === 'SUSPENDED' ? 'Suspend' : 'Activate'}
        tone={confirmTarget?.nextStatus === 'SUSPENDED' ? 'danger' : 'primary'}
        busy={busy}
        onConfirm={() => void submitStatus()}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}

export function AdminAuditLogsView({ auditLogs }: { auditLogs: any[] }) {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
          Audit Logs
        </h1>
        <p className="text-xs text-stone-600">
          Immutable log of KYC verifications, payouts, moderation actions, and policy updates.
        </p>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-[#E4DDD0] bg-white p-4">
        {auditLogs.length === 0 ? (
          <div className="py-10 text-center text-xs text-stone-500">
            No audit events recorded yet.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E4DDD0] text-stone-500">
              <tr>
                <th className="py-2.5 pr-3">Timestamp</th>
                <th className="py-2.5 pr-3">Actor</th>
                <th className="py-2.5 pr-3">Action</th>
                <th className="py-2.5 pr-3">Entity</th>
                <th className="py-2.5">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {auditLogs.map((a) => (
                <tr key={a.id} className="hover:bg-[#FAF7F2]/60">
                  <td className="whitespace-nowrap py-2.5 pr-3 text-stone-600">
                    {formatIstDateTime(a.createdAt)}
                  </td>
                  <td className="py-2.5 pr-3">
                    {a.actorEmail ?? formatStaffRoleLabel(a.actorRole)} (
                    {formatStaffRoleLabel(a.actorRole)})
                  </td>
                  <td className="py-2.5 pr-3 font-semibold text-[#18221D]">
                    {formatSentenceCase(a.action)}
                  </td>
                  <td className="py-2.5 pr-3 text-stone-700">
                    {formatSentenceCase(a.entityType)} · {String(a.entityId).slice(0, 8)}
                  </td>
                  <td className="max-w-xs break-all py-2.5 font-mono text-[11px] text-stone-600">
                    {a.after ? JSON.stringify(a.after) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
