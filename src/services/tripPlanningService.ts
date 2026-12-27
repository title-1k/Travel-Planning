import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
  type WriteBatch,
} from 'firebase/firestore';
import {
  clampString,
  db,
  generateSafeId,
  handleFirestoreError,
  ID_PATTERN,
  OperationType,
} from '../lib/firebase';
import type {
  ChecklistCategory,
  PlaceCategory,
  TripChecklistItem,
  TripDayHeader,
  TripWishlistItem,
} from '../types/trip';

// ---------------------------------------------------------------------------
// Trip Day Headers
// ---------------------------------------------------------------------------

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

export function stageWishlistDeleteInBatch(
  batch: WriteBatch,
  tripId: string,
  itemId: string
): void {
  if (!ID_PATTERN.test(tripId) || !ID_PATTERN.test(itemId)) return;
  batch.delete(doc(db, 'trips', tripId, 'wishlist', itemId));
}

export async function fetchTripWishlistCount(tripId: string): Promise<number> {
  if (!ID_PATTERN.test(tripId)) return 0;
  const path = `trips/${tripId}/wishlist`;
  try {
    const snap = await getCountFromServer(collection(db, 'trips', tripId, 'wishlist'));
    return snap.data().count;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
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

export async function fetchTripChecklistSummary(
  tripId: string
): Promise<{ total: number; checked: number }> {
  if (!ID_PATTERN.test(tripId)) return { total: 0, checked: 0 };
  const path = `trips/${tripId}/checklist`;
  try {
    const col = collection(db, 'trips', tripId, 'checklist');
    const [totalSnap, checkedSnap] = await Promise.all([
      getCountFromServer(col),
      getCountFromServer(query(col, where('isChecked', '==', true))),
    ]);
    return {
      total: totalSnap.data().count,
      checked: checkedSnap.data().count,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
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
