import { BasketProvider } from '../src/context/Basket';
import { useEffect } from 'react';
import * as Linking from 'expo-linking';
import { Stack, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MobileProvider } from '../src/context/MobileContext';
import { StagingAccess } from '../src/components/StagingAccess';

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

  useEffect(() => {
    const handleUrl = (url: string | null) => {
      if (!url || !url.startsWith('dezzlr://payment-result')) return;
      const parsed = Linking.parse(url);
      const orderId = parsed.queryParams?.orderId;
      if (typeof orderId === 'string' && orderId.length > 0) {
        void queryClient.invalidateQueries({ queryKey: ['order-detail', orderId] });
        void queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      }
    };

    void Linking.getInitialURL().then(handleUrl);
    const sub = Linking.addEventListener('url', (event) => handleUrl(event.url));
    return () => sub.remove();
  }, []);

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: '#0B5D3B' },
        headerTintColor: '#ffffff',
        headerTitleStyle: { fontWeight: '700' },
      }}
    >
      <Stack.Screen name="checkout" options={{ title: 'Checkout' }} />
      <Stack.Screen name="stores/[id]" options={{ title: 'Shop' }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="listing/[id]" options={{ title: 'Surplus Food Offer' }} />
      <Stack.Screen name="orders/[id]" options={{ title: 'Reservation & Pickup Ticket' }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StagingAccess>
          <MobileProvider>
            <StatusBar style="light" />
            <BasketProvider>
              <RootNavigator />
            </BasketProvider>
          </MobileProvider>
        </StagingAccess>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
