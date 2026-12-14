/**
 * Dirty Dozen Security Invariant Verification Suite
 * Mirrors the exact boolean gates enforced in firestore.rules for all collections.
 */

export interface MockAuth {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface DirtyPayloadCase {
  id: string;
  name: string;
  expected: 'PERMISSION_DENIED';
  auth: MockAuth | null;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  path: string;
  payload: Record<string, unknown>;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyPayloadCase[] = [
  {
    id: 'DD-01',
    name: 'Unauthenticated Trip Create',
    expected: 'PERMISSION_DENIED',
    auth: null,
    operation: 'create',
    path: 'trips/trip_01',
    payload: { title: 'Kyoto Autumn', ownerUid: 'user_a' },
  },
  {
    id: 'DD-02',
    name: 'Unverified Email Create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'user_a', email: 'a@gmail.com', emailVerified: false },
    operation: 'create',
    path: 'trips/trip_01',
    payload: { title: 'Kyoto Autumn', ownerUid: 'user_a', ownerEmail: 'a@gmail.com' },
  },
  {
    id: 'DD-03',
    name: 'Identity Spoofing on Create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'user_b', email: 'b@gmail.com', emailVerified: true },
    operation: 'create',
    path: 'trips/trip_01',
    payload: { title: 'Spoofed Trip', ownerUid: 'user_a', ownerEmail: 'a@gmail.com' },
  },
  {
    id: 'DD-04',
    name: 'Shadow Field Injection',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'user_a', email: 'a@gmail.com', emailVerified: true },
    operation: 'create',
    path: 'trips/trip_01',
    payload: { title: 'Shadow Trip', ownerUid: 'user_a', isAdmin: true },
  },
  {
    id: 'DD-05',
    name: 'ID Poisoning',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'user_a', email: 'a@gmail.com', emailVerified: true },
    operation: 'create',
    path: `trips/${'x'.repeat(200)}`,
    payload: { title: 'Long ID Trip', ownerUid: 'user_a' },
  },
  {
    id: 'DD-06',
    name: 'Client Timestamp Forgery',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'user_a', email: 'a@gmail.com', emailVerified: true },
    operation: 'create',
    path: 'trips/trip_01',
    payload: { createdAt: '2020-01-01T00:00:00Z', updatedAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 'DD-07',
    name: 'Unbounded Array Poisoning',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'user_a', email: 'a@gmail.com', emailVerified: true },
    operation: 'update',
    path: 'trips/trip_01',
    payload: {
      sharedEmails: Array.from({ length: 21 }, (_, idx) => `u${idx}@gmail.com`),
    },
  },
  {
    id: 'DD-08',
    name: 'PII Blanket Read on User Profile',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'user_b', email: 'b@gmail.com', emailVerified: true },
    operation: 'get',
    path: 'users/user_a',
    payload: {},
  },
  {
    id: 'DD-09',
    name: 'Blanket List Query Scraping on sharedTrips',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'user_b', email: 'b@gmail.com', emailVerified: true },
    operation: 'list',
    path: 'sharedTrips',
    payload: {},
  },
  {
    id: 'DD-10',
    name: 'Viewer Privilege Escalation on Stop Create',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'viewer_1', email: 'viewer@gmail.com', emailVerified: true },
    operation: 'create',
    path: 'trips/trip_01/stops/stop_01',
    payload: { tripId: 'trip_01', placeName: 'Unauthorized Stop' },
  },
  {
    id: 'DD-11',
    name: 'Editor Ownership Hijack on Trip Update',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'editor_1', email: 'editor@gmail.com', emailVerified: true },
    operation: 'update',
    path: 'trips/trip_01',
    payload: { ownerUid: 'editor_1', sharedEmails: [] },
  },
  {
    id: 'DD-12',
    name: 'Orphaned Stop Write',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'user_a', email: 'a@gmail.com', emailVerified: true },
    operation: 'create',
    path: 'trips/missing_trip/stops/stop_01',
    payload: { tripId: 'other_trip', placeName: 'Orphan Stop' },
  },
  {
    id: 'DD-13',
    name: 'Cross-User Saved Location Read/Write',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'user_b', email: 'b@gmail.com', emailVerified: true },
    operation: 'list',
    path: 'users/user_a/savedLocations',
    payload: {},
  },
  {
    id: 'DD-14',
    name: 'Saved Location User Spoofing',
    expected: 'PERMISSION_DENIED',
    auth: { uid: 'user_b', email: 'b@gmail.com', emailVerified: true },
    operation: 'create',
    path: 'users/user_b/savedLocations/loc_01',
    payload: { userId: 'user_a', label: 'My Home' },
  },
];
