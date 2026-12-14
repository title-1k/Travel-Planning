# Security Specification — Meridian Trip Planner

## 1. Data Invariants
1. **Strict Ownership & Verified Email**: All reads and writes require `request.auth != null` and `request.auth.token.email_verified == true`.
2. **PII Isolation**:
   - `/users/{userId}` and `/users/{userId}/savedLocations/{locationId}` contain personal user profile and saved location data and are readable/writable ONLY by `request.auth.uid == userId` with a verified email.
   - `/trips/{tripId}` contains `ownerEmail`, `sharedEmails`, and `editorEmails` and is readable ONLY by the owner or explicitly listed `sharedEmails`.
   - `/sharedTrips/{shareId}` contains ZERO email addresses or PII and forbids `list` queries so links cannot be enumerated.
3. **Master Gate on Subcollections**:
   - `/trips/{tripId}/stops/{stopId}` and `/trips/{tripId}/photos/{stopId}` derive read/write access from the parent `/trips/{tripId}` document via `get()`.
   - `/sharedTrips/{shareId}/stops/{stopId}` and `/sharedTrips/{shareId}/photos/{stopId}` derive read/write access from the parent `/sharedTrips/{shareId}` document via `get()`.
4. **Immutable Ownership & Temporal Integrity**:
   - `ownerUid`, `ownerEmail`, and `createdAt` are immutable on updates.
   - `createdAt` and `updatedAt` must equal `request.time`.
5. **Bounded Arrays & Strings**:
   - All string fields enforce `.size()` limits matching `firebase-blueprint.json`.
   - `sharedEmails` and `editorEmails` are bounded to `.size() <= 20`.
   - All document IDs match `^[a-zA-Z0-9_-]+$`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Trip Create**: Creating `/trips/trip1` with `auth: null`.
2. **Unverified Email Create**: Creating `/trips/trip1` with `email_verified: false`.
3. **Identity Spoofing on Create**: Creating `/trips/trip1` where `ownerUid != request.auth.uid`.
4. **Shadow Field Injection**: Creating `/trips/trip1` with an extra field `isAdmin: true` or `ghost: 1`.
5. **ID Poisoning**: Creating `/trips/` + 200-char ID or `/trips/bad$id` failing `isValidId()`.
6. **Client Timestamp Forgery**: Creating `/trips/trip1` with `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
7. **Unbounded Array / Type Poisoning**: Updating `sharedEmails` with 21 emails or `[12345]`.
8. **PII Blanket Read**: Another user reading `/users/{otherUid}` or `/trips/{privateTripId}` without being in `sharedEmails`.
9. **Blanket List Query Scraping**: Running `list` on `/trips` without filtering to own/shared trips, or `list` on `/sharedTrips`.
10. **Viewer Privilege Escalation**: A `viewer` (in `sharedEmails` but not `editorEmails`) trying to create/update/delete a stop in `/trips/{tripId}/stops/{stopId}`.
11. **Editor Ownership Hijack**: An `editor` trying to update `title`, `ownerUid`, or `sharedEmails` on `/trips/{tripId}`.
12. **Orphaned Stop Write**: Creating `/trips/nonexistent/stops/stop1` where parent trip does not exist, or `tripId != parent`.
