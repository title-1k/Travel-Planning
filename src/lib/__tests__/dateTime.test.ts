import { describe, expect, it } from 'vitest';
import {
  formatDurationCompact,
  formatThaiDateRange,
  formatTripDayOption,
  fromMinutes,
  getThaiShortDateFormatter,
  getTripDayDate,
  parseIsoDateLocal,
  toMinutes,
} from '../dateTime';

describe('dateTime', () => {
  it('converts HH:MM strings to minutes and back with clamping', () => {
    expect(toMinutes('09:30')).toBe(570);
    expect(toMinutes('00:00')).toBe(0);
    expect(toMinutes('bad', 600)).toBe(600);
    expect(fromMinutes(570)).toBe('09:30');
    expect(fromMinutes(-15)).toBe('00:00');
    expect(fromMinutes(25 * 60)).toBe('23:59');
  });

  it('formats compact durations accurately', () => {
    expect(formatDurationCompact(45)).toBe('45m');
    expect(formatDurationCompact(60)).toBe('1h');
    expect(formatDurationCompact(95)).toBe('1h 35m');
  });

  it('parses local ISO dates and computes trip day dates', () => {
    const parsed = parseIsoDateLocal('2026-05-01');
    expect(parsed?.getFullYear()).toBe(2026);
    expect(parsed?.getMonth()).toBe(4);
    expect(parsed?.getDate()).toBe(1);

    const day3 = getTripDayDate('2026-05-01', 3);
    expect(day3?.getDate()).toBe(3);
    expect(getTripDayDate(undefined, 1)).toBeNull();
  });

  it('caches Intl.DateTimeFormat instances', () => {
    expect(getThaiShortDateFormatter()).toBe(getThaiShortDateFormatter());
  });

  it('formats Thai date ranges and day options with graceful fallbacks', () => {
    expect(formatTripDayOption(undefined, 2)).toBe('วันที่ 2');
    expect(formatTripDayOption('2026-05-01', 1)).toContain('วันที่ 1 · ');
    expect(formatThaiDateRange('2026-05-01', '2026-05-03')).toContain('–');
  });
});
