import { LAKHIMPUR_LOCALITIES } from '@dezzlr/shared';

export interface DetectedStoreAddress {
  lat: number;
  lng: number;
  addressLine1?: string;
  neighborhood?: string;
  city?: string;
  postalCode?: string;
}

const EARTH_RADIUS_KM = 6371;
const toRad = (deg: number) => (deg * Math.PI) / 180;

function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function nearestLakhimpurFallback(
  lat: number,
  lng: number,
): Omit<DetectedStoreAddress, 'lat' | 'lng'> | null {
  let best: (typeof LAKHIMPUR_LOCALITIES)[number] | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const loc of LAKHIMPUR_LOCALITIES) {
    const dist = haversineKm(lat, lng, loc.lat, loc.lng);
    if (dist < bestDist) {
      bestDist = dist;
      best = loc;
    }
  }
  if (best && bestDist <= 15) {
    return {
      neighborhood: best.labelEn,
      city: best.city,
    };
  }
  return null;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 4500): Promise<T | null> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

interface NominatimResponse {
  display_name?: string;
  address?: Record<string, string | undefined>;
}

interface BigDataCloudResponse {
  city?: string;
  locality?: string;
  postcode?: string;
  principalSubdivision?: string;
  localityInfo?: {
    administrative?: Array<{ name?: string; order?: number }>;
  };
}

function parseNominatim(data: NominatimResponse | null): Omit<DetectedStoreAddress, 'lat' | 'lng'> {
  if (!data) return {};
  const addr = data.address ?? {};
  const street = [addr.house_number, addr.road, addr.suburb || addr.neighbourhood || addr.quarter]
    .filter(Boolean)
    .join(', ');
  const neighborhood =
    addr.neighbourhood || addr.suburb || addr.quarter || addr.village || addr.town || undefined;
  const city = addr.city || addr.town || addr.county || addr.state_district || undefined;
  const postalCode = addr.postcode || undefined;
  return {
    addressLine1:
      street ||
      (data.display_name ? data.display_name.split(',').slice(0, 3).join(', ').trim() : undefined),
    neighborhood,
    city,
    postalCode,
  };
}

function parseBigDataCloud(
  data: BigDataCloudResponse | null,
): Omit<DetectedStoreAddress, 'lat' | 'lng'> {
  if (!data) return {};
  const admins = (data.localityInfo?.administrative ?? [])
    .slice()
    .sort((a, b) => (b.order ?? 0) - (a.order ?? 0))
    .map((entry) => entry.name?.trim())
    .filter((name): name is string => Boolean(name));
  const neighborhood = data.locality?.trim() || admins[0] || undefined;
  const city = data.city?.trim() || data.principalSubdivision?.trim() || undefined;
  const postalCode = data.postcode?.trim() || undefined;
  const summaryParts = [neighborhood, city, postalCode].filter(Boolean);
  return {
    addressLine1: summaryParts.length > 0 ? summaryParts.join(', ') : undefined,
    neighborhood,
    city,
    postalCode,
  };
}

async function reverseLookupAddress(
  lat: number,
  lng: number,
): Promise<Omit<DetectedStoreAddress, 'lat' | 'lng'>> {
  // Query CORS-friendly BigDataCloud alongside OpenStreetMap Nominatim so localhost browsers
  // reliably resolve street/locality/city fields even if Nominatim rejects origin headers.
  const [nominatimRaw, bdcRaw] = await Promise.all([
    fetchJsonWithTimeout<NominatimResponse>(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&addressdetails=1`,
    ),
    fetchJsonWithTimeout<BigDataCloudResponse>(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`,
    ),
  ]);

  const nom = parseNominatim(nominatimRaw);
  const bdc = parseBigDataCloud(bdcRaw);
  const lakhimpur = nearestLakhimpurFallback(lat, lng);

  return {
    addressLine1: nom.addressLine1 || bdc.addressLine1 || lakhimpur?.neighborhood,
    neighborhood: nom.neighborhood || bdc.neighborhood || lakhimpur?.neighborhood,
    city: nom.city || bdc.city || lakhimpur?.city,
    postalCode: nom.postalCode || bdc.postalCode,
  };
}

/**
 * Captures the browser's current GPS coordinates and resolves address details.
 */
export function detectStoreGpsAddress(): Promise<DetectedStoreAddress> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Location services are not available in this browser.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const resolved = await reverseLookupAddress(lat, lng);
        resolve({ lat, lng, ...resolved });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new Error(
              'Location permission was denied. Enable browser location access or enter your address manually.',
            ),
          );
          return;
        }
        if (err.code === err.TIMEOUT) {
          reject(
            new Error('Location detection timed out. Please try again or enter the address manually.'),
          );
          return;
        }
        reject(
          new Error('Unable to detect your current location. Enter your address details manually.'),
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  });
}
