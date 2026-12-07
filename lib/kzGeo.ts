export interface KzCityPreset {
  name: string;
  lat: number;
  lng: number;
  viewbox: string;
}

export const KZ_CITY_GEO_PRESETS: KzCityPreset[] = [
  { name: "Алматы", lat: 43.238949, lng: 76.889709, viewbox: "76.72,43.39,77.12,43.14" },
  { name: "Астана", lat: 51.128207, lng: 71.430411, viewbox: "71.22,51.28,71.65,51.02" },
  { name: "Шымкент", lat: 42.3417, lng: 69.5901, viewbox: "69.42,42.45,69.78,42.22" },
  { name: "Талдыкорган", lat: 45.0156, lng: 78.3739, viewbox: "78.25,45.09,78.49,44.94" },
  { name: "Караганда", lat: 49.8047, lng: 73.1094, viewbox: "72.92,49.93,73.32,49.71" },
  { name: "Атырау", lat: 47.0945, lng: 51.9238, viewbox: "51.78,47.18,52.06,47.01" },
  { name: "Актобе", lat: 50.2839, lng: 57.167, viewbox: "57.02,50.37,57.33,50.20" },
  { name: "Тараз", lat: 42.9, lng: 71.3667, viewbox: "71.24,42.98,71.49,42.82" },
  { name: "Павлодар", lat: 52.2873, lng: 76.9674, viewbox: "76.82,52.38,77.12,52.20" },
  { name: "Усть-Каменогорск", lat: 49.9483, lng: 82.6278, viewbox: "82.48,50.04,82.78,49.86" },
  { name: "Семей", lat: 50.4111, lng: 80.2275, viewbox: "80.08,50.50,80.38,50.33" },
  { name: "Актау", lat: 43.6532, lng: 51.1975, viewbox: "51.08,43.73,51.30,43.58" },
  { name: "Уральск", lat: 51.2333, lng: 51.3667, viewbox: "51.24,51.32,51.50,51.15" },
  { name: "Костанай", lat: 53.2198, lng: 63.6354, viewbox: "63.50,53.30,63.77,53.14" },
  { name: "Кызылорда", lat: 44.8488, lng: 65.4823, viewbox: "65.36,44.93,65.62,44.77" },
  { name: "Петропавловск", lat: 54.8753, lng: 69.1628, viewbox: "69.03,54.95,69.29,54.80" },
  { name: "Кокшетау", lat: 53.2833, lng: 69.3833, viewbox: "69.27,53.36,69.50,53.21" },
  { name: "Туркестан", lat: 43.2973, lng: 68.2518, viewbox: "68.14,43.38,68.38,43.22" },
  { name: "Конаев", lat: 43.8667, lng: 77.0667, viewbox: "76.96,43.94,77.18,43.80" },
  { name: "Жезказган", lat: 47.7833, lng: 67.7144, viewbox: "67.62,47.85,67.82,47.72" },
  { name: "Темиртау", lat: 50.0549, lng: 72.9646, viewbox: "72.84,50.12,73.09,49.99" },
  { name: "Экибастуз", lat: 51.7237, lng: 75.3229, viewbox: "75.20,51.79,75.45,51.66" },
  { name: "Рудный", lat: 52.9729, lng: 63.1168, viewbox: "63.02,53.03,63.22,52.91" },
  { name: "Балхаш", lat: 46.8481, lng: 74.995, viewbox: "74.88,46.92,75.11,46.78" },
];

export function getCityGeoPreset(cityName?: string | null): KzCityPreset {
  const clean = String(cityName || "").trim().toLowerCase();
  if (clean) {
    const found = KZ_CITY_GEO_PRESETS.find(
      (c) =>
        c.name.toLowerCase() === clean ||
        clean.includes(c.name.toLowerCase()) ||
        c.name.toLowerCase().includes(clean)
    );
    if (found) return found;
  }
  return KZ_CITY_GEO_PRESETS[0];
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function estimateTripMinutes(
  distanceKm: number,
  transportType: string = "car"
): number {
  const speedKmh =
    transportType === "foot"
      ? 5
      : transportType === "bicycle"
      ? 14
      : transportType === "moto"
      ? 28
      : 24;
  const rawMin = (Math.max(0.2, distanceKm) / speedKmh) * 60 + 5;
  return Math.max(5, Math.round(rawMin));
}

export async function geocodeAddressInCity(
  rawAddress: string,
  cityName?: string | null,
  signal?: AbortSignal
): Promise<{ lat: number; lng: number; fullname: string } | null> {
  const cleanAddr = String(rawAddress || "").trim();
  if (!cleanAddr) return null;

  const cityPreset = getCityGeoPreset(cityName);
  const cityLabel = String(cityName || "").trim() || cityPreset.name;

  const hasCityPrefix = cleanAddr
    .toLowerCase()
    .includes(cityLabel.toLowerCase());
  const fullQuery = hasCityPrefix
    ? `Казахстан, ${cleanAddr}`
    : `Казахстан, ${cityLabel}, ${cleanAddr}`;

  const runNominatim = async (q: string, bounded: boolean) => {
    const params = new URLSearchParams({
      q,
      format: "json",
      limit: "1",
      countrycodes: "kz",
      "accept-language": "ru",
      viewbox: cityPreset.viewbox,
    });
    if (bounded) {
      params.set("bounded", "1");
    }

    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      {
        headers: {
          "User-Agent": "TIYIN-OS-Delivery/1.0 (https://tiyin.kz)",
        },
        cache: "no-store",
        signal,
      }
    );
    if (!res.ok) return null;
    const arr = (await res.json()) as {
      lat?: string;
      lon?: string;
      display_name?: string;
    }[];
    if (!Array.isArray(arr) || arr.length === 0) return null;
    const lat = Number(arr[0].lat);
    const lng = Number(arr[0].lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return {
      lat,
      lng,
      fullname: hasCityPrefix ? cleanAddr : `${cityLabel}, ${cleanAddr}`,
    };
  };

  try {
    const strictHit = await runNominatim(fullQuery, true);
    if (strictHit) return strictHit;

    const softHit = await runNominatim(fullQuery, false);
    if (softHit) {
      const distFromCenter = haversineDistanceKm(
        cityPreset.lat,
        cityPreset.lng,
        softHit.lat,
        softHit.lng
      );
      if (distFromCenter <= 45) {
        return softHit;
      }
    }

    return {
      lat: cityPreset.lat,
      lng: cityPreset.lng,
      fullname: hasCityPrefix ? cleanAddr : `${cityLabel}, ${cleanAddr}`,
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    return {
      lat: cityPreset.lat,
      lng: cityPreset.lng,
      fullname: hasCityPrefix ? cleanAddr : `${cityLabel}, ${cleanAddr}`,
    };
  }
}
