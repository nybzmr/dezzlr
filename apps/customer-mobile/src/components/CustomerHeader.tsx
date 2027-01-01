import { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  TextInput,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import * as Location from 'expo-location';
import { LAKHIMPUR_LOCALITIES } from '@dezzlr/shared';
import { useMobile } from '../context/MobileContext';
import { BasketBar } from '../context/Basket';
import { TaskScreen } from './TaskScreen';
import { t } from '../i18n/translations';

export function CustomerHeader() {
  const { locale, setLocale, locality, setLocality, updateProfile, session } = useMobile();
  const [visible, setVisible] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const [address, setAddress] = useState('');
  const [saving, setSaving] = useState(false);
  const hi = locale === 'hi';
  const path = usePathname();
  async function saveLocation() {
    const label = address.trim();
    if (label.length < 3 || saving) return;
    setSaving(true);
    try {
      await updateProfile({
        preferredAddress: label,
        preferredCity: locality.city,
        preferredLocalityId: null,
        preferredLat: locality.lat,
        preferredLng: locality.lng,
      });
      setAddress('');
      setVisible(false);
    } catch {
      setError(hi ? 'पता सहेजा नहीं गया' : 'Could not save this address. Try again.');
    } finally {
      setSaving(false);
    }
  }
  async function locate() {
    setLocating(true);
    setError('');
    try {
      if ((await Location.requestForegroundPermissionsAsync()).status !== 'granted') {
        setError(t(locale, 'locationDeniedFallback'));
        return;
      }
      const { coords } = await Location.getCurrentPositionAsync({});
      setLocality({
        labelEn: 'Current GPS',
        labelHi: 'वर्तमान जीपीएस',
        city: 'Lakhimpur',
        lat: coords.latitude,
        lng: coords.longitude,
        isGps: true,
      });
      setVisible(false);
    } catch {
      setError(t(locale, 'locationReadFallback'));
    } finally {
      setLocating(false);
    }
  }
  return (
    <>
      <SafeAreaView edges={['top']} style={{ backgroundColor: '#0B5D3B' }}>
        <View style={s.row}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.navigate('/(tabs)')}
            style={s.brand}
          >
            <Image source={require('../../assets/icon.png')} style={s.logo} />
            <Text style={s.name}>Dezzlr</Text>
          </Pressable>
          <Pressable
            style={s.location}
            onPress={() => {
              setError('');
              setAddress('');
              setVisible(true);
            }}
          >
            <Ionicons name="location-outline" size={15} color="#F3C64F" />
            <Text style={s.area}>
              {hi ? locality.labelHi : locality.labelEn}
            </Text>
          </Pressable>
          <Pressable style={s.lang} onPress={() => void setLocale(hi ? 'en' : 'hi')}>
            <Text style={s.gold}>{hi ? 'English' : 'हिन्दी'}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
      {path !== '/orders' && <BasketBar />}
      <TaskScreen visible={visible} onClose={() => setVisible(false)}>
        <View style={s.titleRow}>
          <Text style={s.title}>{t(locale, 'pickupNear')}</Text>
          <Pressable onPress={() => setVisible(false)}>
            <Text style={s.link}>{t(locale, 'close')}</Text>
          </Pressable>
        </View>
        <Pressable style={s.option} onPress={() => void locate()} disabled={locating}>
          {locating ? <ActivityIndicator /> : <Text style={s.link}>{t(locale, 'useGps')}</Text>}
        </Pressable>
        {!!error && <Text>{error}</Text>}
        {session && (
          <View style={{ gap: 8 }}>
            <Text>
              {hi ? 'चुनी हुई जगह का पता सहेजें' : 'Save a landmark at the selected coordinates'} ·{' '}
              {hi ? locality.labelHi : locality.labelEn}
            </Text>
            <TextInput
              placeholderTextColor="#52635c"
              placeholder={hi ? 'पता या जगह' : 'Address or landmark'}
              accessibilityLabel={hi ? 'पता या जगह' : 'Address or landmark'}
              style={[s.option, { color: '#18221D' }]}
              value={address}
              maxLength={140}
              onChangeText={setAddress}
            />
            <Pressable
              disabled={saving || address.trim().length < 3}
              style={{ opacity: address.trim().length < 3 ? 0.5 : 1 }}
              onPress={() => void saveLocation()}
            >
              <Text style={s.link}>{hi ? 'पता सहेजें' : 'Save to my account'}</Text>
            </Pressable>
          </View>
        )}
        {LAKHIMPUR_LOCALITIES.map((loc) => (
          <Pressable
            disabled={locating || saving}
            key={loc.id}
            style={[s.option, loc.labelEn === locality.labelEn && { backgroundColor: '#dcfce7' }]}
            onPress={() => {
              setLocality(loc);
              setVisible(false);
            }}
          >
            <Text style={s.link}>
              {hi ? loc.labelHi : loc.labelEn} · {loc.city}
            </Text>
          </Pressable>
        ))}
      </TaskScreen>
    </>
  );
}
const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '900', color: '#18221D' },
  brand: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  logo: {
    height: 32,
    width: 32,
    borderRadius: 12,
    backgroundColor: '#F3C64F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontWeight: '900', fontSize: 15, color: 'white' },
  location: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 25,
    backgroundColor: '#094C30',
    flex: 1,
  },
  area: { fontSize: 12, color: '#d1fae5', fontWeight: '700', flexShrink: 1 },
  lang: {
    marginLeft: 'auto',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#ffffff44',
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: '#ffffff18',
  },
  gold: { color: '#F3C64F', fontWeight: '800', fontSize: 13 },
  option: { backgroundColor: '#f6f1e7', padding: 14, borderRadius: 16 },
  link: { color: '#0B5D3B', fontWeight: '800', paddingVertical: 5 },
});
