import { TaskScreen } from './TaskScreen';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SupportedLocale } from '@dezzlr/shared';
import { t } from '../i18n/translations';
import { MobileApiError, mobileFetch, PublicConfigResponse } from '../lib/api';
import { promptLiveMobileGoogleIdToken } from '../lib/googleAuth';
import { MobileAuthSession } from '../lib/storage';

type RecoveryTab = 'EMAIL' | 'SMS' | 'GOOGLE';
type SecurityTab = 'PASSWORD' | 'EMAIL_OTP' | 'SMS_OTP';

interface RequestOtpRes {
  accepted: boolean;
  channel: 'EMAIL' | 'SMS';
  expiresAt: string;
  message: string;
}

interface RequestChangeOtpRes {
  sent: boolean;
  channel: 'EMAIL' | 'SMS';
  maskedTarget: string;
  expiresAt: string;
}

interface VerifyRecoveryRes {
  resetToken: string;
  expiresAt: string;
  method: 'EMAIL_OTP' | 'SMS_OTP' | 'GOOGLE';
  email?: string;
  maskedEmail: string;
}

function getPasswordStrengthLabel(pw: string): { label: string; color: string } | null {
  if (!pw) return null;
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (pw.length >= 12) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score += 1;
  if (score <= 1) return { label: 'Strength: Weak', color: '#B91C1C' };
  if (score === 2) return { label: 'Strength: Fair', color: '#B45309' };
  if (score === 3) return { label: 'Strength: Good', color: '#047857' };
  return { label: 'Strength: Strong', color: '#0B5D3B' };
}

export function PasswordRecoveryModal({
  visible,
  initialEmail,
  smsOtpEnabled = true,
  emailOtpEnabled = false,
  locale,
  googleAuth,
  onClose,
  onRecovered,
}: {
  visible: boolean;
  initialEmail?: string;
  smsOtpEnabled?: boolean;
  emailOtpEnabled?: boolean;
  locale: SupportedLocale;
  googleAuth?: PublicConfigResponse['googleAuth'];
  onClose: () => void;
  onRecovered: (recoveredEmail: string) => void;
}) {
  const [tab, setTab] = useState<RecoveryTab>(smsOtpEnabled ? 'SMS' : emailOtpEnabled ? 'EMAIL' : 'GOOGLE');
  const [identifier, setIdentifier] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState('');
  const [cooldownSec, setCooldownSec] = useState(0);
  const [resetSession, setResetSession] = useState<VerifyRecoveryRes | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const googleEnabled = Boolean(googleAuth?.enabled && googleAuth.mode === 'google');

  useEffect(() => {
    if (cooldownSec <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  const resetForm = () => {
    setOtpSent(false);
    setOtp('');
    setCooldownSec(0);
    setResetSession(null);
    setNewPassword('');
    setConfirmPassword('');
    setError('');
    setInfo('');
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  useEffect(() => {
    if (!smsOtpEnabled && tab === 'SMS') setTab(emailOtpEnabled ? 'EMAIL' : 'GOOGLE');
  }, [smsOtpEnabled, emailOtpEnabled, tab]);

  const switchTab = (next: RecoveryTab) => {
    setTab(next);
    setOtpSent(false);
    setOtp('');
    setCooldownSec(0);
    setError('');
    setInfo('');
    if (next === 'SMS') {
      setIdentifier('');
    } else if (next === 'EMAIL' && initialEmail) {
      setIdentifier(initialEmail.trim());
    }
  };

  const handleRequestOtp = async () => {
    if (tab === 'GOOGLE') return;
    setBusy(true);
    setError('');
    setInfo('');
    try {
      const res = await mobileFetch<RequestOtpRes>('/auth/password/forgot/request-otp', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ channel: tab, identifier: identifier.trim() }),
      });
      setOtpSent(true);
      setCooldownSec(30);
      setInfo(res.message);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to send OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (tab === 'GOOGLE') return;
    setBusy(true);
    setError('');
    try {
      const res = await mobileFetch<VerifyRecoveryRes>('/auth/password/forgot/verify-otp', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({
          channel: tab,
          identifier: identifier.trim(),
          otp: otp.trim(),
        }),
      });
      setResetSession(res);
      setInfo('');
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'OTP verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const submitGoogleIdToken = async (idToken: string) => {
    setBusy(true);
    setError('');
    try {
      const res = await mobileFetch<VerifyRecoveryRes>('/auth/password/forgot/google', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ idToken }),
      });
      setResetSession(res);
      setInfo('');
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Google verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleLiveGooglePress = async () => {
    if (!googleAuth || !googleAuth.enabled || googleAuth.mode !== 'google') return;
    const result = await promptLiveMobileGoogleIdToken(googleAuth);
    if (result.status === 'success') {
      await submitGoogleIdToken(result.idToken);
    } else if (result.status === 'error') {
      setError(result.message);
    }
  };

  const handleResetPassword = async () => {
    if (!resetSession) return;
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await mobileFetch<{ reset: boolean; email: string }>('/auth/password/reset', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({
          resetToken: resetSession.resetToken,
          newPassword,
        }),
      });
      resetForm();
      onRecovered(res.email);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Could not reset password.');
    } finally {
      setBusy(false);
    }
  };

  const strength = getPasswordStrengthLabel(newPassword);

  return (
    <TaskScreen visible={visible} onClose={handleClose}>
      <Text style={styles.title}>{t(locale, 'forgotPasswordTitle')}</Text>
      <Text style={styles.sub}>{(smsOtpEnabled || emailOtpEnabled || googleEnabled) && t(locale, 'forgotPasswordSubtitle')}</Text>

      {error ? <Text style={styles.errBox}>{error}</Text> : null}
      {info && !resetSession ? <Text style={styles.infoBox}>{info}</Text> : null}

      {!smsOtpEnabled && !emailOtpEnabled && !googleEnabled ? (
          <Text style={styles.sub}>{locale === 'hi' ? 'पासवर्ड रीसेट यहाँ उपलब्ध नहीं है। अपने परीक्षण खाते के लिए आमंत्रित करने वाले से मदद लें।'
            : 'Password reset is unavailable here. For help with your test account, contact the person who invited you.'}</Text>
        ) : resetSession ? (
        <>
          <Text style={styles.verifiedTag}>
            Verified for {resetSession.email ?? resetSession.maskedEmail}
          </Text>
          <Text style={{ fontSize: 13, fontWeight: '700', color: '#40534A' }}>New password</Text>
          <TextInput
            accessibilityLabel="New password"
            placeholderTextColor="#52635C"
            value={newPassword}
            onChangeText={setNewPassword}
            placeholder="New password (min 8 chars)"
            secureTextEntry
            autoComplete="off"
            textContentType="none"
            style={styles.input}
          />
          {strength ? (
            <Text style={{ fontSize: 11, fontWeight: '800', color: strength.color }}>
              {strength.label}
            </Text>
          ) : null}
          <Text style={{ fontSize: 13, fontWeight: '700', color: '#40534A' }}>Confirm new password</Text>
          <TextInput
            accessibilityLabel="Confirm new password"
            placeholderTextColor="#52635C"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            placeholder="Confirm new password"
            secureTextEntry
            autoComplete="off"
            textContentType="none"
            style={styles.input}
          />
          <Pressable
            onPress={() => void handleResetPassword()}
            disabled={busy}
            style={styles.primaryBtn}
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryBtnText}>Save New Password</Text>
            )}
          </Pressable>
        </>
      ) : (
        <>
          <View style={styles.segRow}>
            {emailOtpEnabled && (
              <Pressable
                onPress={() => switchTab('EMAIL')}
                style={[styles.segBtn, tab === 'EMAIL' && styles.segBtnActive]}
              >
                <Text style={[styles.segText, tab === 'EMAIL' && styles.segTextActive]}>
                  Email OTP
                </Text>
              </Pressable>
            )}
            {smsOtpEnabled && (<Pressable
              onPress={() => switchTab('SMS')}
              style={[styles.segBtn, tab === 'SMS' && styles.segBtnActive]}
            >
              <Text style={[styles.segText, tab === 'SMS' && styles.segTextActive]}>
                Phone OTP
              </Text>
            </Pressable>)}
            {googleEnabled ? (
              <Pressable
                onPress={() => switchTab('GOOGLE')}
                style={[styles.segBtn, tab === 'GOOGLE' && styles.segBtnActive]}
              >
                <Text style={[styles.segText, tab === 'GOOGLE' && styles.segTextActive]}>
                  Google
                </Text>
              </Pressable>
            ) : null}
          </View>

          {tab === 'GOOGLE' ? (
            <View style={{ gap: 10 }}>
              <Pressable
                onPress={() => void handleLiveGooglePress()}
                disabled={busy}
                style={styles.googleBtn}
              >
                <Ionicons name="logo-google" size={16} color="#0B5D3B" />
                <Text style={styles.googleBtnText}>
                  {busy ? 'Verifying...' : 'Verify with Google Account'}
                </Text>
              </Pressable>
            </View>
          ) : !otpSent ? (
            <>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#40534A' }}>{tab === 'EMAIL' ? 'Registered email' : 'Verified phone'}</Text>
              <TextInput
                accessibilityLabel={tab === 'EMAIL' ? 'Registered email' : 'Verified phone'}
                placeholderTextColor="#52635C"
                value={identifier}
                onChangeText={setIdentifier}
                placeholder={
                  tab === 'EMAIL' ? 'Registered email' : 'Verified phone (+91...)'
                }
                autoCapitalize="none"
                keyboardType={tab === 'EMAIL' ? 'email-address' : 'phone-pad'}
                style={styles.input}
              />
              <Pressable
                onPress={() => void handleRequestOtp()}
                disabled={busy}
                style={styles.primaryBtn}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>Send 6-Digit OTP</Text>
                )}
              </Pressable>
            </>
          ) : (
            <>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#40534A' }}>Verification code</Text>
              <TextInput
                accessibilityLabel="Verification code"
                placeholderTextColor="#52635C"
                value={otp}
                onChangeText={(txt) => setOtp(txt.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter 6-digit OTP"
                keyboardType="number-pad"
                maxLength={6}
                style={styles.otpInput}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  onPress={() => void handleRequestOtp()}
                  disabled={busy || cooldownSec > 0}
                  style={[styles.secBtn, { flex: 1 }, cooldownSec > 0 && styles.disabledBtn]}
                >
                  <Text style={styles.secBtnText}>
                    {cooldownSec > 0 ? `${cooldownSec}s` : 'Resend'}
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleVerifyOtp()}
                  disabled={busy || otp.length !== 6}
                  style={[
                    styles.primaryBtn,
                    { flex: 2 },
                    (busy || otp.length !== 6) && styles.disabledBtn,
                  ]}
                >
                  <Text style={styles.primaryBtnText}>
                    {busy ? 'Verifying...' : 'Verify Code'}
                  </Text>
                </Pressable>
              </View>
            </>
          )}
        </>
      )}

      <Pressable onPress={handleClose} style={styles.secBtn}>
        <Text style={styles.secBtnText}>{t(locale, 'cancel')}</Text>
      </Pressable>
    </TaskScreen>
  );
}

export function PasswordSecurityModal({
  visible,
  userEmail,
  smsOtpEnabled = true,
  emailOtpEnabled = false,
  emailVerified,
  phoneVerified,
  userPhone,
  hasPasswordSet,
  hasGoogleLinked,
  locale,
  googleAuth,
  onRequestVerifyEmail,
  onRequestVerifyPhone,
  onClose,
  onChanged,
}: {
  visible: boolean;
  userEmail: string;
  smsOtpEnabled?: boolean;
  emailOtpEnabled?: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
  userPhone: string | null;
  hasPasswordSet: boolean;
  hasGoogleLinked: boolean;
  locale: SupportedLocale;
  googleAuth?: PublicConfigResponse['googleAuth'];
  onRequestVerifyEmail: () => void;
  onRequestVerifyPhone: () => void;
  onClose: () => void;
  onChanged: (nextSession: MobileAuthSession) => Promise<void> | void;
}) {
  const [tab, setTab] = useState<SecurityTab>('PASSWORD');
  const [currentPassword, setCurrentPassword] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [maskedTarget, setMaskedTarget] = useState('');
  const [otp, setOtp] = useState('');
  const [cooldownSec, setCooldownSec] = useState(0);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const canVerifyWithGoogle = Boolean(
    googleAuth?.enabled &&
      googleAuth.mode === 'google' &&
      (hasGoogleLinked || userEmail.endsWith('@gmail.com')),
  );

  useEffect(() => {
    if (cooldownSec <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  const resetSensitiveState = () => {
    setCurrentPassword('');
    setOtpSent(false);
    setMaskedTarget('');
    setOtp('');
    setCooldownSec(0);
    setNewPassword('');
    setConfirmPassword('');
    setError('');
  };

  useEffect(() => {
    if (!visible) {
      setTab('PASSWORD');
      resetSensitiveState();
    }
  }, [visible, userEmail, hasPasswordSet]);

  const handleClose = () => {
    setTab('PASSWORD');
    resetSensitiveState();
    onClose();
  };

  const switchTab = (next: SecurityTab) => {
    setTab(next);
    resetSensitiveState();
  };

  const handleRequestChangeOtp = async (channel: 'EMAIL' | 'SMS') => {
    setBusy(true);
    setError('');
    try {
      const res = await mobileFetch<RequestChangeOtpRes>('/auth/password/change/request-otp', {
        method: 'POST',
        body: JSON.stringify({ channel }),
      });
      setOtpSent(true);
      setMaskedTarget(res.maskedTarget);
      setCooldownSec(30);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to send verification OTP.');
    } finally {
      setBusy(false);
    }
  };

  const submitChange = async (googleIdToken?: string) => {
    if (tab === 'PASSWORD' && hasPasswordSet && !googleIdToken && !currentPassword) {
      setError('Please enter your current password');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    if ((tab === 'EMAIL_OTP' || tab === 'SMS_OTP') && !googleIdToken && otp.trim().length !== 6) {
      setError('Enter the 6-digit OTP first');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const otpChannel = tab === 'EMAIL_OTP' ? 'EMAIL' : tab === 'SMS_OTP' ? 'SMS' : undefined;
      const nextSession = await mobileFetch<MobileAuthSession>('/auth/password/change', {
        method: 'POST',
        headers: { 'X-Client-Platform': 'mobile' },
        body: JSON.stringify({
          ...(googleIdToken ? { googleIdToken } : {}),
          ...(otpChannel ? { otpChannel, otp: otp.trim() } : {}),
          ...(hasPasswordSet && tab === 'PASSWORD' && !googleIdToken ? { currentPassword } : {}),
          newPassword,
        }),
      });
      resetSensitiveState();
      await onChanged(nextSession);
      handleClose();
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to update password.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleVerifyAndSave = async () => {
    if (!googleAuth || !googleAuth.enabled || googleAuth.mode !== 'google') return;
    if (newPassword.length < 8 || newPassword !== confirmPassword) {
      setError(
        newPassword.length < 8
          ? 'Enter a new password (at least 8 characters) first'
          : 'Passwords do not match',
      );
      return;
    }
    const res = await promptLiveMobileGoogleIdToken(googleAuth);
    if (res.status === 'success') {
      await submitChange(res.idToken);
    } else if (res.status === 'error') {
      setError(res.message);
    }
  };

  const activeOtpChannel = tab === 'EMAIL_OTP' ? 'EMAIL' : tab === 'SMS_OTP' ? 'SMS' : null;
  const activeChannelVerified =
    tab === 'EMAIL_OTP' ? emailVerified : tab === 'SMS_OTP' ? phoneVerified : true;
  const strength = getPasswordStrengthLabel(newPassword);

  return (
    <TaskScreen visible={visible} onClose={handleClose}>
      <Text style={styles.title}>
        {hasPasswordSet ? 'Change Password' : 'Set Password'}
      </Text>
      <Text style={styles.sub}>
        {hasPasswordSet
          ? 'Use your current password or an available verification method.'
          : 'Your account uses Google Sign-In. Set a password if you also want email login.'}
      </Text>

      {error ? <Text style={styles.errBox}>{error}</Text> : null}

      {hasPasswordSet ? (
        <View style={styles.segRow}>
          <Pressable
            onPress={() => switchTab('PASSWORD')}
            style={[styles.segBtn, tab === 'PASSWORD' && styles.segBtnActive]}
          >
            <Text style={[styles.segText, tab === 'PASSWORD' && styles.segTextActive]}>
              Password
            </Text>
          </Pressable>
          {emailOtpEnabled && (<Pressable
            onPress={() => switchTab('EMAIL_OTP')}
            style={[styles.segBtn, tab === 'EMAIL_OTP' && styles.segBtnActive]}
          >
            <Text style={[styles.segText, tab === 'EMAIL_OTP' && styles.segTextActive]}>
              Email OTP
            </Text>
          </Pressable>)}
          {smsOtpEnabled && (<Pressable
            onPress={() => switchTab('SMS_OTP')}
            style={[styles.segBtn, tab === 'SMS_OTP' && styles.segBtnActive]}
          >
            <Text style={[styles.segText, tab === 'SMS_OTP' && styles.segTextActive]}>
              Phone OTP
            </Text>
          </Pressable>)}
        </View>
      ) : null}

      {activeOtpChannel && !activeChannelVerified ? (
        <View style={styles.warnCard}>
          <Text style={styles.warnTitle}>
            {tab === 'EMAIL_OTP'
              ? 'Verify your email address first'
              : 'Verify your phone number first'}
          </Text>
          <Text style={styles.warnBody}>
            {tab === 'EMAIL_OTP'
              ? `Email OTP password changes require verifying ${userEmail} first.`
              : 'Phone OTP password changes require a verified mobile number.'}
          </Text>
          <Pressable
            onPress={() => {
              handleClose();
              if (tab === 'EMAIL_OTP') {
                onRequestVerifyEmail();
              } else {
                onRequestVerifyPhone();
              }
            }}
            style={styles.primaryBtn}
          >
            <Text style={styles.primaryBtnText}>
              {tab === 'EMAIL_OTP' ? 'Verify Email Now' : 'Verify Phone Now'}
            </Text>
          </Pressable>
        </View>
      ) : (
        <>
          {tab === 'PASSWORD' && hasPasswordSet ? (
            <>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#40534A' }}>Current password</Text>
              <TextInput
                accessibilityLabel="Current password"
                placeholderTextColor="#52635C"
                value={currentPassword}
                onChangeText={setCurrentPassword}
                placeholder="Current password"
                secureTextEntry
                autoComplete="off"
                textContentType="none"
                style={styles.input}
              />
            </>
          ) : null}

          {activeOtpChannel ? (
            <View style={styles.otpPanel}>
              <View style={styles.otpHeaderRow}>
                <Text style={styles.otpTargetText} numberOfLines={1}>
                  {tab === 'EMAIL_OTP' ? userEmail : (userPhone ?? 'Verified mobile')}
                </Text>
                <Pressable
                  onPress={() => void handleRequestChangeOtp(activeOtpChannel)}
                  disabled={busy || cooldownSec > 0}
                  style={[styles.smallSendBtn, cooldownSec > 0 && styles.disabledBtn]}
                >
                  <Text style={styles.smallSendText}>
                    {cooldownSec > 0
                      ? `Resend (${cooldownSec}s)`
                      : otpSent
                        ? 'Resend OTP'
                        : 'Send OTP'}
                  </Text>
                </Pressable>
              </View>
              {otpSent ? (
                <>
                  <Text style={{ fontSize: 11, color: '#4F5B54' }}>
                    Code sent to {maskedTarget}
                  </Text>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#40534A' }}>Verification code</Text>
                  <TextInput
                    accessibilityLabel="Verification code"
                    placeholderTextColor="#52635C"
                    value={otp}
                    onChangeText={(txt) => setOtp(txt.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit OTP"
                    keyboardType="number-pad"
                    maxLength={6}
                    style={styles.otpInput}
                  />
                </>
              ) : null}
            </View>
          ) : null}

          <Text style={{ fontSize: 13, fontWeight: '700', color: '#40534A' }}>New password</Text>
          <TextInput
            accessibilityLabel="New password"
            placeholderTextColor="#52635C"
            value={newPassword}
            onChangeText={setNewPassword}
            placeholder="New password (min 8 chars)"
            secureTextEntry
            autoComplete="off"
            textContentType="none"
            style={styles.input}
          />
          {strength ? (
            <Text style={{ fontSize: 11, fontWeight: '800', color: strength.color }}>
              {strength.label}
            </Text>
          ) : null}
          <Text style={{ fontSize: 13, fontWeight: '700', color: '#40534A' }}>Confirm new password</Text>
          <TextInput
            accessibilityLabel="Confirm new password"
            placeholderTextColor="#52635C"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            placeholder="Confirm new password"
            secureTextEntry
            autoComplete="off"
            textContentType="none"
            style={styles.input}
          />

          <Pressable
            onPress={() => void submitChange()}
            disabled={busy || (Boolean(activeOtpChannel) && (!otpSent || otp.length !== 6))}
            style={[
              styles.primaryBtn,
              (busy || (Boolean(activeOtpChannel) && (!otpSent || otp.length !== 6))) &&
                styles.disabledBtn,
            ]}
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryBtnText}>
                {activeOtpChannel
                  ? 'Verify OTP & Update Password'
                  : hasPasswordSet
                    ? 'Update Password'
                    : 'Set Password'}
              </Text>
            )}
          </Pressable>

          {tab === 'PASSWORD' && hasPasswordSet && canVerifyWithGoogle ? (
            <Pressable
              onPress={() => void handleGoogleVerifyAndSave()}
              disabled={busy}
              style={styles.googleBtn}
            >
              <Ionicons name="logo-google" size={16} color="#0B5D3B" />
              <Text style={styles.googleBtnText}>Verify with Google instead</Text>
            </Pressable>
          ) : null}
        </>
      )}

      <Pressable onPress={handleClose} style={styles.secBtn}>
        <Text style={styles.secBtnText}>{t(locale, 'cancel')}</Text>
      </Pressable>
    </TaskScreen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 17, fontWeight: '900', color: '#18221D' },
  sub: { fontSize: 12, color: '#5E6B63', lineHeight: 17 },
  errBox: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B91C1C',
    backgroundColor: '#FEE2E2',
    borderRadius: 10,
    padding: 10,
  },
  infoBox: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0B5D3B',
    backgroundColor: '#EFF7F1',
    borderRadius: 10,
    padding: 10,
  },
  verifiedTag: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0B5D3B',
    backgroundColor: '#EFF7F1',
    borderRadius: 10,
    padding: 10,
  },
  warnCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FCD34D',
    backgroundColor: '#FFFBEB',
    padding: 12,
    gap: 8,
  },
  warnTitle: { fontSize: 13, fontWeight: '800', color: '#78350F' },
  warnBody: { fontSize: 12, color: '#92400E', lineHeight: 16 },
  otpPanel: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EFE8DA',
    backgroundColor: '#FBF9F4',
    padding: 10,
    gap: 8,
  },
  otpHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  otpTargetText: { fontSize: 12, fontWeight: '700', color: '#18221D', flex: 1 },
  smallSendBtn: {
    backgroundColor: '#0B5D3B',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  smallSendText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  segRow: {
    flexDirection: 'row',
    backgroundColor: '#F6F1E7',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  segBtnActive: { backgroundColor: '#0B5D3B' },
  segText: { fontSize: 12, fontWeight: '800', color: '#5E6B63' },
  segTextActive: { color: '#FFFFFF' },
  input: {
    borderWidth: 1,
    borderColor: '#DDD4C4',
    backgroundColor: '#FBF9F4',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    color: '#18221D',
  },
  otpInput: {
    borderWidth: 1,
    borderColor: '#DDD4C4',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 10,
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 6,
    textAlign: 'center',
    color: '#18221D',
  },
  devHint: {
    fontSize: 12,
    fontWeight: '800',
    color: '#0B5D3B',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBE2D2',
    borderRadius: 8,
    padding: 6,
  },
  primaryBtn: {
    backgroundColor: '#0B5D3B',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  disabledBtn: { opacity: 0.5 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  secBtn: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DDD4C4',
    paddingVertical: 11,
    alignItems: 'center',
  },
  secBtnText: { fontSize: 13, fontWeight: '800', color: '#4F5B54' },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DDD4C4',
    backgroundColor: '#FFFFFF',
    paddingVertical: 12,
  },
  googleBtnText: { fontSize: 14, fontWeight: '800', color: '#18221D' },
});
