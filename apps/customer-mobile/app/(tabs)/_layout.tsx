import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';

export default function TabsLayout() {
  const { locale } = useMobile();
  const insets = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: '#064e3b',
        tabBarInactiveTintColor: '#78716c',
        tabBarStyle: {
          paddingBottom: Math.max(6, insets.bottom),
          height: 54 + insets.bottom,
        },
        headerStyle: { backgroundColor: '#064e3b' },
        headerTintColor: '#ffffff',
        headerTitleStyle: { fontWeight: '800' },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t(locale, 'discover'),
          headerTitle: 'Dezzlr · Lakhimpur',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="compass-outline"
              size={size}
              color={typeof color === 'string' ? color : '#064e3b'}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: t(locale, 'reservations'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="qr-code-outline"
              size={size}
              color={typeof color === 'string' ? color : '#064e3b'}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="inbox"
        options={{
          title: t(locale, 'inbox'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="notifications-outline"
              size={size}
              color={typeof color === 'string' ? color : '#064e3b'}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: t(locale, 'account'),
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="person-outline"
              size={size}
              color={typeof color === 'string' ? color : '#064e3b'}
            />
          ),
        }}
      />
    </Tabs>
  );
}
