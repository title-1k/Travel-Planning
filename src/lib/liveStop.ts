import type { MapStopItem } from '../types/trip';

export interface LiveStopStatus {
  status: 'now' | 'next';
  minutesUntil?: number;
}

function toLocalDateIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDateIsoForTripDay(startDate: string | undefined, dayNumber: number): string {
  if (!startDate) return '';
  const base = new Date(`${startDate}T00:00:00`);
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + (dayNumber - 1));
  return toLocalDateIso(base);
}

function parseMinutes(hhmm: string): number {
  const [hStr = '0', mStr = '0'] = (hhmm || '').split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
  return h * 60 + m;
}

export function getTodayTripDayNumber(
  startDate: string | undefined,
  dayCount: number,
  now: Date = new Date()
): number | null {
  if (!startDate) return null;
  const todayIso = toLocalDateIso(now);
  for (let d = 1; d <= dayCount; d += 1) {
    if (getDateIsoForTripDay(startDate, d) === todayIso) {
      return d;
    }
  }
  return null;
}

export function computeLiveStopStatuses(
  stops: MapStopItem[],
  startDate: string | undefined,
  dayCount: number,
  now: Date = new Date()
): Record<string, LiveStopStatus> {
  const activeDay = getTodayTripDayNumber(startDate, dayCount, now);
  if (!activeDay) return {};

  const nowMins = now.getHours() * 60 + now.getMinutes();
  const dayMainStops = stops
    .filter((s) => s.dayNumber === activeDay && !s.isBackup && s.category !== 'transit')
    .sort((a, b) => parseMinutes(a.startTime) - parseMinutes(b.startTime));

  const map: Record<string, LiveStopStatus> = {};
  let currentFound = false;
  let nextFound = false;

  for (const stop of dayMainStops) {
    const start = parseMinutes(stop.startTime);
    const end = parseMinutes(stop.endTime);
    if (start < 0) continue;
    const effectiveEnd = end > start ? end : start + 30;

    if (!currentFound && nowMins >= start && nowMins < effectiveEnd) {
      map[stop.id] = { status: 'now' };
      currentFound = true;
      continue;
    }

    if (!nextFound && start > nowMins) {
      map[stop.id] = { status: 'next', minutesUntil: start - nowMins };
      nextFound = true;
    }
  }

  return map;
}

export function formatMinutesUntilLabel(mins: number | undefined): string {
  if (typeof mins !== 'number' || mins <= 0) return '';
  if (mins < 60) return `อีก ${mins} น.`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `อีก ${h} ชม. ${m} น.` : `อีก ${h} ชม.`;
}
