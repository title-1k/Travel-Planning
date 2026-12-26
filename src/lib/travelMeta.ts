import {
  Bus,
  Car,
  Footprints,
  Plane,
  Ship,
  TrainFront,
  TramFront,
  type LucideIcon,
} from 'lucide-react';
import type { TransitLegKind } from '../types/trip';

export const TRAVEL_MODES = ['Car', 'Transit', 'Bus', 'Train', 'Walk', 'Flight'] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

export const TRAVEL_MODE_ICONS: Record<TravelMode, LucideIcon> = {
  Car,
  Transit: TramFront,
  Bus,
  Train: TrainFront,
  Walk: Footprints,
  Flight: Plane,
};

export const TRAVEL_MODE_LABELS: Record<TravelMode, string> = {
  Car: 'รถยนต์',
  Transit: 'ขนส่งสาธารณะ (รวม)',
  Bus: 'รถบัสเท่านั้น',
  Train: 'รถไฟ & รถไฟฟ้า',
  Walk: 'เดิน',
  Flight: 'เที่ยวบิน',
};

export function getTransitLegIcon(kind: TransitLegKind): LucideIcon {
  switch (kind) {
    case 'bus':
      return Bus;
    case 'train':
    case 'subway':
      return TrainFront;
    case 'ferry':
      return Ship;
    case 'tram':
    case 'transit':
    default:
      return TramFront;
  }
}

export const TRANSIT_KIND_BADGE_CLASSES: Record<TransitLegKind, string> = {
  subway: 'bg-indigo-600 text-white border-indigo-700/20',
  train: 'bg-emerald-700 text-white border-emerald-800/20',
  bus: 'bg-sky-600 text-white border-sky-700/20',
  tram: 'bg-amber-600 text-white border-amber-700/20',
  ferry: 'bg-blue-700 text-white border-blue-800/20',
  transit: 'bg-cyan-700 text-white border-cyan-800/20',
};

export function normalizeTransitHexColor(raw?: string | null): string {
  if (!raw) return '';
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9A-Fa-f]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  if (/^[0-9A-Fa-f]{3}$/.test(cleaned)) {
    return `#${cleaned
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase()}`;
  }
  return '';
}

function getRelativeLuminance(hex6: string): number {
  const clean = hex6.slice(1);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export function getTransitBadgePresentation(
  kind: TransitLegKind,
  rawColor?: string | null,
  rawTextColor?: string | null
): {
  bgColor: string;
  textColor: string;
  hasLightBg: boolean;
  fallbackClass: string;
} {
  const bgColor = normalizeTransitHexColor(rawColor);
  if (!bgColor) {
    return {
      bgColor: '',
      textColor: '',
      hasLightBg: false,
      fallbackClass: TRANSIT_KIND_BADGE_CLASSES[kind] ?? TRANSIT_KIND_BADGE_CLASSES.transit,
    };
  }
  const lum = getRelativeLuminance(bgColor);
  const parsedText = normalizeTransitHexColor(rawTextColor);
  let textColor = parsedText || (lum > 0.62 ? '#0F172A' : '#FFFFFF');
  // Guard against agency metadata providing dark-on-dark or white-on-white
  if (parsedText) {
    const textLum = getRelativeLuminance(parsedText);
    if (Math.abs(lum - textLum) < 0.28) {
      textColor = lum > 0.62 ? '#0F172A' : '#FFFFFF';
    }
  }
  return {
    bgColor,
    textColor,
    hasLightBg: lum > 0.82,
    fallbackClass: TRANSIT_KIND_BADGE_CLASSES[kind] ?? TRANSIT_KIND_BADGE_CLASSES.transit,
  };
}

export function parseTravelStopTitle(placeName: string): {
  mode: TravelMode;
  route: string;
} {
  const trimmed = placeName.trim();
  for (const mode of TRAVEL_MODES) {
    const colonPrefix = `${mode}:`;
    if (trimmed.toLowerCase().startsWith(colonPrefix.toLowerCase())) {
      const rest = trimmed.slice(colonPrefix.length).trim();
      return { mode, route: rest || 'Route' };
    }
    const parenTag = `(${mode})`;
    if (trimmed.toLowerCase().includes(parenTag.toLowerCase())) {
      const rest = trimmed.replace(parenTag, '').trim();
      return { mode, route: rest || 'Route' };
    }
  }
  return { mode: 'Car', route: trimmed || 'Route' };
}

export function formatTravelDuration(startTime: string, endTime: string): string {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  if (
    Number.isNaN(sh) ||
    Number.isNaN(sm) ||
    Number.isNaN(eh) ||
    Number.isNaN(em)
  ) {
    return '';
  }
  const diff = Math.max(0, eh * 60 + em - (sh * 60 + sm));
  if (diff === 0) return '';
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
}
