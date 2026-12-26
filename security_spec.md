# Security Specification & Payload Audit — Nayem Knit Wear Ltd. IOU Portal

## 1. Data Invariants
1. **Voucher Ownership Integrity:** Every `/ious/{iouId}` document MUST record `ownerUid == request.auth.uid` on creation (unless created by a verified Admin), and `ownerUid`, `iouNumber`, and `createdAt` are immutable once created.
2. **PII & Cross-User Isolation:** Employee names and phone numbers inside `/ious/{iouId}` and emails inside `/users/{userId}` are strictly scoped so regular operators can only read/list documents where `ownerUid == request.auth.uid` (no blanket `isSignedIn()` reads).
3. **Self-Assigned Role Prevention:** Operators cannot create or update `/users/{userId}` with `role: 'admin'`, nor write to `/admins/{userId}` or `/settings/{settingId}`.
4. **Terminal Redemption Locking:** Once an IOU voucher reaches `status == 'redeemed'`, only a verified Admin can modify or delete it; non-admin operators cannot alter settled vouchers.
5. **Strict Schema & Timestamp Integrity:** All writes enforce `hasAll` + `hasOnly`, string `.size()` bounds, bounded `items` array (`1..5`), and `updatedAt == request.time`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read/write:** Any request with `request.auth == null` to `/ious/IOU-00202`.
2. **Unverified email admin spoof:** `request.auth.token.email == 'acc2022nkl@gmail.com'` with `email_verified: false` reading `/ious` or writing `/settings/sheet_config`.
3. **Cross-user read/list:** Operator B querying `/ious` without `where('ownerUid', '==', uidB)` or requesting `get('/ious/IOU-00202')` owned by Operator A.
4. **Identity spoofing on create:** Operator A creating `/ious/IOU-00205` with `ownerUid: 'operator-B-uid'`.
5. **Privilege escalation on profile create:** Operator A creating `/users/uidA` with `role: 'admin'`.
6. **Privilege escalation on profile update:** Operator A updating `/users/uidA` changing `role` from `'operator'` to `'admin'`.
7. **Shadow / ghost field injection:** Operator A creating `/ious/IOU-00205` with extra field `isApproved: true`.
8. **Invalid path ID / resource poisoning:** Writing `/ious/bad..id!` or 1.5KB string document ID.
9. **Client timestamp forgery:** Creating `/ious/IOU-00205` with `createdAt` or `updatedAt` in the past instead of `request.time`.
10. **Immutable field tampering:** Operator A updating `/ious/IOU-00205` to change `ownerUid`, `iouNumber`, or `createdAt`.
11. **Terminal state bypass:** Operator A updating `/ious/IOU-00202` after `status == 'redeemed'` back to `'pending'`.
12. **Unbounded array / negative amount poisoning:** Operator A creating `/ious/IOU-00205` with `items: []`, `items.length > 5`, or `totalAmount: -500`.
