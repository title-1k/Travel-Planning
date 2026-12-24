import type { MapStopItem } from '../types/trip';
import { buildGoogleMapsUrl } from './googleMaps';
import { formatTravelDuration, parseTravelStopTitle } from './travelMeta';

function formatThaiDayDate(startDate: string | undefined, dayNumber: number): string {
  if (!startDate) return '';
  const base = new Date(`${startDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + (dayNumber - 1));
  return new Intl.DateTimeFormat('th-TH', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(base);
}

export function buildDaySummaryText(options: {
  tripTitle?: string;
  dayNumber: number;
  startDate?: string;
  dayTitle?: string;
  stops: MapStopItem[];
}): string {
  const { tripTitle, dayNumber, startDate, dayTitle, stops } = options;
  const dateLabel = formatThaiDayDate(startDate, dayNumber);
  const headerParts = [
    `📅 วันที่ ${dayNumber}`,
    dateLabel ? `(${dateLabel})` : '',
    dayTitle?.trim() ? `— ${dayTitle.trim()}` : '',
  ].filter(Boolean);

  const lines: string[] = [];
  if (tripTitle?.trim()) {
    lines.push(`✈️ ${tripTitle.trim()}`);
  }
  lines.push(headerParts.join(' '));
  lines.push('');

  const mainDayStops = stops.filter(
    (s) => s.dayNumber === dayNumber && !s.isBackup
  );

  if (mainDayStops.length === 0) {
    lines.push('ยังไม่มีรายการในวันนี้');
    return lines.join('\n');
  }

  for (const stop of mainDayStops) {
    if (stop.category === 'transit') {
      const info = parseTravelStopTitle(stop.placeName);
      const dur = formatTravelDuration(stop.startTime, stop.endTime);
      const route = info?.route || stop.placeName;
      lines.push(`   ↳ เดินทาง ${dur || ''} · ${route}`.trimEnd());
      continue;
    }

    const timeRange =
      stop.startTime === stop.endTime
        ? stop.startTime
        : `${stop.startTime}–${stop.endTime}`;
    lines.push(`• ${timeRange} ${stop.placeName}`);
    if (stop.notes?.trim()) {
      lines.push(`   📝 ${stop.notes.trim()}`);
    }
    const href =
      stop.mapsUrl || stop.hasCoords ? buildGoogleMapsUrl(stop) : '';
    if (href) {
      lines.push(`   📍 ${href}`);
    }
  }

  return lines.join('\n');
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}
