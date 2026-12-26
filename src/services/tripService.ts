import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  clampString,
  DATE_PATTERN,
  db,
  generateSafeId,
  handleFirestoreError,
  ID_PATTERN,
  normalizeEmail,
  OperationType,
  TIME_PATTERN,
} from '../lib/firebase';
import { isValidPhotoDataUrl } from '../lib/imageUtils';
import { detectStopHighlight } from '../lib/stopHighlight';
import {
  formatTravelDuration,
  normalizeTransitHexColor,
  parseTravelStopTitle,
  type TravelMode,
} from '../lib/travelMeta';
import type {
  BudgetCurrency,
  ChecklistCategory,
  CoverPreset,
  ExpenseCategory,
  ExpenseSplitEntry,
  ExpenseSplitMethod,
  PlaceCategory,
  SavedLocation,
  SaveLocationInput,
  SharedTrip,
  SharedTripStop,
  StopPhoto,
  TransitLeg,
  TransitLegKind,
  Trip,
  TripBudgetSettings,
  TripChecklistItem,
  TripDayHeader,
  TripExpense,
  TripFlight,
  TripStop,
  TripWishlistItem,
} from '../types/trip';

export async function syncUserProfile(user: User): Promise<void> {
  if (!user.uid || !user.email) return;
  const path = `users/${user.uid}`;
  try {
    await setDoc(
      doc(db, 'users', user.uid),
      {
        uid: user.uid,
        email: normalizeEmail(user.email),
        displayName: clampString(user.displayName || user.email.split('@')[0] || 'Traveler', 120),
        photoURL: clampString(user.photoURL || '', 500),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeOwnedTrips(
  uid: string,
  onData: (trips: Trip[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'trips';
  const q = query(collection(db, path), where('ownerUid', '==', uid), limit(40));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: Trip[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Trip, 'id'>),
      }));
      rows.sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeSharedTrips(
  email: string,
  onData: (trips: Trip[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'trips';
  const normalized = normalizeEmail(email);
  const q = query(
    collection(db, path),
    where('sharedEmails', 'array-contains', normalized),
    limit(40)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: Trip[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Trip, 'id'>),
      }));
      rows.sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeTripStops(
  tripId: string,
  onData: (stops: TripStop[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `trips/${tripId}/stops`;
  const q = query(collection(db, 'trips', tripId, 'stops'), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: TripStop[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TripStop, 'id'>),
      }));
      rows.sort((a, b) => compareTripStopsChronologically(a, b));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeTripPhotos(
  tripId: string,
  onData: (photosByStopId: Record<string, string>) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `trips/${tripId}/photos`;
  const q = query(collection(db, 'trips', tripId, 'photos'), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, string> = {};
      snapshot.docs.forEach((d) => {
        const data = d.data() as Omit<StopPhoto, 'id'>;
        if (data.dataUrl) {
          map[d.id] = data.dataUrl;
        }
      });
      onData(map);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchTripPhotos(tripId: string): Promise<Record<string, string>> {
  const path = `trips/${tripId}/photos`;
  try {
    const q = query(collection(db, 'trips', tripId, 'photos'), limit(150));
    const snapshot = await getDocs(q);
    const map: Record<string, string> = {};
    snapshot.docs.forEach((d) => {
      const data = d.data() as Omit<StopPhoto, 'id'>;
      if (data.dataUrl) {
        map[d.id] = data.dataUrl;
      }
    });
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface CreateTripInput {
  title: string;
  destination: string;
  startDate: string;
  endDate: string;
  dayCount: number;
  coverPreset: CoverPreset;
  notes: string;
}

export async function createTrip(user: User, input: CreateTripInput): Promise<string> {
  if (!user.email) throw new Error('Verified Google account email required.');
  const tripId = generateSafeId('trip');
  const path = `trips/${tripId}`;

  const safeStartDate = DATE_PATTERN.test(input.startDate) ? input.startDate : '2026-12-10';
  const safeEndDate = DATE_PATTERN.test(input.endDate) ? input.endDate : safeStartDate;
  const safeDayCount = Math.min(30, Math.max(1, Math.round(input.dayCount)));

  try {
    await setDoc(doc(db, 'trips', tripId), {
      ownerUid: user.uid,
      ownerEmail: normalizeEmail(user.email),
      ownerName: clampString(user.displayName || user.email.split('@')[0] || 'Traveler', 120),
      title: clampString(input.title, 120) || 'Untitled Trip',
      destination: clampString(input.destination, 120) || 'Destination',
      startDate: safeStartDate,
      endDate: safeEndDate,
      dayCount: safeDayCount,
      coverPreset: input.coverPreset,
      notes: clampString(input.notes, 1000),
      sharedEmails: [],
      editorEmails: [],
      shareId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Automatically add Start Trip at top (Day 1) and End Trip at bottom (last day) with spot times
    const milestoneBatch = writeBatch(db);
    const startTripId = generateSafeId('stp');
    const endTripId = generateSafeId('stp');
    const endSpotTime = safeDayCount === 1 ? '09:00' : '17:00';
    milestoneBatch.set(doc(db, 'trips', tripId, 'stops', startTripId), {
      tripId,
      dayNumber: 1,
      startTime: '08:00',
      endTime: '08:00',
      placeName: 'Start Trip',
      formattedAddress: '',
      hasCoords: false,
      lat: 0,
      lng: 0,
      mapsUrl: '',
      category: 'sightseeing',
      customPhotoUrl: '',
      hasUploadedPhoto: false,
      notes: '',
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    milestoneBatch.set(doc(db, 'trips', tripId, 'stops', endTripId), {
      tripId,
      dayNumber: safeDayCount,
      startTime: endSpotTime,
      endTime: endSpotTime,
      placeName: 'End Trip',
      formattedAddress: '',
      hasCoords: false,
      lat: 0,
      lng: 0,
      mapsUrl: '',
      category: 'sightseeing',
      customPhotoUrl: '',
      hasUploadedPhoto: false,
      notes: '',
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await milestoneBatch.commit();

    return tripId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTripDetails(
  tripId: string,
  input: CreateTripInput,
  existingStops: TripStop[] = [],
  userUid = '',
  existingExpenses: TripExpense[] = []
): Promise<{ movedStopCount: number; movedExpenseCount: number }> {
  const path = `trips/${tripId}`;
  const safeStartDate = DATE_PATTERN.test(input.startDate) ? input.startDate : '2026-12-10';
  const safeEndDate = DATE_PATTERN.test(input.endDate) ? input.endDate : safeStartDate;
  const safeDayCount = Math.min(30, Math.max(1, Math.round(input.dayCount)));

  let movedStopCount = 0;
  let movedExpenseCount = 0;

  try {
    await updateDoc(doc(db, 'trips', tripId), {
      title: clampString(input.title, 120) || 'Untitled Trip',
      destination: clampString(input.destination, 120) || 'Destination',
      startDate: safeStartDate,
      endDate: safeEndDate,
      dayCount: safeDayCount,
      coverPreset: input.coverPreset,
      notes: clampString(input.notes, 1000),
      updatedAt: serverTimestamp(),
    });

    if (userUid && (existingStops.length > 0 || existingExpenses.length > 0)) {
      const endTripStop = existingStops.find(
        (s) =>
          s.category !== 'transit' &&
          detectStopHighlight(s.placeName, s.notes)?.type === 'arrive_home'
      );
      const overflowStops = existingStops.filter(
        (s) => s.dayNumber > safeDayCount && s.id !== endTripStop?.id
      );
      const overflowBackups = overflowStops.filter((s) => s.isBackup);
      const overflowRegular = overflowStops.filter((s) => !s.isBackup);
      const overflowExpenses = existingExpenses.filter(
        (e) => e.dayNumber > safeDayCount && ID_PATTERN.test(e.id)
      );

      const needMoveEndTrip = Boolean(endTripStop && endTripStop.dayNumber !== safeDayCount);
      const hasOverflow = overflowStops.length > 0 || overflowExpenses.length > 0;

      if (needMoveEndTrip || hasOverflow) {
        const batch = writeBatch(db);
        const handledStopUpdates = new Set<string>();
        const plans = [];

        if (needMoveEndTrip && endTripStop) {
          const oldDay = endTripStop.dayNumber;
          const oldDayRemaining = existingStops.filter(
            (s) =>
              s.dayNumber === oldDay &&
              s.id !== endTripStop.id &&
              !s.isBackup &&
              s.dayNumber <= safeDayCount
          );
          if (oldDay <= safeDayCount) {
            plans.push(
              buildReconciledDayPlan(oldDayRemaining, {
                tripId,
                dayNumber: oldDay,
                userUid,
                flowMode: 'full',
                anchorStartMins:
                  oldDayRemaining.length > 0
                    ? parseTimeMinutes(oldDayRemaining[0].startTime)
                    : undefined,
                existingIds: new Set(oldDayRemaining.map((s) => s.id)),
              })
            );
          }
        }

        const clampedRegular: TripStop[] = overflowRegular.map((s) => ({
          ...s,
          dayNumber: safeDayCount,
        }));
        const targetDayBase = existingStops.filter(
          (s) =>
            s.dayNumber === safeDayCount &&
            s.id !== endTripStop?.id &&
            !s.isBackup
        );
        const combinedTargetRegular = [...targetDayBase, ...clampedRegular];

        if (needMoveEndTrip && endTripStop) {
          const sortedTarget = sortDayStopsChronologically(combinedTargetRegular);
          const targetLast = sortedTarget[sortedTarget.length - 1] ?? null;
          const newStartMins = targetLast
            ? Math.min(23 * 60 + 59, parseTimeMinutes(targetLast.endTime) + 30)
            : 17 * 60;
          const spotTimeStr = formatTimeMinutes(newStartMins);
          const movedEndTrip: TripStop = {
            ...endTripStop,
            dayNumber: safeDayCount,
            startTime: spotTimeStr,
            endTime: spotTimeStr,
          };
          const newDayItems = sortDayStopsChronologically([
            ...combinedTargetRegular,
            movedEndTrip,
          ]);
          plans.push(
            buildReconciledDayPlan(newDayItems, {
              tripId,
              dayNumber: safeDayCount,
              userUid,
              flowMode: 'preserve-edits',
              existingIds: new Set(newDayItems.map((s) => s.id)),
            })
          );
        } else if (clampedRegular.length > 0) {
          const newDayItems = sortDayStopsChronologically(combinedTargetRegular);
          plans.push(
            buildReconciledDayPlan(newDayItems, {
              tripId,
              dayNumber: safeDayCount,
              userUid,
              flowMode: 'preserve-edits',
              existingIds: new Set(newDayItems.map((s) => s.id)),
            })
          );
        }

        for (const plan of plans) {
          for (const c of plan.creates) {
            batch.set(doc(db, 'trips', tripId, 'stops', c.id), {
              tripId,
              dayNumber: c.dayNumber,
              startTime: c.startTime,
              endTime: c.endTime,
              placeName: clampString(c.placeName, 160) || 'Unnamed Place',
              formattedAddress: clampString(c.formattedAddress, 300),
              hasCoords: Boolean(c.hasCoords),
              lat: c.hasCoords ? c.lat : 0,
              lng: c.hasCoords ? c.lng : 0,
              mapsUrl: clampString(c.mapsUrl || '', 1000),
              category: c.category,
              customPhotoUrl: clampString(c.customPhotoUrl, 600),
              hasUploadedPhoto: Boolean(c.hasUploadedPhoto),
              notes: clampString(c.notes, 600),
              isBackup: Boolean(c.isBackup),
              transitLegs: sanitizeTransitLegs(c.transitLegs),
              createdByUid: userUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          for (const u of plan.updates) {
            handledStopUpdates.add(u.id);
            batch.update(doc(db, 'trips', tripId, 'stops', u.id), {
              dayNumber: u.dayNumber,
              startTime: u.startTime,
              endTime: u.endTime,
              placeName: clampString(u.placeName, 160) || 'Unnamed Place',
              formattedAddress: clampString(u.formattedAddress, 300),
              transitLegs: sanitizeTransitLegs(u.transitLegs),
              updatedAt: serverTimestamp(),
            });
          }
          for (const delId of plan.deletes) {
            batch.delete(doc(db, 'trips', tripId, 'stops', delId));
          }
        }

        if (needMoveEndTrip && endTripStop && !handledStopUpdates.has(endTripStop.id)) {
          const targetLast = sortDayStopsChronologically(combinedTargetRegular).at(-1) ?? null;
          const fallbackMins = targetLast
            ? Math.min(23 * 60 + 59, parseTimeMinutes(targetLast.endTime) + 30)
            : 17 * 60;
          const spotTimeStr = formatTimeMinutes(fallbackMins);
          batch.update(doc(db, 'trips', tripId, 'stops', endTripStop.id), {
            dayNumber: safeDayCount,
            startTime: spotTimeStr,
            endTime: spotTimeStr,
            updatedAt: serverTimestamp(),
          });
        }

        for (const s of overflowRegular) {
          if (!handledStopUpdates.has(s.id)) {
            batch.update(doc(db, 'trips', tripId, 'stops', s.id), {
              dayNumber: safeDayCount,
              updatedAt: serverTimestamp(),
            });
          }
        }

        for (const b of overflowBackups) {
          batch.update(doc(db, 'trips', tripId, 'stops', b.id), {
            dayNumber: safeDayCount,
            updatedAt: serverTimestamp(),
          });
        }

        for (const exp of overflowExpenses) {
          batch.update(doc(db, 'trips', tripId, 'expenses', exp.id), {
            dayNumber: safeDayCount,
            updatedAt: serverTimestamp(),
          });
        }

        movedStopCount = overflowStops.length;
        movedExpenseCount = overflowExpenses.length;
        await batch.commit();
      }
    }

    return { movedStopCount, movedExpenseCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function ensureTripStartAndEndMilestones(
  tripId: string,
  dayCount: number,
  existingStops: TripStop[],
  userUid: string
): Promise<void> {
  if (!userUid) return;
  const safeDayCount = Math.min(30, Math.max(1, Math.round(dayCount)));
  const existingStartTrip =
    existingStops.find(
      (s) =>
        s.category !== 'transit' &&
        !s.isBackup &&
        detectStopHighlight(s.placeName, s.notes)?.type === 'start_trip'
    ) ?? null;
  const existingEndTrip =
    existingStops.find(
      (s) =>
        s.category !== 'transit' &&
        !s.isBackup &&
        detectStopHighlight(s.placeName, s.notes)?.type === 'arrive_home'
    ) ?? null;

  const workingStops = existingStops.map((s) => ({ ...s }));
  const daysNeedingReconcile = new Set<number>();

  if (!existingStartTrip) {
    const day1Stops = sortDayStopsChronologically(
      workingStops.filter((s) => s.dayNumber === 1 && !s.isBackup)
    );
    const firstPlace =
      day1Stops.find(
        (s) =>
          s.category !== 'transit' &&
          detectStopHighlight(s.placeName, s.notes)?.type !== 'arrive_home'
      ) ?? null;
    const startMins = firstPlace
      ? Math.max(0, parseTimeMinutes(firstPlace.startTime) - 30)
      : 8 * 60;
    const startStr = formatTimeMinutes(startMins);
    const startId = generateSafeId('stp');
    workingStops.push({
      id: startId,
      tripId,
      dayNumber: 1,
      startTime: startStr,
      endTime: startStr,
      placeName: 'Start Trip',
      formattedAddress: '',
      hasCoords: false,
      lat: 0,
      lng: 0,
      mapsUrl: '',
      category: 'sightseeing',
      customPhotoUrl: '',
      hasUploadedPhoto: false,
      notes: '',
      isBackup: false,
      transitLegs: [],
      createdByUid: userUid,
      createdAt: null,
      updatedAt: null,
    });
    daysNeedingReconcile.add(1);
  } else {
    if (existingStartTrip.startTime !== existingStartTrip.endTime) {
      const target = workingStops.find((s) => s.id === existingStartTrip.id);
      if (target) {
        target.endTime = target.startTime;
      }
      daysNeedingReconcile.add(existingStartTrip.dayNumber);
    }
    const startDayItems = sortDayStopsChronologically(
      workingStops.filter((s) => s.dayNumber === existingStartTrip.dayNumber && !s.isBackup)
    );
    const sIdx = startDayItems.findIndex((s) => s.id === existingStartTrip.id);
    const nextItem = sIdx >= 0 && sIdx + 1 < startDayItems.length ? startDayItems[sIdx + 1] : null;
    if (
      nextItem &&
      nextItem.category !== 'transit' &&
      detectStopHighlight(nextItem.placeName, nextItem.notes)?.type !== 'arrive_home'
    ) {
      daysNeedingReconcile.add(existingStartTrip.dayNumber);
    }
  }

  if (!existingEndTrip) {
    const lastDayStops = sortDayStopsChronologically(
      workingStops.filter((s) => s.dayNumber === safeDayCount && !s.isBackup)
    );
    let lastPlace: TripStop | null = null;
    for (let i = lastDayStops.length - 1; i >= 0; i -= 1) {
      if (lastDayStops[i].category !== 'transit') {
        lastPlace = lastDayStops[i];
        break;
      }
    }

    const lastHighlight = lastPlace
      ? detectStopHighlight(lastPlace.placeName, lastPlace.notes)
      : null;

    let endSpotStr = safeDayCount === 1 ? '09:00' : '17:00';
    if (lastPlace && lastHighlight?.type !== 'start_trip') {
      const lastEndMins = parseTimeMinutes(lastPlace.endTime);
      endSpotStr = formatTimeMinutes(Math.min(23 * 60 + 59, lastEndMins + 30));
    } else if (lastPlace && lastHighlight?.type === 'start_trip') {
      const sMins = parseTimeMinutes(lastPlace.startTime);
      endSpotStr = formatTimeMinutes(Math.min(23 * 60 + 59, sMins + 60));
    }

    const endId = generateSafeId('stp');
    workingStops.push({
      id: endId,
      tripId,
      dayNumber: safeDayCount,
      startTime: endSpotStr,
      endTime: endSpotStr,
      placeName: 'End Trip',
      formattedAddress: '',
      hasCoords: false,
      lat: 0,
      lng: 0,
      mapsUrl: '',
      category: 'sightseeing',
      customPhotoUrl: '',
      hasUploadedPhoto: false,
      notes: '',
      isBackup: false,
      transitLegs: [],
      createdByUid: userUid,
      createdAt: null,
      updatedAt: null,
    });
    daysNeedingReconcile.add(safeDayCount);
  } else {
    if (existingEndTrip.startTime !== existingEndTrip.endTime) {
      const target = workingStops.find((s) => s.id === existingEndTrip.id);
      if (target) {
        target.endTime = target.startTime;
      }
      daysNeedingReconcile.add(existingEndTrip.dayNumber);
    }
    const endDayItems = sortDayStopsChronologically(
      workingStops.filter((s) => s.dayNumber === existingEndTrip.dayNumber && !s.isBackup)
    );
    const eIdx = endDayItems.findIndex((s) => s.id === existingEndTrip.id);
    const prevItem = eIdx > 0 ? endDayItems[eIdx - 1] : null;
    if (
      prevItem &&
      prevItem.category !== 'transit' &&
      detectStopHighlight(prevItem.placeName, prevItem.notes)?.type !== 'start_trip'
    ) {
      daysNeedingReconcile.add(existingEndTrip.dayNumber);
    }
  }

  if (daysNeedingReconcile.size === 0) return;

  const existingIds = new Set(existingStops.map((s) => s.id));
  const path = `trips/${tripId}/stops`;
  try {
    const batch = writeBatch(db);
    let opCount = 0;

    for (const dayNum of daysNeedingReconcile) {
      const dayItems = sortDayStopsChronologically(
        workingStops.filter((s) => s.dayNumber === dayNum && !s.isBackup)
      );
      const plan = buildReconciledDayPlan(dayItems, {
        tripId,
        dayNumber: dayNum,
        userUid,
        flowMode: 'preserve-edits',
        existingIds,
      });

      const updatedById = new Set<string>();
      for (const c of plan.creates) {
        opCount += 1;
        batch.set(doc(db, 'trips', tripId, 'stops', c.id), {
          tripId,
          dayNumber: c.dayNumber,
          startTime: c.startTime,
          endTime: c.endTime,
          placeName: clampString(c.placeName, 160) || 'Unnamed Place',
          formattedAddress: clampString(c.formattedAddress, 300),
          hasCoords: Boolean(c.hasCoords),
          lat: c.hasCoords ? c.lat : 0,
          lng: c.hasCoords ? c.lng : 0,
          mapsUrl: clampString(c.mapsUrl || '', 1000),
          category: c.category,
          customPhotoUrl: clampString(c.customPhotoUrl, 600),
          hasUploadedPhoto: Boolean(c.hasUploadedPhoto),
          notes: clampString(c.notes, 600),
          isBackup: Boolean(c.isBackup),
          transitLegs: sanitizeTransitLegs(c.transitLegs),
          createdByUid: userUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const u of plan.updates) {
        updatedById.add(u.id);
        opCount += 1;
        batch.update(doc(db, 'trips', tripId, 'stops', u.id), {
          dayNumber: u.dayNumber,
          startTime: u.startTime,
          endTime: u.endTime,
          placeName: clampString(u.placeName, 160) || 'Unnamed Place',
          formattedAddress: clampString(u.formattedAddress, 300),
          mapsUrl: clampString(u.mapsUrl || '', 1000),
          transitLegs: sanitizeTransitLegs(u.transitLegs),
          updatedAt: serverTimestamp(),
        });
      }
      for (const delId of plan.deletes) {
        opCount += 1;
        batch.delete(doc(db, 'trips', tripId, 'stops', delId));
      }

      // Ensure spot-time normalization writes even if plan saw original workingStop with modified endTime
      for (const origCandidate of [existingStartTrip, existingEndTrip]) {
        if (
          origCandidate &&
          origCandidate.dayNumber === dayNum &&
          origCandidate.startTime !== origCandidate.endTime &&
          !updatedById.has(origCandidate.id)
        ) {
          const synced = workingStops.find((s) => s.id === origCandidate.id);
          if (synced) {
            opCount += 1;
            batch.update(doc(db, 'trips', tripId, 'stops', synced.id), {
              endTime: synced.startTime,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
    }

    if (opCount > 0) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTripCollaborators(
  tripId: string,
  sharedEmails: string[],
  editorEmails: string[],
  shareId: string
): Promise<void> {
  const path = `trips/${tripId}`;
  const cleanShared = Array.from(
    new Set(sharedEmails.map(normalizeEmail).filter((e) => e.length >= 3 && e.includes('@')))
  ).slice(0, 20);
  const cleanEditors = Array.from(
    new Set(editorEmails.map(normalizeEmail).filter((e) => cleanShared.includes(e)))
  ).slice(0, 20);
  const cleanShareId = ID_PATTERN.test(shareId) ? shareId.slice(0, 128) : '';

  try {
    await updateDoc(doc(db, 'trips', tripId), {
      sharedEmails: cleanShared,
      editorEmails: cleanEditors,
      shareId: cleanShareId,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTrip(
  tripId: string,
  stops: TripStop[],
  shareId?: string
): Promise<void> {
  const path = `trips/${tripId}`;
  try {
    if (stops.length > 0) {
      const stopBatch = writeBatch(db);
      for (const stop of stops) {
        stopBatch.delete(doc(db, 'trips', tripId, 'stops', stop.id));
      }
      await stopBatch.commit();
    }

    const photosSnap = await getDocs(query(collection(db, 'trips', tripId, 'photos'), limit(150)));
    if (!photosSnap.empty) {
      const photoBatch = writeBatch(db);
      photosSnap.docs.forEach((d) => photoBatch.delete(d.ref));
      await photoBatch.commit();
    }

    const expensesSnap = await getDocs(query(collection(db, 'trips', tripId, 'expenses'), limit(200)));
    if (!expensesSnap.empty) {
      const expenseBatch = writeBatch(db);
      expensesSnap.docs.forEach((d) => expenseBatch.delete(d.ref));
      await expenseBatch.commit();
    }

    const budgetSnap = await getDocs(
      query(collection(db, 'trips', tripId, 'budgetSettings'), limit(10))
    );
    if (!budgetSnap.empty) {
      const budgetBatch = writeBatch(db);
      budgetSnap.docs.forEach((d) => budgetBatch.delete(d.ref));
      await budgetBatch.commit();
    }

    const flightsSnap = await getDocs(
      query(collection(db, 'trips', tripId, 'flights'), limit(40))
    );
    if (!flightsSnap.empty) {
      const flightBatch = writeBatch(db);
      flightsSnap.docs.forEach((d) => flightBatch.delete(d.ref));
      await flightBatch.commit();
    }

    const dayHeadersSnap = await getDocs(
      query(collection(db, 'trips', tripId, 'dayHeaders'), limit(30))
    );
    if (!dayHeadersSnap.empty) {
      const dhBatch = writeBatch(db);
      dayHeadersSnap.docs.forEach((d) => dhBatch.delete(d.ref));
      await dhBatch.commit();
    }

    const wishlistSnap = await getDocs(
      query(collection(db, 'trips', tripId, 'wishlist'), limit(150))
    );
    if (!wishlistSnap.empty) {
      const wlBatch = writeBatch(db);
      wishlistSnap.docs.forEach((d) => wlBatch.delete(d.ref));
      await wlBatch.commit();
    }

    const checklistSnap = await getDocs(
      query(collection(db, 'trips', tripId, 'checklist'), limit(200))
    );
    if (!checklistSnap.empty) {
      const clBatch = writeBatch(db);
      checklistSnap.docs.forEach((d) => clBatch.delete(d.ref));
      await clBatch.commit();
    }

    if (shareId && ID_PATTERN.test(shareId)) {
      const sharedStopsSnap = await getDocs(
        query(collection(db, 'sharedTrips', shareId, 'stops'), limit(150))
      );
      if (!sharedStopsSnap.empty) {
        const sharedBatch = writeBatch(db);
        sharedStopsSnap.docs.forEach((d) => sharedBatch.delete(d.ref));
        await sharedBatch.commit();
      }
      const sharedPhotosSnap = await getDocs(
        query(collection(db, 'sharedTrips', shareId, 'photos'), limit(150))
      );
      if (!sharedPhotosSnap.empty) {
        const sharedPhotosBatch = writeBatch(db);
        sharedPhotosSnap.docs.forEach((d) => sharedPhotosBatch.delete(d.ref));
        await sharedPhotosBatch.commit();
      }
      await deleteDoc(doc(db, 'sharedTrips', shareId));
    }

    await deleteDoc(doc(db, 'trips', tripId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface UpsertStopInput {
  dayNumber: number;
  startTime: string;
  endTime: string;
  placeName: string;
  formattedAddress: string;
  hasCoords: boolean;
  lat: number;
  lng: number;
  mapsUrl?: string;
  category: PlaceCategory;
  customPhotoUrl: string;
  hasUploadedPhoto: boolean;
  uploadedPhotoDataUrl?: string | null;
  removeUploadedPhoto?: boolean;
  notes: string;
  openingHours?: string;
  isBackup?: boolean;
  transitLegs?: TransitLeg[];
}

const VALID_TRANSIT_KINDS = new Set<TransitLegKind>([
  'bus',
  'train',
  'subway',
  'tram',
  'ferry',
  'transit',
]);

export function sanitizeTransitLegs(legs?: TransitLeg[] | null): TransitLeg[] {
  if (!Array.isArray(legs) || legs.length === 0) return [];
  const clean: TransitLeg[] = [];
  for (const raw of legs) {
    if (!raw || typeof raw !== 'object') continue;
    const line = clampString(String(raw.line || ''), 80);
    if (!line) continue;
    const kind = VALID_TRANSIT_KINDS.has(raw.kind) ? raw.kind : 'transit';
    clean.push({
      kind,
      line,
      code: clampString(String(raw.code || ''), 24),
      lineColor: normalizeTransitHexColor(raw.lineColor),
      lineTextColor: normalizeTransitHexColor(raw.lineTextColor),
      departTime: clampString(String(raw.departTime || ''), 16),
      arriveTime: clampString(String(raw.arriveTime || ''), 16),
      departStop: clampString(String(raw.departStop || ''), 120),
      arriveStop: clampString(String(raw.arriveStop || ''), 120),
    });
    if (clean.length >= 8) break;
  }
  return clean;
}

function areTransitLegsEqual(a?: TransitLeg[] | null, b?: TransitLeg[] | null): boolean {
  const listA = sanitizeTransitLegs(a);
  const listB = sanitizeTransitLegs(b);
  if (listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i += 1) {
    const x = listA[i];
    const y = listB[i];
    if (
      x.kind !== y.kind ||
      x.line !== y.line ||
      (x.code || '') !== (y.code || '') ||
      (x.lineColor || '') !== (y.lineColor || '') ||
      (x.lineTextColor || '') !== (y.lineTextColor || '') ||
      x.departTime !== y.departTime ||
      x.arriveTime !== y.arriveTime ||
      x.departStop !== y.departStop ||
      x.arriveStop !== y.arriveStop
    ) {
      return false;
    }
  }
  return true;
}

function sanitizeStopFields(input: UpsertStopInput) {
  const safeDay = Math.min(30, Math.max(1, Math.round(input.dayNumber)));
  const safeStart = TIME_PATTERN.test(input.startTime) ? input.startTime : '09:00';
  const rawSafeEnd = TIME_PATTERN.test(input.endTime) ? input.endTime : '10:30';
  const cleanPlaceName = clampString(input.placeName, 160) || 'Unnamed Place';
  const cleanNotes = clampString(input.notes, 600);
  const hl =
    input.category !== 'transit'
      ? detectStopHighlight(cleanPlaceName, cleanNotes)
      : null;
  const isSpotMilestone = hl?.type === 'start_trip' || hl?.type === 'arrive_home';
  const safeEnd = isSpotMilestone ? safeStart : rawSafeEnd;
  const hasCoords = Boolean(input.hasCoords);
  const safeLat = hasCoords ? Math.min(90, Math.max(-90, Number(input.lat) || 0)) : 0;
  const safeLng = hasCoords ? Math.min(180, Math.max(-180, Number(input.lng) || 0)) : 0;

  return {
    dayNumber: safeDay,
    startTime: safeStart,
    endTime: safeEnd,
    placeName: cleanPlaceName,
    formattedAddress: clampString(input.formattedAddress, 300),
    hasCoords,
    lat: safeLat,
    lng: safeLng,
    mapsUrl: clampString(input.mapsUrl || '', 1000),
    category: input.category,
    customPhotoUrl: clampString(input.customPhotoUrl, 600),
    hasUploadedPhoto: Boolean(input.hasUploadedPhoto),
    notes: cleanNotes,
    openingHours: clampString(input.openingHours || '', 500),
    isBackup: input.category === 'transit' ? false : Boolean(input.isBackup),
    transitLegs: sanitizeTransitLegs(input.transitLegs),
  };
}

function makeLocalStopFromInput(
  id: string,
  tripId: string,
  userUid: string,
  clean: ReturnType<typeof sanitizeStopFields>
): TripStop {
  return {
    id,
    tripId,
    ...clean,
    createdByUid: userUid,
    createdAt: null,
    updatedAt: null,
  };
}

function isSkipTravelPair(prevPlace: TripStop, nextPlace: TripStop): boolean {
  const prevHl = detectStopHighlight(prevPlace.placeName, prevPlace.notes);
  const nextHl = detectStopHighlight(nextPlace.placeName, nextPlace.notes);
  return prevHl?.type === 'start_trip' && nextHl?.type === 'arrive_home';
}

type SortableStop = Pick<
  TripStop,
  'id' | 'dayNumber' | 'startTime' | 'endTime' | 'placeName' | 'notes' | 'category' | 'isBackup'
>;

export function compareTripStopsChronologically(a: SortableStop, b: SortableStop): number {
  if (a.dayNumber !== b.dayNumber) return a.dayNumber - b.dayNumber;
  const aHl =
    a.category !== 'transit' && !a.isBackup
      ? detectStopHighlight(a.placeName, a.notes)?.type
      : null;
  const bHl =
    b.category !== 'transit' && !b.isBackup
      ? detectStopHighlight(b.placeName, b.notes)?.type
      : null;
  if (aHl === 'start_trip' && bHl !== 'start_trip') return -1;
  if (bHl === 'start_trip' && aHl !== 'start_trip') return 1;
  if (aHl === 'arrive_home' && bHl !== 'arrive_home') return 1;
  if (bHl === 'arrive_home' && aHl !== 'arrive_home') return -1;

  const startDiff = parseTimeMinutes(a.startTime) - parseTimeMinutes(b.startTime);
  if (startDiff !== 0) return startDiff;

  // Within the same startTime: main places come before backup options, and non-transit before transit
  if (a.category === 'transit' && b.category !== 'transit') return 1;
  if (a.category !== 'transit' && b.category === 'transit') return -1;

  const aBackup = Boolean(a.isBackup);
  const bBackup = Boolean(b.isBackup);
  if (aBackup !== bBackup) return aBackup ? 1 : -1;

  const endDiff = parseTimeMinutes(a.endTime) - parseTimeMinutes(b.endTime);
  if (endDiff !== 0) return endDiff;

  return a.placeName.localeCompare(b.placeName);
}

function sortDayStopsChronologically(list: TripStop[]): TripStop[] {
  return [...list].sort((a, b) => compareTripStopsChronologically(a, b));
}

export interface ResolvedRouteMeta {
  durationMins: number;
  mapsUrl?: string;
  transitLegs?: TransitLeg[];
}

export type RouteDurationResolver = (
  fromStop: TripStop,
  toStop: TripStop,
  mode: TravelMode,
  dayNumber: number
) => Promise<ResolvedRouteMeta | null>;

function didStopLocationChange(
  orig: TripStop,
  next: ReturnType<typeof sanitizeStopFields>
): boolean {
  if (orig.hasCoords !== next.hasCoords) return true;
  if (
    next.hasCoords &&
    (Math.abs(orig.lat - next.lat) > 1e-6 || Math.abs(orig.lng - next.lng) > 1e-6)
  ) {
    return true;
  }
  if ((orig.formattedAddress || '').trim() !== (next.formattedAddress || '').trim()) {
    return true;
  }
  if ((orig.mapsUrl || '').trim() !== (next.mapsUrl || '').trim()) {
    return true;
  }
  if (orig.placeName.trim() !== next.placeName.trim()) {
    return true;
  }
  return false;
}

function isPublicTransitTravelMode(mode: TravelMode): boolean {
  return mode === 'Transit' || mode === 'Bus' || mode === 'Train';
}

async function resolveDurationsForDay(
  orderedItems: TripStop[],
  dayNumber: number,
  forceRecalcStopIds: Set<string>,
  resolveRouteDuration?: RouteDurationResolver,
  preferredTransitIds?: Set<string>,
  timeChangedStopIds?: Set<string>
): Promise<Map<string, ResolvedRouteMeta>> {
  const resolved = new Map<string, ResolvedRouteMeta>();
  if (!resolveRouteDuration || orderedItems.length === 0) {
    return resolved;
  }

  const placeIndices: number[] = [];
  orderedItems.forEach((item, idx) => {
    if (item.category !== 'transit' && !item.isBackup) {
      placeIndices.push(idx);
    }
  });

  const tasks: Array<Promise<void>> = [];

  for (let p = 0; p < placeIndices.length - 1; p += 1) {
    const idxA = placeIndices[p];
    const idxB = placeIndices[p + 1];
    const placeA = orderedItems[idxA];
    const placeB = orderedItems[idxB];

    if (isSkipTravelPair(placeA, placeB)) continue;

    const betweenTransits = orderedItems
      .slice(idxA + 1, idxB)
      .filter((s) => s.category === 'transit');

    let chosen = betweenTransits[0];
    if (betweenTransits.length > 0 && preferredTransitIds && preferredTransitIds.size > 0) {
      const preferred = betweenTransits.find((t) => preferredTransitIds.has(t.id));
      if (preferred) chosen = preferred;
    }

    const mode: TravelMode = chosen ? parseTravelStopTitle(chosen.placeName).mode : 'Car';
    if (mode === 'Flight') continue;

    const expectedTitle = clampString(
      `${mode}: ${placeA.placeName} → ${placeB.placeName}`,
      160
    );
    const isNewLeg = betweenTransits.length === 0;
    const neighborsChanged = Boolean(chosen && chosen.placeName !== expectedTitle);
    const endpointEdited =
      forceRecalcStopIds.has(placeA.id) || forceRecalcStopIds.has(placeB.id);
    const departureTimeChanged =
      isPublicTransitTravelMode(mode) && Boolean(timeChangedStopIds?.has(placeA.id));

    if (!isNewLeg && !neighborsChanged && !endpointEdited && !departureTimeChanged) {
      continue;
    }

    const pairKey = `${placeA.id}::${placeB.id}`;
    tasks.push(
      resolveRouteDuration(placeA, placeB, mode, dayNumber)
        .then((result) => {
          if (result && Number.isFinite(result.durationMins) && result.durationMins > 0) {
            resolved.set(pairKey, {
              durationMins: Math.max(5, Math.round(result.durationMins)),
              mapsUrl: result.mapsUrl,
              transitLegs: isPublicTransitTravelMode(mode)
                ? sanitizeTransitLegs(result.transitLegs)
                : [],
            });
          }
        })
        .catch(() => {
          // Preserve fallback time gap / 30m default if Google Maps routing is unavailable
        })
    );
  }

  await Promise.all(tasks);
  return resolved;
}

interface DayPlanResult {
  creates: TripStop[];
  updates: TripStop[];
  deletes: string[];
}

function buildReconciledDayPlan(
  orderedItems: TripStop[],
  options: {
    tripId: string;
    dayNumber: number;
    userUid: string;
    flowMode: 'full' | 'preserve-edits';
    anchorStartMins?: number;
    preferredTransitIds?: Set<string>;
    existingIds: Set<string>;
    resolvedDurationsByPair?: Map<string, ResolvedRouteMeta>;
  }
): DayPlanResult {
  const {
    tripId,
    dayNumber,
    userUid,
    flowMode,
    anchorStartMins,
    preferredTransitIds,
    existingIds,
    resolvedDurationsByPair,
  } = options;

  const creates: TripStop[] = [];
  const updates: TripStop[] = [];
  const deletes: string[] = [];

  if (orderedItems.length === 0) {
    return { creates, updates, deletes };
  }

  const placeIndices: number[] = [];
  orderedItems.forEach((item, idx) => {
    if (item.category !== 'transit' && !item.isBackup) {
      placeIndices.push(idx);
    }
  });

  if (placeIndices.length === 0) {
    for (const item of orderedItems) {
      if (existingIds.has(item.id)) {
        deletes.push(item.id);
      }
    }
    return { creates, updates, deletes };
  }

  // Delete leading transit stops before the first place
  for (let i = 0; i < placeIndices[0]; i += 1) {
    const leading = orderedItems[i];
    if (leading.category === 'transit' && existingIds.has(leading.id)) {
      deletes.push(leading.id);
    }
  }

  // Delete trailing transit stops after the last place
  for (let i = placeIndices[placeIndices.length - 1] + 1; i < orderedItems.length; i += 1) {
    const trailing = orderedItems[i];
    if (trailing.category === 'transit' && existingIds.has(trailing.id)) {
      deletes.push(trailing.id);
    }
  }

  // Build desired sequence [place0, (transit?), place1, (transit?), ...]
  interface PlannedEntry {
    stop: TripStop;
    isNew: boolean;
    structuralBoundary: boolean;
    durationUpdatedByMaps?: boolean;
    resolvedDurationMins?: number;
  }

  const planned: PlannedEntry[] = [];

  for (let p = 0; p < placeIndices.length; p += 1) {
    const idxA = placeIndices[p];
    const placeA = orderedItems[idxA];
    planned.push({
      stop: placeA,
      isNew: !existingIds.has(placeA.id),
      structuralBoundary: false,
    });

    if (p === placeIndices.length - 1) break;

    const idxB = placeIndices[p + 1];
    const placeB = orderedItems[idxB];
    const betweenTransits = orderedItems
      .slice(idxA + 1, idxB)
      .filter((s) => s.category === 'transit');

    if (isSkipTravelPair(placeA, placeB)) {
      for (const t of betweenTransits) {
        if (existingIds.has(t.id)) {
          deletes.push(t.id);
        }
      }
      if (betweenTransits.length > 0) {
        // Handled via structuralBoundary on the following place below
      }
      continue;
    }

    const resolved = resolvedDurationsByPair?.get(`${placeA.id}::${placeB.id}`);

    if (betweenTransits.length > 0) {
      let chosen = betweenTransits[0];
      if (preferredTransitIds && preferredTransitIds.size > 0) {
        const preferred = betweenTransits.find((t) => preferredTransitIds.has(t.id));
        if (preferred) chosen = preferred;
      }

      for (const t of betweenTransits) {
        if (t.id !== chosen.id && existingIds.has(t.id)) {
          deletes.push(t.id);
        }
      }

      const mode = parseTravelStopTitle(chosen.placeName).mode;
      const routeTitle = clampString(
        `${mode}: ${placeA.placeName} → ${placeB.placeName}`,
        160
      );
      const chosenStartMins = parseTimeMinutes(chosen.startTime);
      const nextEndStr = resolved
        ? formatTimeMinutes(Math.min(23 * 60 + 59, chosenStartMins + resolved.durationMins))
        : chosen.endTime;
      const nextMapsUrl = resolved?.mapsUrl
        ? clampString(resolved.mapsUrl, 1000)
        : chosen.mapsUrl || '';
      const nextDurationLabel = resolved
        ? formatTravelDuration(chosen.startTime, nextEndStr) || chosen.formattedAddress
        : chosen.formattedAddress;

      const nextTransitLegs = resolved
        ? isPublicTransitTravelMode(mode)
          ? sanitizeTransitLegs(resolved.transitLegs)
          : []
        : sanitizeTransitLegs(chosen.transitLegs);

      planned.push({
        stop: {
          ...chosen,
          placeName: routeTitle,
          endTime: nextEndStr,
          formattedAddress: nextDurationLabel,
          mapsUrl: nextMapsUrl,
          transitLegs: nextTransitLegs,
        },
        isNew: !existingIds.has(chosen.id),
        structuralBoundary: false,
        durationUpdatedByMaps: Boolean(resolved),
        resolvedDurationMins: resolved?.durationMins,
      });
    } else {
      const gap = parseTimeMinutes(placeB.startTime) - parseTimeMinutes(placeA.endTime);
      const durMins = resolved ? resolved.durationMins : gap >= 5 ? gap : 30;
      const startMins = parseTimeMinutes(placeA.endTime);
      const endMins = Math.min(23 * 60 + 59, startMins + durMins);
      const startStr = formatTimeMinutes(startMins);
      const endStr = formatTimeMinutes(endMins);
      const newTransit: TripStop = {
        id: generateSafeId('stp'),
        tripId,
        dayNumber,
        startTime: startStr,
        endTime: endStr,
        placeName: clampString(`Car: ${placeA.placeName} → ${placeB.placeName}`, 160),
        formattedAddress: formatTravelDuration(startStr, endStr) || `${durMins}m`,
        hasCoords: false,
        lat: 0,
        lng: 0,
        mapsUrl: clampString(resolved?.mapsUrl || '', 1000),
        category: 'transit',
        customPhotoUrl: '',
        hasUploadedPhoto: false,
        notes: '',
        isBackup: false,
        transitLegs: [],
        createdByUid: userUid,
        createdAt: null,
        updatedAt: null,
      };
      planned.push({
        stop: newTransit,
        isNew: true,
        structuralBoundary: true,
        durationUpdatedByMaps: Boolean(resolved),
        resolvedDurationMins: resolved?.durationMins,
      });
    }
  }

  // Also mark next place after a deleted forbidden transit as structuralBoundary
  for (let p = 0; p < placeIndices.length - 1; p += 1) {
    const idxA = placeIndices[p];
    const idxB = placeIndices[p + 1];
    const placeA = orderedItems[idxA];
    const placeB = orderedItems[idxB];
    const hadBetween = orderedItems
      .slice(idxA + 1, idxB)
      .some((s) => s.category === 'transit');
    if (hadBetween && isSkipTravelPair(placeA, placeB)) {
      const targetEntry = planned.find((e) => e.stop.id === placeB.id);
      if (targetEntry) {
        targetEntry.structuralBoundary = true;
      }
    }
  }

  const originalById = new Map<string, TripStop>();
  for (const item of orderedItems) {
    if (existingIds.has(item.id)) {
      originalById.set(item.id, item);
    }
  }

  if (flowMode === 'full') {
    let cursor = anchorStartMins ?? parseTimeMinutes(planned[0].stop.startTime);
    for (const entry of planned) {
      const entryHl =
        entry.stop.category !== 'transit'
          ? detectStopHighlight(entry.stop.placeName, entry.stop.notes)
          : null;
      const isSpotMilestone =
        entryHl?.type === 'start_trip' || entryHl?.type === 'arrive_home';
      const dur = isSpotMilestone
        ? 0
        : entry.resolvedDurationMins ??
          Math.max(
            entry.stop.category === 'transit' ? 5 : 0,
            parseTimeMinutes(entry.stop.endTime) - parseTimeMinutes(entry.stop.startTime)
          );
      const nextStartMins = Math.min(23 * 60 + 59, cursor);
      const nextEndMins = Math.min(23 * 60 + 59, nextStartMins + dur);
      const nextStart = formatTimeMinutes(nextStartMins);
      const nextEnd = formatTimeMinutes(nextEndMins);
      cursor = nextEndMins;

      const updatedStop: TripStop = {
        ...entry.stop,
        dayNumber,
        startTime: nextStart,
        endTime: nextEnd,
        formattedAddress:
          entry.stop.category === 'transit'
            ? formatTravelDuration(nextStart, nextEnd) || entry.stop.formattedAddress
            : entry.stop.formattedAddress,
      };

      if (entry.isNew) {
        creates.push(updatedStop);
      } else {
        const orig = originalById.get(updatedStop.id);
        if (
          !orig ||
          orig.dayNumber !== updatedStop.dayNumber ||
          orig.startTime !== updatedStop.startTime ||
          orig.endTime !== updatedStop.endTime ||
          orig.placeName !== updatedStop.placeName ||
          orig.formattedAddress !== updatedStop.formattedAddress ||
          (orig.mapsUrl || '') !== (updatedStop.mapsUrl || '') ||
          !areTransitLegsEqual(orig.transitLegs, updatedStop.transitLegs)
        ) {
          updates.push(updatedStop);
        }
      }
    }
  } else {
    let pushedCursor: number | null = null;
    for (let i = 0; i < planned.length; i += 1) {
      const entry = planned[i];
      const prevEntry = i > 0 ? planned[i - 1] : null;
      const entryHl =
        entry.stop.category !== 'transit'
          ? detectStopHighlight(entry.stop.placeName, entry.stop.notes)
          : null;
      const isSpotMilestone =
        entryHl?.type === 'start_trip' || entryHl?.type === 'arrive_home';
      let nextStart = entry.stop.startTime;
      let nextEnd = isSpotMilestone ? entry.stop.startTime : entry.stop.endTime;

      if (entry.stop.category === 'transit' && entry.isNew && prevEntry) {
        const prevEndMins = parseTimeMinutes(prevEntry.stop.endTime);
        const nextEntry = i + 1 < planned.length ? planned[i + 1] : null;
        const nextStartMins = nextEntry ? parseTimeMinutes(nextEntry.stop.startTime) : prevEndMins;
        const gap = nextStartMins - prevEndMins;
        const durMins = entry.resolvedDurationMins ?? (gap >= 5 ? gap : 30);
        const tStartMins = Math.min(23 * 60 + 59, prevEndMins);
        const tEndMins = Math.min(23 * 60 + 59, tStartMins + durMins);
        nextStart = formatTimeMinutes(tStartMins);
        nextEnd = formatTimeMinutes(tEndMins);
        if (entry.durationUpdatedByMaps || gap < 5) {
          pushedCursor = tEndMins;
        }
      } else if (entry.stop.category === 'transit' && entry.durationUpdatedByMaps && prevEntry) {
        const durMins =
          entry.resolvedDurationMins ??
          Math.max(
            5,
            parseTimeMinutes(entry.stop.endTime) - parseTimeMinutes(entry.stop.startTime)
          );
        const prevEndMins = parseTimeMinutes(prevEntry.stop.endTime);
        const tStartMins = Math.min(23 * 60 + 59, prevEndMins);
        const tEndMins = Math.min(23 * 60 + 59, tStartMins + durMins);
        nextStart = formatTimeMinutes(tStartMins);
        nextEnd = formatTimeMinutes(tEndMins);
        pushedCursor = tEndMins;
      } else if (entryHl?.type === 'arrive_home' && prevEntry) {
        const prevEndMins = parseTimeMinutes(prevEntry.stop.endTime);
        const currStartMins = parseTimeMinutes(entry.stop.startTime);
        if (pushedCursor !== null || entry.structuralBoundary || currStartMins < prevEndMins) {
          const sStart = Math.min(23 * 60 + 59, pushedCursor ?? prevEndMins);
          nextStart = formatTimeMinutes(sStart);
          nextEnd = nextStart;
          pushedCursor = sStart;
        } else {
          nextEnd = nextStart;
        }
      } else if (entry.structuralBoundary && prevEntry) {
        const dur = isSpotMilestone
          ? 0
          : Math.max(
              0,
              parseTimeMinutes(entry.stop.endTime) - parseTimeMinutes(entry.stop.startTime)
            );
        const prevEndMins = parseTimeMinutes(prevEntry.stop.endTime);
        const sStart = Math.min(23 * 60 + 59, prevEndMins);
        const sEnd = Math.min(23 * 60 + 59, sStart + dur);
        nextStart = formatTimeMinutes(sStart);
        nextEnd = formatTimeMinutes(sEnd);
        pushedCursor = sEnd;
      } else if (pushedCursor !== null) {
        const dur = isSpotMilestone
          ? 0
          : Math.max(
              entry.stop.category === 'transit' ? 5 : 0,
              parseTimeMinutes(entry.stop.endTime) - parseTimeMinutes(entry.stop.startTime)
            );
        const sStart = Math.min(23 * 60 + 59, pushedCursor);
        const sEnd = Math.min(23 * 60 + 59, sStart + dur);
        nextStart = formatTimeMinutes(sStart);
        nextEnd = formatTimeMinutes(sEnd);
        pushedCursor = sEnd;
      }

      const updatedStop: TripStop = {
        ...entry.stop,
        dayNumber,
        startTime: nextStart,
        endTime: nextEnd,
        formattedAddress:
          entry.stop.category === 'transit'
            ? formatTravelDuration(nextStart, nextEnd) || entry.stop.formattedAddress
            : entry.stop.formattedAddress,
      };
      entry.stop = updatedStop;

      if (entry.isNew) {
        creates.push(updatedStop);
      } else {
        const orig = originalById.get(updatedStop.id);
        if (
          !orig ||
          orig.dayNumber !== updatedStop.dayNumber ||
          orig.startTime !== updatedStop.startTime ||
          orig.endTime !== updatedStop.endTime ||
          orig.placeName !== updatedStop.placeName ||
          orig.formattedAddress !== updatedStop.formattedAddress ||
          (orig.mapsUrl || '') !== (updatedStop.mapsUrl || '') ||
          !areTransitLegsEqual(orig.transitLegs, updatedStop.transitLegs)
        ) {
          updates.push(updatedStop);
        }
      }
    }
  }

  return { creates, updates, deletes };
}

export interface AddTripStopOptions {
  insertBetween?: {
    afterStopId?: string | null;
    beforeStopId?: string | null;
  };
}

export async function addTripStop(
  tripId: string,
  userUid: string,
  input: UpsertStopInput,
  existingStops: TripStop[] = [],
  resolveRouteDuration?: RouteDurationResolver,
  options?: AddTripStopOptions
): Promise<string> {
  const stopId = generateSafeId('stp');
  const path = `trips/${tripId}/stops/${stopId}`;
  const validUpload =
    input.uploadedPhotoDataUrl && isValidPhotoDataUrl(input.uploadedPhotoDataUrl)
      ? input.uploadedPhotoDataUrl
      : null;

  const clean = sanitizeStopFields({
    ...input,
    hasUploadedPhoto: Boolean(validUpload),
  });

  try {
    if (clean.isBackup) {
      await setDoc(doc(db, 'trips', tripId, 'stops', stopId), {
        tripId,
        ...clean,
        createdByUid: userUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (validUpload) {
        await setDoc(doc(db, 'trips', tripId, 'photos', stopId), {
          tripId,
          stopId,
          dataUrl: validUpload,
          updatedAt: serverTimestamp(),
        });
      }

      return stopId;
    }

    const newStop = makeLocalStopFromInput(stopId, tripId, userUid, clean);
    const sameDayExisting = existingStops.filter(
      (s) => s.dayNumber === clean.dayNumber && !s.isBackup
    );
    const existingIds = new Set(sameDayExisting.map((s) => s.id));

    const insertBetween = options?.insertBetween;
    let combinedDay: TripStop[];
    let flowMode: 'full' | 'preserve-edits' = 'preserve-edits';
    let anchorStartMins: number | undefined;

    const removedTransitIds: string[] = [];

    if (insertBetween && (insertBetween.afterStopId || insertBetween.beforeStopId) && sameDayExisting.length > 0) {
      const sortedDay = sortDayStopsChronologically(sameDayExisting);
      const afterIdx = insertBetween.afterStopId
        ? sortedDay.findIndex((s) => s.id === insertBetween.afterStopId)
        : -1;
      const beforeIdx = insertBetween.beforeStopId
        ? sortedDay.findIndex((s) => s.id === insertBetween.beforeStopId)
        : -1;

      const working = [...sortedDay];
      // Remove any existing transit rows sitting between the anchor pair so new legs generate cleanly
      // (and record their IDs so they are deleted from Firestore in the same batch)
      if (afterIdx >= 0 && beforeIdx > afterIdx + 1) {
        for (let i = beforeIdx - 1; i > afterIdx; i -= 1) {
          if (working[i].category === 'transit') {
            removedTransitIds.push(working[i].id);
            working.splice(i, 1);
          }
        }
      }

      let insertIdx: number;
      if (insertBetween.afterStopId) {
        const curAfterIdx = working.findIndex((s) => s.id === insertBetween.afterStopId);
        insertIdx = curAfterIdx >= 0 ? curAfterIdx + 1 : working.length;
      } else {
        const curBeforeIdx = working.findIndex((s) => s.id === insertBetween.beforeStopId);
        insertIdx = curBeforeIdx >= 0 ? curBeforeIdx : 0;
      }

      const startTripIdx = working.findIndex(
        (s) =>
          s.category !== 'transit' &&
          detectStopHighlight(s.placeName, s.notes)?.type === 'start_trip'
      );
      if (startTripIdx >= 0 && insertIdx <= startTripIdx) {
        insertIdx = startTripIdx + 1;
      }
      const arriveHomeIdx = working.findIndex(
        (s) =>
          s.category !== 'transit' &&
          detectStopHighlight(s.placeName, s.notes)?.type === 'arrive_home'
      );
      if (arriveHomeIdx >= 0 && insertIdx > arriveHomeIdx) {
        insertIdx = arriveHomeIdx;
      }

      working.splice(insertIdx, 0, newStop);
      combinedDay = working;
      flowMode = 'full';
      anchorStartMins =
        insertIdx === 0
          ? parseTimeMinutes(newStop.startTime)
          : parseTimeMinutes(working[0].startTime);
    } else {
      combinedDay = sortDayStopsChronologically([...sameDayExisting, newStop]);
    }

    const resolvedDurationsByPair = await resolveDurationsForDay(
      combinedDay,
      clean.dayNumber,
      new Set([stopId]),
      resolveRouteDuration
    );
    const plan = buildReconciledDayPlan(combinedDay, {
      tripId,
      dayNumber: clean.dayNumber,
      userUid,
      flowMode,
      anchorStartMins,
      existingIds,
      resolvedDurationsByPair,
    });

    const allDeletes = Array.from(new Set([...plan.deletes, ...removedTransitIds]));
    const createdNew = plan.creates.find((s) => s.id === stopId) ?? newStop;
    const otherCreates = plan.creates.filter((s) => s.id !== stopId);

    if (
      otherCreates.length === 0 &&
      plan.updates.length === 0 &&
      allDeletes.length === 0
    ) {
      await setDoc(doc(db, 'trips', tripId, 'stops', stopId), {
        tripId,
        ...clean,
        startTime: createdNew.startTime,
        endTime: createdNew.endTime,
        createdByUid: userUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const batch = writeBatch(db);
      for (const c of plan.creates) {
        batch.set(doc(db, 'trips', tripId, 'stops', c.id), {
          tripId,
          dayNumber: c.dayNumber,
          startTime: c.startTime,
          endTime: c.endTime,
          placeName: clampString(c.placeName, 160) || 'Unnamed Place',
          formattedAddress: clampString(c.formattedAddress, 300),
          hasCoords: Boolean(c.hasCoords),
          lat: c.hasCoords ? c.lat : 0,
          lng: c.hasCoords ? c.lng : 0,
          mapsUrl: clampString(c.mapsUrl || '', 1000),
          category: c.category,
          customPhotoUrl: clampString(c.customPhotoUrl, 600),
          hasUploadedPhoto: Boolean(c.hasUploadedPhoto),
          notes: clampString(c.notes, 600),
          isBackup: Boolean(c.isBackup),
          transitLegs: sanitizeTransitLegs(c.transitLegs),
          createdByUid: userUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const u of plan.updates) {
        batch.update(doc(db, 'trips', tripId, 'stops', u.id), {
          dayNumber: u.dayNumber,
          startTime: u.startTime,
          endTime: u.endTime,
          placeName: clampString(u.placeName, 160) || 'Unnamed Place',
          formattedAddress: clampString(u.formattedAddress, 300),
          mapsUrl: clampString(u.mapsUrl || '', 1000),
          transitLegs: sanitizeTransitLegs(u.transitLegs),
          updatedAt: serverTimestamp(),
        });
      }
      for (const delId of allDeletes) {
        batch.delete(doc(db, 'trips', tripId, 'stops', delId));
      }
      const changedMainPairs = collectChangedMainStopPairs(
        existingStops,
        plan.updates,
        new Set(allDeletes)
      );
      syncBackupsForMainTimeChanges(batch, tripId, existingStops, changedMainPairs);
      await batch.commit();
    }

    if (validUpload) {
      await setDoc(doc(db, 'trips', tripId, 'photos', stopId), {
        tripId,
        stopId,
        dataUrl: validUpload,
        updatedAt: serverTimestamp(),
      });
    }

    return stopId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTripStop(
  tripId: string,
  stopId: string,
  input: UpsertStopInput,
  shifts: TravelStopShiftUpdate[] = [],
  existingStops: TripStop[] = [],
  userUid = '',
  resolveRouteDuration?: RouteDurationResolver
): Promise<void> {
  const path = `trips/${tripId}/stops/${stopId}`;
  const validUpload =
    input.uploadedPhotoDataUrl && isValidPhotoDataUrl(input.uploadedPhotoDataUrl)
      ? input.uploadedPhotoDataUrl
      : null;

  const nextHasUploadedPhoto = input.removeUploadedPhoto
    ? false
    : validUpload
      ? true
      : Boolean(input.hasUploadedPhoto);

  const clean = sanitizeStopFields({
    ...input,
    hasUploadedPhoto: nextHasUploadedPhoto,
  });

  try {
    const orig = existingStops.find((s) => s.id === stopId) ?? null;

    if (orig && orig.isBackup && clean.isBackup) {
      await updateDoc(doc(db, 'trips', tripId, 'stops', stopId), {
        ...clean,
        updatedAt: serverTimestamp(),
      });
    } else if (existingStops.length > 0 && orig && userUid) {
      const shiftMap = new Map(shifts.map((s) => [s.id, s]));
      const updatedInMemory: TripStop[] = existingStops.map((s) => {
        if (s.id === stopId) {
          return {
            ...s,
            ...clean,
          };
        }
        if (s.isBackup) return s;
        const sh = shiftMap.get(s.id);
        if (sh) {
          return {
            ...s,
            startTime: TIME_PATTERN.test(sh.startTime) ? sh.startTime : s.startTime,
            endTime: TIME_PATTERN.test(sh.endTime) ? sh.endTime : s.endTime,
          };
        }
        return s;
      });

      const affectedDays = Array.from(
        new Set([orig.dayNumber, clean.dayNumber])
      );
      const locationChanged = didStopLocationChange(orig, clean);
      const timeChanged =
        orig.dayNumber !== clean.dayNumber ||
        orig.startTime !== clean.startTime ||
        orig.endTime !== clean.endTime ||
        Boolean(orig.isBackup) !== Boolean(clean.isBackup);
      const forceRecalcStopIds =
        !clean.isBackup && (locationChanged || orig.isBackup)
          ? new Set([stopId])
          : new Set<string>();
      const timeChangedStopIds =
        !clean.isBackup && timeChanged ? new Set([stopId]) : new Set<string>();

      const batch = writeBatch(db);
      let editedStopHandledInPlan = false;
      const alreadyWrittenIds = new Set<string>();
      const deletedIds = new Set<string>();

      for (const d of affectedDays) {
        const dayBefore = existingStops.filter((s) => s.dayNumber === d && !s.isBackup);
        const dayItems = sortDayStopsChronologically(
          updatedInMemory.filter((s) => s.dayNumber === d && !s.isBackup)
        );
        const existingIds = new Set(dayItems.map((s) => s.id));
        const movedOutOfThisDay =
          (d !== clean.dayNumber || Boolean(clean.isBackup)) && !orig.isBackup;
        const resolvedDurationsByPair = await resolveDurationsForDay(
          dayItems,
          d,
          forceRecalcStopIds,
          resolveRouteDuration,
          undefined,
          timeChangedStopIds
        );
        const plan = buildReconciledDayPlan(dayItems, {
          tripId,
          dayNumber: d,
          userUid,
          flowMode: movedOutOfThisDay ? 'full' : 'preserve-edits',
          anchorStartMins:
            movedOutOfThisDay && dayBefore.length > 0
              ? parseTimeMinutes(dayBefore[0].startTime)
              : undefined,
          existingIds,
          resolvedDurationsByPair,
        });

        for (const c of plan.creates) {
          batch.set(doc(db, 'trips', tripId, 'stops', c.id), {
            tripId,
            dayNumber: c.dayNumber,
            startTime: c.startTime,
            endTime: c.endTime,
            placeName: clampString(c.placeName, 160) || 'Unnamed Place',
            formattedAddress: clampString(c.formattedAddress, 300),
            hasCoords: Boolean(c.hasCoords),
            lat: c.hasCoords ? c.lat : 0,
            lng: c.hasCoords ? c.lng : 0,
            mapsUrl: clampString(c.mapsUrl || '', 1000),
            category: c.category,
            customPhotoUrl: clampString(c.customPhotoUrl, 600),
            hasUploadedPhoto: Boolean(c.hasUploadedPhoto),
            notes: clampString(c.notes, 600),
            isBackup: Boolean(c.isBackup),
            transitLegs: sanitizeTransitLegs(c.transitLegs),
            createdByUid: userUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        for (const u of plan.updates) {
          alreadyWrittenIds.add(u.id);
          if (u.id === stopId) {
            editedStopHandledInPlan = true;
            batch.update(doc(db, 'trips', tripId, 'stops', stopId), {
              ...clean,
              dayNumber: u.dayNumber,
              startTime: u.startTime,
              endTime: u.endTime,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.update(doc(db, 'trips', tripId, 'stops', u.id), {
              dayNumber: u.dayNumber,
              startTime: u.startTime,
              endTime: u.endTime,
              placeName: clampString(u.placeName, 160) || 'Unnamed Place',
              formattedAddress: clampString(u.formattedAddress, 300),
              mapsUrl: clampString(u.mapsUrl || '', 1000),
              transitLegs: sanitizeTransitLegs(u.transitLegs),
              updatedAt: serverTimestamp(),
            });
          }
        }

        for (const delId of plan.deletes) {
          deletedIds.add(delId);
          batch.delete(doc(db, 'trips', tripId, 'stops', delId));
        }
      }

      if (!editedStopHandledInPlan && !deletedIds.has(stopId)) {
        batch.update(doc(db, 'trips', tripId, 'stops', stopId), {
          ...clean,
          updatedAt: serverTimestamp(),
        });
      }

      const updatedMainById = new Map<string, { dayNumber: number; startTime: string; endTime: string }>();
      for (const shift of shifts) {
        if (alreadyWrittenIds.has(shift.id) || deletedIds.has(shift.id)) continue;
        const safeStart = TIME_PATTERN.test(shift.startTime) ? shift.startTime : '09:00';
        const safeEnd = TIME_PATTERN.test(shift.endTime) ? shift.endTime : '10:00';
        const origShift = existingStops.find((s) => s.id === shift.id);
        batch.update(doc(db, 'trips', tripId, 'stops', shift.id), {
          startTime: safeStart,
          endTime: safeEnd,
          updatedAt: serverTimestamp(),
        });
        if (origShift) {
          updatedMainById.set(shift.id, {
            dayNumber: origShift.dayNumber,
            startTime: safeStart,
            endTime: safeEnd,
          });
        }
      }

      if (alreadyWrittenIds.has(stopId) && !clean.isBackup && !orig.isBackup) {
        // Handled via planUpdates below
      } else if (!deletedIds.has(stopId) && !clean.isBackup && !orig.isBackup) {
        updatedMainById.set(stopId, {
          dayNumber: clean.dayNumber,
          startTime: clean.startTime,
          endTime: clean.endTime,
        });
      }

      const changedMainPairs = collectChangedMainStopPairs(
        existingStops,
        Array.from(updatedMainById.entries()).map(([id, vals]) => ({ id, ...vals })),
        deletedIds
      );
      // Also include any stops updated directly by the day plans
      for (const uId of alreadyWrittenIds) {
        if (deletedIds.has(uId)) continue;
        const origItem = existingStops.find((s) => s.id === uId);
        const memItem = updatedInMemory.find((s) => s.id === uId);
        if (!origItem || !memItem) continue;
        if (origItem.category === 'transit' || origItem.isBackup) continue;
        if (
          !changedMainPairs.some((p) => p.orig.id === uId) &&
          (origItem.dayNumber !== memItem.dayNumber || origItem.startTime !== memItem.startTime)
        ) {
          changedMainPairs.push({ orig: origItem, next: memItem });
        }
      }
      syncBackupsForMainTimeChanges(batch, tripId, existingStops, changedMainPairs);

      await batch.commit();
    } else if (shifts.length > 0) {
      const batch = writeBatch(db);
      batch.update(doc(db, 'trips', tripId, 'stops', stopId), {
        ...clean,
        updatedAt: serverTimestamp(),
      });
      for (const shift of shifts) {
        const safeStart = TIME_PATTERN.test(shift.startTime) ? shift.startTime : '09:00';
        const safeEnd = TIME_PATTERN.test(shift.endTime) ? shift.endTime : '10:00';
        batch.update(doc(db, 'trips', tripId, 'stops', shift.id), {
          startTime: safeStart,
          endTime: safeEnd,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'trips', tripId, 'stops', stopId), {
        ...clean,
        updatedAt: serverTimestamp(),
      });
    }

    const photoRef = doc(db, 'trips', tripId, 'photos', stopId);
    if (validUpload) {
      const existingPhoto = await getDoc(photoRef);
      if (existingPhoto.exists()) {
        await updateDoc(photoRef, {
          dataUrl: validUpload,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(photoRef, {
          tripId,
          stopId,
          dataUrl: validUpload,
          updatedAt: serverTimestamp(),
        });
      }
    } else if (input.removeUploadedPhoto) {
      await deleteDoc(photoRef);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTripStop(
  tripId: string,
  stopId: string,
  existingStops: TripStop[] = [],
  userUid = '',
  resolveRouteDuration?: RouteDurationResolver
): Promise<void> {
  const path = `trips/${tripId}/stops/${stopId}`;
  try {
    const target = existingStops.find((s) => s.id === stopId) ?? null;

    if (target && target.category !== 'transit' && !target.isBackup && userUid) {
      const remainingDay = sortDayStopsChronologically(
        existingStops.filter(
          (s) => s.dayNumber === target.dayNumber && s.id !== stopId && !s.isBackup
        )
      );
      const remainingPlaces = remainingDay.filter((s) => s.category !== 'transit');
      const existingIds = new Set(remainingDay.map((s) => s.id));
      const resolvedDurationsByPair = await resolveDurationsForDay(
        remainingDay,
        target.dayNumber,
        new Set<string>(),
        resolveRouteDuration
      );
      const plan = buildReconciledDayPlan(remainingDay, {
        tripId,
        dayNumber: target.dayNumber,
        userUid,
        flowMode: 'full',
        anchorStartMins:
          remainingPlaces.length > 0
            ? parseTimeMinutes(remainingPlaces[0].startTime)
            : undefined,
        existingIds,
        resolvedDurationsByPair,
      });

      const batch = writeBatch(db);
      batch.delete(doc(db, 'trips', tripId, 'stops', stopId));
      batch.delete(doc(db, 'trips', tripId, 'photos', stopId));

      for (const c of plan.creates) {
        batch.set(doc(db, 'trips', tripId, 'stops', c.id), {
          tripId,
          dayNumber: c.dayNumber,
          startTime: c.startTime,
          endTime: c.endTime,
          placeName: clampString(c.placeName, 160) || 'Unnamed Place',
          formattedAddress: clampString(c.formattedAddress, 300),
          hasCoords: Boolean(c.hasCoords),
          lat: c.hasCoords ? c.lat : 0,
          lng: c.hasCoords ? c.lng : 0,
          mapsUrl: clampString(c.mapsUrl || '', 1000),
          category: c.category,
          customPhotoUrl: clampString(c.customPhotoUrl, 600),
          hasUploadedPhoto: Boolean(c.hasUploadedPhoto),
          notes: clampString(c.notes, 600),
          isBackup: Boolean(c.isBackup),
          transitLegs: sanitizeTransitLegs(c.transitLegs),
          createdByUid: userUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const u of plan.updates) {
        batch.update(doc(db, 'trips', tripId, 'stops', u.id), {
          dayNumber: u.dayNumber,
          startTime: u.startTime,
          endTime: u.endTime,
          placeName: clampString(u.placeName, 160) || 'Unnamed Place',
          formattedAddress: clampString(u.formattedAddress, 300),
          mapsUrl: clampString(u.mapsUrl || '', 1000),
          transitLegs: sanitizeTransitLegs(u.transitLegs),
          updatedAt: serverTimestamp(),
        });
      }
      for (const delId of plan.deletes) {
        batch.delete(doc(db, 'trips', tripId, 'stops', delId));
      }
      const changedMainPairs = collectChangedMainStopPairs(
        existingStops,
        plan.updates,
        new Set([...plan.deletes, stopId])
      );
      syncBackupsForMainTimeChanges(batch, tripId, existingStops, changedMainPairs);
      await batch.commit();
      return;
    }

    await deleteDoc(doc(db, 'trips', tripId, 'stops', stopId));
    await deleteDoc(doc(db, 'trips', tripId, 'photos', stopId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function swapTripStopTimes(
  tripId: string,
  stopA: Pick<TripStop, 'id' | 'dayNumber' | 'startTime' | 'endTime'>,
  stopB: Pick<TripStop, 'id' | 'dayNumber' | 'startTime' | 'endTime'>
): Promise<void> {
  if (stopA.id === stopB.id) return;
  const path = `trips/${tripId}/stops/${stopA.id}`;
  const safeADay = Math.min(30, Math.max(1, Math.round(stopA.dayNumber)));
  const safeBDay = Math.min(30, Math.max(1, Math.round(stopB.dayNumber)));
  const safeAStart = TIME_PATTERN.test(stopA.startTime) ? stopA.startTime : '09:00';
  const safeAEnd = TIME_PATTERN.test(stopA.endTime) ? stopA.endTime : '10:30';
  const safeBStart = TIME_PATTERN.test(stopB.startTime) ? stopB.startTime : '09:00';
  const safeBEnd = TIME_PATTERN.test(stopB.endTime) ? stopB.endTime : '10:30';

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'trips', tripId, 'stops', stopA.id), {
      dayNumber: safeBDay,
      startTime: safeBStart,
      endTime: safeBEnd,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'trips', tripId, 'stops', stopB.id), {
      dayNumber: safeADay,
      startTime: safeAStart,
      endTime: safeAEnd,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function parseTimeMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 9 * 60;
  return h * 60 + m;
}

function formatTimeMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, total));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function clampTransitInsidePlaces(list: TripStop[]): TripStop[] {
  const result = [...list];
  const placeIndices = result
    .map((s, idx) => (s.category !== 'transit' ? idx : -1))
    .filter((idx) => idx >= 0);

  if (placeIndices.length < 2) return result;

  // Ensure any transit stop sits between non-transit places rather than before first or after last
  for (let pass = 0; pass < 2; pass += 1) {
    const firstPlaceIdx = result.findIndex((s) => s.category !== 'transit');
    if (firstPlaceIdx > 0) {
      const [leadingTransit] = result.splice(0, 1);
      const newFirstIdx = result.findIndex((s) => s.category !== 'transit');
      result.splice(newFirstIdx + 1, 0, leadingTransit);
      continue;
    }
    let lastPlaceIdx = -1;
    for (let i = result.length - 1; i >= 0; i -= 1) {
      if (result[i].category !== 'transit') {
        lastPlaceIdx = i;
        break;
      }
    }
    if (lastPlaceIdx >= 0 && lastPlaceIdx < result.length - 1) {
      const [trailingTransit] = result.splice(result.length - 1, 1);
      result.splice(lastPlaceIdx, 0, trailingTransit);
      continue;
    }
    break;
  }
  return result;
}

interface MainStopTimeChange {
  orig: TripStop;
  next: { dayNumber: number; startTime: string };
}

function collectChangedMainStopPairs(
  allStops: TripStop[],
  updates: Array<{ id: string; dayNumber: number; startTime: string }>,
  excludedIds: Set<string> = new Set()
): MainStopTimeChange[] {
  const byId = new Map(allStops.map((s) => [s.id, s]));
  const pairs: MainStopTimeChange[] = [];
  for (const u of updates) {
    if (excludedIds.has(u.id)) continue;
    const orig = byId.get(u.id);
    if (!orig || orig.isBackup || orig.category === 'transit') continue;
    const hl = detectStopHighlight(orig.placeName, orig.notes);
    if (hl?.type === 'start_trip' || hl?.type === 'arrive_home') continue;
    if (orig.dayNumber !== u.dayNumber || orig.startTime !== u.startTime) {
      pairs.push({
        orig,
        next: { dayNumber: u.dayNumber, startTime: u.startTime },
      });
    }
  }
  return pairs;
}

function syncBackupsForMainTimeChanges(
  batch: ReturnType<typeof writeBatch>,
  tripId: string,
  allStops: TripStop[],
  changes: MainStopTimeChange[],
  excludedBackupIds: Set<string> = new Set()
): void {
  if (changes.length === 0) return;
  const claimedBackupIds = new Set<string>(excludedBackupIds);
  for (const { orig, next } of changes) {
    const siblings = allStops.filter(
      (b) =>
        b.isBackup &&
        b.category !== 'transit' &&
        !claimedBackupIds.has(b.id) &&
        b.dayNumber === orig.dayNumber &&
        b.startTime === orig.startTime
    );
    for (const sib of siblings) {
      claimedBackupIds.add(sib.id);
      const dur = Math.max(
        0,
        parseTimeMinutes(sib.endTime) - parseTimeMinutes(sib.startTime)
      );
      const nextEnd = formatTimeMinutes(
        Math.min(23 * 60 + 59, parseTimeMinutes(next.startTime) + dur)
      );
      if (sib.dayNumber !== next.dayNumber || sib.startTime !== next.startTime || sib.endTime !== nextEnd) {
        batch.update(doc(db, 'trips', tripId, 'stops', sib.id), {
          dayNumber: next.dayNumber,
          startTime: next.startTime,
          endTime: nextEnd,
          updatedAt: serverTimestamp(),
        });
      }
    }
  }
}

function findMainStopForBackup(
  mainDayStops: TripStop[],
  backupStop: TripStop
): TripStop | null {
  const eligible = mainDayStops.filter((s) => {
    if (s.category === 'transit' || s.id === backupStop.id) return false;
    const hl = detectStopHighlight(s.placeName, s.notes);
    return hl?.type !== 'start_trip' && hl?.type !== 'arrive_home';
  });
  if (eligible.length === 0) return null;

  const exact = eligible.find((s) => s.startTime === backupStop.startTime);
  if (exact) return exact;

  const bStart = parseTimeMinutes(backupStop.startTime);
  const bEnd = Math.max(bStart + 1, parseTimeMinutes(backupStop.endTime));

  let best: TripStop | null = null;
  let bestOverlap = 0;
  let bestStartDiff = Infinity;

  for (const s of eligible) {
    const sStart = parseTimeMinutes(s.startTime);
    const sEnd = Math.max(sStart + 1, parseTimeMinutes(s.endTime));
    const overlap = Math.min(bEnd, sEnd) - Math.max(bStart, sStart);
    if (overlap > 0) {
      const startDiff = Math.abs(sStart - bStart);
      if (overlap > bestOverlap || (overlap === bestOverlap && startDiff < bestStartDiff)) {
        best = s;
        bestOverlap = overlap;
        bestStartDiff = startDiff;
      }
    }
  }

  return best;
}

export interface ReorderStopOptions {
  insertPosition?: 'before' | 'after';
}

function applyDayPlansOptimistically(
  allStops: TripStop[],
  plans: DayPlanResult[],
  extraUpdates?: TripStop[]
): TripStop[] {
  const deletedIds = new Set<string>();
  const updatedById = new Map<string, TripStop>();
  const createdStops: TripStop[] = [];

  for (const plan of plans) {
    for (const delId of plan.deletes) {
      deletedIds.add(delId);
    }
    for (const u of plan.updates) {
      updatedById.set(u.id, u);
    }
    for (const c of plan.creates) {
      createdStops.push(c);
    }
  }
  if (extraUpdates) {
    for (const u of extraUpdates) {
      updatedById.set(u.id, u);
    }
  }

  const backupShiftByKey = new Map<string, { dayNumber: number; startTime: string }>();
  for (const u of updatedById.values()) {
    const prev = allStops.find((s) => s.id === u.id);
    if (!prev || prev.isBackup || prev.category === 'transit') continue;
    if (prev.dayNumber !== u.dayNumber || prev.startTime !== u.startTime) {
      backupShiftByKey.set(`${prev.dayNumber}|${prev.startTime}`, {
        dayNumber: u.dayNumber,
        startTime: u.startTime,
      });
    }
  }

  const next: TripStop[] = [];
  for (const stop of allStops) {
    if (deletedIds.has(stop.id)) continue;
    const updated = updatedById.get(stop.id);
    if (updated) {
      next.push(updated);
      continue;
    }
    if (stop.isBackup && stop.category !== 'transit') {
      const shifted = backupShiftByKey.get(`${stop.dayNumber}|${stop.startTime}`);
      if (shifted) {
        const dur = Math.max(
          0,
          parseTimeMinutes(stop.endTime) - parseTimeMinutes(stop.startTime)
        );
        const nextEnd = formatTimeMinutes(
          Math.min(23 * 60 + 59, parseTimeMinutes(shifted.startTime) + dur)
        );
        next.push({
          ...stop,
          dayNumber: shifted.dayNumber,
          startTime: shifted.startTime,
          endTime: nextEnd,
        });
        continue;
      }
    }
    next.push(stop);
  }
  for (const c of createdStops) {
    next.push(c);
  }
  next.sort((a, b) => compareTripStopsChronologically(a, b));
  return next;
}

export function buildOptimisticReorderedStops(
  tripId: string,
  allStops: TripStop[],
  stopA: TripStop,
  stopB: TripStop,
  userUid = '',
  options?: ReorderStopOptions
): TripStop[] | null {
  if (stopA.id === stopB.id || stopA.isBackup || stopB.isBackup) return null;
  const dayA = Math.min(30, Math.max(1, Math.round(stopA.dayNumber)));
  const dayB = Math.min(30, Math.max(1, Math.round(stopB.dayNumber)));
  const preferredTransitIds = new Set<string>();
  if (stopA.category === 'transit') preferredTransitIds.add(stopA.id);
  else if (stopB.category === 'transit') preferredTransitIds.add(stopB.id);

  if (dayA === dayB) {
    const dayList = allStops.filter((s) => s.dayNumber === dayA && !s.isBackup);
    const idxA = dayList.findIndex((s) => s.id === stopA.id);
    const idxB = dayList.findIndex((s) => s.id === stopB.id);
    if (idxA < 0 || idxB < 0) return null;

    const anchorStartMins = parseTimeMinutes(dayList[0].startTime);
    let nextOrder = [...dayList];
    const [moved] = nextOrder.splice(idxA, 1);
    nextOrder.splice(idxB, 0, moved);
    if (stopA.category === 'transit' || stopB.category === 'transit') {
      nextOrder = clampTransitInsidePlaces(nextOrder);
    }

    const plan = buildReconciledDayPlan(nextOrder, {
      tripId,
      dayNumber: dayA,
      userUid: userUid || stopA.createdByUid,
      flowMode: 'full',
      anchorStartMins,
      preferredTransitIds,
      existingIds: new Set(dayList.map((s) => s.id)),
      resolvedDurationsByPair: new Map(),
    });
    return applyDayPlansOptimistically(allStops, [plan]);
  }

  const listA = allStops.filter((s) => s.dayNumber === dayA && !s.isBackup);
  const listB = allStops.filter((s) => s.dayNumber === dayB && !s.isBackup);
  const idxA = listA.findIndex((s) => s.id === stopA.id);
  const idxB = listB.findIndex((s) => s.id === stopB.id);
  if (idxA < 0 || idxB < 0) return null;

  const anchorA = parseTimeMinutes(listA[0].startTime);
  const anchorB = parseTimeMinutes(listB[0].startTime);
  const insertPosition = options?.insertPosition ?? 'before';

  let nextA = listA.filter((s) => s.id !== stopA.id);
  const movedStop: TripStop = { ...stopA, dayNumber: dayB };
  let insertIdx = insertPosition === 'after' ? idxB + 1 : idxB;

  const startTripIdx = listB.findIndex(
    (s) =>
      s.category !== 'transit' &&
      detectStopHighlight(s.placeName, s.notes)?.type === 'start_trip'
  );
  if (startTripIdx >= 0 && insertIdx <= startTripIdx) {
    insertIdx = startTripIdx + 1;
  }
  const arriveHomeIdx = listB.findIndex(
    (s) =>
      s.category !== 'transit' &&
      detectStopHighlight(s.placeName, s.notes)?.type === 'arrive_home'
  );
  if (arriveHomeIdx >= 0 && insertIdx > arriveHomeIdx) {
    insertIdx = arriveHomeIdx;
  }

  let nextB = [...listB];
  nextB.splice(insertIdx, 0, movedStop);
  nextA = clampTransitInsidePlaces(nextA);
  nextB = clampTransitInsidePlaces(nextB);

  const planA = buildReconciledDayPlan(nextA, {
    tripId,
    dayNumber: dayA,
    userUid: userUid || stopA.createdByUid,
    flowMode: 'full',
    anchorStartMins: anchorA,
    preferredTransitIds,
    existingIds: new Set(nextA.map((s) => s.id)),
    resolvedDurationsByPair: new Map(),
  });
  const planB = buildReconciledDayPlan(nextB, {
    tripId,
    dayNumber: dayB,
    userUid: userUid || stopB.createdByUid,
    flowMode: 'full',
    anchorStartMins: anchorB,
    preferredTransitIds,
    existingIds: new Set(nextB.map((s) => s.id)),
    resolvedDurationsByPair: new Map(),
  });
  return applyDayPlansOptimistically(allStops, [planA, planB]);
}

export function buildOptimisticMovedToEmptyDayStops(
  tripId: string,
  allStops: TripStop[],
  stopA: TripStop,
  targetDay: number,
  userUid = ''
): TripStop[] | null {
  if (stopA.isBackup || stopA.category === 'transit') return null;
  const dayA = Math.min(30, Math.max(1, Math.round(stopA.dayNumber)));
  const dayB = Math.min(30, Math.max(1, Math.round(targetDay)));
  if (dayA === dayB) return null;

  const existingDayB = allStops.filter((s) => s.dayNumber === dayB && !s.isBackup);
  if (existingDayB.length > 0) {
    const anchorTarget = existingDayB[existingDayB.length - 1];
    const hl = detectStopHighlight(anchorTarget.placeName, anchorTarget.notes);
    return buildOptimisticReorderedStops(tripId, allStops, stopA, anchorTarget, userUid, {
      insertPosition: hl?.type === 'arrive_home' ? 'before' : 'after',
    });
  }

  const listA = allStops.filter((s) => s.dayNumber === dayA && !s.isBackup);
  const nextA = clampTransitInsidePlaces(listA.filter((s) => s.id !== stopA.id));
  const anchorA = listA.length > 0 ? parseTimeMinutes(listA[0].startTime) : undefined;
  const planA = buildReconciledDayPlan(nextA, {
    tripId,
    dayNumber: dayA,
    userUid: userUid || stopA.createdByUid,
    flowMode: 'full',
    anchorStartMins: anchorA,
    existingIds: new Set(nextA.map((s) => s.id)),
    resolvedDurationsByPair: new Map(),
  });
  return applyDayPlansOptimistically(allStops, [planA], [{ ...stopA, dayNumber: dayB }]);
}

export async function reorderTimetableStops(
  tripId: string,
  allStops: TripStop[],
  stopA: TripStop,
  stopB: TripStop,
  userUid = '',
  resolveRouteDuration?: RouteDurationResolver,
  options?: ReorderStopOptions
): Promise<void> {
  if (stopA.id === stopB.id) return;

  const dayA = Math.min(30, Math.max(1, Math.round(stopA.dayNumber)));
  const dayB = Math.min(30, Math.max(1, Math.round(stopB.dayNumber)));
  const path = `trips/${tripId}/stops/${stopA.id}`;

  const preferredTransitIds = new Set<string>();
  if (stopA.category === 'transit') {
    preferredTransitIds.add(stopA.id);
  } else if (stopB.category === 'transit') {
    preferredTransitIds.add(stopB.id);
  }

  try {
    if (stopA.isBackup || stopB.isBackup) return;

    const plans: DayPlanResult[] = [];

    if (dayA === dayB) {
      const dayList = allStops.filter((s) => s.dayNumber === dayA && !s.isBackup);
      const idxA = dayList.findIndex((s) => s.id === stopA.id);
      const idxB = dayList.findIndex((s) => s.id === stopB.id);
      if (idxA < 0 || idxB < 0) return;

      const anchorStartMins = parseTimeMinutes(dayList[0].startTime);
      let nextOrder = [...dayList];

      const [moved] = nextOrder.splice(idxA, 1);
      nextOrder.splice(idxB, 0, moved);
      if (stopA.category === 'transit' || stopB.category === 'transit') {
        nextOrder = clampTransitInsidePlaces(nextOrder);
      }

      const resolvedDurationsByPair = await resolveDurationsForDay(
        nextOrder,
        dayA,
        new Set<string>(),
        resolveRouteDuration,
        preferredTransitIds
      );

      plans.push(
        buildReconciledDayPlan(nextOrder, {
          tripId,
          dayNumber: dayA,
          userUid: userUid || stopA.createdByUid,
          flowMode: 'full',
          anchorStartMins,
          preferredTransitIds,
          existingIds: new Set(dayList.map((s) => s.id)),
          resolvedDurationsByPair,
        })
      );
    } else {
      const listA = allStops.filter((s) => s.dayNumber === dayA && !s.isBackup);
      const listB = allStops.filter((s) => s.dayNumber === dayB && !s.isBackup);
      const idxA = listA.findIndex((s) => s.id === stopA.id);
      const idxB = listB.findIndex((s) => s.id === stopB.id);
      if (idxA < 0 || idxB < 0) return;

      const anchorA = parseTimeMinutes(listA[0].startTime);
      const anchorB = parseTimeMinutes(listB[0].startTime);
      const insertPosition = options?.insertPosition ?? 'before';

      let nextA = listA.filter((s) => s.id !== stopA.id);
      const movedStop: TripStop = { ...stopA, dayNumber: dayB };
      let insertIdx = insertPosition === 'after' ? idxB + 1 : idxB;

      const startTripIdx = listB.findIndex(
        (s) =>
          s.category !== 'transit' &&
          detectStopHighlight(s.placeName, s.notes)?.type === 'start_trip'
      );
      if (startTripIdx >= 0 && insertIdx <= startTripIdx) {
        insertIdx = startTripIdx + 1;
      }
      const arriveHomeIdx = listB.findIndex(
        (s) =>
          s.category !== 'transit' &&
          detectStopHighlight(s.placeName, s.notes)?.type === 'arrive_home'
      );
      if (arriveHomeIdx >= 0 && insertIdx > arriveHomeIdx) {
        insertIdx = arriveHomeIdx;
      }

      let nextB = [...listB];
      nextB.splice(insertIdx, 0, movedStop);
      nextA = clampTransitInsidePlaces(nextA);
      nextB = clampTransitInsidePlaces(nextB);

      const [resolvedA, resolvedB] = await Promise.all([
        nextA.length >= 2
          ? resolveDurationsForDay(
              nextA,
              dayA,
              new Set<string>(),
              resolveRouteDuration,
              preferredTransitIds
            )
          : Promise.resolve(new Map()),
        nextB.length >= 2
          ? resolveDurationsForDay(
              nextB,
              dayB,
              new Set<string>(),
              resolveRouteDuration,
              preferredTransitIds
            )
          : Promise.resolve(new Map()),
      ]);

      plans.push(
        buildReconciledDayPlan(nextA, {
          tripId,
          dayNumber: dayA,
          userUid: userUid || stopA.createdByUid,
          flowMode: 'full',
          anchorStartMins: anchorA,
          preferredTransitIds,
          existingIds: new Set(nextA.map((s) => s.id)),
          resolvedDurationsByPair: resolvedA,
        }),
        buildReconciledDayPlan(nextB, {
          tripId,
          dayNumber: dayB,
          userUid: userUid || stopB.createdByUid,
          flowMode: 'full',
          anchorStartMins: anchorB,
          preferredTransitIds,
          existingIds: new Set(nextB.map((s) => s.id)),
          resolvedDurationsByPair: resolvedB,
        })
      );
    }

    const totalOps = plans.reduce(
      (acc, p) => acc + p.creates.length + p.updates.length + p.deletes.length,
      0
    );
    if (totalOps === 0) return;

    const batch = writeBatch(db);
    const allUpdates: TripStop[] = [];
    const allDeletes = new Set<string>();
    for (const plan of plans) {
      for (const c of plan.creates) {
        batch.set(doc(db, 'trips', tripId, 'stops', c.id), {
          tripId,
          dayNumber: c.dayNumber,
          startTime: c.startTime,
          endTime: c.endTime,
          placeName: clampString(c.placeName, 160) || 'Unnamed Place',
          formattedAddress: clampString(c.formattedAddress, 300),
          hasCoords: Boolean(c.hasCoords),
          lat: c.hasCoords ? c.lat : 0,
          lng: c.hasCoords ? c.lng : 0,
          mapsUrl: clampString(c.mapsUrl || '', 1000),
          category: c.category,
          customPhotoUrl: clampString(c.customPhotoUrl, 600),
          hasUploadedPhoto: Boolean(c.hasUploadedPhoto),
          notes: clampString(c.notes, 600),
          isBackup: Boolean(c.isBackup),
          transitLegs: sanitizeTransitLegs(c.transitLegs),
          createdByUid: c.createdByUid || userUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const u of plan.updates) {
        allUpdates.push(u);
        batch.update(doc(db, 'trips', tripId, 'stops', u.id), {
          dayNumber: u.dayNumber,
          startTime: u.startTime,
          endTime: u.endTime,
          placeName: clampString(u.placeName, 160) || 'Unnamed Place',
          formattedAddress: clampString(u.formattedAddress, 300),
          mapsUrl: clampString(u.mapsUrl || '', 1000),
          transitLegs: sanitizeTransitLegs(u.transitLegs),
          updatedAt: serverTimestamp(),
        });
      }
      for (const delId of plan.deletes) {
        allDeletes.add(delId);
        batch.delete(doc(db, 'trips', tripId, 'stops', delId));
      }
    }
    const changedMainPairs = collectChangedMainStopPairs(
      allStops,
      allUpdates,
      allDeletes
    );
    syncBackupsForMainTimeChanges(batch, tripId, allStops, changedMainPairs);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function moveStopToEmptyDay(
  tripId: string,
  allStops: TripStop[],
  stopA: TripStop,
  targetDay: number,
  userUid = '',
  resolveRouteDuration?: RouteDurationResolver
): Promise<void> {
  if (stopA.isBackup || stopA.category === 'transit') return;
  const dayA = Math.min(30, Math.max(1, Math.round(stopA.dayNumber)));
  const dayB = Math.min(30, Math.max(1, Math.round(targetDay)));
  if (dayA === dayB) return;

  const existingDayB = allStops.filter((s) => s.dayNumber === dayB && !s.isBackup);
  if (existingDayB.length > 0) {
    const anchorTarget = existingDayB[existingDayB.length - 1];
    const hl = detectStopHighlight(anchorTarget.placeName, anchorTarget.notes);
    await reorderTimetableStops(
      tripId,
      allStops,
      stopA,
      anchorTarget,
      userUid,
      resolveRouteDuration,
      { insertPosition: hl?.type === 'arrive_home' ? 'before' : 'after' }
    );
    return;
  }

  const path = `trips/${tripId}/stops/${stopA.id}`;
  try {
    const listA = allStops.filter((s) => s.dayNumber === dayA && !s.isBackup);
    const nextA = clampTransitInsidePlaces(listA.filter((s) => s.id !== stopA.id));
    const anchorA = listA.length > 0 ? parseTimeMinutes(listA[0].startTime) : undefined;
    const resolvedA =
      nextA.length >= 2
        ? await resolveDurationsForDay(nextA, dayA, new Set<string>(), resolveRouteDuration)
        : new Map();
    const planA = buildReconciledDayPlan(nextA, {
      tripId,
      dayNumber: dayA,
      userUid: userUid || stopA.createdByUid,
      flowMode: 'full',
      anchorStartMins: anchorA,
      existingIds: new Set(nextA.map((s) => s.id)),
      resolvedDurationsByPair: resolvedA,
    });

    const batch = writeBatch(db);
    for (const c of planA.creates) {
      batch.set(doc(db, 'trips', tripId, 'stops', c.id), {
        tripId,
        dayNumber: c.dayNumber,
        startTime: c.startTime,
        endTime: c.endTime,
        placeName: clampString(c.placeName, 160) || 'Unnamed Place',
        formattedAddress: clampString(c.formattedAddress, 300),
        hasCoords: Boolean(c.hasCoords),
        lat: c.hasCoords ? c.lat : 0,
        lng: c.hasCoords ? c.lng : 0,
        mapsUrl: clampString(c.mapsUrl || '', 1000),
        category: c.category,
        customPhotoUrl: clampString(c.customPhotoUrl, 600),
        hasUploadedPhoto: Boolean(c.hasUploadedPhoto),
        notes: clampString(c.notes, 600),
        isBackup: Boolean(c.isBackup),
        transitLegs: sanitizeTransitLegs(c.transitLegs),
        createdByUid: c.createdByUid || userUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const u of planA.updates) {
      batch.update(doc(db, 'trips', tripId, 'stops', u.id), {
        dayNumber: u.dayNumber,
        startTime: u.startTime,
        endTime: u.endTime,
        placeName: clampString(u.placeName, 160) || 'Unnamed Place',
        formattedAddress: clampString(u.formattedAddress, 300),
        mapsUrl: clampString(u.mapsUrl || '', 1000),
        transitLegs: sanitizeTransitLegs(u.transitLegs),
        updatedAt: serverTimestamp(),
      });
    }
    for (const delId of planA.deletes) {
      batch.delete(doc(db, 'trips', tripId, 'stops', delId));
    }

    batch.update(doc(db, 'trips', tripId, 'stops', stopA.id), {
      dayNumber: dayB,
      updatedAt: serverTimestamp(),
    });

    const changedMainPairs = collectChangedMainStopPairs(
      allStops,
      [
        ...planA.updates,
        { id: stopA.id, dayNumber: dayB, startTime: stopA.startTime },
      ],
      new Set(planA.deletes)
    );
    syncBackupsForMainTimeChanges(batch, tripId, allStops, changedMainPairs);

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function switchSlotPrimaryStop(
  tripId: string,
  allStops: TripStop[],
  targetBackupStop: TripStop,
  userUid = '',
  resolveRouteDuration?: RouteDurationResolver
): Promise<void> {
  if (!targetBackupStop.isBackup || targetBackupStop.category === 'transit') return;
  const dayNum = Math.min(30, Math.max(1, Math.round(targetBackupStop.dayNumber)));
  const uid = userUid || targetBackupStop.createdByUid;
  const path = `trips/${tripId}/stops/${targetBackupStop.id}`;

  try {
    const mainDayStops = sortDayStopsChronologically(
      allStops.filter((s) => s.dayNumber === dayNum && !s.isBackup)
    );
    const currentMain = findMainStopForBackup(mainDayStops, targetBackupStop);

    const slotStart = currentMain ? currentMain.startTime : targetBackupStop.startTime;
    const backupDur =
      parseTimeMinutes(targetBackupStop.endTime) -
      parseTimeMinutes(targetBackupStop.startTime);
    const mainDur = currentMain
      ? parseTimeMinutes(currentMain.endTime) - parseTimeMinutes(currentMain.startTime)
      : 60;
    const chosenDur = backupDur > 0 ? backupDur : mainDur > 0 ? mainDur : 60;
    const promotedEnd = formatTimeMinutes(
      Math.min(23 * 60 + 59, parseTimeMinutes(slotStart) + chosenDur)
    );

    const promotedStop: TripStop = {
      ...targetBackupStop,
      isBackup: false,
      startTime: slotStart,
      endTime: promotedEnd,
    };

    const nextMainItems = sortDayStopsChronologically(
      currentMain
        ? mainDayStops.map((s) => (s.id === currentMain.id ? promotedStop : s))
        : [...mainDayStops, promotedStop]
    );
    const existingIds = new Set(nextMainItems.map((s) => s.id));

    const resolvedDurationsByPair = await resolveDurationsForDay(
      nextMainItems,
      dayNum,
      new Set([targetBackupStop.id]),
      resolveRouteDuration
    );
    const plan = buildReconciledDayPlan(nextMainItems, {
      tripId,
      dayNumber: dayNum,
      userUid: uid,
      flowMode: 'preserve-edits',
      existingIds,
      resolvedDurationsByPair,
    });

    const batch = writeBatch(db);
    let promotedFinalStart = promotedStop.startTime;
    let promotedWritten = false;

    for (const c of plan.creates) {
      batch.set(doc(db, 'trips', tripId, 'stops', c.id), {
        tripId,
        dayNumber: c.dayNumber,
        startTime: c.startTime,
        endTime: c.endTime,
        placeName: clampString(c.placeName, 160) || 'Unnamed Place',
        formattedAddress: clampString(c.formattedAddress, 300),
        hasCoords: Boolean(c.hasCoords),
        lat: c.hasCoords ? c.lat : 0,
        lng: c.hasCoords ? c.lng : 0,
        mapsUrl: clampString(c.mapsUrl || '', 1000),
        category: c.category,
        customPhotoUrl: clampString(c.customPhotoUrl, 600),
        hasUploadedPhoto: Boolean(c.hasUploadedPhoto),
        notes: clampString(c.notes, 600),
        isBackup: Boolean(c.isBackup),
        transitLegs: sanitizeTransitLegs(c.transitLegs),
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const u of plan.updates) {
      if (u.id === targetBackupStop.id) {
        promotedWritten = true;
        promotedFinalStart = u.startTime;
        batch.update(doc(db, 'trips', tripId, 'stops', targetBackupStop.id), {
          isBackup: false,
          startTime: u.startTime,
          endTime: u.endTime,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(doc(db, 'trips', tripId, 'stops', u.id), {
          dayNumber: u.dayNumber,
          startTime: u.startTime,
          endTime: u.endTime,
          placeName: clampString(u.placeName, 160) || 'Unnamed Place',
          formattedAddress: clampString(u.formattedAddress, 300),
          mapsUrl: clampString(u.mapsUrl || '', 1000),
          transitLegs: sanitizeTransitLegs(u.transitLegs),
          updatedAt: serverTimestamp(),
        });
      }
    }

    for (const delId of plan.deletes) {
      batch.delete(doc(db, 'trips', tripId, 'stops', delId));
    }

    if (!promotedWritten) {
      batch.update(doc(db, 'trips', tripId, 'stops', targetBackupStop.id), {
        isBackup: false,
        startTime: promotedStop.startTime,
        endTime: promotedStop.endTime,
        updatedAt: serverTimestamp(),
      });
    }

    const handledBackupIds = new Set<string>([targetBackupStop.id]);
    if (currentMain) {
      handledBackupIds.add(currentMain.id);
      const oldDur = Math.max(0, mainDur);
      const demotedStart = promotedFinalStart;
      const demotedEnd = formatTimeMinutes(
        Math.min(23 * 60 + 59, parseTimeMinutes(demotedStart) + oldDur)
      );
      batch.update(doc(db, 'trips', tripId, 'stops', currentMain.id), {
        isBackup: true,
        startTime: demotedStart,
        endTime: demotedEnd,
        updatedAt: serverTimestamp(),
      });
    }

    // Keep sibling backups for this slot synced to promotedFinalStart
    const siblingBackups = allStops.filter(
      (s) =>
        s.dayNumber === dayNum &&
        s.isBackup &&
        s.category !== 'transit' &&
        !handledBackupIds.has(s.id) &&
        (s.startTime === slotStart || s.startTime === targetBackupStop.startTime)
    );
    for (const sib of siblingBackups) {
      handledBackupIds.add(sib.id);
      if (sib.startTime === promotedFinalStart) continue;
      const sibDur = Math.max(
        0,
        parseTimeMinutes(sib.endTime) - parseTimeMinutes(sib.startTime)
      );
      const sibEnd = formatTimeMinutes(
        Math.min(23 * 60 + 59, parseTimeMinutes(promotedFinalStart) + sibDur)
      );
      batch.update(doc(db, 'trips', tripId, 'stops', sib.id), {
        startTime: promotedFinalStart,
        endTime: sibEnd,
        updatedAt: serverTimestamp(),
      });
    }

    // Also keep backups of any OTHER main stops shifted on this day synced
    const otherChangedMain = collectChangedMainStopPairs(
      allStops,
      plan.updates,
      new Set([...plan.deletes, targetBackupStop.id, ...(currentMain ? [currentMain.id] : [])])
    );
    syncBackupsForMainTimeChanges(batch, tripId, allStops, otherChangedMain, handledBackupIds);

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface TravelStopShiftUpdate {
  id: string;
  startTime: string;
  endTime: string;
}

export async function addTravelBetweenStops(
  tripId: string,
  userUid: string,
  travelInput: UpsertStopInput,
  shifts: TravelStopShiftUpdate[],
  existingTravelStopId?: string | null
): Promise<string> {
  const stopId = existingTravelStopId || generateSafeId('stp');
  const path = `trips/${tripId}/stops/${stopId}`;
  const clean = sanitizeStopFields({
    ...travelInput,
    hasUploadedPhoto: false,
  });

  try {
    const batch = writeBatch(db);
    if (existingTravelStopId) {
      batch.update(doc(db, 'trips', tripId, 'stops', existingTravelStopId), {
        ...clean,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'trips', tripId, 'stops', stopId), {
        tripId,
        ...clean,
        createdByUid: userUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const shift of shifts) {
      const safeStart = TIME_PATTERN.test(shift.startTime) ? shift.startTime : '09:00';
      const safeEnd = TIME_PATTERN.test(shift.endTime) ? shift.endTime : '10:00';
      batch.update(doc(db, 'trips', tripId, 'stops', shift.id), {
        startTime: safeStart,
        endTime: safeEnd,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return stopId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function publishOrSyncShareLink(
  trip: Trip,
  stops: TripStop[],
  photosByStopId: Record<string, string>,
  isActive: boolean
): Promise<string> {
  const shareId = trip.shareId && ID_PATTERN.test(trip.shareId)
    ? trip.shareId
    : generateSafeId('shr');
  const sharedRef = doc(db, 'sharedTrips', shareId);
  const path = `sharedTrips/${shareId}`;

  try {
    const existingSnap = await getDoc(sharedRef);
    if (!existingSnap.exists()) {
      await setDoc(sharedRef, {
        sourceTripId: trip.id,
        ownerUid: trip.ownerUid,
        ownerDisplayName: clampString(trip.ownerName || 'Traveler', 120),
        title: clampString(trip.title, 120),
        destination: clampString(trip.destination, 120),
        startDate: trip.startDate,
        endDate: trip.endDate,
        dayCount: trip.dayCount,
        coverPreset: trip.coverPreset,
        notes: clampString(trip.notes || '', 1000),
        isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(sharedRef, {
        ownerDisplayName: clampString(trip.ownerName || 'Traveler', 120),
        title: clampString(trip.title, 120),
        destination: clampString(trip.destination, 120),
        startDate: trip.startDate,
        endDate: trip.endDate,
        dayCount: trip.dayCount,
        coverPreset: trip.coverPreset,
        notes: clampString(trip.notes || '', 1000),
        isActive,
        updatedAt: serverTimestamp(),
      });
    }

    if (isActive) {
      const existingStopsSnap = await getDocs(
        query(collection(db, 'sharedTrips', shareId, 'stops'), limit(150))
      );
      const stopsBatch = writeBatch(db);
      existingStopsSnap.docs.forEach((d) => stopsBatch.delete(d.ref));
      for (const stop of stops) {
        const hasUploaded = Boolean(stop.hasUploadedPhoto && photosByStopId[stop.id]);
        const targetRef = doc(db, 'sharedTrips', shareId, 'stops', stop.id);
        stopsBatch.set(targetRef, {
          shareId,
          dayNumber: stop.dayNumber,
          startTime: stop.startTime,
          endTime: stop.endTime,
          placeName: clampString(stop.placeName, 160),
          formattedAddress: clampString(stop.formattedAddress, 300),
          hasCoords: Boolean(stop.hasCoords),
          lat: stop.hasCoords ? stop.lat : 0,
          lng: stop.hasCoords ? stop.lng : 0,
          mapsUrl: clampString(stop.mapsUrl || '', 1000),
          category: stop.category,
          customPhotoUrl: clampString(stop.customPhotoUrl, 600),
          hasUploadedPhoto: hasUploaded,
          notes: clampString(stop.notes, 600),
          openingHours: clampString(stop.openingHours || '', 500),
          isBackup: Boolean(stop.isBackup),
          transitLegs: sanitizeTransitLegs(stop.transitLegs),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await stopsBatch.commit();

      const existingPhotosSnap = await getDocs(
        query(collection(db, 'sharedTrips', shareId, 'photos'), limit(150))
      );
      const photosBatch = writeBatch(db);
      existingPhotosSnap.docs.forEach((d) => photosBatch.delete(d.ref));
      for (const stop of stops) {
        const dataUrl = photosByStopId[stop.id];
        if (stop.hasUploadedPhoto && dataUrl && isValidPhotoDataUrl(dataUrl)) {
          photosBatch.set(doc(db, 'sharedTrips', shareId, 'photos', stop.id), {
            shareId,
            stopId: stop.id,
            dataUrl,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await photosBatch.commit();
    }

    if (trip.shareId !== shareId) {
      await updateTripCollaborators(trip.id, trip.sharedEmails, trip.editorEmails, shareId);
    }

    return shareId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchSharedTripSnapshot(shareId: string): Promise<{
  trip: SharedTrip | null;
  stops: SharedTripStop[];
  photos: Record<string, string>;
}> {
  if (!ID_PATTERN.test(shareId)) {
    return { trip: null, stops: [], photos: {} };
  }
  const path = `sharedTrips/${shareId}`;
  try {
    const snap = await getDoc(doc(db, 'sharedTrips', shareId));
    if (!snap.exists()) {
      return { trip: null, stops: [], photos: {} };
    }
    const tripData = { id: snap.id, ...(snap.data() as Omit<SharedTrip, 'id'>) };
    if (!tripData.isActive) {
      return { trip: null, stops: [], photos: {} };
    }
    const [stopsSnap, photosSnap] = await Promise.all([
      getDocs(query(collection(db, 'sharedTrips', shareId, 'stops'), limit(150))),
      getDocs(query(collection(db, 'sharedTrips', shareId, 'photos'), limit(150))),
    ]);

    const stops: SharedTripStop[] = stopsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SharedTripStop, 'id'>),
    }));
    stops.sort((a, b) => compareTripStopsChronologically(a, b));

    const photos: Record<string, string> = {};
    photosSnap.docs.forEach((d) => {
      const data = d.data() as { dataUrl?: string };
      if (data.dataUrl) {
        photos[d.id] = data.dataUrl;
      }
    });

    return { trip: tripData, stops, photos };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function cloneSharedTripToUser(
  user: User,
  sharedTrip: SharedTrip,
  stops: SharedTripStop[],
  photosByStopId: Record<string, string>
): Promise<string> {
  const newTripId = await createTrip(user, {
    title: `${sharedTrip.title} (Copy)`,
    destination: sharedTrip.destination,
    startDate: sharedTrip.startDate,
    endDate: sharedTrip.endDate,
    dayCount: sharedTrip.dayCount,
    coverPreset: sharedTrip.coverPreset,
    notes: sharedTrip.notes,
  });

  if (stops.length > 0) {
    const stopBatch = writeBatch(db);
    const photoBatch = writeBatch(db);
    let hasPhotosToCopy = false;

    for (const stop of stops) {
      const newStopId = generateSafeId('stp');
      const photoDataUrl = photosByStopId[stop.id];
      const hasValidPhoto = Boolean(
        stop.hasUploadedPhoto && photoDataUrl && isValidPhotoDataUrl(photoDataUrl)
      );

      stopBatch.set(doc(db, 'trips', newTripId, 'stops', newStopId), {
        tripId: newTripId,
        dayNumber: stop.dayNumber,
        startTime: stop.startTime,
        endTime: stop.endTime,
        placeName: clampString(stop.placeName, 160),
        formattedAddress: clampString(stop.formattedAddress, 300),
        hasCoords: Boolean(stop.hasCoords),
        lat: stop.hasCoords ? stop.lat : 0,
        lng: stop.hasCoords ? stop.lng : 0,
        mapsUrl: clampString(stop.mapsUrl || '', 1000),
        category: stop.category,
        customPhotoUrl: clampString(stop.customPhotoUrl, 600),
        hasUploadedPhoto: hasValidPhoto,
        notes: clampString(stop.notes, 600),
        openingHours: clampString(stop.openingHours || '', 500),
        isBackup: Boolean(stop.isBackup),
        transitLegs: sanitizeTransitLegs(stop.transitLegs),
        createdByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (hasValidPhoto && photoDataUrl) {
        hasPhotosToCopy = true;
        photoBatch.set(doc(db, 'trips', newTripId, 'photos', newStopId), {
          tripId: newTripId,
          stopId: newStopId,
          dataUrl: photoDataUrl,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await stopBatch.commit();
    if (hasPhotosToCopy) {
      await photoBatch.commit();
    }
  }

  return newTripId;
}

export function subscribeUserSavedLocations(
  userUid: string,
  onData: (locations: SavedLocation[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${userUid}/savedLocations`;
  const q = query(collection(db, 'users', userUid, 'savedLocations'), limit(30));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SavedLocation[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SavedLocation, 'id'>),
      }));
      rows.sort((a, b) => a.label.localeCompare(b.label));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveUserLocation(
  userUid: string,
  input: SaveLocationInput,
  existingId?: string
): Promise<string> {
  if (!userUid) throw new Error('You must be signed in to save a location.');
  const safeLabel = clampString(input.label.trim(), 80);
  if (!safeLabel) throw new Error('Give this saved location a label first.');

  const hasCoords = Boolean(input.hasCoords && Number.isFinite(input.lat) && Number.isFinite(input.lng));
  const safeLat = hasCoords ? Math.max(-90, Math.min(90, input.lat)) : 0;
  const safeLng = hasCoords ? Math.max(-180, Math.min(180, input.lng)) : 0;
  const safeAddress = clampString(input.formattedAddress || '', 300);
  const safeMapsUrl = clampString(input.mapsUrl || '', 1000);

  if (existingId && ID_PATTERN.test(existingId)) {
    const path = `users/${userUid}/savedLocations/${existingId}`;
    try {
      await updateDoc(doc(db, 'users', userUid, 'savedLocations', existingId), {
        label: safeLabel,
        formattedAddress: safeAddress,
        hasCoords,
        lat: safeLat,
        lng: safeLng,
        mapsUrl: safeMapsUrl,
        updatedAt: serverTimestamp(),
      });
      return existingId;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  const locationId = generateSafeId('loc');
  const path = `users/${userUid}/savedLocations/${locationId}`;
  try {
    await setDoc(doc(db, 'users', userUid, 'savedLocations', locationId), {
      userId: userUid,
      label: safeLabel,
      formattedAddress: safeAddress,
      hasCoords,
      lat: safeLat,
      lng: safeLng,
      mapsUrl: safeMapsUrl,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return locationId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteUserSavedLocation(
  userUid: string,
  locationId: string
): Promise<void> {
  if (!userUid || !ID_PATTERN.test(locationId)) return;
  const path = `users/${userUid}/savedLocations/${locationId}`;
  try {
    await deleteDoc(doc(db, 'users', userUid, 'savedLocations', locationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const VALID_BUDGET_CURRENCIES: BudgetCurrency[] = [
  'THB',
  'JPY',
  'USD',
  'EUR',
  'GBP',
  'KRW',
  'SGD',
];

const VALID_EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'stay',
  'food',
  'transit',
  'tickets',
  'shopping',
  'other',
];

const VALID_SPLIT_METHODS = new Set<ExpenseSplitMethod>(['equal', 'selected', 'custom']);

export function sanitizeSplitMembers(members?: string[] | null): string[] {
  if (!Array.isArray(members)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of members) {
    if (typeof raw !== 'string') continue;
    const trimmed = clampString(raw.trim(), 80);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(trimmed);
    if (clean.length >= 12) break;
  }
  return clean;
}

export function sanitizeCustomSplits(entries?: ExpenseSplitEntry[] | null): ExpenseSplitEntry[] {
  if (!Array.isArray(entries)) return [];
  const seen = new Set<string>();
  const clean: ExpenseSplitEntry[] = [];
  for (const raw of entries) {
    if (!raw || typeof raw !== 'object') continue;
    const name = clampString(String(raw.name || '').trim(), 80);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const amount = Number.isFinite(raw.amount)
      ? Math.max(0, Math.min(100000000, Math.round(Number(raw.amount) * 100) / 100))
      : 0;
    clean.push({ name, amount });
    if (clean.length >= 12) break;
  }
  return clean;
}

export interface UpsertTripExpenseInput {
  title: string;
  amount: number;
  currency: BudgetCurrency;
  category: ExpenseCategory;
  dayNumber: number;
  paidBy: string;
  notes: string;
  stopId?: string;
  splitMethod?: ExpenseSplitMethod;
  splitMembers?: string[];
  customSplits?: ExpenseSplitEntry[];
}

export function subscribeTripExpenses(
  tripId: string,
  onData: (expenses: TripExpense[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `trips/${tripId}/expenses`;
  const q = query(collection(db, 'trips', tripId, 'expenses'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: TripExpense[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TripExpense, 'id'>),
      }));
      rows.sort((a, b) => {
        const dayDiff = (a.dayNumber || 0) - (b.dayNumber || 0);
        if (dayDiff !== 0) return dayDiff;
        const aTime = a.createdAt?.toMillis?.() ?? 0;
        const bTime = b.createdAt?.toMillis?.() ?? 0;
        return bTime - aTime;
      });
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function addTripExpense(
  tripId: string,
  userUid: string,
  input: UpsertTripExpenseInput
): Promise<string> {
  const expenseId = generateSafeId('exp');
  const path = `trips/${tripId}/expenses/${expenseId}`;
  const safeTitle = clampString(input.title.trim(), 120) || 'Expense';
  const safeAmount = Number.isFinite(input.amount)
    ? Math.max(0, Math.min(100000000, Math.round(input.amount * 100) / 100))
    : 0;
  const safeCurrency: BudgetCurrency = VALID_BUDGET_CURRENCIES.includes(input.currency)
    ? input.currency
    : 'THB';
  const safeCategory: ExpenseCategory = VALID_EXPENSE_CATEGORIES.includes(input.category)
    ? input.category
    : 'other';
  const safeDayNumber = Math.max(0, Math.min(30, Math.trunc(Number(input.dayNumber) || 0)));
  const safePaidBy = clampString((input.paidBy || '').trim(), 80);
  const safeNotes = clampString((input.notes || '').trim(), 300);
  const safeStopId = input.stopId && ID_PATTERN.test(input.stopId) ? input.stopId.slice(0, 128) : '';
  const safeSplitMethod: ExpenseSplitMethod =
    input.splitMethod && VALID_SPLIT_METHODS.has(input.splitMethod)
      ? input.splitMethod
      : 'equal';
  const safeSplitMembers = sanitizeSplitMembers(input.splitMembers);
  const safeCustomSplits = sanitizeCustomSplits(input.customSplits);

  try {
    await setDoc(doc(db, 'trips', tripId, 'expenses', expenseId), {
      tripId,
      title: safeTitle,
      amount: safeAmount,
      currency: safeCurrency,
      category: safeCategory,
      dayNumber: safeDayNumber,
      paidBy: safePaidBy,
      notes: safeNotes,
      stopId: safeStopId,
      splitMethod: safeSplitMethod,
      splitMembers: safeSplitMembers,
      customSplits: safeCustomSplits,
      createdByUid: userUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return expenseId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTripExpense(
  tripId: string,
  expenseId: string,
  input: UpsertTripExpenseInput
): Promise<void> {
  const path = `trips/${tripId}/expenses/${expenseId}`;
  const safeTitle = clampString(input.title.trim(), 120) || 'Expense';
  const safeAmount = Number.isFinite(input.amount)
    ? Math.max(0, Math.min(100000000, Math.round(input.amount * 100) / 100))
    : 0;
  const safeCurrency: BudgetCurrency = VALID_BUDGET_CURRENCIES.includes(input.currency)
    ? input.currency
    : 'THB';
  const safeCategory: ExpenseCategory = VALID_EXPENSE_CATEGORIES.includes(input.category)
    ? input.category
    : 'other';
  const safeDayNumber = Math.max(0, Math.min(30, Math.trunc(Number(input.dayNumber) || 0)));
  const safePaidBy = clampString((input.paidBy || '').trim(), 80);
  const safeNotes = clampString((input.notes || '').trim(), 300);
  const safeStopId = input.stopId && ID_PATTERN.test(input.stopId) ? input.stopId.slice(0, 128) : '';
  const safeSplitMethod: ExpenseSplitMethod =
    input.splitMethod && VALID_SPLIT_METHODS.has(input.splitMethod)
      ? input.splitMethod
      : 'equal';
  const safeSplitMembers = sanitizeSplitMembers(input.splitMembers);
  const safeCustomSplits = sanitizeCustomSplits(input.customSplits);

  try {
    await updateDoc(doc(db, 'trips', tripId, 'expenses', expenseId), {
      title: safeTitle,
      amount: safeAmount,
      currency: safeCurrency,
      category: safeCategory,
      dayNumber: safeDayNumber,
      paidBy: safePaidBy,
      notes: safeNotes,
      stopId: safeStopId,
      splitMethod: safeSplitMethod,
      splitMembers: safeSplitMembers,
      customSplits: safeCustomSplits,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTripExpense(tripId: string, expenseId: string): Promise<void> {
  if (!ID_PATTERN.test(tripId) || !ID_PATTERN.test(expenseId)) return;
  const path = `trips/${tripId}/expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'expenses', expenseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeTripBudgetSettings(
  tripId: string,
  onData: (settings: TripBudgetSettings | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `trips/${tripId}/budgetSettings/default`;
  return onSnapshot(
    doc(db, 'trips', tripId, 'budgetSettings', 'default'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({
        id: snap.id,
        ...(snap.data() as Omit<TripBudgetSettings, 'id'>),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveTripBudgetSettings(
  tripId: string,
  targetAmount: number,
  currency: BudgetCurrency,
  memberNames?: string[],
  settledKeys?: string[]
): Promise<void> {
  const path = `trips/${tripId}/budgetSettings/default`;
  const safeTarget = Number.isFinite(targetAmount)
    ? Math.max(0, Math.min(100000000, Math.round(targetAmount * 100) / 100))
    : 0;
  const safeCurrency: BudgetCurrency = VALID_BUDGET_CURRENCIES.includes(currency)
    ? currency
    : 'THB';

  const payload: Record<string, unknown> = {
    tripId,
    targetAmount: safeTarget,
    currency: safeCurrency,
    updatedAt: serverTimestamp(),
  };
  if (Array.isArray(memberNames)) {
    payload.memberNames = sanitizeSplitMembers(memberNames);
  }
  if (Array.isArray(settledKeys)) {
    payload.settledKeys = settledKeys
      .map((k) => clampString((k || '').trim(), 160))
      .filter(Boolean)
      .slice(0, 12);
  }

  try {
    await setDoc(doc(db, 'trips', tripId, 'budgetSettings', 'default'), payload, {
      merge: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveTripBudgetSettledKeys(
  tripId: string,
  targetAmount: number,
  currency: BudgetCurrency,
  settledKeys: string[]
): Promise<void> {
  await saveTripBudgetSettings(tripId, targetAmount, currency, undefined, settledKeys);
}

export async function saveTripMembersAndRenameExpenses(
  tripId: string,
  targetAmount: number,
  currency: BudgetCurrency,
  memberNames: string[],
  renameMap: Record<string, string>,
  expenses: TripExpense[],
  currentSettledKeys?: string[]
): Promise<number> {
  const path = `trips/${tripId}/budgetSettings/default`;
  const safeTarget = Number.isFinite(targetAmount)
    ? Math.max(0, Math.min(100000000, Math.round(targetAmount * 100) / 100))
    : 0;
  const safeCurrency: BudgetCurrency = VALID_BUDGET_CURRENCIES.includes(currency)
    ? currency
    : 'THB';
  const safeMembers = sanitizeSplitMembers(memberNames);
  const safeMemberKeySet = new Set(safeMembers.map((m) => m.toLowerCase()));

  const normalizedRenameMap: Record<string, string> = {};
  for (const [oldKey, newName] of Object.entries(renameMap)) {
    const cleanOld = oldKey.trim().toLowerCase();
    const cleanNew = clampString((newName || '').trim(), 80);
    if (cleanOld && cleanNew) {
      normalizedRenameMap[cleanOld] = cleanNew;
    }
  }

  const mapName = (raw: string): { value: string; changed: boolean } => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return { value: '', changed: false };
    const mapped = normalizedRenameMap[trimmed.toLowerCase()];
    if (mapped && mapped !== trimmed) {
      return { value: mapped, changed: true };
    }
    return { value: trimmed, changed: false };
  };

  const budgetPayload: Record<string, unknown> = {
    tripId,
    targetAmount: safeTarget,
    currency: safeCurrency,
    memberNames: safeMembers,
    updatedAt: serverTimestamp(),
  };

  // Prune any settled transfer keys referencing deleted or renamed members
  if (Array.isArray(currentSettledKeys)) {
    const renamedOldKeys = new Set(
      Object.entries(normalizedRenameMap)
        .filter(([oldKey, newName]) => oldKey !== newName.toLowerCase())
        .map(([oldKey]) => oldKey)
    );
    const nextSettledKeys = currentSettledKeys
      .map((k) => clampString((k || '').trim(), 160))
      .filter((k) => {
        if (!k) return false;
        const parts = k.split('|');
        if (parts.length < 2) return false;
        const fromKey = parts[0].trim().toLowerCase();
        const toKey = parts[1].trim().toLowerCase();
        if (renamedOldKeys.has(fromKey) || renamedOldKeys.has(toKey)) return false;
        if (safeMemberKeySet.size > 0) {
          return safeMemberKeySet.has(fromKey) && safeMemberKeySet.has(toKey);
        }
        return true;
      })
      .slice(0, 12);
    budgetPayload.settledKeys = nextSettledKeys;
  }

  const expenseUpdates: Array<{ id: string; data: Record<string, unknown> }> = [];

  if (expenses.length > 0) {
    for (const exp of expenses) {
      if (!ID_PATTERN.test(exp.id)) continue;
      let changed = false;

      const paidRes = mapName(exp.paidBy || '');
      let nextPaidBy = paidRes.value;
      if (paidRes.changed) changed = true;
      if (
        nextPaidBy &&
        safeMemberKeySet.size > 0 &&
        !safeMemberKeySet.has(nextPaidBy.toLowerCase())
      ) {
        nextPaidBy = '';
        changed = true;
      }

      let nextSplitMembers: string[] | undefined;
      if (Array.isArray(exp.splitMembers) && exp.splitMembers.length > 0) {
        let listChanged = false;
        const kept: string[] = [];
        for (const m of exp.splitMembers) {
          const r = mapName(m);
          if (r.changed) listChanged = true;
          const clean = r.value.trim();
          if (!clean) {
            listChanged = true;
            continue;
          }
          if (safeMemberKeySet.size > 0 && !safeMemberKeySet.has(clean.toLowerCase())) {
            listChanged = true;
            continue;
          }
          kept.push(clean);
        }
        if (listChanged) {
          changed = true;
          nextSplitMembers = sanitizeSplitMembers(kept);
        }
      }

      let nextCustomSplits: ExpenseSplitEntry[] | undefined;
      if (Array.isArray(exp.customSplits) && exp.customSplits.length > 0) {
        let customChanged = false;
        const mergedAmounts = new Map<string, { name: string; amount: number }>();
        for (const entry of exp.customSplits) {
          const r = mapName(entry.name);
          if (r.changed) customChanged = true;
          const clean = r.value.trim();
          const key = clean.toLowerCase();
          if (!clean || (safeMemberKeySet.size > 0 && !safeMemberKeySet.has(key))) {
            customChanged = true;
            continue;
          }
          const amt = Number(entry.amount) || 0;
          const existing = mergedAmounts.get(key);
          if (existing) {
            customChanged = true;
            existing.amount = Math.round((existing.amount + amt) * 100) / 100;
          } else {
            mergedAmounts.set(key, { name: clean, amount: amt });
          }
        }
        if (customChanged) {
          changed = true;
          nextCustomSplits = sanitizeCustomSplits(Array.from(mergedAmounts.values()));
        }
      }

      if (!changed) continue;

      const expenseUpdate: Record<string, unknown> = {
        paidBy: clampString(nextPaidBy, 80),
        updatedAt: serverTimestamp(),
      };
      if (nextSplitMembers !== undefined) {
        expenseUpdate.splitMembers = nextSplitMembers;
      }
      if (nextCustomSplits !== undefined) {
        expenseUpdate.customSplits = nextCustomSplits;
      }
      expenseUpdates.push({ id: exp.id, data: expenseUpdate });
    }
  }

  // Commit budgetSettings + all affected expense updates atomically in one batch
  // (splitting cleanly only if a trip ever exceeds Firestore's 500-op batch limit).
  const MAX_BATCH_OPS = 450;
  try {
    let batch = writeBatch(db);
    let ops = 0;
    batch.set(doc(db, 'trips', tripId, 'budgetSettings', 'default'), budgetPayload, {
      merge: true,
    });
    ops += 1;

    for (const upd of expenseUpdates) {
      if (ops >= MAX_BATCH_OPS) {
        await batch.commit();
        batch = writeBatch(db);
        ops = 0;
      }
      batch.update(doc(db, 'trips', tripId, 'expenses', upd.id), upd.data);
      ops += 1;
    }

    if (ops > 0) {
      await batch.commit();
    }
    return expenseUpdates.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface UpsertTripFlightInput {
  airline: string;
  flightNumber: string;
  fromAirport: string;
  toAirport: string;
  departDate: string;
  departTime: string;
  arriveDate: string;
  arriveTime: string;
  bookingRef: string;
  seat: string;
  terminal: string;
  baggage: string;
  notes: string;
}

function sanitizeOptionalDate(raw: string): string {
  const clean = (raw || '').trim();
  return DATE_PATTERN.test(clean) ? clean : '';
}

function sanitizeOptionalTime(raw: string): string {
  const clean = (raw || '').trim();
  return TIME_PATTERN.test(clean) ? clean : '';
}

function sanitizeFlightFields(input: UpsertTripFlightInput) {
  return {
    airline: clampString((input.airline || '').trim(), 80),
    flightNumber: clampString((input.flightNumber || '').trim().toUpperCase(), 24) || 'FLIGHT',
    fromAirport: clampString((input.fromAirport || '').trim(), 60),
    toAirport: clampString((input.toAirport || '').trim(), 60),
    departDate: sanitizeOptionalDate(input.departDate),
    departTime: sanitizeOptionalTime(input.departTime),
    arriveDate: sanitizeOptionalDate(input.arriveDate),
    arriveTime: sanitizeOptionalTime(input.arriveTime),
    bookingRef: clampString((input.bookingRef || '').trim().toUpperCase(), 40),
    seat: clampString((input.seat || '').trim(), 40),
    terminal: clampString((input.terminal || '').trim(), 40),
    baggage: clampString((input.baggage || '').trim(), 80),
    notes: clampString((input.notes || '').trim(), 400),
  };
}

export function subscribeTripFlights(
  tripId: string,
  onData: (flights: TripFlight[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `trips/${tripId}/flights`;
  const q = query(collection(db, 'trips', tripId, 'flights'), limit(40));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: TripFlight[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TripFlight, 'id'>),
      }));
      rows.sort((a, b) => {
        const aKey = `${a.departDate || '9999-99-99'} ${a.departTime || '99:99'}`;
        const bKey = `${b.departDate || '9999-99-99'} ${b.departTime || '99:99'}`;
        return aKey.localeCompare(bKey);
      });
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function addTripFlight(
  tripId: string,
  userUid: string,
  input: UpsertTripFlightInput
): Promise<string> {
  if (!userUid) throw new Error('You must be signed in to add flights.');
  const flightId = generateSafeId('flt');
  const path = `trips/${tripId}/flights/${flightId}`;
  const fields = sanitizeFlightFields(input);

  try {
    await setDoc(doc(db, 'trips', tripId, 'flights', flightId), {
      tripId,
      ...fields,
      createdByUid: userUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return flightId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTripFlight(
  tripId: string,
  flightId: string,
  input: UpsertTripFlightInput
): Promise<void> {
  if (!ID_PATTERN.test(tripId) || !ID_PATTERN.test(flightId)) return;
  const path = `trips/${tripId}/flights/${flightId}`;
  const fields = sanitizeFlightFields(input);

  try {
    await updateDoc(doc(db, 'trips', tripId, 'flights', flightId), {
      ...fields,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTripFlight(tripId: string, flightId: string): Promise<void> {
  if (!ID_PATTERN.test(tripId) || !ID_PATTERN.test(flightId)) return;
  const path = `trips/${tripId}/flights/${flightId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'flights', flightId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeTripDayHeaders(
  tripId: string,
  onData: (headersByDay: Record<number, string>) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `trips/${tripId}/dayHeaders`;
  const q = query(collection(db, 'trips', tripId, 'dayHeaders'), limit(30));
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<number, string> = {};
      snapshot.docs.forEach((d) => {
        const data = d.data() as Omit<TripDayHeader, 'id'>;
        if (typeof data.dayNumber === 'number' && data.title?.trim()) {
          map[data.dayNumber] = data.title.trim();
        }
      });
      onData(map);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveTripDayHeader(
  tripId: string,
  dayNumber: number,
  title: string
): Promise<void> {
  if (!ID_PATTERN.test(tripId)) return;
  const safeDay = Math.min(30, Math.max(1, Math.trunc(Number(dayNumber) || 1)));
  const dayId = String(safeDay);
  const path = `trips/${tripId}/dayHeaders/${dayId}`;
  const safeTitle = clampString((title || '').trim(), 120);

  try {
    if (!safeTitle) {
      await deleteDoc(doc(db, 'trips', tripId, 'dayHeaders', dayId));
      return;
    }
    await setDoc(doc(db, 'trips', tripId, 'dayHeaders', dayId), {
      tripId,
      dayNumber: safeDay,
      title: safeTitle,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------------------------------------------------------------------------
// Trip Wishlist ("อยากไป" unscheduled places board)
// ---------------------------------------------------------------------------

const VALID_PLACE_CATEGORIES = new Set<PlaceCategory>([
  'sightseeing',
  'dining',
  'lodging',
  'transit',
  'activity',
  'shopping',
]);

export interface UpsertTripWishlistInput {
  placeName: string;
  category: PlaceCategory;
  area: string;
  formattedAddress: string;
  hasCoords: boolean;
  lat: number;
  lng: number;
  mapsUrl: string;
  notes: string;
}

function sanitizeWishlistFields(input: UpsertTripWishlistInput) {
  const hasCoords = Boolean(input.hasCoords);
  return {
    placeName: clampString((input.placeName || '').trim(), 160) || 'สถานที่ใหม่',
    category: VALID_PLACE_CATEGORIES.has(input.category) ? input.category : 'sightseeing',
    area: clampString((input.area || '').trim(), 80),
    formattedAddress: clampString((input.formattedAddress || '').trim(), 300),
    hasCoords,
    lat: hasCoords ? Math.min(90, Math.max(-90, Number(input.lat) || 0)) : 0,
    lng: hasCoords ? Math.min(180, Math.max(-180, Number(input.lng) || 0)) : 0,
    mapsUrl: clampString((input.mapsUrl || '').trim(), 1000),
    notes: clampString((input.notes || '').trim(), 600),
  };
}

export function subscribeTripWishlist(
  tripId: string,
  onData: (items: TripWishlistItem[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `trips/${tripId}/wishlist`;
  const q = query(collection(db, 'trips', tripId, 'wishlist'), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: TripWishlistItem[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TripWishlistItem, 'id'>),
      }));
      rows.sort((a, b) => {
        const aMs = a.createdAt?.toMillis?.() ?? 0;
        const bMs = b.createdAt?.toMillis?.() ?? 0;
        if (aMs !== bMs) return bMs - aMs;
        return a.placeName.localeCompare(b.placeName);
      });
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function addTripWishlistItem(
  tripId: string,
  userUid: string,
  input: UpsertTripWishlistInput
): Promise<string> {
  if (!userUid) throw new Error('กรุณาเข้าสู่ระบบก่อนเพิ่มสถานที่');
  if (!ID_PATTERN.test(tripId)) throw new Error('ไม่พบรหัสทริปที่ถูกต้อง');
  const itemId = generateSafeId('wsh');
  const path = `trips/${tripId}/wishlist/${itemId}`;
  const fields = sanitizeWishlistFields(input);

  try {
    await setDoc(doc(db, 'trips', tripId, 'wishlist', itemId), {
      tripId,
      ...fields,
      createdByUid: userUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return itemId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTripWishlistItem(
  tripId: string,
  itemId: string,
  input: UpsertTripWishlistInput
): Promise<void> {
  if (!ID_PATTERN.test(tripId) || !ID_PATTERN.test(itemId)) return;
  const path = `trips/${tripId}/wishlist/${itemId}`;
  const fields = sanitizeWishlistFields(input);

  try {
    await updateDoc(doc(db, 'trips', tripId, 'wishlist', itemId), {
      ...fields,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTripWishlistItem(tripId: string, itemId: string): Promise<void> {
  if (!ID_PATTERN.test(tripId) || !ID_PATTERN.test(itemId)) return;
  const path = `trips/${tripId}/wishlist/${itemId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'wishlist', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------------------------
// Trip Checklist (pre-trip & packing list)
// ---------------------------------------------------------------------------

const VALID_CHECKLIST_CATEGORIES = new Set<ChecklistCategory>([
  'documents',
  'clothes',
  'tech',
  'health',
  'essentials',
  'todo',
]);

export interface UpsertTripChecklistInput {
  title: string;
  category: ChecklistCategory;
  assignee: string;
  notes: string;
  isChecked?: boolean;
}

function sanitizeChecklistFields(input: UpsertTripChecklistInput) {
  return {
    title: clampString((input.title || '').trim(), 120) || 'รายการใหม่',
    category: VALID_CHECKLIST_CATEGORIES.has(input.category) ? input.category : 'essentials',
    assignee: clampString((input.assignee || '').trim(), 80),
    notes: clampString((input.notes || '').trim(), 300),
  };
}

export function subscribeTripChecklist(
  tripId: string,
  onData: (items: TripChecklistItem[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `trips/${tripId}/checklist`;
  const q = query(collection(db, 'trips', tripId, 'checklist'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: TripChecklistItem[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TripChecklistItem, 'id'>),
      }));
      rows.sort((a, b) => {
        if (a.isChecked !== b.isChecked) return a.isChecked ? 1 : -1;
        const aMs = a.createdAt?.toMillis?.() ?? 0;
        const bMs = b.createdAt?.toMillis?.() ?? 0;
        if (aMs !== bMs) return aMs - bMs;
        return a.title.localeCompare(b.title);
      });
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function addTripChecklistItem(
  tripId: string,
  userUid: string,
  input: UpsertTripChecklistInput
): Promise<string> {
  if (!userUid) throw new Error('กรุณาเข้าสู่ระบบก่อนเพิ่มรายการ');
  if (!ID_PATTERN.test(tripId)) throw new Error('ไม่พบรหัสทริปที่ถูกต้อง');
  const itemId = generateSafeId('chk');
  const path = `trips/${tripId}/checklist/${itemId}`;
  const fields = sanitizeChecklistFields(input);

  try {
    await setDoc(doc(db, 'trips', tripId, 'checklist', itemId), {
      tripId,
      ...fields,
      isChecked: Boolean(input.isChecked),
      createdByUid: userUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return itemId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addTripChecklistItemsBulk(
  tripId: string,
  userUid: string,
  items: Array<{ title: string; category: ChecklistCategory }>,
  existingItems: TripChecklistItem[]
): Promise<number> {
  if (!userUid || !ID_PATTERN.test(tripId)) return 0;
  const existingTitles = new Set(existingItems.map((item) => item.title.trim().toLowerCase()));
  const toAdd = items.filter((item) => {
    const clean = item.title.trim().toLowerCase();
    return clean.length > 0 && !existingTitles.has(clean);
  });
  if (toAdd.length === 0) return 0;

  const path = `trips/${tripId}/checklist`;
  try {
    const batch = writeBatch(db);
    for (const item of toAdd.slice(0, 20)) {
      const itemId = generateSafeId('chk');
      const safeCat = VALID_CHECKLIST_CATEGORIES.has(item.category) ? item.category : 'essentials';
      batch.set(doc(db, 'trips', tripId, 'checklist', itemId), {
        tripId,
        title: clampString(item.title.trim(), 120),
        category: safeCat,
        isChecked: false,
        assignee: '',
        notes: '',
        createdByUid: userUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return Math.min(toAdd.length, 20);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleTripChecklistItem(
  tripId: string,
  itemId: string,
  isChecked: boolean
): Promise<void> {
  if (!ID_PATTERN.test(tripId) || !ID_PATTERN.test(itemId)) return;
  const path = `trips/${tripId}/checklist/${itemId}`;
  try {
    await updateDoc(doc(db, 'trips', tripId, 'checklist', itemId), {
      isChecked: Boolean(isChecked),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTripChecklistItem(
  tripId: string,
  itemId: string,
  input: UpsertTripChecklistInput
): Promise<void> {
  if (!ID_PATTERN.test(tripId) || !ID_PATTERN.test(itemId)) return;
  const path = `trips/${tripId}/checklist/${itemId}`;
  const fields = sanitizeChecklistFields(input);
  const payload: Record<string, unknown> = {
    ...fields,
    updatedAt: serverTimestamp(),
  };
  if (typeof input.isChecked === 'boolean') {
    payload.isChecked = input.isChecked;
  }

  try {
    await updateDoc(doc(db, 'trips', tripId, 'checklist', itemId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTripChecklistItem(tripId: string, itemId: string): Promise<void> {
  if (!ID_PATTERN.test(tripId) || !ID_PATTERN.test(itemId)) return;
  const path = `trips/${tripId}/checklist/${itemId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'checklist', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteCheckedChecklistItems(
  tripId: string,
  checkedItems: TripChecklistItem[]
): Promise<number> {
  if (!ID_PATTERN.test(tripId)) return 0;
  const validIds = checkedItems.filter((item) => ID_PATTERN.test(item.id)).map((item) => item.id);
  if (validIds.length === 0) return 0;
  const path = `trips/${tripId}/checklist`;
  try {
    const batch = writeBatch(db);
    for (const id of validIds.slice(0, 200)) {
      batch.delete(doc(db, 'trips', tripId, 'checklist', id));
    }
    await batch.commit();
    return Math.min(validIds.length, 200);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}


