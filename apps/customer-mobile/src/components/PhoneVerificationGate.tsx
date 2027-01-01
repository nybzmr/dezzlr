import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SupportedLocale } from '@dezzlr/shared';
import { t } from '../i18n/translations';
import { MobileApiError, mobileFetch } from '../lib/api';

interface RequestOtpResponse {
  sent: boolean;
  phone: string;
  expiresAt: string;
}

interface VerifyOtpResponse {
  phone: string;
  phoneVerified: boolean;
}

export function PhoneVerificationGate({
  smsOtpEnabled = true,
  initialPhone,
  locale,
  submitLabel,
  onVerified,
  onCancel,
}: {
  smsOtpEnabled?: boolean;
  initialPhone?: string | null;
  locale: SupportedLocale;
  submitLabel?: string;
  onVerified: (verifiedPhone: string) => Promise<void> | void;
  onCancel?: () => void;
}) {
  const [phone, setPhone] = useState(initialPhone ?? '');
  const [otp, setOtp] = useState('');
  const [sentPhone, setSentPhone] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [lastRequestedPhone, setLastRequestedPhone] = useState('');
  const [resendCooldownSec, setResendCooldownSec] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    if (resendCooldownSec <= 0) return undefined;
    const id = setInterval(() => {
      setResendCooldownSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(id);
  }, [resendCooldownSec]);

  const coolingDown = resendCooldownSec > 0 && phone.trim() === lastRequestedPhone;
  const handleRequestOtp = async () => {
    if (sending || verifying || coolingDown) return;
    setSending(true);
    setError('');
    try {
      const res = await mobileFetch<RequestOtpResponse>('/auth/phone/request-otp', {
        method: 'POST',
        body: JSON.stringify({ phone }),
      });
      setLastRequestedPhone(res.phone);
      setSentPhone(res.phone);
      setPhone(res.phone);
      setResendCooldownSec(30);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to send OTP');
    } finally {
      setSending(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!sentPhone) return;
    setVerifying(true);
    setError('');
    try {
      const res = await mobileFetch<VerifyOtpResponse>('/auth/phone/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: sentPhone, otp }),
      });
      await onVerified(res.phone);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'OTP verification failed');
    } finally {
      setVerifying(false);
    }
  };

  if (!smsOtpEnabled) {
    return (
      <View style={styles.card}>
        <Text style={styles.subtitle}>{locale === 'hi' ? 'यहाँ SMS बंद है। बुकिंग के लिए सत्यापित परीक्षण खाते का उपयोग करें।'
          : 'SMS is disabled here. Use a verified test account to book a pickup.'}</Text>
        {onCancel && <Pressable onPress={onCancel} style={styles.secondaryBtn}>
          <Text style={styles.secondaryText}>{t(locale, 'cancel')}</Text>
        </Pressable>}
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t(locale, 'verifyPhoneTitle')}</Text>
      <Text style={styles.subtitle}>{t(locale, 'verifyPhoneSubtitle')}</Text>

      {error ? <Text style={styles.errText}>{error}</Text> : null}

      {!sentPhone ? (
        <>
          <TextInput
            placeholderTextColor="#52635C"
            value={phone}
            onChangeText={setPhone}
            accessibilityLabel={t(locale, 'phonePlaceholder')}
            placeholder={t(locale, 'phonePlaceholder')}
            keyboardType="phone-pad"
            style={styles.input}
          />
          <View style={styles.row}>
            {onCancel ? (
              <Pressable onPress={onCancel} style={styles.secondaryBtn}>
                <Text style={styles.secondaryText}>{t(locale, 'cancel')}</Text>
              </Pressable>
            ) : null}
            <Pressable
              disabled={sending || coolingDown}
              onPress={() => void handleRequestOtp()}
              style={[styles.primaryBtn, { flex: 1 }]}
            >
              <Text style={styles.primaryText}>
                {sending ? t(locale, 'sendingOtp') : coolingDown
                  ? `${t(locale, 'sendOtp')} (${resendCooldownSec})` : t(locale, 'sendOtp')}
              </Text>
            </Pressable>
          </View>
        </>
      ) : (
        <>
          <View style={styles.rowBetween}>
            <Text style={styles.sentText}>
              {t(locale, 'otpSentTo')} {sentPhone}
            </Text>
            <Pressable
              disabled={verifying || sending}
              onPress={() => {
                setSentPhone(null);
                setOtp('');
                setError('');
              }}
            >
              <Text style={styles.linkText}>{t(locale, 'changeNumber')}</Text>
            </Pressable>
          </View>
          <TextInput
            placeholderTextColor="#52635C"
            value={otp}
            onChangeText={(txt) => setOtp(txt.replace(/\D/g, '').slice(0, 6))}
            accessibilityLabel={t(locale, 'otpPlaceholder')}
            placeholder={t(locale, 'otpPlaceholder')}
            keyboardType="number-pad"
            maxLength={6}
            style={styles.otpInput}
          />
          <View style={styles.row}>
            <Pressable
              disabled={sending || verifying || resendCooldownSec > 0}
              onPress={() => void handleRequestOtp()}
              style={[
                styles.secondaryBtn,
                (sending || verifying || resendCooldownSec > 0) && styles.disabledBtn,
              ]}
            >
              <Text style={styles.secondaryText}>
                {sending
                  ? t(locale, 'sendingOtp')
                  : resendCooldownSec > 0
                    ? `${t(locale, 'resendOtp')} (${resendCooldownSec}s)`
                    : t(locale, 'resendOtp')}
              </Text>
            </Pressable>
            <Pressable
              disabled={sending || verifying || otp.length !== 6}
              onPress={() => void handleVerifyOtp()}
              style={[
                styles.primaryBtn,
                { flex: 1 },
                (sending || verifying || otp.length !== 6) && styles.disabledBtn,
              ]}
            >
              <Text style={styles.primaryText}>
                {verifying
                  ? t(locale, 'verifyingOtp')
                  : (submitLabel ?? t(locale, 'verifyAndRetryReserve'))}
              </Text>
            </Pressable>
          </View>
          {onCancel && (
            <Pressable accessibilityRole="button" onPress={onCancel} disabled={sending || verifying} style={styles.secondaryBtn}>
              <Text style={styles.secondaryText}>{t(locale, 'cancel')}</Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fffbeb',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#fcd34d',
    gap: 10,
  },
  title: { fontSize: 15, fontWeight: '800', color: '#78350f' },
  subtitle: { fontSize: 12, color: '#92400e', lineHeight: 17 },
  errText: {
    fontSize: 12,
    color: '#b91c1c',
    backgroundColor: '#fee2e2',
    padding: 8,
    borderRadius: 8,
  },
  input: {
    color: '#18221D',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fcd34d',
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
  },
  otpInput: {
    color: '#18221D',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fcd34d',
    borderRadius: 10,
    padding: 12,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 6,
    textAlign: 'center',
  },
  row: { flexDirection: 'row', gap: 8 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sentText: { fontSize: 12, fontWeight: '700', color: '#78350f' },
  linkText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#064e3b',
    textDecorationLine: 'underline',
  },
  devOtp: {
    fontSize: 12,
    fontWeight: '700',
    color: '#064e3b',
    backgroundColor: '#ffffff',
    padding: 6,
    borderRadius: 6,
  },
  primaryBtn: {
    backgroundColor: '#064e3b',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  disabledBtn: { opacity: 0.5 },
  primaryText: { color: '#ffffff', fontWeight: '800', fontSize: 13 },
  secondaryBtn: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#d6d3d1',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  secondaryText: { color: '#44403c', fontWeight: '700', fontSize: 13 },
});
