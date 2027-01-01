import { Redirect, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator } from 'react-native';
import { useMobile } from '../src/context/MobileContext';

// Both legacy links (including status=failed) and new links are navigation only.
export default function PaymentResult() {
  const { orderId } = useLocalSearchParams();
  const { ready, session } = useMobile();
  if (!ready) return <ActivityIndicator />;
  if (!session || typeof orderId !== 'string' ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(orderId)) {
    return <Redirect href="/(tabs)/orders" />;
  }
  return <Redirect href={{ pathname: '/orders/[id]', params: { id: orderId, checkoutReturn: '1' } }} />;
}
