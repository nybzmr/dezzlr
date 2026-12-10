import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DisputeKind, SupportedLocale } from '@dezzlr/shared';
import { t, translateDisputeKind } from '../i18n/translations';
import { MobileApiError, mobileFetch, MobileOrderDetail } from '../lib/api';

export function DisputeModal({
  visible,
  order,
  locale,
  onClose,
  onSubmitted,
}: {
  visible: boolean;
  order: MobileOrderDetail;
  locale: SupportedLocale;
  onClose: () => void;
  onSubmitted: () => Promise<void> | void;
}) {
  const allowedKinds: DisputeKind[] =
    order.disputeAllowedKinds && order.disputeAllowedKinds.length > 0
      ? order.disputeAllowedKinds
      : ['OTHER'];
  const [kind, setKind] = useState<DisputeKind>(allowedKinds[0]!);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async () => {
    setSubmitting(true);
    setError('');
    try {
      await mobileFetch(`/orders/${order.id}/dispute`, {
        method: 'POST',
        body: JSON.stringify({ kind, description }),
      });
      setDescription('');
      await onSubmitted();
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to submit report');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <SafeAreaView edges={['bottom', 'top']} style={styles.safeWrap}>
          <View style={styles.card}>
            <Text style={styles.title}>{t(locale, 'disputeModalTitle')}</Text>
            <Text style={styles.sub}>
              {order.orderNumber} · {order.businessName}
            </Text>
            {order.disputeDeadlineAt ? (
              <Text style={styles.deadline}>
                {t(locale, 'disputeDeadlineNotice')}{' '}
                {new Date(order.disputeDeadlineAt).toLocaleString([], {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </Text>
            ) : null}

            {error ? <Text style={styles.err}>{error}</Text> : null}

            <ScrollView style={styles.scrollBody} keyboardShouldPersistTaps="handled">
              <Text style={styles.label}>{t(locale, 'disputeIssueType')}</Text>
              <View style={styles.kindList}>
                {allowedKinds.map((k) => (
                  <Pressable
                    key={k}
                    onPress={() => setKind(k)}
                    style={[styles.kindBtn, kind === k && styles.kindBtnActive]}
                  >
                    <Text
                      style={[styles.kindText, kind === k && styles.kindTextActive]}
                    >
                      {translateDisputeKind(locale, k)}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={[styles.label, { marginTop: 12 }]}>
                {t(locale, 'disputeDescriptionLabel')}
              </Text>
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder={t(locale, 'disputeDescriptionPlaceholder')}
                multiline
                maxLength={600}
                style={styles.input}
              />
            </ScrollView>

            <View style={styles.row}>
              <Pressable onPress={onClose} style={styles.cancelBtn}>
                <Text style={styles.cancelText}>{t(locale, 'cancel')}</Text>
              </Pressable>
              <Pressable
                disabled={submitting || description.trim().length < 3}
                onPress={() => void handleSubmit()}
                style={[
                  styles.submitBtn,
                  (submitting || description.trim().length < 3) && styles.disabled,
                ]}
              >
                <Text style={styles.submitText}>
                  {submitting ? '...' : t(locale, 'submitDispute')}
                </Text>
              </Pressable>
            </View>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 18,
  },
  safeWrap: { maxHeight: '88%' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 18,
    gap: 8,
  },
  title: { fontSize: 17, fontWeight: '800', color: '#1c1917' },
  sub: { fontSize: 12, color: '#57534e', fontWeight: '600' },
  deadline: { fontSize: 11, color: '#78716c' },
  err: {
    fontSize: 12,
    color: '#b91c1c',
    backgroundColor: '#fee2e2',
    padding: 8,
    borderRadius: 8,
  },
  scrollBody: { maxHeight: 340 },
  label: { fontSize: 12, fontWeight: '700', color: '#292524', marginBottom: 6 },
  kindList: { gap: 6 },
  kindBtn: {
    borderWidth: 1,
    borderColor: '#d6d3d1',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: '#fafaf9',
  },
  kindBtnActive: {
    borderColor: '#064e3b',
    backgroundColor: '#ecfdf5',
  },
  kindText: { fontSize: 13, fontWeight: '600', color: '#292524' },
  kindTextActive: { color: '#064e3b', fontWeight: '800' },
  input: {
    borderWidth: 1,
    borderColor: '#d6d3d1',
    borderRadius: 10,
    padding: 10,
    fontSize: 13,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  row: { flexDirection: 'row', gap: 10, marginTop: 8 },
  cancelBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#d6d3d1',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  cancelText: { fontWeight: '700', color: '#44403c', fontSize: 13 },
  submitBtn: {
    flex: 1,
    backgroundColor: '#064e3b',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  disabled: { opacity: 0.5 },
  submitText: { fontWeight: '800', color: '#ffffff', fontSize: 13 },
});
