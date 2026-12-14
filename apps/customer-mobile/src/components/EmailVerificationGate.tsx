import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SupportedLocale } from '@dezzlr/shared';
import { t } from '../i18n/translations';
import { MobileApiError, mobileFetch } from '../lib/api';

interface RequestEmailOtpResponse {
  sent: boolean;
  email: string;
  expiresAt: string;
  devOtpPreview?: string;
}

interface VerifyEmailOtpResponse {
  email: string;
  emailVerified: boolean;
}

export function EmailVerificationGate({
  initialEmail,
  locale,
  allowEmailEdit = true,
  onVerified,
  onCancel,
  cancelLabel,
}: {
  initialEmail: string;
  locale: SupportedLocale;
  allowEmailEdit?: boolean;
  onVerified: (verifiedEmail: string) => Promise<void> | void;
  onCancel?: () => void;
  cancelLabel?: string;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState('');
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [devOtpPreview, setDevOtpPreview] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (cooldownSec <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  const handleRequestOtp = async () => {
    setSending(true);
    setError('');
    try {
      const res = await mobileFetch<RequestEmailOtpResponse>('/auth/email/request-otp', {
        method: 'POST',
        body: JSON.stringify({
          ...(allowEmailEdit && email.trim() ? { email: email.trim() } : {}),
        }),
      });
      setSentEmail(res.email);
      setEmail(res.email);
      setCooldownSec(30);
      setDevOtpPreview(__DEV__ && res.devOtpPreview ? res.devOtpPreview : null);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to send email OTP');
    } finally {
      setSending(false);
    }
  };

  const handleVerifyOtp = async () => {
    const target = sentEmail ?? email.trim();
    if (!target) return;
    setVerifying(true);
    setError('');
    try {
      const res = await mobileFetch<VerifyEmailOtpResponse>('/auth/email/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ email: target, otp: otp.trim() }),
      });
      await onVerified(res.email);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Email OTP verification failed');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t(locale, 'verifyEmailPromptTitle')}</Text>
      <Text style={styles.subtitle}>{t(locale, 'verifyEmailPromptSubtitle')}</Text>

      {error ? <Text style={styles.errText}>{error}</Text> : null}

      {!sentEmail ? (
        <>
          <TextInput
            value={email}
            onChangeText={setEmail}
            editable={allowEmailEdit}
            placeholder="you@example.com"
            autoCapitalize="none"
            keyboardType="email-address"
            style={styles.input}
          />
          <View style={styles.row}>
            {onCancel ? (
              <Pressable onPress={onCancel} style={styles.secondaryBtn}>
                <Text style={styles.secondaryText}>{cancelLabel ?? t(locale, 'cancel')}</Text>
              </Pressable>
            ) : null}
            <Pressable
              disabled={sending}
              onPress={() => void handleRequestOtp()}
              style={[styles.primaryBtn, { flex: 1 }]}
            >
              <Text style={styles.primaryText}>
                {sending ? t(locale, 'sendingOtp') : t(locale, 'sendOtp')}
              </Text>
            </Pressable>
          </View>
        </>
      ) : (
        <>
          <View style={styles.rowBetween}>
            <Text style={styles.sentText} numberOfLines={1}>
              {t(locale, 'otpSentTo')} {sentEmail}
            </Text>
            {allowEmailEdit ? (
              <Pressable
                onPress={() => {
                  setSentEmail(null);
                  setOtp('');
                  setDevOtpPreview(null);
                  setError('');
                }}
              >
                <Text style={styles.linkText}>Change</Text>
              </Pressable>
            ) : null}
          </View>
          {devOtpPreview ? <Text style={styles.devOtp}>Dev OTP: {devOtpPreview}</Text> : null}
          <TextInput
            value={otp}
            onChangeText={(txt) => setOtp(txt.replace(/\D/g, '').slice(0, 6))}
            placeholder={t(locale, 'otpPlaceholder')}
            keyboardType="number-pad"
            maxLength={6}
            style={styles.otpInput}
          />
          <View style={styles.row}>
            {onCancel ? (
              <Pressable onPress={onCancel} style={styles.secondaryBtn}>
                <Text style={styles.secondaryText}>{cancelLabel ?? t(locale, 'cancel')}</Text>
              </Pressable>
            ) : null}
            <Pressable
              disabled={sending || cooldownSec > 0}
              onPress={() => void handleRequestOtp()}
              style={[styles.secondaryBtn, cooldownSec > 0 && styles.disabledBtn]}
            >
              <Text style={styles.secondaryText}>
                {cooldownSec > 0 ? `${cooldownSec}s` : t(locale, 'resendOtp')}
              </Text>
            </Pressable>
            <Pressable
              disabled={verifying || otp.length !== 6}
              onPress={() => void handleVerifyOtp()}
              style={[
                styles.primaryBtn,
                { flex: 1 },
                (verifying || otp.length !== 6) && styles.disabledBtn,
              ]}
            >
              <Text style={styles.primaryText}>
                {verifying ? t(locale, 'verifyingOtp') : 'Verify Email'}
              </Text>
            </Pressable>
          </View>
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
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fcd34d',
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
  },
  otpInput: {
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
    gap: 8,
  },
  sentText: { fontSize: 12, fontWeight: '700', color: '#78350f', flex: 1 },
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
