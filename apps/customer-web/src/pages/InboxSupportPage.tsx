import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  LifeBuoy,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  formatIstDate,
  formatIstDateTime,
  formatTicketStatusLabel,
  TICKET_CATEGORIES,
  TicketCategory,
} from '@dezzlr/shared';
import { AsyncButton, CollapsibleSection, useToast } from '@dezzlr/shared-ui';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch, CustomerOrder } from '../lib/api';

interface InboxNotification {
  id: string;
  type?: string;
  title: string;
  body: string;
  metadata?: Record<string, unknown> | null;
  isRead: boolean;
  createdAt: string;
}

interface SupportTicket {
  id: string;
  orderId: string | null;
  orderNumber?: string | null;
  category: string;
  subject: string;
  description: string;
  status: string;
  resolutionNotes?: string | null;
  createdAt: string;
}

const CATEGORY_LABELS: Record<TicketCategory, string> = {
  ORDER_ISSUE: 'Order & Pickup Issue',
  QUALITY_COMPLAINT: 'Food Quality / Veg-Egg Concern',
  REFUND_REQUEST: 'Refund or Settlement Question',
  ACCOUNT_HELP: 'Account & Phone OTP Help',
};

export function InboxSupportPage() {
  const { session, publicConfig, refreshUnreadCount } = useAuthCart();
  const toast = useToast();

  const [notifications, setNotifications] = useState<InboxNotification[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [recentOrders, setRecentOrders] = useState<CustomerOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const [orderId, setOrderId] = useState('');
  const [category, setCategory] = useState<TicketCategory>('ORDER_ISSUE');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ticketFormOpen, setTicketFormOpen] = useState(false);
  const [markingReadIds, setMarkingReadIds] = useState<Set<string>>(new Set());
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const [openFaq, setOpenFaq] = useState<number>(0);

  const faqs = [
    {
      q: 'Are items Veg, Egg, or Non-Veg? Do you sell surprise bags?',
      a: 'No surprise bags. Every bakery item, meal box, or combo shows its exact name, portion label, and an explicit Veg (Eggless), Contains Egg, or Non-Veg badge before you pay.',
    },
    {
      q: 'Where do I see my pickup slot and code?',
      a: 'Every listing and order clearly displays its pickup slot window (e.g. Today, 7:00 PM – 10:00 PM). Once payment is confirmed, your single-use QR ticket and 6-character code stay ready in Orders.',
    },
    {
      q: 'What happens if I cancel early or miss my pickup window?',
      a:
        publicConfig?.policies?.cancellationPolicyText ??
        'Cancel before the store cutoff window for a refund. For missed pickups (No-Show), the store decides whether to refund the food amount while the platform fee is retained.',
    },
    {
      q: 'How are bakery freshness and food safety checked?',
      a: 'Every listed counter is verified with an active FSSAI registration and declares preparation time, best-before time, storage instructions, and allergens on each batch.',
    },
  ];

  const loadData = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError('');
    try {
      const [notifRes, ticketRes, ordersRes] = await Promise.all([
        apiFetch<InboxNotification[]>('/notifications'),
        apiFetch<SupportTicket[]>('/support/tickets/my'),
        apiFetch<CustomerOrder[]>('/orders/my'),
      ]);
      setNotifications(Array.isArray(notifRes) ? notifRes : []);
      setTickets(Array.isArray(ticketRes) ? ticketRes : []);
      setRecentOrders(Array.isArray(ordersRes) ? ordersRes.slice(0, 25) : []);
      await refreshUnreadCount();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to load help & notifications',
      );
    } finally {
      setLoading(false);
    }
  }, [session, refreshUnreadCount]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const markNotificationRead = async (id: string) => {
    if (markingReadIds.has(id)) return;
    setMarkingReadIds((prev) => new Set(prev).add(id));
    try {
      await apiFetch(`/notifications/${id}/read`, { method: 'PATCH', body: '{}' });
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
      );
      await refreshUnreadCount();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not mark notification as read.',
      );
    } finally {
      setMarkingReadIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const trimmedSubject = subject.trim();
    const trimmedDesc = description.trim();
    if (trimmedSubject.length < 4 || trimmedDesc.length < 10) {
      const msg =
        trimmedSubject.length < 4
          ? 'Please enter a subject of at least 4 characters.'
          : 'Please describe the issue in at least 10 characters.';
      setError(msg);
      toast.error(msg);
      setTicketFormOpen(true);
      return;
    }
    setSubmitting(true);
    setError('');
    setSuccessMessage('');
    try {
      await apiFetch('/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          ...(orderId ? { orderId } : {}),
          category,
          subject: trimmedSubject,
          description: trimmedDesc,
        }),
      });
      setOrderId('');
      setSubject('');
      setDescription('');
      setTicketFormOpen(false);
      const msg = 'Support ticket submitted! We will update you here shortly.';
      setSuccessMessage(msg);
      toast.success(msg);
      await loadData();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Could not submit ticket';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const [notifFilter, setNotifFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [showAllNotifs, setShowAllNotifs] = useState(false);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const markAllNotificationsRead = async () => {
    if (markingAllRead) return;
    setMarkingAllRead(true);
    try {
      await apiFetch('/notifications/read-all', { method: 'PATCH', body: '{}' });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      await refreshUnreadCount();
      toast.success('All updates marked as read.');
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : 'Could not mark all notifications as read.',
      );
    } finally {
      setMarkingAllRead(false);
    }
  };

  // Deduplicate legacy redundant/twin notifications per order so the inbox stays calm and clear
  const cleanNotifications = (() => {
    const seen = new Set<string>();
    const result: InboxNotification[] = [];
    for (const item of notifications) {
      const meta = item.metadata as { orderId?: string } | null | undefined;
      const orderId =
        meta?.orderId
          ? String(meta.orderId)
          : (item.title.match(/DZ-\d{8}-[A-Z0-9]+/)?.[0] ?? '');
      const notifType = String(item.type || item.title.replace(/DZ-\d{8}-[A-Z0-9]+/, '').trim());
      const groupKey = orderId
        ? notifType === 'MERCHANT_CANCELLED_REFUND' || notifType === 'ORDER_REFUNDED'
          ? `${orderId}:CANCEL_REFUND`
          : `${orderId}:${notifType}`
        : `single:${item.id}`;
      if (seen.has(groupKey)) continue;
      seen.add(groupKey);
      const normalizedTitle = item.title.replace(/^Reservation\s+/, 'Order ');
      const normalizedBody = item.body
        .replace(/Reservation fee was not completed/gi, 'Online payment was not completed')
        .replace(/Your Dezzlr reservation fee will be refunded automatically\.?/gi, 'Your full online payment is refunded automatically.')
        .replace(/Refund initiated for your reservation fee/gi, 'Full refund initiated');
      result.push({
        ...item,
        title: normalizedTitle,
        body: normalizedBody,
      });
    }
    return notifFilter === 'UNREAD' ? result.filter((n) => !n.isRead) : result;
  })();

  const displayedNotifications = showAllNotifs
    ? cleanNotifications
    : cleanNotifications.slice(0, 8);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section className="bg-[#0B5D3B] px-4 pt-5 pb-6 text-white md:rounded-3xl md:px-7 md:py-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F3C64F] text-[#0B5D3B]">
              <LifeBuoy className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">
                Help & Support
              </h1>
              <p className="mt-0.5 text-xs text-emerald-100 md:text-sm">
                Quick answers, live pickup updates, and direct support for every order.
              </p>
            </div>
          </div>
          {session && (
            <div className="flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-bold">
              <Bell className="h-3.5 w-3.5 text-[#F3C64F]" />
              <span>{unreadCount} unread updates</span>
            </div>
          )}
        </div>
      </section>

      {error && (
        <div className="mx-4 flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700 md:mx-0">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {successMessage && (
        <div className="mx-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-[#0B5D3B] md:mx-0">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      <div className="grid gap-6 px-4 md:px-0 lg:grid-cols-12">
        {/* Support Tools, FAQs & Ticket Form (shown after Inbox updates on mobile) */}
        <div className="order-2 space-y-5 lg:order-1 lg:col-span-5">
          {/* FAQs */}
          <CollapsibleSection
            title="Frequently Asked Questions"
            badge={faqs.length}
            defaultOpen={false}
            action={<HelpCircle className="h-4 w-4 text-[#0B5D3B]" />}
          >
            <div className="divide-y divide-[#EFE8DA]">
              {faqs.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q} className="py-2.5 first:pt-0 last:pb-0">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                      className="flex w-full items-center justify-between gap-2 text-left text-xs font-extrabold text-[#18221D]"
                    >
                      <span>{item.q}</span>
                      {isOpen ? (
                        <ChevronUp className="h-4 w-4 shrink-0 text-[#5E6B63]" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[#5E6B63]" />
                      )}
                    </button>
                    {isOpen && (
                      <p className="mt-1.5 text-xs leading-relaxed text-[#5E6B63]">
                        {item.a}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </CollapsibleSection>

          {/* Grievance Officer */}
          <div className="rounded-3xl border border-[#CBE2D2] bg-[#EFF7F1] p-5">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#0B5D3B]">
              <ShieldCheck className="h-4 w-4" />
              <span>Grievance & Compliance Desk</span>
            </div>
            <div className="mt-2.5 space-y-1 text-xs text-[#223A2E]">
              <div className="font-extrabold">
                {publicConfig?.grievanceOfficer?.name ?? 'Dezzlr Grievance Officer'}
              </div>
              <div className="flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 text-[#0B5D3B]" />
                <span>
                  {publicConfig?.grievanceOfficer?.email ?? 'grievance@dezzlr.in'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5 text-[#0B5D3B]" />
                <span>
                  {publicConfig?.grievanceOfficer?.phone ?? '+91-80000-00000'}
                </span>
              </div>
            </div>
          </div>

          {/* Submit Support Ticket */}
          {session ? (
            <CollapsibleSection
              open={ticketFormOpen}
              onOpenChange={setTicketFormOpen}
              title="Open a Support Ticket"
              subtitle="Ask about an order, refund, or account issue"
              action={<MessageSquare className="h-4 w-4 text-[#0B5D3B]" />}
            >
              <form
                noValidate
                onSubmit={(e) => void handleSubmitTicket(e)}
                className="space-y-3.5"
              >
                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                    Related Order (optional)
                  </label>
                  <select
                    value={orderId}
                    disabled={submitting}
                    onChange={(e) => setOrderId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2 text-base font-semibold text-[#18221D] sm:text-xs"
                  >
                    <option value="">General question (no specific order)</option>
                    {recentOrders.map((ord) => (
                      <option key={ord.id} value={ord.id}>
                        {ord.orderNumber} · {ord.businessName} ({ord.status})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                    Category
                  </label>
                  <select
                    value={category}
                    disabled={submitting}
                    onChange={(e) => setCategory(e.target.value as TicketCategory)}
                    className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2 text-base font-semibold text-[#18221D] sm:text-xs"
                  >
                    {TICKET_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                    Subject
                  </label>
                  <input
                    type="text"
                    required
                    minLength={4}
                    maxLength={160}
                    disabled={submitting}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Short summary (at least 4 characters)"
                    className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2 text-base font-semibold text-[#18221D] sm:text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5E6B63]">
                    Details
                  </label>
                  <textarea
                    rows={4}
                    required
                    minLength={10}
                    maxLength={2000}
                    disabled={submitting}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Tell us what happened (minimum 10 characters)..."
                    className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3 py-2 text-base text-[#18221D] sm:text-xs"
                  />
                </div>

                <AsyncButton
                  type="submit"
                  busy={submitting}
                  busyLabel="Submitting ticket..."
                  className="w-full justify-center rounded-2xl bg-[#0B5D3B] px-5 py-3 text-xs font-extrabold text-white transition hover:bg-[#094C30]"
                >
                  Send Support Request
                </AsyncButton>
              </form>
            </CollapsibleSection>
          ) : (
            <div className="rounded-3xl border border-[#E6DFD1] bg-white p-6 text-center shadow-xs">
              <p className="text-xs font-semibold text-[#5E6B63]">
                Sign in to contact support about a specific order or read counter alerts.
              </p>
              <Link
                to="/account"
                className="mt-3 inline-flex rounded-2xl bg-[#0B5D3B] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#094C30]"
              >
                Sign In / Register
              </Link>
            </div>
          )}
        </div>

        {/* Notifications + Tickets History (first on mobile, right column on desktop) */}
        <div className="order-1 space-y-5 lg:order-2 lg:col-span-7">
          {session && (
            <>
              {/* Notifications */}
              <div className="rounded-3xl border border-[#E6DFD1] bg-white p-5 shadow-xs">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell className="h-4 w-4 text-[#0B5D3B]" />
                    <h2 className="text-base font-extrabold text-[#18221D]">
                      Order & Store Updates
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setNotifFilter('ALL')}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        notifFilter === 'ALL'
                          ? 'bg-[#0B5D3B] text-white'
                          : 'bg-[#FBF9F4] text-[#5E6B63]'
                      }`}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotifFilter('UNREAD')}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        notifFilter === 'UNREAD'
                          ? 'bg-[#0B5D3B] text-white'
                          : 'bg-[#FBF9F4] text-[#5E6B63]'
                      }`}
                    >
                      Unread ({unreadCount})
                    </button>
                    {unreadCount > 0 && (
                      <AsyncButton
                        type="button"
                        busy={markingAllRead}
                        busyLabel="Updating..."
                        onClick={() => void markAllNotificationsRead()}
                        className="rounded-full border border-[#CBE2D2] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
                      >
                        Mark all read
                      </AsyncButton>
                    )}
                    <button
                      type="button"
                      onClick={() => void loadData()}
                      disabled={loading}
                      className="inline-flex items-center gap-1 rounded-full bg-[#FBF9F4] px-3 py-1 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#E3F2EA] disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                      <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
                    </button>
                  </div>
                </div>

                {displayedNotifications.length === 0 ? (
                  <p className="rounded-2xl bg-[#FBF9F4] p-4 text-xs text-[#5E6B63]">
                    {notifFilter === 'UNREAD'
                      ? 'All caught up — no unread updates.'
                      : 'No notifications yet. Follow a store with the bell icon on Discover to hear when fresh items go live.'}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {displayedNotifications.map((notif) => (
                      <div
                        key={notif.id}
                        className={`flex items-start justify-between gap-3 rounded-2xl border p-3.5 ${
                          notif.isRead
                            ? 'border-[#EFE8DA] bg-[#FBF9F4]'
                            : 'border-[#B9DEC5] bg-[#EFF7F1]'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-extrabold text-[#18221D]">
                              {notif.title}
                            </span>
                            {!notif.isRead && (
                              <span className="rounded-full bg-[#C85A32] px-2 py-0.5 text-[10px] font-extrabold text-white">
                                New
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#4F5B54]">{notif.body}</p>
                          <div className="text-[10px] text-[#6E7A72]">
                            {formatIstDateTime(notif.createdAt)}
                          </div>
                        </div>
                        {!notif.isRead && (
                          <AsyncButton
                            type="button"
                            busy={markingReadIds.has(notif.id)}
                            busyLabel="..."
                            onClick={() => void markNotificationRead(notif.id)}
                            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#CBE2D2] bg-white px-2.5 py-1 text-[11px] font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
                          >
                            <Check className="h-3 w-3" /> Read
                          </AsyncButton>
                        )}
                      </div>
                    ))}
                    {cleanNotifications.length > 8 && (
                      <button
                        type="button"
                        onClick={() => setShowAllNotifs((prev) => !prev)}
                        className="w-full rounded-xl border border-[#EFE8DA] bg-[#FAF7F2] py-2 text-xs font-bold text-[#0B5D3B] hover:bg-[#E3F2EA]"
                      >
                        {showAllNotifs
                          ? 'Show fewer updates'
                          : `Show ${cleanNotifications.length - 8} earlier updates`}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Support Tickets List */}
              <div className="rounded-3xl border border-[#E6DFD1] bg-white p-5 shadow-xs">
                <h2 className="mb-3 text-base font-extrabold text-[#18221D]">
                  Your Support Tickets ({tickets.length})
                </h2>
                {tickets.length === 0 ? (
                  <p className="rounded-2xl bg-[#FBF9F4] p-4 text-xs text-[#5E6B63]">
                    No support tickets filed yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {tickets.map((ticket) => (
                      <div
                        key={ticket.id}
                        className="space-y-1.5 rounded-2xl border border-[#EFE8DA] bg-[#FBF9F4] p-3.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-[#18221D]">
                            {ticket.subject}
                          </span>
                          <span className="rounded-full bg-[#E3F2EA] px-2.5 py-0.5 text-[10px] font-extrabold text-[#0B5D3B]">
                            {formatTicketStatusLabel(ticket.status)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#5E6B63]">
                          <span>
                            {CATEGORY_LABELS[ticket.category as TicketCategory] ??
                              ticket.category}
                          </span>
                          <span>·</span>
                          <span>{formatIstDate(ticket.createdAt)}</span>
                        </div>
                        <p className="text-xs text-[#3D4B43]">{ticket.description}</p>
                        {ticket.resolutionNotes && (
                          <div className="rounded-xl bg-[#EFF7F1] p-2 text-[11px] font-semibold text-[#0B5D3B]">
                            Team reply: {ticket.resolutionNotes}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
