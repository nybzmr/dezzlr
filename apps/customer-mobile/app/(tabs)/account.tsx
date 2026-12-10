import { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { z } from 'zod';
import { loginSchema, registerCustomerSchema } from '@dezzlr/shared';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { mobileFetch, MobileApiError } from '../../src/lib/api';
import { MobileAuthSession } from '../../src/lib/storage';

const authFormSchema = z.object({
  email: z.string().email('Valid email required'),
  password: z.string().min(8, 'Minimum 8 characters'),
  fullName: z.string().optional(),
  phone: z.string().optional(),
});

export default function AccountScreen() {
  const insets = useSafeAreaInsets();
  const {
    session,
    setSession,
    logout,
    deleteAccount,
    locale,
    setLocale,
    publicConfig,
  } = useMobile();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [phoneInput, setPhoneInput] = useState(session?.user.phone ?? '');
  const [otpInput, setOtpInput] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof authFormSchema>>({
    resolver: zodResolver(authFormSchema),
    defaultValues: { email: '', password: '', fullName: '', phone: '' },
  });

  const onSubmit = async (vals: z.infer<typeof authFormSchema>) => {
    try {
      if (mode === 'login') {
        const body = loginSchema.parse({ email: vals.email, password: vals.password });
        const res = await mobileFetch<MobileAuthSession>('/auth/login', {
          method: 'POST',
          auth: false,
          body: JSON.stringify(body),
        });
        await setSession(res);
      } else {
        const body = registerCustomerSchema.parse({
          email: vals.email,
          password: vals.password,
          fullName: vals.fullName ?? '',
          phone: vals.phone || undefined,
          preferredLocale: locale,
        });
        const res = await mobileFetch<MobileAuthSession>('/auth/register/customer', {
          method: 'POST',
          auth: false,
          body: JSON.stringify(body),
        });
        await setSession(res);
      }
    } catch (err) {
      Alert.alert(
        'Authentication failed',
        err instanceof MobileApiError ? err.message : 'Check credentials and try again',
      );
    }
  };

  const handleRequestOtp = async () => {
    try {
      const res = await mobileFetch<{ devOtpPreview?: string }>(
        '/auth/phone/request-otp',
        {
          method: 'POST',
          body: JSON.stringify({ phone: phoneInput }),
        },
      );
      setOtpRequested(true);
      if (res.devOtpPreview) {
        Alert.alert('Dev OTP Preview', `Code: ${res.devOtpPreview}`);
      }
    } catch (err) {
      Alert.alert(
        'OTP request failed',
        err instanceof MobileApiError ? err.message : 'Invalid phone number',
      );
    }
  };

  const handleVerifyOtp = async () => {
    try {
      await mobileFetch('/auth/phone/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: phoneInput, otp: otpInput }),
      });
      if (session) {
        await setSession({
          ...session,
          user: { ...session.user, phone: phoneInput, phoneVerified: true },
        });
      }
      setOtpRequested(false);
      Alert.alert('Verified', 'Phone number verified.');
    } catch (err) {
      Alert.alert(
        'OTP invalid',
        err instanceof MobileApiError ? err.message : 'Verification failed',
      );
    }
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      t(locale, 'deleteAccountConfirmTitle'),
      t(locale, 'deleteAccountConfirmBody'),
      [
        { text: t(locale, 'cancel'), style: 'cancel' },
        {
          text: t(locale, 'deleteAccountConfirmAction'),
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setDeleting(true);
              try {
                await deleteAccount();
                Alert.alert(
                  t(locale, 'deleteAccountSuccessTitle'),
                  t(locale, 'deleteAccountSuccessBody'),
                );
              } catch (err) {
                if (err instanceof MobileApiError && err.status === 409) {
                  Alert.alert(
                    t(locale, 'deleteAccountBlockedTitle'),
                    t(locale, 'deleteAccountBlocked409'),
                  );
                } else {
                  Alert.alert(
                    t(locale, 'deleteAccountBlockedTitle'),
                    err instanceof MobileApiError
                      ? err.message
                      : 'Unable to delete account right now',
                  );
                }
              } finally {
                setDeleting(false);
              }
            })();
          },
        },
      ],
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: Math.max(36, insets.bottom + 20) },
      ]}
    >
      {/* Language Switcher */}
      <View style={styles.card}>
        <Text style={styles.title}>{t(locale, 'language')}</Text>
        <View style={styles.row}>
          <Pressable
            onPress={() => void setLocale('en')}
            style={[styles.toggleBtn, locale === 'en' && styles.toggleActive]}
          >
            <Text style={styles.toggleText}>English</Text>
          </Pressable>
          <Pressable
            onPress={() => void setLocale('hi')}
            style={[styles.toggleBtn, locale === 'hi' && styles.toggleActive]}
          >
            <Text style={styles.toggleText}>हिन्दी</Text>
          </Pressable>
        </View>
      </View>

      {session ? (
        <>
          <View style={styles.card}>
            <Text style={styles.title}>{session.user.fullName}</Text>
            <Text style={styles.sub}>{session.user.email}</Text>
            <Text style={styles.sub}>
              Session protected in native SecureStore · Phone:{' '}
              {session.user.phoneVerified ? `Verified (${session.user.phone})` : 'Unverified'}
            </Text>
          </View>

          {!session.user.phoneVerified ? (
            <View style={styles.card}>
              <Text style={styles.title}>{t(locale, 'phoneVerification')}</Text>
              <TextInput
                value={phoneInput}
                onChangeText={setPhoneInput}
                placeholder="+9198XXXXXXXX"
                keyboardType="phone-pad"
                style={styles.input}
              />
              <Pressable onPress={() => void handleRequestOtp()} style={styles.btn}>
                <Text style={styles.btnText}>Send OTP</Text>
              </Pressable>
              {otpRequested ? (
                <>
                  <TextInput
                    value={otpInput}
                    onChangeText={setOtpInput}
                    placeholder="6-digit OTP"
                    keyboardType="number-pad"
                    style={styles.input}
                  />
                  <Pressable onPress={() => void handleVerifyOtp()} style={styles.btn}>
                    <Text style={styles.btnText}>Verify OTP</Text>
                  </Pressable>
                </>
              ) : null}
            </View>
          ) : null}

          <Pressable onPress={() => void logout()} style={styles.logoutBtn}>
            <Text style={styles.logoutText}>{t(locale, 'signOut')}</Text>
          </Pressable>

          <Pressable
            disabled={deleting}
            onPress={handleDeleteAccount}
            style={[styles.deleteBtn, deleting && { opacity: 0.5 }]}
          >
            <Text style={styles.deleteText}>
              {deleting ? t(locale, 'deletingAccount') : t(locale, 'deleteMyAccount')}
            </Text>
          </Pressable>
        </>
      ) : (
        <View style={styles.card}>
          <View style={styles.row}>
            <Pressable
              onPress={() => setMode('login')}
              style={[styles.toggleBtn, mode === 'login' && styles.toggleActive]}
            >
              <Text style={styles.toggleText}>{t(locale, 'signIn')}</Text>
            </Pressable>
            <Pressable
              onPress={() => setMode('register')}
              style={[styles.toggleBtn, mode === 'register' && styles.toggleActive]}
            >
              <Text style={styles.toggleText}>{t(locale, 'register')}</Text>
            </Pressable>
          </View>

          {mode === 'register' ? (
            <>
              <Controller
                control={control}
                name="fullName"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    value={value}
                    onChangeText={onChange}
                    placeholder="Full Name"
                    style={styles.input}
                  />
                )}
              />
              <Controller
                control={control}
                name="phone"
                render={({ field: { onChange, value } }) => (
                  <TextInput
                    value={value}
                    onChangeText={onChange}
                    placeholder="Phone (+91...)"
                    keyboardType="phone-pad"
                    style={styles.input}
                  />
                )}
              />
            </>
          ) : null}

          <Controller
            control={control}
            name="email"
            render={({ field: { onChange, value } }) => (
              <TextInput
                value={value}
                onChangeText={onChange}
                placeholder="Email"
                keyboardType="email-address"
                autoCapitalize="none"
                style={styles.input}
              />
            )}
          />
          {errors.email ? <Text style={styles.err}>{errors.email.message}</Text> : null}

          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, value } }) => (
              <TextInput
                value={value}
                onChangeText={onChange}
                placeholder="Password"
                secureTextEntry
                style={styles.input}
              />
            )}
          />
          {errors.password ? <Text style={styles.err}>{errors.password.message}</Text> : null}

          <Pressable
            disabled={isSubmitting}
            onPress={() => void handleSubmit(onSubmit)()}
            style={styles.btn}
          >
            <Text style={styles.btnText}>
              {isSubmitting ? 'Please wait...' : mode === 'login' ? t(locale, 'signIn') : t(locale, 'register')}
            </Text>
          </Pressable>
        </View>
      )}

      {publicConfig?.grievanceOfficer ? (
        <View style={styles.card}>
          <Text style={styles.grievanceTitle}>Grievance Redressal</Text>
          <Text style={styles.sub}>{publicConfig.grievanceOfficer.name}</Text>
          <Text style={styles.sub}>
            {publicConfig.grievanceOfficer.email} · {publicConfig.grievanceOfficer.phone}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f5f4' },
  content: { padding: 16, gap: 12, paddingBottom: 36 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e7e5e4',
    gap: 10,
  },
  title: { fontSize: 16, fontWeight: '800', color: '#1c1917' },
  sub: { fontSize: 12, color: '#57534e' },
  row: { flexDirection: 'row', gap: 8 },
  toggleBtn: {
    flex: 1,
    backgroundColor: '#f5f5f4',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  toggleActive: { backgroundColor: '#a7f3d0' },
  toggleText: { fontSize: 13, fontWeight: '700', color: '#064e3b' },
  input: {
    borderWidth: 1,
    borderColor: '#d6d3d1',
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
  },
  err: { fontSize: 11, color: '#dc2626' },
  btn: {
    backgroundColor: '#064e3b',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  btnText: { color: '#ffffff', fontWeight: '800', fontSize: 14 },
  logoutBtn: {
    backgroundColor: '#fee2e2',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  logoutText: { color: '#b91c1c', fontWeight: '800', fontSize: 14 },
  deleteBtn: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  deleteText: { color: '#991b1b', fontWeight: '800', fontSize: 14 },
  grievanceTitle: { fontSize: 13, fontWeight: '800', color: '#1c1917' },
});
