import { describe, expect, it } from 'vitest';
import {
  findPairedHotelStop,
  getSuggestedSlotForDay,
  resolveNextAvailableSlot,
} from '../stopScheduling';
import type { TripStop } from '../../types/trip';

const makeStop = (overrides: Partial<TripStop>): TripStop => ({
  id: 'stp_1',
  tripId: 'trip_1',
  dayNumber: 1,
  startTime: '10:00',
  endTime: '11:00',
  placeName: 'Museum',
  formattedAddress: '',
  hasCoords: false,
  lat: 0,
  lng: 0,
  category: 'sightseeing',
  customPhotoUrl: '',
  hasUploadedPhoto: false,
  notes: '',
  createdByUid: 'u1',
  ...overrides,
});

describe('stopScheduling', () => {
  it('pairs matching hotel check-in and check-out stops by normalized name', () => {
    const checkIn = makeStop({
      id: 'in1',
      dayNumber: 1,
      startTime: '15:00',
      endTime: '16:00',
      placeName: 'Check-in · Hotel Sun',
      category: 'lodging',
    });
    const checkOut = makeStop({
      id: 'out1',
      dayNumber: 3,
      startTime: '10:00',
      endTime: '10:30',
      placeName: 'เช็คเอาท์ · hotel   sun',
      category: 'lodging',
    });
    const other = makeStop({
      id: 'other',
      dayNumber: 2,
      placeName: 'Check-out · Different Hotel',
      category: 'lodging',
    });

    const all = [checkIn, other, checkOut];
    expect(findPairedHotelStop(checkIn, all, 'checkin')?.id).toBe('out1');
    expect(findPairedHotelStop(checkOut, all, 'checkout')?.id).toBe('in1');
  });

  it('advances colliding start times past existing places plus auto-travel buffer', () => {
    const dayStops = [
      makeStop({ id: 'a', startTime: '09:30', endTime: '11:00' }),
    ];
    expect(resolveNextAvailableSlot(dayStops, '09:30', '10:30')).toEqual({
      startTime: '11:30',
      endTime: '12:30',
    });
  });

  it('suggests default and follow-up slots for empty and populated days', () => {
    expect(getSuggestedSlotForDay([], 1)).toEqual({
      startTime: '09:30',
      endTime: '11:00',
    });
    expect(getSuggestedSlotForDay([], 1, 'arrive_home')).toEqual({
      startTime: '17:00',
      endTime: '17:00',
    });
    const populated = [makeStop({ id: 'a', dayNumber: 1, startTime: '09:30', endTime: '11:00' })];
    expect(getSuggestedSlotForDay(populated, 1)).toEqual({
      startTime: '11:30',
      endTime: '12:30',
    });
  });
});
