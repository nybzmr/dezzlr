import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
  formatInr,
  formatIstDate,
  LAKHIMPUR_LOCALITIES,
  USER_DIET_PREFERENCES,
  UserDietPreference,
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
import { MobileApiError, mobileFetch } from '../../src/lib/api';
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
    setLocality,
    favorites,
    toggleFavorite,
    publicConfig,
  } = useMobile();
  const { width } = useWindowDimensions();
  const maxWidth = Math.min(width, 900);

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

  const [inviteCode, setInviteCode] = useState('');
  const [redeemingInvite, setRedeemingInvite] = useState(false);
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
        body: JSON.stringify({ idToken }),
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
        const res = await mobileFetch<MobileAuthSession>('/auth/register/customer', {
          method: 'POST',
          auth: false,
          headers: { 'X-Client-Platform': 'mobile' },
          body: JSON.stringify({
            email: email.trim(),
            password,
            fullName: fullName.trim(),
            ...(phone.trim() ? { phone: phone.trim() } : {}),
          }),
        });
        setPassword('');
        await setSession(res);
        setActiveModal('EMAIL_VERIFY');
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
    setLocality(chosen);
    setSavingProfile(true);
    try {
      await updateProfile({
        preferredCity: chosen.city,
        preferredLocalityId: chosen.id,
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

  const handleRedeemInvite = async () => {
    if (inviteCode.trim().length < 4) return;
    setRedeemingInvite(true);
    try {
      const res = await mobileFetch<{
        redeemed: boolean;
        code: string;
        referrerFirstName?: string;
      }>('/auth/referral/redeem', {
        method: 'POST',
        body: JSON.stringify({ code: inviteCode.trim().toUpperCase() }),
      });
      setInviteCode('');
      await refreshProfile();
      Alert.alert(
        'Invite Linked',
        `Linked invite code ${res.code}${
          res.referrerFirstName ? ` from ${res.referrerFirstName}` : ''
        }.`,
      );
    } catch (err) {
      Alert.alert(
        'Invite Code Issue',
        err instanceof MobileApiError ? err.message : 'Could not apply invite code.',
      );
    } finally {
      setRedeemingInvite(false);
    }
  };

  const handleShareInvite = async () => {
    if (!session?.user.referralCode) return;
    try {
      await Share.share({
        message: `Save up to 60% on fresh bakery & food batches near you with Dezzlr! Use my invite code ${session.user.referralCode} before your first order.`,
      });
    } catch {
      // Cancelled share sheet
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
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          contentContainerStyle={{
            padding: 18,
            maxWidth: Math.min(maxWidth, 560),
            width: '100%',
            alignSelf: 'center',
            gap: 16,
          }}
        >
          <View style={styles.signedOutBanner}>
            <Text style={styles.bannerKicker}>DEZZLR ACCOUNT</Text>
            <Text style={styles.bannerTitle}>Fresh surplus food, transparently tagged</Text>
            <Text style={styles.bannerSub}>
              Exact Veg (Eggless), Contains Egg & Non-Veg badges. No surprise bags.
            </Text>
          </View>

          <View style={styles.card}>
            <View style={styles.segRow}>
              <Pressable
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

            {mode === 'register' ? (
              <>
                <TextInput
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="Full name"
                  style={styles.input}
                />
                <TextInput
                  value={phone}
                  onChangeText={setPhone}
                  placeholder="Mobile number (+91...)"
                  keyboardType="phone-pad"
                  style={styles.input}
                />
              </>
            ) : null}

            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="Email"
              autoCapitalize="none"
              keyboardType="email-address"
              style={styles.input}
            />
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="Password (min 8 chars)"
              secureTextEntry
              style={styles.input}
            />
            {mode === 'login' ? (
              <Pressable
                onPress={() => setForgotModalOpen(true)}
                style={{ alignSelf: 'flex-end', paddingVertical: 2 }}
              >
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#0B5D3B' }}>
                  {t(locale, 'forgotPasswordLink')}
                </Text>
              </Pressable>
            ) : null}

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
        </ScrollView>

        <MobilePasswordRecoveryModal
          visible={forgotModalOpen}
          initialEmail={email}
          locale={locale}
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
  const notificationsOn = user.notificationsEnabled ?? true;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        {/* Header */}
        <View style={styles.headerBanner}>
          <View style={[styles.rowBetween, { maxWidth, width: '100%', alignSelf: 'center' }]}>
            <Text style={styles.headerTitle}>{t(locale, 'navYou')}</Text>
            <Pressable
              onPress={() => void setLocale(locale === 'en' ? 'hi' : 'en')}
              style={styles.langPill}
            >
              <Text style={styles.langPillText}>
                {locale === 'en' ? 'हिन्दी' : 'English'}
              </Text>
            </Pressable>
          </View>
        </View>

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
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2, flexWrap: 'wrap' }}>
                {user.phone ? (
                  <Text style={styles.heroMeta}>{user.phone} ·</Text>
                ) : null}
                <Ionicons
                  name={user.emailVerified ? 'checkmark-circle' : 'alert-circle'}
                  size={13}
                  color={user.emailVerified ? '#A8D5BA' : '#F3C64F'}
                />
                <Text style={styles.heroMeta} numberOfLines={1}>
                  {user.email}
                </Text>
              </View>
              <Text style={styles.heroStats}>
                {user.stats?.collectedOrders ?? 0} orders · since {memberSince}
                {(user.stats?.moneySavedPaise ?? 0) > 0
                  ? ` · Saved ${formatInr(user.stats?.moneySavedPaise ?? 0)}`
                  : ''}
              </Text>
            </View>
          </Pressable>

          {/* Unverified Email Security Prompt */}
          {!user.emailVerified ? (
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

          {/* INVITE / BRING CARD — INSIDE PROFILE ONLY */}
          <View style={styles.card}>
            <View style={styles.rowGap}>
              <View style={[styles.rowIcon, { backgroundColor: '#FEF3D6' }]}>
                <Ionicons name="gift-outline" size={20} color="#9A6300" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{t(locale, 'inviteCardTitle')}</Text>
                <Text style={styles.rowSub}>{t(locale, 'inviteCardSubtitle')}</Text>
              </View>
            </View>

            {user.referralCode ? (
              <View style={styles.referralCodeBox}>
                <View>
                  <Text style={styles.refTiny}>
                    YOUR CODE ({user.referralCount ?? 0} JOINED)
                  </Text>
                  <Text style={styles.refCode}>{user.referralCode}</Text>
                </View>
                <Pressable onPress={() => void handleShareInvite()} style={styles.shareBtn}>
                  <Ionicons name="share-outline" size={14} color="#FFFFFF" />
                  <Text style={styles.shareBtnText}>Share</Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.divider} />

            {user.hasRedeemedReferral ? (
              <View style={styles.redeemedBanner}>
                <Ionicons name="checkmark-circle" size={16} color="#0B5D3B" />
                <Text style={styles.redeemedText}>
                  Invited by {user.referredByFirstName ?? 'a friend'}
                </Text>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                <Text style={styles.rowTitle}>{t(locale, 'redeemInviteTitle')}</Text>
                <Text style={styles.rowSub}>{t(locale, 'redeemInviteSubtitle')}</Text>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    value={inviteCode}
                    onChangeText={(val) => setInviteCode(val.toUpperCase())}
                    placeholder="e.g. DZ000003"
                    autoCapitalize="characters"
                    style={[styles.input, { flex: 1 }]}
                  />
                  <Pressable
                    onPress={() => void handleRedeemInvite()}
                    disabled={redeemingInvite || inviteCode.trim().length < 4}
                    style={styles.applyBtn}
                  >
                    <Text style={styles.applyBtnText}>
                      {t(locale, 'applyInviteCode')}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>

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

            <Pressable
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
              {!user.emailVerified ? (
                <Ionicons name="chevron-forward" size={16} color="#6E7A72" />
              ) : null}
            </Pressable>

            <Pressable onPress={() => setActiveModal('PHONE')} style={styles.menuRow}>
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
                  {user.phoneVerified ? 'Verified' : 'Verify'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#6E7A72" />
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

      {/* Modals */}
      <Modal
        visible={activeModal === 'NAME_EMAIL'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t(locale, 'nameAndEmailTitle')}</Text>
            <Text style={{ fontSize: 11, fontWeight: '700', color: '#4F5B54' }}>
              Full Name
            </Text>
            <TextInput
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
                    {sameEmail && !user.emailVerified ? (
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
                value={editEmail}
                onChangeText={setEditEmail}
                placeholder="Email"
                autoCapitalize="none"
                style={{ flex: 1, paddingVertical: 10, fontSize: 14 }}
              />
            </View>
            {editEmail.trim().toLowerCase() !== user.email.toLowerCase() ? (
              <Text style={{ fontSize: 11, color: '#8A5A00' }}>
                Changing email resets verification until confirmed via OTP.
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
          </View>
        </View>
      </Modal>

      <MobilePasswordSecurityModal
        visible={activeModal === 'PASSWORD_SECURITY'}
        userEmail={user.email}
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

      <Modal
        visible={activeModal === 'EMAIL_VERIFY'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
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
          </View>
        </View>
      </Modal>

      <Modal
        visible={activeModal === 'PHONE'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <PhoneVerificationGate
              initialPhone={user.phone}
              locale={locale}
              onCancel={() => setActiveModal(null)}
              onVerified={async () => {
                await refreshProfile();
                setActiveModal(null);
              }}
            />
          </View>
        </View>
      </Modal>

      <Modal
        visible={activeModal === 'CITY_AREA'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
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
          </View>
        </View>
      </Modal>

      <Modal
        visible={activeModal === 'USUALS'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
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
          </View>
        </View>
      </Modal>

      <Modal
        visible={activeModal === 'DIET'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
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
          </View>
        </View>
      </Modal>

      <Modal
        visible={activeModal === 'TERMS'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{t(locale, 'termsPrivacyRefunds')}</Text>
            <Text style={styles.rowTitle}>Cancellation Policy</Text>
            <Text style={styles.rowSub}>
              {publicConfig?.policies?.cancellationPolicyText ??
                'Cancel before cutoff for an automated refund.'}
            </Text>
            <Text style={styles.rowTitle}>Missed Pickup (No-Show)</Text>
            <Text style={styles.rowSub}>
              {publicConfig?.policies?.noShowPolicyText ??
                'Stores decide whether to refund food price on missed pickups; platform fee is retained.'}
            </Text>
            <Pressable onPress={() => setActiveModal(null)} style={styles.primaryBtn}>
              <Text style={styles.primaryBtnText}>{t(locale, 'close')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={activeModal === 'SETTINGS'}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveModal(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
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

            <Pressable
              onPress={confirmDelete}
              disabled={deleting}
              style={styles.deleteBtn}
            >
              <Text style={styles.deleteBtnText}>
                {deleting ? t(locale, 'deletingAccount') : t(locale, 'deleteMyAccount')}
              </Text>
            </Pressable>

            <Pressable onPress={() => setActiveModal(null)} style={styles.secBtn}>
              <Text style={styles.secBtnText}>{t(locale, 'close')}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <ConfirmDialog
        visible={confirmSignOut}
        title="Sign out of Dezzlr?"
        message="You will need to sign back in to view your orders or reserve food."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        tone="danger"
        busy={signingOut}
        onConfirm={() => void handleConfirmSignOut()}
        onCancel={() => setConfirmSignOut(false)}
      />
    </SafeAreaView>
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
  referralCodeBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#EFE8DA',
    backgroundColor: '#FBF9F4',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  refTiny: { fontSize: 10, fontWeight: '800', color: '#5E6B63' },
  refCode: { fontSize: 17, fontWeight: '900', color: '#0B5D3B', letterSpacing: 2 },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#0B5D3B',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  shareBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  divider: { height: 1, backgroundColor: '#EFE8DA' },
  redeemedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 12,
    backgroundColor: '#EFF7F1',
    padding: 10,
  },
  redeemedText: { fontSize: 12, fontWeight: '800', color: '#0B5D3B' },
  applyBtn: {
    backgroundColor: '#0B5D3B',
    borderRadius: 12,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  applyBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 10,
  },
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
