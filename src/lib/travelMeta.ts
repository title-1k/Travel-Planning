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
  Car: 'Car',
  Transit: 'Transit (Combined)',
  Bus: 'Bus Only',
  Train: 'Train & Subway',
  Walk: 'Walk',
  Flight: 'Flight',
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
