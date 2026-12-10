import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SupportedLocale } from '@dezzlr/shared';
import { t } from '../i18n/translations';
import { PublicConfigResponse } from '../lib/api';

export function PolicyNotice({
  locale,
  publicConfig,
  fallbackPolicyText,
}: {
  locale: SupportedLocale;
  publicConfig: PublicConfigResponse | null;
  fallbackPolicyText?: string | null;
}) {
  const [open, setOpen] = useState(false);

  const cancellationText =
    publicConfig?.policies?.cancellationPolicyText ??
    fallbackPolicyText ??
    'Cancel before the pickup cutoff for a full refund. Late cancellations follow the store decision flow.';
  const noShowText =
    publicConfig?.policies?.noShowPolicyText ??
    'If you miss pickup, the store decides whether to refund the food price. The platform fee is never refunded for missed pickups.';

  return (
    <>
      <View style={styles.box}>
        <Text style={styles.line}>{t(locale, 'policyLine1')}</Text>
        <Text style={styles.line}>{t(locale, 'policyLine2')}</Text>
        <Pressable onPress={() => setOpen(true)} style={styles.linkBtn}>
          <Text style={styles.linkText}>{t(locale, 'viewFullPolicy')}</Text>
        </Pressable>
      </View>

      <Modal
        visible={open}
        animationType="slide"
        transparent
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.overlay}>
          <SafeAreaView edges={['bottom', 'top']} style={styles.modalSafe}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>{t(locale, 'fullPolicyTitle')}</Text>
              <ScrollView style={styles.modalBody}>
                <Text style={styles.sectionHeading}>
                  {t(locale, 'cancellationPolicyHeading')}
                </Text>
                <Text style={styles.bodyText}>{cancellationText}</Text>

                <Text style={[styles.sectionHeading, { marginTop: 12 }]}>
                  {t(locale, 'noShowPolicyHeading')}
                </Text>
                <Text style={styles.bodyText}>{noShowText}</Text>

                {publicConfig?.grievanceOfficer ? (
                  <View style={styles.grievanceBox}>
                    <Text style={styles.sectionHeading}>
                      {t(locale, 'grievanceHeading')}
                    </Text>
                    <Text style={styles.bodyText}>
                      {publicConfig.grievanceOfficer.name} ·{' '}
                      {publicConfig.grievanceOfficer.email} ·{' '}
                      {publicConfig.grievanceOfficer.phone}
                    </Text>
                  </View>
                ) : null}
              </ScrollView>
              <Pressable onPress={() => setOpen(false)} style={styles.closeBtn}>
                <Text style={styles.closeBtnText}>{t(locale, 'close')}</Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: '#f5f5f4',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e7e5e4',
    gap: 4,
  },
  line: { fontSize: 12, color: '#44403c', lineHeight: 17 },
  linkBtn: { marginTop: 4 },
  linkText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#064e3b',
    textDecorationLine: 'underline',
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 18,
  },
  modalSafe: { maxHeight: '85%' },
  modalCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 18,
    gap: 12,
  },
  modalTitle: { fontSize: 17, fontWeight: '800', color: '#1c1917' },
  modalBody: { maxHeight: 380 },
  sectionHeading: { fontSize: 13, fontWeight: '800', color: '#1c1917' },
  bodyText: { fontSize: 13, color: '#44403c', lineHeight: 19, marginTop: 4 },
  grievanceBox: {
    marginTop: 14,
    backgroundColor: '#f5f5f4',
    borderRadius: 10,
    padding: 10,
  },
  closeBtn: {
    backgroundColor: '#064e3b',
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  closeBtnText: { color: '#ffffff', fontWeight: '800', fontSize: 14 },
});
