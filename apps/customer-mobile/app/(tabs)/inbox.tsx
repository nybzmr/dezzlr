import { useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { createSupportTicketSchema } from '@dezzlr/shared';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { mobileFetch } from '../../src/lib/api';

interface NotificationItem {
  id: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

const ticketFormSchema = z.object({
  subject: z.string().trim().min(4, 'Subject too short').max(160),
  description: z.string().trim().min(10, 'Please add details').max(2000),
});

export default function InboxScreen() {
  const router = useRouter();
  const { session, locale } = useMobile();
  const [category, setCategory] = useState<'ORDER_ISSUE' | 'QUALITY_COMPLAINT' | 'REFUND_REQUEST'>('ORDER_ISSUE');

  const { data: notifications, refetch, isRefetching } = useQuery({
    queryKey: ['notifications', session?.user.id],
    queryFn: () => mobileFetch<NotificationItem[]>('/notifications'),
    enabled: Boolean(session),
  });

  const {
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.infer<typeof ticketFormSchema>>({
    resolver: zodResolver(ticketFormSchema),
    defaultValues: { subject: '', description: '' },
  });

  const ticketMutation = useMutation({
    mutationFn: (values: z.infer<typeof ticketFormSchema>) => {
      const payload = createSupportTicketSchema.parse({
        category,
        subject: values.subject,
        description: values.description,
      });
      return mobileFetch('/support/tickets', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      reset();
      Alert.alert('Ticket submitted', 'Support team will respond in your inbox.');
    },
  });

  if (!session) {
    return (
      <View style={styles.center}>
        <Text style={styles.msg}>Sign in to view notifications & support tickets.</Text>
        <Pressable onPress={() => router.push('/(tabs)/account')} style={styles.btn}>
          <Text style={styles.btnText}>{t(locale, 'signIn')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />
      }
    >
      <Text style={styles.heading}>Notifications (In-App Inbox)</Text>
      {(notifications ?? []).length === 0 ? (
        <Text style={styles.empty}>No notifications yet.</Text>
      ) : (
        (notifications ?? []).map((n) => (
          <Pressable
            key={n.id}
            onPress={() => {
              if (!n.isRead) {
                void mobileFetch(`/notifications/${n.id}/read`, { method: 'PATCH' }).then(() =>
                  refetch(),
                );
              }
            }}
            style={[styles.notifCard, !n.isRead && styles.notifUnread]}
          >
            <Text style={styles.notifTitle}>{n.title}</Text>
            <Text style={styles.notifBody}>{n.body}</Text>
          </Pressable>
        ))
      )}

      <View style={styles.supportCard}>
        <Text style={styles.heading}>Support & Complaints</Text>
        <View style={styles.catRow}>
          {(['ORDER_ISSUE', 'QUALITY_COMPLAINT', 'REFUND_REQUEST'] as const).map((c) => (
            <Pressable
              key={c}
              onPress={() => setCategory(c)}
              style={[styles.catBtn, category === c && styles.catBtnActive]}
            >
              <Text style={styles.catText}>{c}</Text>
            </Pressable>
          ))}
        </View>

        <Controller
          control={control}
          name="subject"
          render={({ field: { onChange, value } }) => (
            <TextInput
              value={value}
              onChangeText={onChange}
              placeholder="Subject"
              style={styles.input}
            />
          )}
        />
        {errors.subject ? <Text style={styles.err}>{errors.subject.message}</Text> : null}

        <Controller
          control={control}
          name="description"
          render={({ field: { onChange, value } }) => (
            <TextInput
              value={value}
              onChangeText={onChange}
              placeholder="Describe your issue..."
              multiline
              style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
            />
          )}
        />
        {errors.description ? (
          <Text style={styles.err}>{errors.description.message}</Text>
        ) : null}

        <Pressable
          disabled={ticketMutation.isPending}
          onPress={() => void handleSubmit((v) => ticketMutation.mutate(v))()}
          style={styles.btn}
        >
          <Text style={styles.btnText}>
            {ticketMutation.isPending ? 'Sending...' : 'Submit Ticket'}
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 28, gap: 12 },
  msg: { fontSize: 14, color: '#57534e', textAlign: 'center' },
  container: { flex: 1, backgroundColor: '#f5f5f4' },
  content: { padding: 16, gap: 10, paddingBottom: 40 },
  heading: { fontSize: 15, fontWeight: '800', color: '#1c1917' },
  empty: { fontSize: 13, color: '#78716c', paddingVertical: 8 },
  notifCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e7e5e4',
  },
  notifUnread: { borderColor: '#059669', backgroundColor: '#ecfdf5' },
  notifTitle: { fontSize: 13, fontWeight: '800', color: '#1c1917' },
  notifBody: { fontSize: 12, color: '#44403c', marginTop: 3 },
  supportCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e7e5e4',
    gap: 8,
    marginTop: 12,
  },
  catRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  catBtn: {
    backgroundColor: '#f5f5f4',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  catBtnActive: { backgroundColor: '#fde68a' },
  catText: { fontSize: 10, fontWeight: '700', color: '#1c1917' },
  input: {
    borderWidth: 1,
    borderColor: '#d6d3d1',
    borderRadius: 10,
    padding: 10,
    fontSize: 13,
  },
  err: { fontSize: 11, color: '#dc2626' },
  btn: {
    backgroundColor: '#064e3b',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnText: { color: '#ffffff', fontWeight: '800', fontSize: 13 },
});
