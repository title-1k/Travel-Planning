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
  DATE_PATTERN,
  db,
  generateSafeId,
  handleFirestoreError,
  ID_PATTERN,
  OperationType,
  TIME_PATTERN,
} from '../lib/firebase';
import type { TripFlight } from '../types/trip';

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
    flightNumber:
      clampString((input.flightNumber || '').trim().toUpperCase(), 24) || 'FLIGHT',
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
