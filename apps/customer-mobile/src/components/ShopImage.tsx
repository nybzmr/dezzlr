import { useState } from 'react';
import { Image, ImageStyle, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SvgUri } from 'react-native-svg';
import { ASSET_BASE_URL } from '../lib/api';

export function ShopImage({ path, style }: { path: string; style: ImageStyle }) {
  const [failed, setFailed] = useState('');
  const uri = path?.startsWith('/') ? ASSET_BASE_URL + path : path;
  if (!uri || failed === uri) {
    return (
      <View style={{ ...style, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E3F2EA' }}>
        <Ionicons name="storefront-outline" color="#0B5D3B" size={40} />
      </View>
    );
  }
  if (path.startsWith('/assets/') && path.endsWith('.svg')) {
    return (
      <View style={{ ...style, overflow: 'hidden' }}>
        <SvgUri uri={uri} width="100%" height="100%" onError={() => setFailed(uri)} />
      </View>
    );
  }
  return <Image source={{ uri }} style={style} onError={() => setFailed(uri)} />;
}
