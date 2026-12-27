import type { MapStopItem, TripStop } from '../types/trip';
import { fromMinutes, toMinutes } from './dateTime';
import {
  detectStopHighlight,
  normalizeHotelKey,
  type StopHighlightType,
} from './stopHighlight';

export function findPairedHotelStop(
  targetStop: TripStop,
  allStops: MapStopItem[],
  targetType: 'checkin' | 'checkout'
): TripStop | null {
  const key = normalizeHotelKey(targetStop.placeName);
  if (!key) return null;
  const wantType = targetType === 'checkin' ? 'checkout' : 'checkin';
  const candidates = allStops
    .filter((s): s is TripStop => {
      if (s.id === targetStop.id || s.isBackup || s.category === 'transit') {
        return false;
      }
      if (normalizeHotelKey(s.placeName) !== key) return false;
      const hl = detectStopHighlight(s.placeName, s.notes);
      return hl?.type === wantType;
    })
    .sort((a, b) => {
      if (a.dayNumber !== b.dayNumber) return a.dayNumber - b.dayNumber;
      return (a.startTime || '').localeCompare(b.startTime || '');
    });

  if (candidates.length === 0) return null;
  if (wantType === 'checkout') {
    return (
      candidates.find((c) => c.dayNumber >= targetStop.dayNumber) ?? candidates[0]
    );
  }
  const prior = candidates.filter((c) => c.dayNumber <= targetStop.dayNumber);
  return prior.length > 0 ? prior[prior.length - 1] : candidates[0];
}

/**
 * Resolves collisions when adding a new stop with the same start time as an existing place,
 * advancing to the colliding place's end time (plus 30m for automatic travel when applicable).
 */
export function resolveNextAvailableSlot(
  dayStops: MapStopItem[],
  requestedStart: string,
  requestedEnd: string,
  isArriveHome = false,
  isSpotTime = false
): { startTime: string; endTime: string } {
  const rawDuration = toMinutes(requestedEnd) - toMinutes(requestedStart);
  const duration = isSpotTime ? 0 : rawDuration > 0 ? rawDuration : 60;

  const activeDayStops = !isArriveHome
    ? dayStops.filter(
        (s) =>
          s.category === 'transit' ||
          detectStopHighlight(s.placeName, s.notes)?.type !== 'arrive_home'
      )
    : dayStops;

  let candidateMins = toMinutes(requestedStart);
  let safety = 0;
  while (safety < 24) {
    const candidateStr = fromMinutes(candidateMins);
    const sameTimeStop = activeDayStops.find((s) => s.startTime === candidateStr);
    if (!sameTimeStop) {
      break;
    }
    const endMins = toMinutes(sameTimeStop.endTime);
    let bumped = endMins > candidateMins ? endMins : candidateMins + 60;
    if (!isArriveHome && sameTimeStop.category !== 'transit') {
      const bumpedStr = fromMinutes(bumped);
      const hasFollowingTransit = activeDayStops.some(
        (s) => s.category === 'transit' && s.startTime === bumpedStr
      );
      if (!hasFollowingTransit) {
        bumped += 30;
      }
    }
    candidateMins = bumped;
    if (candidateMins >= 23 * 60 + 59) {
      candidateMins = 23 * 60;
      break;
    }
    safety += 1;
  }

  const finalStart = fromMinutes(Math.min(23 * 60 + 45, candidateMins));
  const finalEnd = isSpotTime
    ? finalStart
    : fromMinutes(Math.min(23 * 60 + 59, candidateMins + duration));
  return { startTime: finalStart, endTime: finalEnd };
}

export function getSuggestedSlotForDay(
  allStops: MapStopItem[],
  day: number,
  highlightType: StopHighlightType | null = null
): { startTime: string; endTime: string } {
  const isStartTrip = highlightType === 'start_trip';
  const isArriveHome = highlightType === 'arrive_home';

  if (isStartTrip) {
    const firstPlace = allStops.find(
      (s) =>
        s.dayNumber === day &&
        !s.isBackup &&
        s.category !== 'transit' &&
        detectStopHighlight(s.placeName, s.notes)?.type !== 'arrive_home'
    );
    const startMins = firstPlace
      ? Math.max(0, toMinutes(firstPlace.startTime) - 30)
      : 8 * 60;
    const spot = fromMinutes(startMins);
    return { startTime: spot, endTime: spot };
  }

  const dayStops = allStops.filter((s) => {
    if (s.dayNumber !== day || s.isBackup) return false;
    if (!isArriveHome && s.category !== 'transit') {
      const hl = detectStopHighlight(s.placeName, s.notes);
      if (hl?.type === 'arrive_home') return false;
    }
    return true;
  });
  if (dayStops.length === 0) {
    if (isArriveHome) {
      return { startTime: '17:00', endTime: '17:00' };
    }
    return { startTime: '09:30', endTime: '11:00' };
  }
  const last = dayStops[dayStops.length - 1];
  const lastHighlight =
    last.category !== 'transit'
      ? detectStopHighlight(last.placeName, last.notes)
      : null;
  const needsAutoTravel = !(isArriveHome && lastHighlight?.type === 'start_trip');
  const offsetMins = needsAutoTravel ? 30 : 0;
  const nextStartMins = Math.min(23 * 60 + 45, toMinutes(last.endTime) + offsetMins);
  const startTime = fromMinutes(nextStartMins);
  const endTime = isArriveHome
    ? startTime
    : fromMinutes(Math.min(23 * 60 + 59, nextStartMins + 60));
  return resolveNextAvailableSlot(dayStops, startTime, endTime, isArriveHome, isArriveHome);
}
