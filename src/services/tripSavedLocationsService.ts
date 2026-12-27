import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  clampString,
  db,
  generateSafeId,
  handleFirestoreError,
  ID_PATTERN,
  OperationType,
} from '../lib/firebase';
import type { SavedLocation, SaveLocationInput } from '../types/trip';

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

  const hasCoords = Boolean(
    input.hasCoords && Number.isFinite(input.lat) && Number.isFinite(input.lng)
  );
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
