import { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { formatIstDate, ProductDetailPayload } from '@dezzlr/shared';
import { useMobile } from '../context/MobileContext';

export function Reviews({ items }: { items: ProductDetailPayload['reviews'] }) {
  const [expanded, setExpanded] = useState(false);
  const hi = useMobile().locale === 'hi';
  if (!items.length) return null;
  return (
    <View style={{ padding: 16, gap: 14, backgroundColor: 'white', borderRadius: 20 }}>
      <Text style={{ fontWeight: '800', fontSize: 17, color: '#18221D' }}>
        {hi ? 'ग्राहकों की राय' : 'Customer reviews'}
      </Text>
      {items.slice(0, expanded ? undefined : 3).map((r) => (
        <View key={r.id} style={{ gap: 4 }}>
          <Text style={{ fontWeight: '700', color: '#0B5D3B' }}>
            ★ {r.rating} · {r.customerName} · {formatIstDate(new Date(r.createdAt))}
          </Text>
          {!!r.comment && <Text>{r.comment}</Text>}
        </View>
      ))}
      {items.length > 3 && (
        <Pressable onPress={() => setExpanded(!expanded)}>
          <Text style={{ fontWeight: '800', color: '#0B5D3B' }}>
            {expanded ? (hi ? 'कम' : 'Show less') : hi ? 'सभी देखें' : 'All reviews'}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
