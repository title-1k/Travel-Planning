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
import { parseTravelStopTitle } from '../lib/travelMeta';
import type {
  CoverPreset,
  PlaceCategory,
  SharedTrip,
  SharedTripStop,
  StopPhoto,
  Trip,
  TripStop,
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
      rows.sort((a, b) => {
        if (a.dayNumber !== b.dayNumber) return a.dayNumber - b.dayNumber;
        return a.startTime.localeCompare(b.startTime);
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
    return tripId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTripDetails(
  tripId: string,
  input: CreateTripInput
): Promise<void> {
  const path = `trips/${tripId}`;
  const safeStartDate = DATE_PATTERN.test(input.startDate) ? input.startDate : '2026-12-10';
  const safeEndDate = DATE_PATTERN.test(input.endDate) ? input.endDate : safeStartDate;
  const safeDayCount = Math.min(30, Math.max(1, Math.round(input.dayCount)));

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
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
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
  category: PlaceCategory;
  customPhotoUrl: string;
  hasUploadedPhoto: boolean;
  uploadedPhotoDataUrl?: string | null;
  removeUploadedPhoto?: boolean;
  notes: string;
}

function sanitizeStopFields(input: UpsertStopInput) {
  const safeDay = Math.min(30, Math.max(1, Math.round(input.dayNumber)));
  const safeStart = TIME_PATTERN.test(input.startTime) ? input.startTime : '09:00';
  const safeEnd = TIME_PATTERN.test(input.endTime) ? input.endTime : '10:30';
  const hasCoords = Boolean(input.hasCoords);
  const safeLat = hasCoords ? Math.min(90, Math.max(-90, Number(input.lat) || 0)) : 0;
  const safeLng = hasCoords ? Math.min(180, Math.max(-180, Number(input.lng) || 0)) : 0;

  return {
    dayNumber: safeDay,
    startTime: safeStart,
    endTime: safeEnd,
    placeName: clampString(input.placeName, 160) || 'Unnamed Place',
    formattedAddress: clampString(input.formattedAddress, 300),
    hasCoords,
    lat: safeLat,
    lng: safeLng,
    category: input.category,
    customPhotoUrl: clampString(input.customPhotoUrl, 600),
    hasUploadedPhoto: Boolean(input.hasUploadedPhoto),
    notes: clampString(input.notes, 600),
  };
}

export async function addTripStop(
  tripId: string,
  userUid: string,
  input: UpsertStopInput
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
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTripStop(
  tripId: string,
  stopId: string,
  input: UpsertStopInput,
  shifts: TravelStopShiftUpdate[] = []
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
    if (shifts.length > 0) {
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

export async function deleteTripStop(tripId: string, stopId: string): Promise<void> {
  const path = `trips/${tripId}/stops/${stopId}`;
  try {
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

export async function reorderTimetableStops(
  tripId: string,
  allStops: TripStop[],
  stopA: TripStop,
  stopB: TripStop
): Promise<void> {
  if (stopA.id === stopB.id) return;

  const dayA = Math.min(30, Math.max(1, Math.round(stopA.dayNumber)));
  const dayB = Math.min(30, Math.max(1, Math.round(stopB.dayNumber)));

  const involvesTransit =
    stopA.category === 'transit' ||
    stopB.category === 'transit' ||
    allStops.some(
      (s) =>
        (s.dayNumber === dayA || s.dayNumber === dayB) &&
        s.category === 'transit'
    );

  if (!involvesTransit) {
    await swapTripStopTimes(tripId, stopA, stopB);
    return;
  }

  const path = `trips/${tripId}/stops/${stopA.id}`;

  const computeDayReflow = (
    orderedList: TripStop[],
    targetDay: number,
    anchorStartMins: number
  ) => {
    const updates: {
      id: string;
      dayNumber: number;
      startTime: string;
      endTime: string;
      placeName: string;
    }[] = [];

    let cursor = anchorStartMins;

    for (let i = 0; i < orderedList.length; i += 1) {
      const item = orderedList[i];
      const dur = Math.max(
        5,
        parseTimeMinutes(item.endTime) - parseTimeMinutes(item.startTime)
      );
      const nextStartMins = Math.min(23 * 60 + 59, cursor);
      const nextEndMins = Math.min(23 * 60 + 59, nextStartMins + dur);
      const nextStart = formatTimeMinutes(nextStartMins);
      const nextEnd = formatTimeMinutes(nextEndMins);
      cursor = nextEndMins;

      let nextPlaceName = item.placeName;
      if (item.category === 'transit') {
        let prevPlace: TripStop | null = null;
        let nextPlace: TripStop | null = null;
        for (let p = i - 1; p >= 0; p -= 1) {
          if (orderedList[p].category !== 'transit') {
            prevPlace = orderedList[p];
            break;
          }
        }
        for (let n = i + 1; n < orderedList.length; n += 1) {
          if (orderedList[n].category !== 'transit') {
            nextPlace = orderedList[n];
            break;
          }
        }
        if (prevPlace && nextPlace) {
          const mode = parseTravelStopTitle(item.placeName).mode;
          nextPlaceName = clampString(
            `${mode}: ${prevPlace.placeName} → ${nextPlace.placeName}`,
            160
          );
        }
      }

      if (
        item.dayNumber !== targetDay ||
        item.startTime !== nextStart ||
        item.endTime !== nextEnd ||
        item.placeName !== nextPlaceName
      ) {
        updates.push({
          id: item.id,
          dayNumber: targetDay,
          startTime: nextStart,
          endTime: nextEnd,
          placeName: nextPlaceName,
        });
      }
    }

    return updates;
  };

  try {
    const allUpdates: ReturnType<typeof computeDayReflow> = [];

    if (dayA === dayB) {
      const dayList = allStops.filter((s) => s.dayNumber === dayA);
      const idxA = dayList.findIndex((s) => s.id === stopA.id);
      const idxB = dayList.findIndex((s) => s.id === stopB.id);
      if (idxA < 0 || idxB < 0) return;

      const anchorStartMins = parseTimeMinutes(dayList[0].startTime);
      let nextOrder = [...dayList];

      if ((stopA.category === 'transit') !== (stopB.category === 'transit')) {
        const [moved] = nextOrder.splice(idxA, 1);
        nextOrder.splice(idxB, 0, moved);
        nextOrder = clampTransitInsidePlaces(nextOrder);
      } else {
        const temp = nextOrder[idxA];
        nextOrder[idxA] = nextOrder[idxB];
        nextOrder[idxB] = temp;
      }

      allUpdates.push(...computeDayReflow(nextOrder, dayA, anchorStartMins));
    } else {
      const listA = allStops.filter((s) => s.dayNumber === dayA);
      const listB = allStops.filter((s) => s.dayNumber === dayB);
      const idxA = listA.findIndex((s) => s.id === stopA.id);
      const idxB = listB.findIndex((s) => s.id === stopB.id);
      if (idxA < 0 || idxB < 0) return;

      const anchorA = parseTimeMinutes(listA[0].startTime);
      const anchorB = parseTimeMinutes(listB[0].startTime);

      let nextA = [...listA];
      let nextB = [...listB];
      nextA[idxA] = stopB;
      nextB[idxB] = stopA;
      nextA = clampTransitInsidePlaces(nextA);
      nextB = clampTransitInsidePlaces(nextB);

      allUpdates.push(...computeDayReflow(nextA, dayA, anchorA));
      allUpdates.push(...computeDayReflow(nextB, dayB, anchorB));
    }

    if (allUpdates.length === 0) return;

    const batch = writeBatch(db);
    for (const u of allUpdates) {
      batch.update(doc(db, 'trips', tripId, 'stops', u.id), {
        dayNumber: u.dayNumber,
        startTime: u.startTime,
        endTime: u.endTime,
        placeName: u.placeName,
        updatedAt: serverTimestamp(),
      });
    }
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
          category: stop.category,
          customPhotoUrl: clampString(stop.customPhotoUrl, 600),
          hasUploadedPhoto: hasUploaded,
          notes: clampString(stop.notes, 600),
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
    stops.sort((a, b) => {
      if (a.dayNumber !== b.dayNumber) return a.dayNumber - b.dayNumber;
      return a.startTime.localeCompare(b.startTime);
    });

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
        category: stop.category,
        customPhotoUrl: clampString(stop.customPhotoUrl, 600),
        hasUploadedPhoto: hasValidPhoto,
        notes: clampString(stop.notes, 600),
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
