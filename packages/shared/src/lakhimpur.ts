export interface LocalityPreset {
  id: string;
  labelEn: string;
  labelHi: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
}

export const DEFAULT_LAUNCH_CITY = {
  city: 'Lakhimpur',
  state: 'Uttar Pradesh',
  country: 'India',
  lat: 27.9462,
  lng: 80.7787,
  radiusKm: 8,
} as const;

export const LAKHIMPUR_LOCALITIES: readonly LocalityPreset[] = [
  {
    id: 'lakhimpur-sadar',
    labelEn: 'Sadar Bazar',
    labelHi: 'सदर बाज़ार',
    city: 'Lakhimpur',
    state: 'Uttar Pradesh',
    lat: 27.9462,
    lng: 80.7787,
  },
  {
    id: 'lakhimpur-civil-lines',
    labelEn: 'Civil Lines',
    labelHi: 'सिविल लाइंस',
    city: 'Lakhimpur',
    state: 'Uttar Pradesh',
    lat: 27.9518,
    lng: 80.7731,
  },
  {
    id: 'lakhimpur-station-road',
    labelEn: 'Station Road',
    labelHi: 'स्टेशन रोड',
    city: 'Lakhimpur',
    state: 'Uttar Pradesh',
    lat: 27.9421,
    lng: 80.7854,
  },
  {
    id: 'lakhimpur-gola-road',
    labelEn: 'Gola Road',
    labelHi: 'गोला रोड',
    city: 'Lakhimpur',
    state: 'Uttar Pradesh',
    lat: 27.9574,
    lng: 80.7689,
  },
  {
    id: 'lakhimpur-lrp-chauraha',
    labelEn: 'LRP Chauraha',
    labelHi: 'एलआरपी चौराहा',
    city: 'Lakhimpur',
    state: 'Uttar Pradesh',
    lat: 27.9345,
    lng: 80.7892,
  },
];

// Older web clients saved the nearest preset as a guessed street, up to 15 km away.
export function savedLocationLabel(address: string) {
  const gps = address === 'Saved GPS pin' || / \(GPS detected\)$|^GPS Pin \(/i.test(address);
  return gps ? { labelEn: 'Saved GPS pin', labelHi: 'सहेजा गया जीपीएस' }
    : { labelEn: address, labelHi: address };
}
