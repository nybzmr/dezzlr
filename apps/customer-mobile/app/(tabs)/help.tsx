import { CANCELLATION_POLICY, MISSED_PICKUP_POLICY, PAYMENT_EXCEPTIONS } from '@dezzlr/shared';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import {
  formatIstDateTime,
  formatTicketCategoryLabel,
  formatTicketStatusLabel,
  TICKET_CATEGORIES,
  TicketCategory,
} from '@dezzlr/shared';
import { useMobile } from '../../src/context/MobileContext';
import { MobileOrderDetail, MobileApiError, mobileFetch } from '../../src/lib/api';

interface InboxNotification {
  id: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

interface SupportTicket {
  id: string;
  orderId: string | null;
  category: string;
  subject: string;
  description: string;
  status: string;
  resolutionNotes?: string | null;
  createdAt: string;
}

const FAQS = [
  {
    q: 'Are items Veg (Eggless), Contains Egg, or Non-Veg?',
    a: 'Every item shows an explicit FSSAI-style dietary emblem — Veg (Eggless), Contains Egg, or Non-Veg — right on the card and before payment. No surprise bags.',
  },
  {
    q: 'Where do I see my pickup slot and code?',
    a: 'Every counter and order highlights its exact pickup window (e.g. Today, 7:00 PM – 10:00 PM). Your single-use QR & 6-character code stay ready in Orders.',
  },
  {
    q: 'Can I cancel or get a refund if I miss pickup?',
    a: [CANCELLATION_POLICY, MISSED_PICKUP_POLICY, PAYMENT_EXCEPTIONS].join(' '),
  },
];

export default function HelpTab() {
  const { session, locale, publicConfig, refreshUnreadCount } = useMobile();
  const { width } = useWindowDimensions();
  const containerStyle = {
    width: '100%' as const,
    maxWidth: Math.min(width, 920),
    alignSelf: 'center' as const,
  };

  const [notifications, setNotifications] = useState<InboxNotification[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(false);

  const hi = locale === 'hi';
  const [orders, setOrders] = useState<MobileOrderDetail[]>([]);
  const [orderId, setOrderId] = useState('');
  const [unread, setUnread] = useState(false);
  const [writing, setWriting] = useState(false);
  const [failed, setFailed] = useState(false);
  const visible = unread ? notifications.filter((n) => !n.isRead) : notifications;
  const [category, setCategory] = useState<TicketCategory>('ORDER_ISSUE');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);

  const loadHelp = useCallback(async () => {
    if (!session) {
      setOrders([]);
      setOrderId('');
      setSubject('');
      setDescription('');
      setTickets([]);
      setNotifications([]);
      setWriting(false);
      return;
    }
    setFailed(false);
    setLoading(true);
    try {
      const [nRes, tRes, myOrders] = await Promise.all([
        mobileFetch<InboxNotification[]>('/notifications'),
        mobileFetch<SupportTicket[]>('/support/tickets/my'),
        mobileFetch<MobileOrderDetail[]>('/orders/my'),
      ]);
      setOrders(Array.isArray(myOrders) ? myOrders : []);
      setNotifications(Array.isArray(nRes) ? nRes : []);
      setTickets(Array.isArray(tRes) ? tRes : []);
      await refreshUnreadCount();
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [session, refreshUnreadCount]);

  useFocusEffect(
    useCallback(() => {
      void loadHelp();
    }, [loadHelp]),
  );

  const markRead = async (id?: string) => {
    try {
      await mobileFetch(!id ? '/notifications/read-all' : `/notifications/${id}/read`, {
        method: 'PATCH',
        body: '{}',
      });
      setNotifications((prev) =>
        prev.map((n) => (!id || n.id === id ? { ...n, isRead: true } : n)),
      );
      await refreshUnreadCount();
    } catch {
      Alert.alert('Could not update alerts', 'Please try again.');
    }
  };

  const submitTicket = async () => {
    if (subject.trim().length < 4 || description.trim().length < 10) {
      Alert.alert(
        'More details needed',
        'Please enter a subject (4+ chars) and description (10+ chars).',
      );
      return;
    }
    setSubmitting(true);
    try {
      await mobileFetch('/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          category,
          ...(orderId ? { orderId } : {}),
          subject: subject.trim(),
          description: description.trim(),
        }),
      });
      setSubject('');
      setDescription('');
      setOrderId('');
      setWriting(false);
      Alert.alert('Submitted', 'Support ticket logged! We will reply here.');
      await loadHelp();
    } catch (err) {
      Alert.alert('Error', err instanceof MobileApiError ? err.message : 'Unable to submit ticket');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={[]}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void loadHelp()} />}
      >
        <View style={styles.headerBanner}>
          <View style={containerStyle}>
            <Text style={styles.headerTitle}>{hi ? 'सहायता' : 'Help & Support'}</Text>
            <Text style={styles.headerSub}>Answers, order alerts, and direct customer support</Text>
          </View>
        </View>

        <View style={[styles.container, containerStyle]}>
          {!session ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Need help with an order?</Text>
              <Text style={styles.muted}>Sign in to message support or read counter alerts.</Text>
              <Pressable onPress={() => router.push('/(tabs)/account')} style={styles.primaryBtn}>
                <Text style={styles.primaryBtnText}>Sign In / Register</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {/* Notifications */}
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.cardTitle}>
                    Updates & Counter Alerts ({notifications.length})
                  </Text>
                  {loading ? <ActivityIndicator size="small" color="#0B5D3B" /> : null}
                </View>
                <View style={styles.chipRow}>
                  {[false, true].map((flag) => (
                    <Pressable
                      key={String(flag)}
                      onPress={() => setUnread(flag)}
                      style={[styles.chip, flag === unread && styles.chipActive]}
                    >
                      <Text style={[styles.chipText, flag === unread && styles.chipTextActive]}>
                        {flag ? (hi ? 'अपठित' : 'Unread') : hi ? 'सभी' : 'All'}
                      </Text>
                    </Pressable>
                  ))}
                  {notifications.some((n) => !n.isRead) && (
                    <Pressable onPress={() => void markRead()}>
                      <Text style={styles.markRead}>
                        {hi ? 'सभी पढ़ा हुआ मानें' : 'Mark all read'}
                      </Text>
                    </Pressable>
                  )}
                </View>
                {failed ? (
                  <Pressable onPress={() => void loadHelp()}>
                    <Text style={styles.markRead}>Unable to load updates · Retry</Text>
                  </Pressable>
                ) : visible.length === 0 ? (
                  <Text style={styles.muted}>
                    {unread
                      ? 'All caught up.'
                      : 'Follow a counter on Tonight to hear when it lists.'}
                  </Text>
                ) : (
                  visible.map((n) => (
                    <View key={n.id} style={[styles.notifCard, !n.isRead && styles.notifUnread]}>
                      <Text style={styles.notifTitle}>{n.title}</Text>
                      <Text style={styles.notifBody}>{n.body}</Text>
                      <View style={styles.rowBetween}>
                        <Text style={styles.time}>{formatIstDateTime(n.createdAt)}</Text>
                        {!n.isRead ? (
                          <Pressable onPress={() => void markRead(n.id)}>
                            <Text style={styles.markRead}>Mark read</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  ))
                )}
              </View>

              {/* Support Form */}
              <View style={styles.card}>
                <Pressable onPress={() => setWriting(!writing)}>
                  <Text style={styles.markRead}>
                    {writing
                      ? 'Close form'
                      : hi
                        ? 'सहायता अनुरोध खोलें'
                        : '+ Open a Support Ticket'}
                  </Text>
                </Pressable>
                {writing && (
                  <>
                    {orders.length > 0 && (
                      <>
                        <Text style={styles.cardTitle}>Related order (optional)</Text>
                        <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
                          {orders.map((order) => (
                            <Pressable
                              key={order.id}
                              onPress={() => setOrderId(orderId === order.id ? '' : order.id)}
                              style={[styles.chip, orderId === order.id && styles.chipActive]}
                            >
                              <Text
                                style={[
                                  styles.chipText,
                                  orderId === order.id && styles.chipTextActive,
                                ]}
                              >
                                {order.businessName} · {order.orderNumber}
                              </Text>
                            </Pressable>
                          ))}
                        </ScrollView>
                      </>
                    )}
                    <View style={styles.chipRow}>
                      {TICKET_CATEGORIES.map((cat) => (
                        <Pressable
                          key={cat}
                          onPress={() => setCategory(cat)}
                          style={[styles.chip, category === cat && styles.chipActive]}
                        >
                          <Text
                            style={[styles.chipText, category === cat && styles.chipTextActive]}
                          >
                            {formatTicketCategoryLabel(cat)}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                    <TextInput
                      value={subject}
                      onChangeText={setSubject}
                      placeholder="Subject (min 4 chars)"
                      style={styles.input}
                    />
                    <TextInput
                      value={description}
                      onChangeText={setDescription}
                      placeholder="Describe your issue (min 10 chars)"
                      multiline
                      style={[styles.input, { minHeight: 84, textAlignVertical: 'top' }]}
                    />
                    <Pressable
                      onPress={() => void submitTicket()}
                      disabled={submitting}
                      style={styles.primaryBtn}
                    >
                      <Text style={styles.primaryBtnText}>
                        {submitting ? 'Submitting...' : 'Send Support Request'}
                      </Text>
                    </Pressable>
                  </>
                )}
              </View>

              {/* Previous Tickets */}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Your Tickets ({tickets.length})</Text>
                {tickets.length === 0 ? (
                  <Text style={styles.muted}>No support tickets yet.</Text>
                ) : (
                  tickets.map((tItem) => (
                    <View key={tItem.id} style={styles.ticketRow}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.notifTitle}>{tItem.subject}</Text>
                        <Text style={styles.statusPill}>
                          {formatTicketStatusLabel(tItem.status)}
                        </Text>
                      </View>
                      <Text style={styles.notifBody}>{tItem.description}</Text>
                      {tItem.resolutionNotes ? (
                        <Text style={styles.reply}>Reply: {tItem.resolutionNotes}</Text>
                      ) : null}
                    </View>
                  ))
                )}
              </View>
            </>
          )}
          {/* FAQs */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Quick Answers</Text>
            {FAQS.map((item, idx) => {
              const expanded = openFaq === idx;
              return (
                <Pressable
                  key={item.q}
                  onPress={() => setOpenFaq(expanded ? -1 : idx)}
                  style={styles.faqRow}
                >
                  <View style={styles.faqTop}>
                    <Text style={styles.faqQ}>{item.q}</Text>
                    <Ionicons
                      name={expanded ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color="#5E6B63"
                    />
                  </View>
                  {expanded ? <Text style={styles.faqA}>{item.a}</Text> : null}
                </Pressable>
              );
            })}
          </View>

          {/* Grievance Desk */}
          <View style={styles.grievanceCard}>
            <Text style={styles.grievanceKicker}>GRIEVANCE DESK</Text>
            <Text style={styles.grievanceName}>
              {publicConfig?.grievanceOfficer?.name ??
                'Contact unavailable. Use an in-app support ticket.'}
            </Text>
            <Text style={styles.grievanceInfo}>
              {publicConfig?.grievanceOfficer?.email ?? ''} ·{' '}
              {publicConfig?.grievanceOfficer?.phone ?? ''}
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F6F1E7' },
  headerBanner: {
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 24,
    backgroundColor: '#0B5D3B',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 20,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerTitle: { color: '#FFFFFF', fontSize: 22, fontWeight: '900' },
  headerSub: { color: '#D1FAE5', fontSize: 12, marginTop: 2 },
  container: { paddingHorizontal: 16, paddingTop: 16, gap: 14 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 16,
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: '900', color: '#18221D' },
  faqRow: { borderTopWidth: 1, borderTopColor: '#EFE8DA', paddingTop: 10, gap: 6 },
  faqTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  faqQ: { flex: 1, fontSize: 13, fontWeight: '800', color: '#18221D' },
  faqA: { fontSize: 12, color: '#5E6B63', lineHeight: 17 },
  grievanceCard: {
    backgroundColor: '#EFF7F1',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#CBE2D2',
    padding: 14,
    gap: 3,
  },
  grievanceKicker: { fontSize: 10, fontWeight: '900', color: '#0B5D3B', letterSpacing: 0.6 },
  grievanceName: { fontSize: 14, fontWeight: '800', color: '#18221D' },
  grievanceInfo: { fontSize: 12, color: '#2F4538' },
  muted: { fontSize: 12, color: '#5E6B63' },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  notifCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EFE8DA',
    backgroundColor: '#FBF9F4',
    padding: 12,
    gap: 4,
  },
  notifUnread: { borderColor: '#B9DEC5', backgroundColor: '#EFF7F1' },
  notifTitle: { fontSize: 13, fontWeight: '800', color: '#18221D', flex: 1 },
  notifBody: { fontSize: 12, color: '#4F5B54', lineHeight: 17 },
  time: { fontSize: 10, color: '#6E7A72' },
  markRead: { fontSize: 11, fontWeight: '800', color: '#0B5D3B' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#DDD4C4',
    backgroundColor: '#FBF9F4',
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  chipActive: { borderColor: '#0B5D3B', backgroundColor: '#0B5D3B' },
  chipText: { fontSize: 10, fontWeight: '800', color: '#4F5B54' },
  chipTextActive: { color: '#FFFFFF' },
  input: {
    borderWidth: 1,
    borderColor: '#DDD4C4',
    borderRadius: 12,
    backgroundColor: '#FBF9F4',
    padding: 10,
    fontSize: 13,
    color: '#18221D',
  },
  primaryBtn: {
    backgroundColor: '#0B5D3B',
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  ticketRow: {
    borderTopWidth: 1,
    borderTopColor: '#EFE8DA',
    paddingTop: 10,
    gap: 4,
  },
  statusPill: {
    borderRadius: 999,
    backgroundColor: '#E3F2EA',
    color: '#0B5D3B',
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  reply: { fontSize: 11, fontWeight: '700', color: '#0B5D3B' },
});
