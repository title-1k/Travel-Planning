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
import type {
  CoverPreset,
  PlaceCategory,
  SharedTrip,
  SharedTripStop,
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
    const batch = writeBatch(db);
    for (const stop of stops) {
      batch.delete(doc(db, 'trips', tripId, 'stops', stop.id));
    }
    await batch.commit();

    if (shareId && ID_PATTERN.test(shareId)) {
      const sharedStopsSnap = await getDocs(
        query(collection(db, 'sharedTrips', shareId, 'stops'), limit(150))
      );
      if (!sharedStopsSnap.empty) {
        const sharedBatch = writeBatch(db);
        sharedStopsSnap.docs.forEach((d) => sharedBatch.delete(d.ref));
        await sharedBatch.commit();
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
  placeId: string;
  lat: number;
  lng: number;
  category: PlaceCategory;
  photoIndex: number;
  customPhotoUrl: string;
  notes: string;
}

function sanitizeStopFields(input: UpsertStopInput) {
  const safeDay = Math.min(30, Math.max(1, Math.round(input.dayNumber)));
  const safeStart = TIME_PATTERN.test(input.startTime) ? input.startTime : '09:00';
  const safeEnd = TIME_PATTERN.test(input.endTime) ? input.endTime : '10:30';
  const safeLat = Math.min(90, Math.max(-90, Number(input.lat) || 0));
  const safeLng = Math.min(180, Math.max(-180, Number(input.lng) || 0));
  const safePhotoIndex = Math.min(9, Math.max(0, Math.round(input.photoIndex || 0)));

  return {
    dayNumber: safeDay,
    startTime: safeStart,
    endTime: safeEnd,
    placeName: clampString(input.placeName, 160) || 'Unnamed Place',
    formattedAddress: clampString(input.formattedAddress, 300),
    placeId: clampString(input.placeId, 200),
    lat: safeLat,
    lng: safeLng,
    category: input.category,
    photoIndex: safePhotoIndex,
    customPhotoUrl: clampString(input.customPhotoUrl, 600),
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
  const clean = sanitizeStopFields(input);

  try {
    await setDoc(doc(db, 'trips', tripId, 'stops', stopId), {
      tripId,
      ...clean,
      createdByUid: userUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return stopId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTripStop(
  tripId: string,
  stopId: string,
  input: UpsertStopInput
): Promise<void> {
  const path = `trips/${tripId}/stops/${stopId}`;
  const clean = sanitizeStopFields(input);

  try {
    await updateDoc(doc(db, 'trips', tripId, 'stops', stopId), {
      ...clean,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTripStop(tripId: string, stopId: string): Promise<void> {
  const path = `trips/${tripId}/stops/${stopId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'stops', stopId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function publishOrSyncShareLink(
  trip: Trip,
  stops: TripStop[],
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
      const batch = writeBatch(db);
      existingStopsSnap.docs.forEach((d) => batch.delete(d.ref));
      for (const stop of stops) {
        const targetRef = doc(db, 'sharedTrips', shareId, 'stops', stop.id);
        batch.set(targetRef, {
          shareId,
          dayNumber: stop.dayNumber,
          startTime: stop.startTime,
          endTime: stop.endTime,
          placeName: clampString(stop.placeName, 160),
          formattedAddress: clampString(stop.formattedAddress, 300),
          placeId: clampString(stop.placeId, 200),
          lat: stop.lat,
          lng: stop.lng,
          category: stop.category,
          photoIndex: stop.photoIndex,
          customPhotoUrl: clampString(stop.customPhotoUrl, 600),
          notes: clampString(stop.notes, 600),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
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
}> {
  if (!ID_PATTERN.test(shareId)) {
    return { trip: null, stops: [] };
  }
  const path = `sharedTrips/${shareId}`;
  try {
    const snap = await getDoc(doc(db, 'sharedTrips', shareId));
    if (!snap.exists()) {
      return { trip: null, stops: [] };
    }
    const tripData = { id: snap.id, ...(snap.data() as Omit<SharedTrip, 'id'>) };
    if (!tripData.isActive) {
      return { trip: null, stops: [] };
    }
    const stopsSnap = await getDocs(
      query(collection(db, 'sharedTrips', shareId, 'stops'), limit(150))
    );
    const stops: SharedTripStop[] = stopsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SharedTripStop, 'id'>),
    }));
    stops.sort((a, b) => {
      if (a.dayNumber !== b.dayNumber) return a.dayNumber - b.dayNumber;
      return a.startTime.localeCompare(b.startTime);
    });
    return { trip: tripData, stops };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function cloneSharedTripToUser(
  user: User,
  sharedTrip: SharedTrip,
  stops: SharedTripStop[]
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
    const batch = writeBatch(db);
    for (const stop of stops) {
      const stopId = generateSafeId('stp');
      batch.set(doc(db, 'trips', newTripId, 'stops', stopId), {
        tripId: newTripId,
        dayNumber: stop.dayNumber,
        startTime: stop.startTime,
        endTime: stop.endTime,
        placeName: clampString(stop.placeName, 160),
        formattedAddress: clampString(stop.formattedAddress, 300),
        placeId: clampString(stop.placeId, 200),
        lat: stop.lat,
        lng: stop.lng,
        category: stop.category,
        photoIndex: stop.photoIndex,
        customPhotoUrl: clampString(stop.customPhotoUrl, 600),
        notes: clampString(stop.notes, 600),
        createdByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }

  return newTripId;
}
