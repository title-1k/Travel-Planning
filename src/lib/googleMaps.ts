import { normalizeTransitHexColor, type TravelMode } from './travelMeta';
import type { MapStopItem, TransitLeg, TransitLegKind } from '../types/trip';

export const GMP_ATTRIBUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';
export const GMP_QUOTA_EXCEEDED_EVENT = 'gmp-quota-exceeded';

export interface ParsedGoogleMapsUrl {
  validUrl: string;
  isGoogleMapsLink: boolean;
  isShortLink: boolean;
  hasCoords: boolean;
  lat: number;
  lng: number;
  placeName: string;
}

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function detectSearchLanguage(input: string): string | undefined {
  if (/[\u0E00-\u0E7F]/.test(input)) return 'th';
  if (/[\u3040-\u30FF]/.test(input)) return 'ja';
  if (/[\uAC00-\uD7AF\u1100-\u11FF]/.test(input)) return 'ko';
  if (/[\u4E00-\u9FFF]/.test(input)) return 'zh';
  if (/[\u0600-\u06FF]/.test(input)) return 'ar';
  if (/[\u0400-\u04FF]/.test(input)) return 'ru';
  return undefined;
}

export function matchesLanguageScript(text: string, lang?: string): boolean {
  if (!text || !lang) return false;
  switch (lang) {
    case 'th':
      return /[\u0E00-\u0E7F]/.test(text);
    case 'ja':
      return /[\u3040-\u30FF\u4E00-\u9FFF]/.test(text);
    case 'ko':
      return /[\uAC00-\uD7AF\u1100-\u11FF]/.test(text);
    case 'zh':
      return /[\u4E00-\u9FFF]/.test(text);
    case 'ar':
      return /[\u0600-\u06FF]/.test(text);
    case 'ru':
      return /[\u0400-\u04FF]/.test(text);
    default:
      return false;
  }
}

export function isQuotaError(err: unknown): boolean {
  if (!err) return false;
  const anyErr = err as { status?: unknown; code?: unknown; message?: unknown };
  const statusStr = String(anyErr.status ?? '').toUpperCase();
  const codeStr = String(anyErr.code ?? '').toUpperCase();
  const msgStr = String(anyErr.message ?? err ?? '').toUpperCase();
  return (
    statusStr === '429' ||
    statusStr === 'RESOURCE_EXHAUSTED' ||
    statusStr === 'OVER_QUERY_LIMIT' ||
    codeStr === '429' ||
    codeStr === 'RESOURCE_EXHAUSTED' ||
    codeStr === 'OVER_QUERY_LIMIT' ||
    msgStr.includes('429') ||
    msgStr.includes('RESOURCE_EXHAUSTED') ||
    msgStr.includes('OVER_QUERY_LIMIT') ||
    msgStr.includes('OVERQUOTAMAPERROR') ||
    msgStr.includes('QUOTAEXCEEDEDERROR')
  );
}

export function dispatchQuotaExceededIfNeeded(err: unknown): boolean {
  if (isQuotaError(err)) {
    window.dispatchEvent(new CustomEvent(GMP_QUOTA_EXCEEDED_EVENT));
    return true;
  }
  return false;
}

function decodeMapsSegment(raw: string): string {
  try {
    return decodeURIComponent(raw.replace(/\+/g, ' ')).trim();
  } catch {
    return raw.replace(/\+/g, ' ').trim();
  }
}

function parseLatLngPair(raw: string): { lat: number; lng: number } | null {
  const match = raw.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return { lat, lng };
}

export function parseGoogleMapsUrl(rawUrl: string): ParsedGoogleMapsUrl {
  const trimmed = rawUrl.trim();
  if (!trimmed || !isValidHttpUrl(trimmed)) {
    return {
      validUrl: '',
      isGoogleMapsLink: false,
      isShortLink: false,
      hasCoords: false,
      lat: 0,
      lng: 0,
      placeName: '',
    };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return {
      validUrl: '',
      isGoogleMapsLink: false,
      isShortLink: false,
      hasCoords: false,
      lat: 0,
      lng: 0,
      placeName: '',
    };
  }

  const host = url.hostname.toLowerCase();
  const isShortLink =
    host === 'maps.app.goo.gl' ||
    (host === 'goo.gl' && url.pathname.startsWith('/maps'));
  const isGoogleMapsLink =
    isShortLink ||
    host === 'maps.google.com' ||
    host.endsWith('.google.com') && url.pathname.startsWith('/maps') ||
    host.includes('google.') && url.pathname.startsWith('/maps');

  let hasCoords = false;
  let lat = 0;
  let lng = 0;
  let placeName = '';

  // 1. Exact pin marker coords in data param (!3dLAT!4dLNG)
  const pinMatches = Array.from(
    trimmed.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)
  );
  if (pinMatches.length > 0) {
    const last = pinMatches[pinMatches.length - 1];
    const parsedLat = Number(last[1]);
    const parsedLng = Number(last[2]);
    if (
      Number.isFinite(parsedLat) &&
      Number.isFinite(parsedLng) &&
      parsedLat >= -90 &&
      parsedLat <= 90 &&
      parsedLng >= -180 &&
      parsedLng <= 180
    ) {
      hasCoords = true;
      lat = parsedLat;
      lng = parsedLng;
    }
  }

  // 2. Fallback to @lat,lng viewport center in path
  if (!hasCoords) {
    const atMatch = url.pathname.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,|\/|$)/);
    if (atMatch) {
      const parsedLat = Number(atMatch[1]);
      const parsedLng = Number(atMatch[2]);
      if (
        Number.isFinite(parsedLat) &&
        Number.isFinite(parsedLng) &&
        parsedLat >= -90 &&
        parsedLat <= 90 &&
        parsedLng >= -180 &&
        parsedLng <= 180
      ) {
        hasCoords = true;
        lat = parsedLat;
        lng = parsedLng;
      }
    }
  }

  // 3. Fallback to ?q=lat,lng / ?query=lat,lng / ?ll=lat,lng
  for (const paramKey of ['query', 'q', 'll', 'center', 'destination', 'sll']) {
    const val = url.searchParams.get(paramKey);
    if (!val) continue;
    const coords = parseLatLngPair(val);
    if (coords) {
      if (!hasCoords) {
        hasCoords = true;
        lat = coords.lat;
        lng = coords.lng;
      }
    } else if (!placeName && (paramKey === 'query' || paramKey === 'q')) {
      placeName = decodeMapsSegment(val);
    }
  }

  // 4. Extract place title from /maps/place/<name>/...
  const placePathMatch = url.pathname.match(/\/maps\/place\/([^/]+)/);
  if (placePathMatch && placePathMatch[1]) {
    const decoded = decodeMapsSegment(placePathMatch[1]);
    if (decoded && !parseLatLngPair(decoded)) {
      placeName = decoded;
    }
  }

  return {
    validUrl: trimmed,
    isGoogleMapsLink,
    isShortLink,
    hasCoords,
    lat,
    lng,
    placeName,
  };
}

export function buildGoogleMapsUrl(
  stop: Pick<
    MapStopItem,
    'placeName' | 'formattedAddress' | 'hasCoords' | 'lat' | 'lng' | 'mapsUrl' | 'category'
  >
): string | null {
  if (stop.mapsUrl && isValidHttpUrl(stop.mapsUrl)) {
    return stop.mapsUrl.trim();
  }
  if (stop.category === 'transit') return null;

  if (stop.hasCoords && Number.isFinite(stop.lat) && Number.isFinite(stop.lng)) {
    return `https://www.google.com/maps/search/?api=1&query=${stop.lat},${stop.lng}`;
  }

  const query = [stop.placeName, stop.formattedAddress]
    .map((v) => v?.trim())
    .filter(Boolean)
    .join(', ');
  if (!query) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function mapAppTravelModeToGoogle(
  mode: TravelMode
): google.maps.TravelModeString | null {
  switch (mode) {
    case 'Car':
      return 'DRIVING';
    case 'Transit':
    case 'Bus':
    case 'Train':
      return 'TRANSIT';
    case 'Walk':
      return 'WALKING';
    case 'Flight':
      return null;
  }
}

export function hasRoutableLocation(
  stop: Pick<MapStopItem, 'hasCoords' | 'lat' | 'lng' | 'formattedAddress' | 'mapsUrl'>
): boolean {
  if (stop.hasCoords && Number.isFinite(stop.lat) && Number.isFinite(stop.lng)) {
    return true;
  }
  if (stop.formattedAddress && stop.formattedAddress.trim().length > 0) {
    return true;
  }
  if (stop.mapsUrl) {
    const parsed = parseGoogleMapsUrl(stop.mapsUrl);
    if (parsed.hasCoords || parsed.placeName.length > 0) {
      return true;
    }
  }
  return false;
}

function toWaypointValue(
  stop: Pick<
    MapStopItem,
    'placeName' | 'formattedAddress' | 'hasCoords' | 'lat' | 'lng' | 'mapsUrl'
  >
): string | google.maps.LatLngLiteral | null {
  if (stop.hasCoords && Number.isFinite(stop.lat) && Number.isFinite(stop.lng)) {
    return { lat: stop.lat, lng: stop.lng };
  }
  if (stop.mapsUrl) {
    const parsed = parseGoogleMapsUrl(stop.mapsUrl);
    if (parsed.hasCoords) {
      return { lat: parsed.lat, lng: parsed.lng };
    }
    if (parsed.placeName) {
      return parsed.placeName;
    }
  }
  const combined = [stop.placeName, stop.formattedAddress]
    .map((v) => v?.trim())
    .filter(Boolean)
    .join(', ');
  return combined || null;
}

export function buildGoogleMapsDirectionsUrl(
  fromStop: Pick<
    MapStopItem,
    'placeName' | 'formattedAddress' | 'hasCoords' | 'lat' | 'lng' | 'mapsUrl'
  >,
  toStop: Pick<
    MapStopItem,
    'placeName' | 'formattedAddress' | 'hasCoords' | 'lat' | 'lng' | 'mapsUrl'
  >,
  mode: TravelMode
): string | null {
  const origin = toWaypointValue(fromStop);
  const destination = toWaypointValue(toStop);
  if (!origin || !destination) return null;

  const originParam =
    typeof origin === 'string' ? origin : `${origin.lat},${origin.lng}`;
  const destParam =
    typeof destination === 'string'
      ? destination
      : `${destination.lat},${destination.lng}`;

  const googleMode = mapAppTravelModeToGoogle(mode);
  const modeParam =
    googleMode === 'DRIVING'
      ? 'driving'
      : googleMode === 'TRANSIT'
        ? 'transit'
        : googleMode === 'WALKING'
          ? 'walking'
          : 'driving';

  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(originParam)}&destination=${encodeURIComponent(destParam)}&travelmode=${modeParam}`;
}

function formatDistanceMeters(meters?: number): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters <= 0) {
    return '';
  }
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1)} km`;
  }
  return `${Math.round(meters)} m`;
}

export function isJapanLocation(
  stop?: Pick<
    MapStopItem,
    'placeName' | 'formattedAddress' | 'hasCoords' | 'lat' | 'lng' | 'mapsUrl'
  > | null
): boolean {
  if (!stop) return false;
  let lat = stop.hasCoords && Number.isFinite(stop.lat) ? stop.lat : NaN;
  let lng = stop.hasCoords && Number.isFinite(stop.lng) ? stop.lng : NaN;

  if ((!Number.isFinite(lat) || !Number.isFinite(lng)) && stop.mapsUrl) {
    const parsed = parseGoogleMapsUrl(stop.mapsUrl);
    if (parsed.hasCoords) {
      lat = parsed.lat;
      lng = parsed.lng;
    }
  }

  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    // Hokkaido: 41.4..45.6 N, 139.3..146.0 E
    const inHokkaido = lat >= 41.4 && lat <= 45.6 && lng >= 139.3 && lng <= 146.0;
    // Honshu / Shikoku / Kyushu (excludes South Korea west of 129.5 E)
    const inMainIslands = lat >= 30.0 && lat < 41.6 && lng >= 129.5 && lng <= 142.5;
    // Okinawa & Ryukyu Islands (excludes Taiwan west of 122.9 E)
    const inRyukyu = lat >= 24.0 && lat < 30.0 && lng >= 122.9 && lng <= 131.5;
    if (inHokkaido || inMainIslands || inRyukyu) {
      return true;
    }
  }

  const haystack = `${stop.formattedAddress || ''} ${stop.placeName || ''}`.toLowerCase();
  if (
    /\bjapan\b/.test(haystack) ||
    haystack.includes('日本') ||
    /\b(tokyo|kyoto|osaka|sapporo|fukuoka|nagoya|nara|hiroshima|yokohama|kobe|okinawa|sendai|kanazawa|hakone|kamakura)\b/.test(
      haystack
    )
  ) {
    return true;
  }
  return false;
}

function estimateOriginOffsetMinutes(
  waypoint: string | google.maps.LatLngLiteral
): number | null {
  if (typeof waypoint === 'string' || !Number.isFinite(waypoint.lng)) {
    return null;
  }
  return Math.round(waypoint.lng / 15) * 60;
}

function resolveScheduledDepartureDate(
  tripStartDate: string | undefined,
  dayNumber: number | undefined,
  hhmm: string | undefined,
  originOffsetMinutes: number | null
): Date | undefined {
  if (!hhmm) return undefined;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return undefined;

  const offsetMs =
    originOffsetMinutes !== null
      ? originOffsetMinutes * 60_000
      : -new Date().getTimezoneOffset() * 60_000;

  let year: number;
  let month: number;
  let day: number;
  let weekday: number;

  if (tripStartDate) {
    const [sy, sm, sd] = tripStartDate.split('-').map(Number);
    if (Number.isNaN(sy) || Number.isNaN(sm) || Number.isNaN(sd)) return undefined;
    const dayUtc = new Date(Date.UTC(sy, sm - 1, sd + Math.max(0, (dayNumber ?? 1) - 1)));
    year = dayUtc.getUTCFullYear();
    month = dayUtc.getUTCMonth();
    day = dayUtc.getUTCDate();
    weekday = dayUtc.getUTCDay();
  } else {
    const nowShifted = new Date(Date.now() + offsetMs);
    year = nowShifted.getUTCFullYear();
    month = nowShifted.getUTCMonth();
    day = nowShifted.getUTCDate();
    weekday = nowShifted.getUTCDay();
  }

  const candidateUtcMs = Date.UTC(year, month, day, h, m, 0, 0) - offsetMs;
  const now = Date.now();
  const diffMs = candidateUtcMs - now;
  const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;
  // Routes API transit supports ~7d past to ~100d future; driving TRAFFIC_AWARE requires future.
  if (diffMs >= 5 * 60 * 1000 && diffMs <= ninetyDaysMs) {
    return new Date(candidateUtcMs);
  }

  // Project onto the nearest upcoming matching weekday & HH:mm in origin local time.
  const nowShifted = new Date(now + offsetMs);
  const deltaDays = (weekday - nowShifted.getUTCDay() + 7) % 7;
  let projMs =
    Date.UTC(
      nowShifted.getUTCFullYear(),
      nowShifted.getUTCMonth(),
      nowShifted.getUTCDate() + deltaDays,
      h,
      m,
      0,
      0
    ) - offsetMs;
  if (projMs <= now + 10 * 60 * 1000) {
    projMs += 7 * 24 * 60 * 60 * 1000;
  }
  return new Date(projMs);
}

function mapVehicleToTransitKind(
  vehicleType?: string | null,
  vehicleName?: string | null
): TransitLegKind {
  const vt = (vehicleType || '').toUpperCase();
  if (
    vt === 'BUS' ||
    vt === 'INTERCITY_BUS' ||
    vt === 'TROLLEYBUS' ||
    vt === 'SHARE_TAXI'
  ) {
    return 'bus';
  }
  if (vt === 'SUBWAY' || vt === 'METRO_RAIL') {
    return 'subway';
  }
  if (
    vt === 'TRAM' ||
    vt === 'MONORAIL' ||
    vt === 'CABLE_CAR' ||
    vt === 'GONDOLA_LIFT' ||
    vt === 'FUNICULAR' ||
    vt === 'LIGHT_RAIL'
  ) {
    return 'tram';
  }
  if (vt === 'FERRY') {
    return 'ferry';
  }
  if (
    vt === 'TRAIN' ||
    vt === 'HEAVY_RAIL' ||
    vt === 'COMMUTER_TRAIN' ||
    vt === 'HIGH_SPEED_TRAIN' ||
    vt === 'LONG_DISTANCE_TRAIN' ||
    vt === 'RAIL'
  ) {
    return 'train';
  }

  const vn = (vehicleName || '').toLowerCase();
  if (vn.includes('bus')) return 'bus';
  if (vn.includes('subway') || vn.includes('metro') || vn.includes('underground')) {
    return 'subway';
  }
  if (vn.includes('tram') || vn.includes('streetcar') || vn.includes('light rail')) {
    return 'tram';
  }
  if (vn.includes('ferry') || vn.includes('boat')) return 'ferry';
  if (vn.includes('train') || vn.includes('rail') || vn.includes('shinkansen')) {
    return 'train';
  }
  return 'transit';
}

function formatTransitClock(
  value: Date | null | undefined,
  originOffsetMinutes: number | null
): string {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return '';
  if (originOffsetMinutes !== null) {
    const shifted = new Date(value.getTime() + originOffsetMinutes * 60_000);
    const hh = String(shifted.getUTCHours()).padStart(2, '0');
    const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }
  const hh = String(value.getHours()).padStart(2, '0');
  const mm = String(value.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function extractTransitLegsFromRoute(
  route: google.maps.routes.Route,
  originOffsetMinutes: number | null
): TransitLeg[] {
  const legs: TransitLeg[] = [];
  for (const routeLeg of route.legs ?? []) {
    for (const step of routeLeg.steps ?? []) {
      const td = step.transitDetails;
      if (!td) continue;
      if (step.travelMode && step.travelMode !== 'TRANSIT') continue;

      const tl = td.transitLine;
      const shortName = tl?.shortName?.trim() || '';
      const fullName = tl?.name?.trim() || '';
      const tripShort = td.tripShortText?.trim() || '';
      const vehicleName = tl?.vehicle?.name?.trim() || '';

      const code = (shortName || (tripShort.length <= 24 ? tripShort : '')).slice(0, 24);
      let line = fullName || shortName || tripShort || vehicleName || 'Transit';
      if (
        !fullName &&
        shortName &&
        tripShort &&
        tripShort.toLowerCase() !== shortName.toLowerCase()
      ) {
        line = `${shortName} · ${tripShort}`;
      } else if (
        fullName &&
        !shortName &&
        tripShort &&
        tripShort.length > 24 &&
        !fullName.toLowerCase().includes(tripShort.toLowerCase()) &&
        fullName.length + tripShort.length + 3 <= 80
      ) {
        line = `${fullName} (${tripShort})`;
      }

      const kind = mapVehicleToTransitKind(tl?.vehicle?.vehicleType, vehicleName);
      const lineColor = normalizeTransitHexColor(tl?.color);
      const lineTextColor = normalizeTransitHexColor(tl?.textColor);

      legs.push({
        kind,
        line: line.slice(0, 80),
        code,
        lineColor,
        lineTextColor,
        departTime: formatTransitClock(td.departureTime, originOffsetMinutes).slice(0, 16),
        arriveTime: formatTransitClock(td.arrivalTime, originOffsetMinutes).slice(0, 16),
        departStop: (td.departureStop?.name?.trim() || '').slice(0, 120),
        arriveStop: (td.arrivalStop?.name?.trim() || '').slice(0, 120),
      });

      if (legs.length >= 8) {
        return legs;
      }
    }
  }
  return legs;
}

export interface ComputedLiveRoute {
  durationMins: number;
  distanceMeters: number;
  distanceLabel: string;
  durationLabel: string;
  usedTraffic: boolean;
  transitLegs: TransitLeg[];
}

const routeResultCache = new Map<string, ComputedLiveRoute>();

function waypointCacheKey(wp: string | google.maps.LatLngLiteral): string {
  return typeof wp === 'string'
    ? `str:${wp.toLowerCase()}`
    : `ll:${wp.lat.toFixed(5)},${wp.lng.toFixed(5)}`;
}

export async function computeLiveTravelRoute(params: {
  routesLib: google.maps.RoutesLibrary;
  fromStop: Pick<
    MapStopItem,
    'placeName' | 'formattedAddress' | 'hasCoords' | 'lat' | 'lng' | 'mapsUrl'
  >;
  toStop: Pick<
    MapStopItem,
    'placeName' | 'formattedAddress' | 'hasCoords' | 'lat' | 'lng' | 'mapsUrl'
  >;
  mode: TravelMode;
  tripStartDate?: string;
  dayNumber?: number;
  departureTime?: string;
}): Promise<ComputedLiveRoute> {
  const { routesLib, fromStop, toStop, mode, tripStartDate, dayNumber, departureTime } = params;
  const googleTravelMode = mapAppTravelModeToGoogle(mode);
  if (!googleTravelMode) {
    throw new Error(
      'Google Maps route timing is available for Car, Transit, Bus, Train, and Walk.'
    );
  }

  const origin = toWaypointValue(fromStop);
  const destination = toWaypointValue(toStop);
  if (!origin || !destination) {
    throw new Error('Add a place address, coordinates, or Google Maps link to both places first.');
  }

  const originOffsetMinutes = estimateOriginOffsetMinutes(origin);
  const scheduledDeparture =
    googleTravelMode === 'TRANSIT' || googleTravelMode === 'DRIVING'
      ? resolveScheduledDepartureDate(
          tripStartDate,
          dayNumber,
          departureTime,
          originOffsetMinutes
        )
      : undefined;

  const departureBucket = scheduledDeparture
    ? `${scheduledDeparture.getUTCDay()}:${scheduledDeparture.getUTCHours()}:${
        googleTravelMode === 'TRANSIT' ? scheduledDeparture.getUTCMinutes() : '00'
      }`
    : 'now';

  const cacheKey = [
    waypointCacheKey(origin),
    waypointCacheKey(destination),
    mode,
    departureBucket,
  ].join('|');

  const cached = routeResultCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const transitPreference: google.maps.routes.TransitPreference | undefined =
    mode === 'Bus'
      ? { allowedTransitModes: ['BUS'] }
      : mode === 'Train'
        ? { allowedTransitModes: ['TRAIN', 'SUBWAY', 'RAIL', 'LIGHT_RAIL'] }
        : undefined;

  const fields = [
    'durationMillis',
    'distanceMeters',
    'localizedValues',
    'staticDurationMillis',
  ];
  if (googleTravelMode === 'TRANSIT') {
    fields.push('legs');
  }

  const request: google.maps.routes.ComputeRoutesRequest = {
    origin,
    destination,
    travelMode: googleTravelMode,
    ...(googleTravelMode === 'DRIVING' ? { routingPreference: 'TRAFFIC_AWARE' } : {}),
    ...(transitPreference ? { transitPreference } : {}),
    ...(scheduledDeparture ? { departureTime: scheduledDeparture } : {}),
    fields,
    internalUsageAttributionIds: [GMP_ATTRIBUTION_ID],
  };

  try {
    const response = await routesLib.Route.computeRoutes(request);
    const route = response.routes?.[0];
    if (!route) {
      if (
        googleTravelMode === 'TRANSIT' &&
        (isJapanLocation(fromStop) || isJapanLocation(toStop))
      ) {
        throw new Error(
          'Google Maps API does not return public transit data in Japan. Open Google Maps to view combined walk + train/bus times and line numbers, then enter the duration or transit lines below.'
        );
      }
      throw new Error(
        `No ${mode.toLowerCase()} route found between "${fromStop.placeName}" and "${toStop.placeName}".`
      );
    }

    const millis = route.durationMillis ?? route.staticDurationMillis ?? 0;
    if (!Number.isFinite(millis) || millis <= 0) {
      throw new Error('Google Maps returned an empty route duration.');
    }

    const durationMins = Math.max(5, Math.round(millis / 60000));
    const distanceMeters = route.distanceMeters ?? 0;
    const distanceLabel =
      route.localizedValues?.distance || formatDistanceMeters(distanceMeters);
    const durationLabel = route.localizedValues?.duration || `${durationMins} mins`;
    const transitLegs =
      googleTravelMode === 'TRANSIT'
        ? extractTransitLegsFromRoute(route, originOffsetMinutes)
        : [];

    const result: ComputedLiveRoute = {
      durationMins,
      distanceMeters,
      distanceLabel,
      durationLabel,
      usedTraffic: googleTravelMode === 'DRIVING',
      transitLegs,
    };

    if (routeResultCache.size >= 200) {
      const oldestKey = routeResultCache.keys().next().value;
      if (oldestKey !== undefined) {
        routeResultCache.delete(oldestKey);
      }
    }
    routeResultCache.set(cacheKey, result);

    return result;
  } catch (err: unknown) {
    if (dispatchQuotaExceededIfNeeded(err)) {
      throw new Error('Google Maps quota reached. Please try again later.');
    }
    throw err instanceof Error
      ? err
      : new Error('Unable to calculate travel time from Google Maps.');
  }
}
