import { TaskScreen } from '../../src/components/TaskScreen';
import { PRIVACY_NOTICE_VERSION, CANCELLATION_POLICY, MISSED_PICKUP_POLICY, PAYMENT_EXCEPTIONS } from '@dezzlr/shared';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator, Linking,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  formatInr,
  orderSummary,
  formatIstDate,
  LAKHIMPUR_LOCALITIES,
  USER_DIET_PREFERENCES,
  UserDietPreference,
  type SupportedLocale,
} from '@dezzlr/shared';
import { ConfirmDialog } from '../../src/components/ConfirmDialog';
import { EmailVerificationGate } from '../../src/components/EmailVerificationGate';
import {
  PasswordRecoveryModal as MobilePasswordRecoveryModal,
  PasswordSecurityModal as MobilePasswordSecurityModal,
} from '../../src/components/PasswordRecoveryModal';
import { PhoneVerificationGate } from '../../src/components/PhoneVerificationGate';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';
import { ASSET_BASE_URL, MobileApiError, mobileFetch } from '../../src/lib/api';
import { promptLiveMobileGoogleIdToken } from '../../src/lib/googleAuth';
import { MobileAuthSession } from '../../src/lib/storage';

type AccountModal =
  | null
  | 'NAME_EMAIL'
  | 'PASSWORD_SECURITY'
  | 'EMAIL_VERIFY'
  | 'PHONE'
  | 'CITY_AREA'
  | 'USUALS'
  | 'DIET'
  | 'TERMS'
  | 'SETTINGS';

export default function YouAccountScreen() {
  const {
    session,
    setSession,
    refreshProfile,
    updateProfile,
    logout,
    deleteAccount,
    locale,
    setLocale,
    locality,
    favorites,
    toggleFavorite,
    publicConfig,
  } = useMobile();
  useFocusEffect(useCallback(() => {
    if (session?.user.id) void refreshProfile();
  }, [session?.user.id]));
  const { width } = useWindowDimensions();
  const maxWidth = Math.min(width, 900);

  const policies = (page:string) => {
    const origin = ASSET_BASE_URL.replace('://staging-api.', '://staging.').replace('://api.', '://').replace(':3001',':5173');
    void Linking.openURL(origin+'/legal/'+page).catch(()=>Alert.alert('Unable to open policy.'));
  };
  const { returnTo } = useLocalSearchParams<{ returnTo?: string }>();
  useEffect(() => {
    if (session && returnTo === 'checkout') {
      router.setParams({ returnTo: undefined });
      router.replace('/checkout');
    }
  }, [session, returnTo]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [activeModal, setActiveModal] = useState<AccountModal>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [deleting, setDeleting] = useState(false);

  const [forgotModalOpen, setForgotModalOpen] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const handleConfirmSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
      setConfirmSignOut(false);
    }
  };

  const submitGoogleToken = async (idToken: string) => {
    setGoogleBusy(true);
    try {
      const res = await mobileFetch<MobileAuthSession>('/auth/google', {
        method: 'POST',
        auth: false,
        headers: { 'X-Client-Platform': 'mobile' },
        body: JSON.stringify({ idToken, noticeVersion:acknowledged ? PRIVACY_NOTICE_VERSION : undefined }),
      });
      await setSession(res);
      await refreshProfile();
    } catch (err) {
      Alert.alert(
        'Google Sign-In Failed',
        err instanceof MobileApiError ? err.message : 'Unable to sign in with Google.',
      );
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleGooglePress = async () => {
    const gAuth = publicConfig?.googleAuth;
    if (!gAuth || !gAuth.enabled || gAuth.mode !== 'google') return;

    const result = await promptLiveMobileGoogleIdToken(gAuth);
    if (result.status === 'success') {
      await submitGoogleToken(result.idToken);
    } else if (result.status === 'error') {
      Alert.alert('Google Sign-In', result.message);
    }
  };

  useEffect(() => {
    setPassword('');
    if (session?.user) {
      setEditName(session.user.fullName);
      setEditEmail(session.user.email);
    }
  }, [session?.user]);

  const handleAuth = async () => {
    if (submitting) return;
    if (mode === 'register' && fullName.trim().length < 2) {
      Alert.alert(locale === 'hi' ? 'पूरा नाम दर्ज करें।' : 'Enter your full name.');
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) || password.length < 8) {
      Alert.alert(locale === 'hi' ? 'सही ईमेल और कम से कम 8 अक्षरों का पासवर्ड डालें।' : 'Enter a valid email and a password of at least 8 characters.');
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const res = await mobileFetch<MobileAuthSession>('/auth/login', {
          method: 'POST',
          auth: false,
          headers: { 'X-Client-Platform': 'mobile' },
          body: JSON.stringify({ email: email.trim(), password }),
        });
        setPassword('');
        await setSession(res);
      } else {
        if (!acknowledged) { Alert.alert('Read and acknowledge the privacy notice to sign up.'); return; }
        const res = await mobileFetch<MobileAuthSession>('/auth/register/customer', {
          method: 'POST',
          auth: false,
          headers: { 'X-Client-Platform': 'mobile' },
          body: JSON.stringify({
            email: email.trim(),
            password,
            noticeVersion: PRIVACY_NOTICE_VERSION,
            fullName: fullName.trim(),
            ...(phone.trim() ? { phone: phone.trim() } : {}),
          }),
        });
        setPassword('');
        await setSession(res);
        if (publicConfig?.emailOtpEnabled) setActiveModal('EMAIL_VERIFY');
      }
      await refreshProfile();
    } catch (err) {
      Alert.alert(
        'Authentication Failed',
        err instanceof MobileApiError ? err.message : 'Unable to sign in.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveNameEmail = async () => {
    setSavingProfile(true);
    try {
      await updateProfile({
        fullName: editName.trim(),
        email: editEmail.trim(),
      });
      setActiveModal(null);
      Alert.alert('Saved', 'Profile name and email updated.');
    } catch (err) {
      Alert.alert(
        'Cannot Save',
        err instanceof MobileApiError ? err.message : 'Could not update profile.',
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSelectLocality = async (locId: string) => {
    const chosen = LAKHIMPUR_LOCALITIES.find((l) => l.id === locId);
    if (!chosen) return;
    setSavingProfile(true);
    try {
      await updateProfile({
        preferredCity: chosen.city,
        preferredLocalityId: chosen.id,
        preferredAddress: null, preferredLat: null, preferredLng: null,
      });
      setActiveModal(null);
    } catch {
      Alert.alert('Error', 'Could not update locality.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleToggleNotifications = async (next: boolean) => {
    try {
      await updateProfile({ notificationsEnabled: next });
    } catch {
      Alert.alert('Error', 'Could not update notifications setting.');
    }
  };

  const handleSelectDiet = async (diet: UserDietPreference) => {
    setSavingProfile(true);
    try {
      await updateProfile({ dietPreference: diet });
      setActiveModal(null);
    } catch {
      Alert.alert('Error', 'Could not update diet preference.');
    } finally {
      setSavingProfile(false);
    }
  };

  const confirmDelete = () => {
    Alert.alert(
      t(locale, 'deleteAccountConfirmTitle'),
      t(locale, 'deleteAccountConfirmBody'),
      [
        { text: t(locale, 'cancel'), style: 'cancel' },
        {
          text: t(locale, 'deleteAccountConfirmAction'),
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              await deleteAccount();
              setActiveModal(null);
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
                  'Error',
                  err instanceof MobileApiError ? err.message : 'Failed to delete account',
                );
              }
            } finally {
              setDeleting(false);
            }
          },
        },
      ],
    );
  };

  if (!session) {
    return (
      <SafeAreaView style={styles.safe} edges={[]}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={{
            padding: 18,
            maxWidth: Math.min(maxWidth, 560),
            width: '100%',
            alignSelf: 'center',
            gap: 16,
          }}
        >
          <View style={styles.card}>
            <View style={styles.segRow}>
              <Pressable
                disabled={submitting}
                onPress={() => setMode('login')}
                style={[styles.segBtn, mode === 'login' && styles.segBtnActive]}
              >
                <Text
                  style={[styles.segText, mode === 'login' && styles.segTextActive]}
                >
                  {t(locale, 'signIn')}
                </Text>
              </Pressable>
              <Pressable
                disabled={submitting}
                onPress={() => setMode('register')}
                style={[styles.segBtn, mode === 'register' && styles.segBtnActive]}
              >
                <Text
                  style={[styles.segText, mode === 'register' && styles.segTextActive]}
                >
                  {t(locale, 'register')}
                </Text>
              </Pressable>
            </View>

            {(mode === 'register' || publicConfig?.googleAuth?.enabled) && (
              <View style={styles.noticeRow}>
                <Switch accessibilityLabel="Acknowledge privacy notice" value={acknowledged} onValueChange={setAcknowledged} />
                <View style={{ flex: 1 }}>
                  <Text accessibilityRole="link" style={styles.rowTitle} onPress={() => policies('privacy')}>
                    {locale === 'hi' ? 'गोपनीयता सूचना पढ़ें' : 'Read privacy notice'}
                  </Text>
                  <Text style={styles.rowSub}>{locale === 'hi'
                    ? 'मैंने खाता और ऑर्डर की सूचना पढ़ ली है। वैकल्पिक अलर्ट बंद हैं।'
                    : 'I have read the notice for account creation and ordering. Optional alerts start off.'}</Text>
                </View>
              </View>
            )}
            {mode === 'register' && (
              <>
                <Text style={styles.fieldLabel}>{locale === 'hi' ? 'पूरा नाम' : 'Full name'}</Text>
                <TextInput
                  placeholderTextColor="#52635C"
                  accessibilityLabel={locale === 'hi' ? 'पूरा नाम' : 'Full name'}
                  value={fullName} onChangeText={setFullName} autoComplete="name" autoCapitalize="words"
                  placeholder="e.g. Aarav Sharma" editable={!submitting} style={styles.input}
                />
                <Text style={styles.fieldLabel}>{locale === 'hi' ? 'मोबाइल नंबर (वैकल्पिक)' : 'Mobile number (optional for sign-up)'}</Text>
                <TextInput
                  placeholderTextColor="#52635C"
                  accessibilityLabel={locale === 'hi' ? 'मोबाइल नंबर' : 'Mobile number'}
                  value={phone} onChangeText={setPhone} autoComplete="tel"
                  placeholder="+91 98765 43210" keyboardType="phone-pad" editable={!submitting} style={styles.input}
                />
              </>
            )}
            <Text style={styles.fieldLabel}>{locale === 'hi' ? 'ईमेल' : 'Email address'}</Text>
            <TextInput
              placeholderTextColor="#52635C"
              accessibilityLabel={locale === 'hi' ? 'ईमेल' : 'Email address'}
              value={email} onChangeText={setEmail} autoComplete="email" autoCorrect={false}
              placeholder="you@example.com" autoCapitalize="none" keyboardType="email-address"
              editable={!submitting} style={styles.input}
            />
            <View style={styles.labelRow}>
              <Text style={styles.fieldLabel}>{locale === 'hi' ? 'पासवर्ड' : 'Password'}</Text>
              {mode === 'login' && (
                <Pressable accessibilityRole="button" onPress={() => setForgotModalOpen(true)} hitSlop={6}>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#0B5D3B' }}>{t(locale, 'forgotPasswordLink')}</Text>
                </Pressable>
              )}
            </View>
            <TextInput
              placeholderTextColor="#52635C"
              accessibilityLabel={locale === 'hi' ? 'पासवर्ड' : 'Password'}
              value={password} onChangeText={setPassword}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder={locale === 'hi' ? 'कम से कम 8 अक्षर' : 'At least 8 characters'}
              secureTextEntry autoCapitalize="none" editable={!submitting} onSubmitEditing={() => void handleAuth()}
              style={styles.input}
            />
            <Pressable
              onPress={() => void handleAuth()}
              disabled={submitting}
              style={styles.primaryBtn}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>
                  {mode === 'login' ? t(locale, 'signIn') : t(locale, 'register')}
                </Text>
              )}
            </Pressable>

            {publicConfig?.googleAuth?.enabled && publicConfig.googleAuth.mode === 'google' ? (
              <>
                <View style={styles.orRow}>
                  <View style={styles.orLine} />
                  <Text style={styles.orText}>OR</Text>
                  <View style={styles.orLine} />
                </View>
                <Pressable
                  onPress={() => void handleGooglePress()}
                  disabled={googleBusy}
                  style={styles.googleBtn}
                >
                  <Ionicons name="logo-google" size={16} color="#0B5D3B" />
                  <Text style={styles.googleBtnText}>
                    {googleBusy ? 'Connecting...' : 'Continue with Google'}
                  </Text>
                </Pressable>
              </>
            ) : null}
          </View>
          <View style={styles.signedOutBanner}>
            <Text style={styles.bannerKicker}>DEZZLR ACCOUNT</Text>
            <Text style={styles.bannerTitle}>{locale==='hi'?'आपका Dezzlr खाता':'Your Dezzlr account'}</Text>
            <Text style={styles.bannerSub}>
              {locale==='hi'?'अपने ऑर्डर और पसंदीदा दुकानें देखें।':'Sign in to see pickups, orders and the shops you follow.'}
            </Text>
          </View>
        </ScrollView>

        <MobilePasswordRecoveryModal
          visible={forgotModalOpen}
          initialEmail={email}
          locale={locale}
          smsOtpEnabled={publicConfig?.smsOtpEnabled}
          emailOtpEnabled={publicConfig?.emailOtpEnabled}
          googleAuth={publicConfig?.googleAuth}
          onClose={() => setForgotModalOpen(false)}
          onRecovered={(recoveredEmail) => {
            setForgotModalOpen(false);
            setMode('login');
            setEmail(recoveredEmail);
            setPassword('');
            Alert.alert(
              'Password Updated',
              'Your password has been reset. You can now sign in with your new password.',
            );
          }}
        />
      </SafeAreaView>
    );
  }

  const user = session.user;
  const initials = user.fullName.trim().slice(0, 1).toUpperCase() || 'D';
  const memberSince = user.createdAt
    ? formatIstDate(user.createdAt, { includeYear: true })
    : 'recently';
  const currentDiet: UserDietPreference = user.dietPreference ?? 'ALL';
  const dietLabel = t(locale, `dietPref_${currentDiet}`);
  const notificationsOn = user.notificationsEnabled ?? false;

  return (
    <SafeAreaView style={styles.safe} edges={[]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        {/* Header */}
        <View
          style={{
            paddingHorizontal: 16,
            paddingTop: 14,
            gap: 14,
            maxWidth,
            width: '100%',
            alignSelf: 'center',
          }}
        >
          {/* Dark Emerald Profile Hero Card (Screenshot 6 style) */}
          <Pressable
            onPress={() => setActiveModal('NAME_EMAIL')}
            style={styles.heroProfileCard}
          >
            <View style={styles.heroAvatar}>
              <Text style={styles.heroAvatarText}>{initials}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.rowBetween}>
                <Text style={styles.heroName} numberOfLines={1}>
                  {user.fullName}
                </Text>
                <Ionicons name="chevron-forward" size={16} color="#A7F3D0" />
              </View>
              {user.phone ? (
                <Text style={styles.heroMeta}>
                  {user.phone} · {user.phoneVerified
                    ? (locale === 'hi' ? 'सत्यापित' : 'Verified')
                    : (locale === 'hi' ? 'असत्यापित' : 'Unverified')}
                </Text>
              ) : null}
              <Text style={styles.heroMeta}>{user.email}</Text>
              <Text style={styles.heroStats}>
                {user.stats ? orderSummary(user.stats, locale) + '\n' : ''}{locale === 'hi' ? 'सदस्यता' : 'Member since'} {memberSince}
                {(user.stats?.moneySavedPaise ?? 0) > 0
                  ? ` · Saved ${formatInr(user.stats?.moneySavedPaise ?? 0)}`
                  : ''}
              </Text>
            </View>
          </Pressable>

          {/* Unverified Email Security Prompt */}
          {publicConfig?.emailOtpEnabled && !user.emailVerified ? (
            <Pressable
              onPress={() => setActiveModal('EMAIL_VERIFY')}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                borderRadius: 18,
                borderWidth: 1,
                borderColor: '#FCD34D',
                backgroundColor: '#FFFBEB',
                padding: 14,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#78350F' }}>
                  {t(locale, 'verifyEmailPromptTitle')}
                </Text>
                <Text style={{ fontSize: 11, color: '#92400E', marginTop: 2 }}>
                  Tap to verify {user.email} via 6-digit OTP
                </Text>
              </View>
              <View
                style={{
                  backgroundColor: '#0B5D3B',
                  borderRadius: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                }}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>
                  Verify
                </Text>
              </View>
            </Pressable>
          ) : null}

          {/* Menu Card 1: Name/Email, Phone OTP, City/Area, Notifications, Usuals, Diet */}
          <View style={styles.menuGroup}>
            <Pressable
              onPress={() => setActiveModal('NAME_EMAIL')}
              style={styles.menuRow}
            >
              <View style={[styles.rowIcon, { backgroundColor: '#E3F2EA' }]}>
                <Ionicons name="person-outline" size={18} color="#0B5D3B" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t(locale, 'nameAndEmailTitle')}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2, flexWrap: 'wrap' }}>
                  <Text style={[styles.rowSub, { fontWeight: '700', color: '#18221D' }]}>
                    {user.fullName} ·
                  </Text>
                  <Ionicons
                    name={user.emailVerified ? 'checkmark-circle' : 'alert-circle'}
                    size={13}
                    color={user.emailVerified ? '#0B5D3B' : '#9A6300'}
                  />
                  <Text style={[styles.rowSub, { flexShrink: 1 }]} numberOfLines={1}>
                    {user.email}
                  </Text>
                  <View
                    style={{
                      backgroundColor: user.emailVerified ? '#E3F2EA' : '#FEF3D6',
                      borderRadius: 999,
                      paddingHorizontal: 6,
                      paddingVertical: 1,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10,
                        fontWeight: '800',
                        color: user.emailVerified ? '#0B5D3B' : '#8A5A00',
                      }}
                    >
                      {user.emailVerified ? 'Verified' : 'Unverified'}
                    </Text>
                  </View>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#6E7A72" />
            </Pressable>

            <Pressable
              onPress={() => setActiveModal('PASSWORD_SECURITY')}
              style={styles.menuRow}
            >
              <View style={[styles.rowIcon, { backgroundColor: '#E3F2EA' }]}>
                <Ionicons name="key-outline" size={18} color="#0B5D3B" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t(locale, 'passwordSecurityTitle')}</Text>
                <Text style={styles.rowSub}>
                  {user.hasPasswordSet === false
                    ? t(locale, 'passwordSecuritySubtitleUnset')
                    : t(locale, 'passwordSecuritySubtitleSet')}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#6E7A72" />
            </Pressable>

            {publicConfig?.emailOtpEnabled && (<Pressable
              onPress={() => {
                if (!user.emailVerified) {
                  setActiveModal('EMAIL_VERIFY');
                }
              }}
              style={styles.menuRow}
            >
              <View style={[styles.rowIcon, { backgroundColor: '#E3F2EA' }]}>
                <Ionicons name="mail-outline" size={18} color="#0B5D3B" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t(locale, 'emailVerificationTitle')}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                  <Ionicons
                    name={user.emailVerified ? 'checkmark-circle' : 'alert-circle'}
                    size={13}
                    color={user.emailVerified ? '#0B5D3B' : '#9A6300'}
                  />
                  <Text style={[styles.rowSub, { flexShrink: 1 }]} numberOfLines={1}>
                    {user.email}
                  </Text>
                </View>
              </View>
              <View
                style={[
                  styles.statusBadge,
                  {
                    backgroundColor: user.emailVerified ? '#E3F2EA' : '#FEF3D6',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                  },
                ]}
              >
                <Ionicons
                  name={user.emailVerified ? 'checkmark-circle' : 'alert-circle'}
                  size={12}
                  color={user.emailVerified ? '#0B5D3B' : '#8A5A00'}
                />
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '800',
                    color: user.emailVerified ? '#0B5D3B' : '#8A5A00',
                  }}
                >
                  {user.emailVerified ? 'Verified' : 'Verify'}
                </Text>
              </View>
              {publicConfig?.emailOtpEnabled && !user.emailVerified ? (
                <Ionicons name="chevron-forward" size={16} color="#6E7A72" />
              ) : null}
            </Pressable>)}

            <Pressable disabled={user.phoneVerified} onPress={() => setActiveModal('PHONE')} style={styles.menuRow}>
              <View style={[styles.rowIcon, { backgroundColor: '#E3F2EA' }]}>
                <Ionicons name="call-outline" size={18} color="#0B5D3B" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t(locale, 'phoneVerification')}</Text>
                <Text style={styles.rowSub}>
                  {user.phone ?? 'No phone added'}
                </Text>
              </View>
              <View
                style={[
                  styles.statusBadge,
                  { backgroundColor: user.phoneVerified ? '#E3F2EA' : '#FEF3D6' },
                ]}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '800',
                    color: user.phoneVerified ? '#0B5D3B' : '#8A5A00',
                  }}
                >
                  {user.phoneVerified ? 'Verified' : publicConfig?.smsOtpEnabled === false ? 'Unavailable' : 'Verify'}
                </Text>
              </View>
              {!user.phoneVerified && <Ionicons name="chevron-forward" size={16} color="#6E7A72" />}
            </Pressable>

            <Pressable
              onPress={() => setActiveModal('CITY_AREA')}
              style={styles.menuRow}
            >
              <View style={[styles.rowIcon, { backgroundColor: '#E3F2EA' }]}>
                <Ionicons name="location-outline" size={18} color="#0B5D3B" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t(locale, 'cityAndAreaTitle')}</Text>
                <Text style={styles.rowSub}>
                  {locale === 'hi' ? locality.labelHi : locality.labelEn}
                </Text>
              </View>
              <Text style={styles.rowValue}>{user.preferredCity ?? locality.city}</Text>
              <Ionicons name="chevron-forward" size={16} color="#6E7A72" />
            </Pressable>

            <View style={styles.menuRow}>
              <View style={[styles.rowIcon, { backgroundColor: '#FEF3D6' }]}>
                <Ionicons name="notifications-outline" size={18} color="#9A6300" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t(locale, 'notificationsTitle')}</Text>
                <Text style={styles.rowSub}>
                  {notificationsOn
                    ? t(locale, 'notificationsOnSubtitle')
                    : t(locale, 'notificationsOffSubtitle')}
                </Text>
              </View>
              <Switch
                value={notificationsOn}
                onValueChange={(v) => void handleToggleNotifications(v)}
                trackColor={{ false: '#D5CCB9', true: '#0B5D3B' }}
                thumbColor="#FFFFFF"
              />
            </View>

            <Pressable onPress={() => setActiveModal('USUALS')} style={styles.menuRow}>
              <View style={[styles.rowIcon, { backgroundColor: '#E3F2EA' }]}>
                <Ionicons name="notifications" size={18} color="#0B5D3B" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t(locale, 'yourUsualsTitle')}</Text>
                <Text style={styles.rowSub}>{t(locale, 'yourUsualsSubtitle')}</Text>
              </View>
              {favorites.length > 0 ? (
                <View style={styles.countPill}>
                  <Text style={styles.countPillText}>{favorites.length}</Text>
                </View>
              ) : null}
              <Ionicons name="chevron-forward" size={16} color="#6E7A72" />
            </Pressable>

            <Pressable
              onPress={() => setActiveModal('DIET')}
              style={[styles.menuRow, { borderBottomWidth: 0 }]}
            >
              <View style={[styles.rowIcon, { backgroundColor: '#FCEBE6' }]}>
                <Ionicons name="restaurant-outline" size={18} color="#C85A32" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t(locale, 'dietPrefLabel')}</Text>
                <Text style={styles.rowSub}>
                  Eggless veg, contains egg, or non-veg priority
                </Text>
              </View>
              <Text style={styles.rowValue}>{dietLabel}</Text>
              <Ionicons name="chevron-forward" size={16} color="#6E7A72" />
            </Pressable>
          </View>

          {/* Menu Card 2: Terms & Settings (Help is in main tab bar!) */}
          <View style={styles.menuGroup}>
            <Pressable onPress={() => setActiveModal('TERMS')} style={styles.menuRow}>
              <View style={[styles.rowIcon, { backgroundColor: '#F4EFE4' }]}>
                <Ionicons name="document-text-outline" size={18} color="#4F5B54" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t(locale, 'termsPrivacyRefunds')}</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#6E7A72" />
            </Pressable>

            <Pressable
              onPress={() => setActiveModal('SETTINGS')}
              style={[styles.menuRow, { borderBottomWidth: 0 }]}
            >
              <View style={[styles.rowIcon, { backgroundColor: '#F4EFE4' }]}>
                <Ionicons name="settings-outline" size={18} color="#4F5B54" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t(locale, 'settingsTitle')}</Text>
                <Text style={styles.rowSub}>{t(locale, 'settingsSubtitle')}</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#6E7A72" />
            </Pressable>
          </View>

          {/* Sign Out */}
          <Pressable onPress={() => setConfirmSignOut(true)} style={styles.signOutCard}>
            <View style={[styles.rowIcon, { backgroundColor: '#FCEBE6' }]}>
              <Ionicons name="log-out-outline" size={18} color="#C85A32" />
            </View>
            <Text style={styles.signOutText}>{t(locale, 'signOut')}</Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Account screens */}
      <TaskScreen visible={activeModal === 'NAME_EMAIL'} onClose={() => setActiveModal(null)}>
        <Text style={styles.modalTitle}>{t(locale, 'nameAndEmailTitle')}</Text>
        <Text style={{ fontSize: 11, fontWeight: '700', color: '#4F5B54' }}>
          Full Name
        </Text>
        <TextInput
          placeholderTextColor="#52635C"
          value={editName}
          onChangeText={setEditName}
          placeholder="Full name"
          style={styles.input}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
          <Text style={{ fontSize: 11, fontWeight: '700', color: '#4F5B54' }}>
            Email Address
          </Text>
          {(() => {
            const sameEmail =
              editEmail.trim().toLowerCase() === user.email.toLowerCase();
            const verified = Boolean(user.emailVerified && sameEmail);
            return (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    backgroundColor: verified ? '#E3F2EA' : '#FEF3D6',
                    borderRadius: 999,
                    paddingHorizontal: 8,
                    paddingVertical: 2,
                  }}
                >
                  <Ionicons
                    name={verified ? 'checkmark-circle' : 'alert-circle'}
                    size={12}
                    color={verified ? '#0B5D3B' : '#8A5A00'}
                  />
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: '800',
                      color: verified ? '#0B5D3B' : '#8A5A00',
                    }}
                  >
                    {verified ? 'Verified' : 'Unverified'}
                  </Text>
                </View>
                {publicConfig?.emailOtpEnabled && sameEmail && !user.emailVerified ? (
                  <Pressable onPress={() => setActiveModal('EMAIL_VERIFY')}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#0B5D3B', textDecorationLine: 'underline' }}>
                      Verify now
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })()}
        </View>
        <View
          style={[
            styles.input,
            { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 0 },
          ]}
        >
          <Ionicons
            name={
              editEmail.trim().toLowerCase() === user.email.toLowerCase() &&
              user.emailVerified
                ? 'checkmark-circle'
                : 'alert-circle'
            }
            size={16}
            color={
              editEmail.trim().toLowerCase() === user.email.toLowerCase() &&
              user.emailVerified
                ? '#0B5D3B'
                : '#9A6300'
            }
          />
          <TextInput
            placeholderTextColor="#52635C"
            value={editEmail}
            onChangeText={setEditEmail}
            placeholder="Email"
            autoCapitalize="none"
            style={{ flex: 1, paddingVertical: 10, fontSize: 16, color: '#18221D' }}
          />
        </View>
        {editEmail.trim().toLowerCase() !== user.email.toLowerCase() ? (
          <Text style={{ fontSize: 11, color: '#8A5A00' }}>
            This changes your sign-in email and resets its verification status.
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable
            onPress={() => setActiveModal(null)}
            style={[styles.secBtn, { flex: 1 }]}
          >
            <Text style={styles.secBtnText}>{t(locale, 'cancel')}</Text>
          </Pressable>
          <Pressable
            onPress={() => void handleSaveNameEmail()}
            disabled={savingProfile}
            style={[styles.primaryBtn, { flex: 1 }]}
          >
            <Text style={styles.primaryBtnText}>
              {savingProfile ? 'Saving...' : 'Save'}
            </Text>
          </Pressable>
        </View>
      </TaskScreen>

      <MobilePasswordSecurityModal
        visible={activeModal === 'PASSWORD_SECURITY'}
        userEmail={user.email}
        smsOtpEnabled={publicConfig?.smsOtpEnabled}
        emailOtpEnabled={publicConfig?.emailOtpEnabled}
        emailVerified={Boolean(user.emailVerified)}
        phoneVerified={Boolean(user.phoneVerified)}
        userPhone={user.phone}
        hasPasswordSet={user.hasPasswordSet !== false}
        hasGoogleLinked={Boolean(user.hasGoogleLinked)}
        locale={locale}
        googleAuth={publicConfig?.googleAuth}
        onRequestVerifyEmail={() => setActiveModal('EMAIL_VERIFY')}
        onRequestVerifyPhone={() => setActiveModal('PHONE')}
        onClose={() => setActiveModal(null)}
        onChanged={async (nextSession) => {
          await setSession(nextSession);
          Alert.alert('Saved', 'Password updated and other sessions signed out.');
        }}
      />

      <TaskScreen visible={activeModal === 'EMAIL_VERIFY'} onClose={() => setActiveModal(null)}>
        <EmailVerificationGate
          initialEmail={user.email}
          locale={locale}
          cancelLabel={t(locale, 'verifyLater')}
          onCancel={() => setActiveModal(null)}
          onVerified={async () => {
            await refreshProfile();
            setActiveModal(null);
            Alert.alert('Verified', 'Your email address is now verified.');
          }}
        />
      </TaskScreen>

      <TaskScreen visible={activeModal === 'PHONE'} onClose={() => setActiveModal(null)}>
        <PhoneVerificationGate
          smsOtpEnabled={publicConfig?.smsOtpEnabled}
          initialPhone={user.phone}
          locale={locale}
          onCancel={() => setActiveModal(null)}
          onVerified={async () => {
            await refreshProfile();
            setActiveModal(null);
          }}
        />
      </TaskScreen>

      <TaskScreen visible={activeModal === 'CITY_AREA'} onClose={() => setActiveModal(null)}>
        <Text style={styles.modalTitle}>{t(locale, 'cityAndAreaTitle')}</Text>
        {LAKHIMPUR_LOCALITIES.map((loc) => (
          <Pressable
            key={loc.id}
            onPress={() => void handleSelectLocality(loc.id)}
            style={[
              styles.optRow,
              locality.labelEn === loc.labelEn && styles.optRowActive,
            ]}
          >
            <Text style={styles.optText}>
              {locale === 'hi' ? loc.labelHi : loc.labelEn} · {loc.city}
            </Text>
          </Pressable>
        ))}
        <Pressable
          onPress={() => setActiveModal(null)}
          style={styles.secBtn}
        >
          <Text style={styles.secBtnText}>{t(locale, 'close')}</Text>
        </Pressable>
      </TaskScreen>

      <TaskScreen visible={activeModal === 'USUALS'} onClose={() => setActiveModal(null)}>
        <Text style={styles.modalTitle}>{t(locale, 'yourUsualsTitle')}</Text>
        {favorites.length === 0 ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.rowSub}>
              Tap the bell on any bakery or kitchen in Tonight to hear when they list.
            </Text>
            <Pressable
              onPress={() => {
                setActiveModal(null);
                router.push('/(tabs)');
              }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Browse Tonight</Text>
            </Pressable>
          </View>
        ) : (
          favorites.map((fav) => (
            <View key={fav.locationId} style={styles.usualRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{fav.businessName}</Text>
                <Text style={styles.rowSub}>
                  {fav.neighborhood} · {fav.activeListingCount} active tonight
                </Text>
              </View>
              <Pressable onPress={() => void toggleFavorite(fav.locationId)}>
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#C85A32' }}>
                  Unfollow
                </Text>
              </Pressable>
            </View>
          ))
        )}
        <Pressable onPress={() => setActiveModal(null)} style={styles.secBtn}>
          <Text style={styles.secBtnText}>{t(locale, 'close')}</Text>
        </Pressable>
      </TaskScreen>

      <TaskScreen visible={activeModal === 'DIET'} onClose={() => setActiveModal(null)}>
        <Text style={styles.modalTitle}>{t(locale, 'dietPrefLabel')}</Text>
        <Text style={styles.rowSub}>{t(locale, 'dietPrefHelper')}</Text>
        {USER_DIET_PREFERENCES.map((opt) => (
          <Pressable
            key={opt}
            onPress={() => void handleSelectDiet(opt)}
            style={[styles.optRow, currentDiet === opt && styles.optRowActive]}
          >
            <Text style={styles.optText}>{t(locale, `dietPref_${opt}`)}</Text>
            <Text style={styles.rowSub}>
              {opt === 'VEG' && 'Eggless vegetarian items only'}
              {opt === 'EGG' && 'Eggless veg + contains egg bakery items'}
              {opt === 'NON_VEG' && 'Non-veg, egg & vegetarian items'}
              {opt === 'ALL' && 'All verified kitchens & bakeries'}
            </Text>
          </Pressable>
        ))}
        <Pressable onPress={() => setActiveModal(null)} style={styles.secBtn}>
          <Text style={styles.secBtnText}>{t(locale, 'close')}</Text>
        </Pressable>
      </TaskScreen>

      <TaskScreen visible={activeModal === 'TERMS'} onClose={() => setActiveModal(null)}>
        <Text style={styles.modalTitle}>{t(locale, 'termsPrivacyRefunds')}</Text>
        {['privacy','terms','refunds'].map(page=><Text key={page} accessibilityRole="link" onPress={()=>policies(page)}
          style={styles.rowTitle}>Read {page}</Text>)}
        <Pressable onPress={()=>void updateProfile({noticeVersion:PRIVACY_NOTICE_VERSION})
          .then(()=>Alert.alert('Notice acknowledged.')).catch(()=>Alert.alert('Unable to save acknowledgement.'))}>
          <Text style={styles.rowTitle}>Acknowledge privacy notice for ordering</Text>
        </Pressable>
        <Text style={styles.rowTitle}>Cancellation Policy</Text>
        <Text style={styles.rowSub}>
          {CANCELLATION_POLICY}
        </Text>
        <Text style={styles.rowTitle}>Missed Pickup (No-Show)</Text>
        <Text style={styles.rowSub}>
          {MISSED_PICKUP_POLICY}
        </Text>
        <Text style={styles.rowSub}>
          {PAYMENT_EXCEPTIONS}
        </Text>
        <Pressable onPress={() => setActiveModal(null)} style={styles.primaryBtn}>
          <Text style={styles.primaryBtnText}>{t(locale, 'close')}</Text>
        </Pressable>
      </TaskScreen>

      <TaskScreen visible={activeModal === 'SETTINGS'} onClose={() => setActiveModal(null)}>
        <Text style={styles.modalTitle}>{t(locale, 'settingsTitle')}</Text>
        <Text style={styles.rowTitle}>{t(locale, 'language')}</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(['en', 'hi'] as const).map((lang) => (
            <Pressable
              key={lang}
              onPress={() => void setLocale(lang)}
              style={[
                styles.optRow,
                { flex: 1, alignItems: 'center' },
                locale === lang && styles.optRowActive,
              ]}
            >
              <Text style={styles.optText}>
                {lang === 'en' ? 'English' : 'हिन्दी'}
              </Text>
            </Pressable>
          ))}
        </View>

        <DeleteAccountReview locale={locale} deleting={deleting} onConfirm={confirmDelete} />

        <Pressable onPress={() => setActiveModal(null)} style={styles.secBtn}>
          <Text style={styles.secBtnText}>{t(locale, 'close')}</Text>
        </Pressable>
      </TaskScreen>

      <ConfirmDialog
        visible={confirmSignOut}
        title={t(locale, 'signOutTitle')}
        message={t(locale, 'signOutMessage')}
        confirmLabel={t(locale, 'signOut')}
        cancelLabel={t(locale, 'staySignedIn')}
        tone="danger"
        busy={signingOut}
        onConfirm={() => void handleConfirmSignOut()}
        onCancel={() => setConfirmSignOut(false)}
      />
    </SafeAreaView>
  );
}

// TaskScreen unmounts this form when Settings closes, clearing both confirmations.
export function DeleteAccountReview({ locale, deleting, onConfirm }: {
  locale: SupportedLocale;
  deleting: boolean;
  onConfirm: () => void;
}) {
  const hi = locale === 'hi';
  const [review, setReview] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [word, setWord] = useState('');
  const ready = accepted && word.trim().toUpperCase() === 'DELETE' && !deleting;
  const label = hi ? 'खाता हटाने के लिए DELETE लिखें' : 'Type DELETE to enable account removal';
  const acknowledgment = hi
    ? 'मैं समझता हूँ कि खाते का ऐक्सेस खत्म हो जाएगा और संपर्क विवरण हट जाएंगे।'
    : 'I understand I will lose account access and my contact details will be removed.';

  if (!review) return (
    <Pressable disabled={deleting} onPress={() => setReview(true)} style={styles.deleteBtn}>
      <Text style={styles.deleteBtnText}>{t(locale, 'deleteMyAccount')}</Text>
    </Pressable>
  );
  return (
    <>
      <Text style={styles.rowTitle}>{t(locale, 'deleteAccountConfirmTitle')}</Text>
      <Text style={styles.rowSub}>{hi
        ? 'पहले सभी पिकअप और विवाद पूरे करें। पता, फ़ोन, ईमेल, सूचना टोकन और पसंदीदा दुकानें हट जाएँगी। हिसाब के लिए बिल, भुगतान, रिफंड और विवादों के रिकॉर्ड रहेंगे।'
        : 'Finish active reservations and pickups and resolve open disputes first. Your saved address, phone, email, notification tokens and shop preferences will be removed. Invoices, payment references, refunds and dispute records remain for accounting.'}</Text>
      <View style={styles.noticeRow}>
        <Switch accessibilityLabel={acknowledgment} value={accepted} onValueChange={setAccepted} disabled={deleting} />
        <Text style={[styles.rowSub, { flex: 1 }]}>{acknowledgment}</Text>
      </View>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput accessibilityLabel={label} value={word} onChangeText={setWord} editable={!deleting}
        placeholder="DELETE" placeholderTextColor="#52635C" autoCapitalize="characters" autoCorrect={false} style={styles.input} />
      <Pressable disabled={!ready} onPress={() => { if (ready) onConfirm(); }}
        style={[styles.deleteBtn, !ready && { opacity: 0.55 }]}>
        <Text style={styles.deleteBtnText}>{t(locale, deleting ? 'deletingAccount' : 'deleteMyAccount')}</Text>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F6F1E7' },
  headerBanner: {
    backgroundColor: '#0B5D3B',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 20,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerTitle: { color: '#FFFFFF', fontSize: 24, fontWeight: '900' },
  langPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  langPillText: { color: '#F3C64F', fontSize: 12, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heroProfileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#0F2F20',
    borderRadius: 22,
    padding: 16,
  },
  heroAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#A8D5BA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAvatarText: { color: '#0F2F20', fontSize: 20, fontWeight: '900' },
  heroName: { color: '#FFFFFF', fontSize: 17, fontWeight: '900', flex: 1 },
  heroMeta: { color: '#D1FAE5', fontSize: 12, marginTop: 2 },
  heroStats: { color: '#A8D5BA', fontSize: 12, fontWeight: '800', marginTop: 6 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 16,
    gap: 10,
  },
  menuGroup: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    overflow: 'hidden',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE8DA',
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: { fontSize: 14, fontWeight: '800', color: '#18221D' },
  rowSub: { fontSize: 11, color: '#5E6B63', marginTop: 1 },
  rowValue: { fontSize: 12, fontWeight: '800', color: '#3D4B43' },
  statusBadge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  countPill: { borderRadius: 999, backgroundColor: '#E3F2EA', paddingHorizontal: 8, paddingVertical: 2 },
  countPillText: { fontSize: 11, fontWeight: '900', color: '#0B5D3B' },
  signOutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    padding: 14,
  },
  signOutText: { fontSize: 14, fontWeight: '900', color: '#C85A32' },
  signedOutBanner: { backgroundColor: '#0B5D3B', borderRadius: 22, padding: 20, gap: 6 },
  bannerKicker: { color: '#F3C64F', fontSize: 11, fontWeight: '900', letterSpacing: 0.7 },
  bannerTitle: { color: '#FFFFFF', fontSize: 20, fontWeight: '900' },
  bannerSub: { color: '#D1FAE5', fontSize: 12, lineHeight: 17 },
  segRow: { flexDirection: 'row', backgroundColor: '#F6F1E7', borderRadius: 14, padding: 4, gap: 4 },
  segBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: 'center' },
  segBtnActive: { backgroundColor: '#0B5D3B' },
  segText: { fontSize: 12, fontWeight: '800', color: '#5E6B63' },
  segTextActive: { color: '#FFFFFF' },
  noticeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  fieldLabel: { color: '#40534A', fontSize: 13, fontWeight: '800', letterSpacing: 0.3 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#DDD4C4',
    backgroundColor: '#FBF9F4',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: '#18221D',
  },
  primaryBtn: {
    backgroundColor: '#0B5D3B',
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  secBtn: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DDD4C4',
    paddingVertical: 11,
    alignItems: 'center',
  },
  secBtnText: { fontSize: 13, fontWeight: '800', color: '#4F5B54' },
  devFillWrap: { borderRadius: 14, backgroundColor: '#FBF9F4', padding: 12, gap: 8 },
  devFillLabel: { fontSize: 10, fontWeight: '900', color: '#0B5D3B' },
  devBtn: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBE2D2',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  devBtnText: { fontSize: 12, fontWeight: '800', color: '#0B5D3B' },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 4 },
  orLine: { flex: 1, height: 1, backgroundColor: '#EFE8DA' },
  orText: { fontSize: 11, fontWeight: '800', color: '#6E7A72' },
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
  modalTitle: { fontSize: 17, fontWeight: '900', color: '#18221D' },
  optRow: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E6DFD1',
    backgroundColor: '#FBF9F4',
    padding: 12,
  },
  optRowActive: { borderColor: '#0B5D3B', backgroundColor: '#EFF7F1' },
  optText: { fontSize: 13, fontWeight: '800', color: '#18221D' },
  usualRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EFE8DA',
    backgroundColor: '#FBF9F4',
    padding: 12,
  },
  deleteBtn: {
    borderRadius: 14,
    backgroundColor: '#FEE2E2',
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 6,
  },
  deleteBtnText: { color: '#991B1B', fontSize: 13, fontWeight: '900' },
});
