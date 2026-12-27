const thaiDateFormatters = new Map<string, Intl.DateTimeFormat>();

function getThaiFormatter(
  key: string,
  options: Intl.DateTimeFormatOptions
): Intl.DateTimeFormat {
  let formatter = thaiDateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('th-TH', options);
    thaiDateFormatters.set(key, formatter);
  }
  return formatter;
}

export function getThaiShortDateFormatter(): Intl.DateTimeFormat {
  return getThaiFormatter('short', {
    day: 'numeric',
    month: 'short',
  });
}

export function getThaiShortWeekdayDateFormatter(): Intl.DateTimeFormat {
  return getThaiFormatter('weekday-short', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

export function getThaiDateWithYearFormatter(): Intl.DateTimeFormat {
  return getThaiFormatter('short-year', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getThaiDateWithShortYearFormatter(): Intl.DateTimeFormat {
  return getThaiFormatter('short-year2', {
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  });
}

export function getThaiWeekdayDateWithYearFormatter(): Intl.DateTimeFormat {
  return getThaiFormatter('weekday-short-year', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function parseIsoDateLocal(isoDate: string | undefined): Date | null {
  if (!isoDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const fallback = new Date(`${isoDate}T00:00:00`);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

export function getTripDayDate(
  startDate: string | undefined,
  dayNumber: number
): Date | null {
  const base = parseIsoDateLocal(startDate);
  if (!base) return null;
  base.setDate(base.getDate() + (dayNumber - 1));
  return Number.isNaN(base.getTime()) ? null : base;
}

export function formatThaiDate(iso: string | undefined): string {
  if (!iso) return '';
  const date = parseIsoDateLocal(iso);
  if (!date) return iso;
  return getThaiDateWithYearFormatter().format(date);
}

export function formatThaiDateShortYear(iso: string | undefined): string {
  if (!iso) return '';
  const date = parseIsoDateLocal(iso);
  if (!date) return iso;
  return getThaiDateWithShortYearFormatter().format(date);
}

export function formatThaiDateRange(start: string, end: string): string {
  const s = parseIsoDateLocal(start);
  const e = parseIsoDateLocal(end);
  if (!s || !e) return `${start} – ${end}`;
  const fmt = getThaiDateWithYearFormatter();
  return `${fmt.format(s)} – ${fmt.format(e)}`;
}

export function formatThaiTodayWithYear(date: Date = new Date()): string {
  return getThaiDateWithYearFormatter().format(date);
}

export function formatTripDayShortDate(
  startDate: string | undefined,
  dayNumber: number
): string {
  const date = getTripDayDate(startDate, dayNumber);
  if (!date) return '';
  return getThaiShortDateFormatter().format(date);
}

export function formatTripDayWeekdayDate(
  startDate: string | undefined,
  dayNumber: number
): string {
  const date = getTripDayDate(startDate, dayNumber);
  if (!date) return '';
  return getThaiShortWeekdayDateFormatter().format(date);
}

export function formatTripDayHeadingDate(
  startDate: string | undefined,
  dayNumber: number
): string {
  const date = getTripDayDate(startDate, dayNumber);
  if (!date) return '';
  return getThaiWeekdayDateWithYearFormatter().format(date);
}

export function formatTripDayOption(
  startDate: string | undefined,
  dayNumber: number
): string {
  const label = formatTripDayWeekdayDate(startDate, dayNumber);
  return label ? `วันที่ ${dayNumber} · ${label}` : `วันที่ ${dayNumber}`;
}

export function toMinutes(hhmm: string, fallback = 9 * 60 + 30): number {
  const parts = hhmm.split(':').map(Number);
  const h = parts[0];
  const m = parts[1];
  if (parts.length < 2 || Number.isNaN(h) || Number.isNaN(m)) {
    return fallback;
  }
  return h * 60 + m;
}

export function fromMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(total)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDurationCompact(mins: number): string {
  const abs = Math.max(1, Math.round(mins));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}
