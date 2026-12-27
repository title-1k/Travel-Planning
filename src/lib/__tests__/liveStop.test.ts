import { describe, expect, it } from 'vitest';
import {
  computeLiveStopStatuses,
  formatMinutesUntilLabel,
  getTodayTripDayNumber,
} from '../liveStop';
import type { MapStopItem } from '../../types/trip';

const makeStop = (overrides: Partial<MapStopItem>): MapStopItem => ({
  id: 's1',
  dayNumber: 1,
  startTime: '10:00',
  endTime: '11:30',
  placeName: 'Temple',
  formattedAddress: '',
  hasCoords: false,
  lat: 0,
  lng: 0,
  category: 'sightseeing',
  customPhotoUrl: '',
  hasUploadedPhoto: false,
  notes: '',
  ...overrides,
});

describe('liveStop', () => {
  it('resolves the active trip day number for today', () => {
    const now = new Date(2026, 4, 3, 10, 30);
    expect(getTodayTripDayNumber('2026-05-01', 5, now)).toBe(3);
    expect(getTodayTripDayNumber('2026-05-01', 2, now)).toBeNull();
    expect(getTodayTripDayNumber(undefined, 5, now)).toBeNull();
  });

  it('marks current and next main stops and skips backups and transit', () => {
    const now = new Date(2026, 4, 1, 10, 30);
    const stops: MapStopItem[] = [
      makeStop({ id: 'active', dayNumber: 1, startTime: '10:00', endTime: '11:00' }),
      makeStop({
        id: 'backup',
        dayNumber: 1,
        startTime: '11:15',
        endTime: '12:00',
        isBackup: true,
      }),
      makeStop({
        id: 'transit',
        dayNumber: 1,
        startTime: '11:00',
        endTime: '11:20',
        category: 'transit',
      }),
      makeStop({ id: 'next', dayNumber: 1, startTime: '11:30', endTime: '12:30' }),
    ];

    const statuses = computeLiveStopStatuses(stops, '2026-05-01', 3, now);
    expect(statuses.active).toEqual({ status: 'now' });
    expect(statuses.backup).toBeUndefined();
    expect(statuses.transit).toBeUndefined();
    expect(statuses.next).toEqual({ status: 'next', minutesUntil: 60 });
  });

  it('handles overnight stops carrying into the next day', () => {
    const now = new Date(2026, 4, 2, 0, 30);
    const stops: MapStopItem[] = [
      makeStop({ id: 'night', dayNumber: 1, startTime: '23:00', endTime: '01:00' }),
    ];
    const statuses = computeLiveStopStatuses(stops, '2026-05-01', 3, now);
    expect(statuses.night).toEqual({ status: 'now' });
  });

  it('formats minutes-until labels in Thai', () => {
    expect(formatMinutesUntilLabel(25)).toBe('อีก 25 น.');
    expect(formatMinutesUntilLabel(60)).toBe('อีก 1 ชม.');
    expect(formatMinutesUntilLabel(95)).toBe('อีก 1 ชม. 35 น.');
    expect(formatMinutesUntilLabel(0)).toBe('');
  });
});
