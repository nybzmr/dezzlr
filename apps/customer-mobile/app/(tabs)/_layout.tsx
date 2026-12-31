import { CustomerHeader } from '../../src/components/CustomerHeader';
import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMobile } from '../../src/context/MobileContext';
import { t } from '../../src/i18n/translations';

export default function TabsLayout() {
  const { locale, unreadNotificationsCount } = useMobile();
  const { bottom } = useSafeAreaInsets();

  return (
    <Tabs
      screenOptions={{
        headerShown: true,
        header: () => <CustomerHeader />,
        tabBarActiveTintColor: '#0B5D3B',
        tabBarInactiveTintColor: '#647069',
        tabBarStyle: {
          backgroundColor: '#FFFFFF',
          borderTopColor: '#E6DFD1',
          borderTopWidth: 1,
          height: 62 + bottom,
          paddingBottom: 6 + bottom,
          paddingTop: 4,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t(locale, 'navTonight'),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons
              name={focused ? 'time' : 'time-outline'}
              size={size}
              color={typeof color === 'string' ? color : '#0B5D3B'}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: t(locale, 'navOrders'),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons
              name={focused ? 'bag' : 'bag-outline'}
              size={size}
              color={typeof color === 'string' ? color : '#0B5D3B'}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="impact"
        options={{
          title: t(locale, 'navImpact'),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons
              name={focused ? 'leaf' : 'leaf-outline'}
              size={size}
              color={typeof color === 'string' ? color : '#0B5D3B'}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="help"
        options={{
          title: t(locale, 'navHelp'),
          tabBarBadge: unreadNotificationsCount > 0 ? unreadNotificationsCount : undefined,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons
              name={focused ? 'help-circle' : 'help-circle-outline'}
              size={size}
              color={typeof color === 'string' ? color : '#0B5D3B'}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: t(locale, 'navYou'),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons
              name={focused ? 'person' : 'person-outline'}
              size={size}
              color={typeof color === 'string' ? color : '#0B5D3B'}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="inbox"
        options={{
          href: null,
        }}
      />
    </Tabs>
  );
}
