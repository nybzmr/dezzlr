import { useEffect, useState } from 'react';
import { Bell, LifeBuoy } from 'lucide-react';
import { TICKET_CATEGORIES } from '@dezzlr/shared';
import { Link } from 'react-router-dom';
import { useAuthCart } from '../context/AuthCartContext';
import { apiFetch } from '../lib/api';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

interface TicketItem {
  id: string;
  orderNumber: string | null;
  category: string;
  subject: string;
  description: string;
  status: string;
  resolutionNotes: string | null;
  createdAt: string;
}

export function InboxSupportPage() {
  const { session } = useAuthCart();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [category, setCategory] = useState<string>('ORDER_ISSUE');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const loadAll = async () => {
    if (!session) return;
    const [n, t] = await Promise.all([
      apiFetch<NotificationItem[]>('/notifications'),
      apiFetch<TicketItem[]>('/support/tickets/my'),
    ]);
    setNotifications(n);
    setTickets(t);
  };

  useEffect(() => {
    void loadAll();
  }, [session]);

  if (!session) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center">
        <p className="text-sm text-stone-600">Sign in to view notifications & support.</p>
        <Link
          to="/account"
          className="mt-3 inline-block rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white"
        >
          Sign In
        </Link>
      </div>
    );
  }

  const handleMarkRead = async (id: string) => {
    await apiFetch(`/notifications/${id}/read`, { method: 'PATCH' });
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/support/tickets', {
      method: 'POST',
      body: JSON.stringify({ category, subject, description }),
    });
    setSubject('');
    setDescription('');
    setStatusMsg('Support ticket submitted. Our admin team will respond shortly.');
    await loadAll();
  };

  return (
    <div className="space-y-6 pb-20">
      <section className="space-y-2">
        <div className="flex items-center gap-2 text-base font-extrabold text-stone-900">
          <Bell className="h-4 w-4 text-emerald-700" />
          Notifications
        </div>
        {notifications.length === 0 ? (
          <p className="rounded-xl bg-white p-4 text-xs text-stone-500">
            No notifications yet.
          </p>
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              onClick={() => !n.isRead && void handleMarkRead(n.id)}
              className={`cursor-pointer rounded-xl border p-3 ${
                n.isRead
                  ? 'border-stone-200 bg-white'
                  : 'border-emerald-300 bg-emerald-50/60'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-stone-900">{n.title}</span>
                {!n.isRead && (
                  <span className="h-2 w-2 rounded-full bg-emerald-600" />
                )}
              </div>
              <p className="mt-1 text-xs text-stone-600">{n.body}</p>
            </div>
          ))
        )}
      </section>

      <section className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4">
        <div className="flex items-center gap-2 text-base font-extrabold text-stone-900">
          <LifeBuoy className="h-4 w-4 text-amber-600" />
          Help & Support
        </div>
        {statusMsg && (
          <div className="rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800">
            {statusMsg}
          </div>
        )}
        <form onSubmit={handleCreateTicket} className="space-y-2.5 text-xs">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-xl border border-stone-300 p-2"
          >
            {TICKET_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            required
            minLength={4}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            className="w-full rounded-xl border border-stone-300 p-2"
          />
          <textarea
            required
            minLength={10}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe your order or quality issue..."
            className="w-full rounded-xl border border-stone-300 p-2"
          />
          <button
            type="submit"
            className="w-full rounded-xl bg-emerald-800 py-2 font-bold text-white"
          >
            Submit Support Ticket
          </button>
        </form>

        {tickets.length > 0 && (
          <div className="space-y-2 border-t border-stone-100 pt-3">
            <div className="text-xs font-bold text-stone-600">Your Tickets</div>
            {tickets.map((t) => (
              <div key={t.id} className="rounded-xl bg-stone-50 p-2.5 text-xs">
                <div className="flex justify-between font-bold">
                  <span>{t.subject}</span>
                  <span className="text-emerald-800">{t.status}</span>
                </div>
                <p className="mt-1 text-stone-600">{t.description}</p>
                {t.resolutionNotes && (
                  <p className="mt-1 font-medium text-emerald-900">
                    Resolution: {t.resolutionNotes}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
