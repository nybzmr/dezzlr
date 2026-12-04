import { useEffect } from 'react';
import { Stack, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { MobileProvider } from '../src/context/MobileContext';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
    },
  },
});

function RootNavigator() {
  const router = useRouter();

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((resp) => {
      const orderId = resp.notification.request.content.data?.orderId;
      if (typeof orderId === 'string' && orderId.length > 0) {
        router.push(`/orders/${orderId}`);
      }
    });
    return () => sub.remove();
  }, [router]);

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: '#064e3b' },
        headerTintColor: '#ffffff',
        headerTitleStyle: { fontWeight: '700' },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen
        name="listing/[id]"
        options={{ title: 'Surplus Food Offer' }}
      />
      <Stack.Screen
        name="orders/[id]"
        options={{ title: 'Reservation & Pickup Ticket' }}
      />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <MobileProvider>
        <StatusBar style="light" />
        <RootNavigator />
      </MobileProvider>
    </QueryClientProvider>
  );
}
