# Kutumba Finance Firestore Security Specification

## 1. Data Invariants
1. **Default-Deny Catch-All:** Any collection or document path not explicitly declared in `firestore.rules` MUST be denied (`allow read, write: if false;`).
2. **Strict Multi-Tenant Ownership & Family Workspace RBAC:** Every user workspace document under `/users/{userId}` and its nested subcollections (`/private`, `/finance`, `/bankAccounts`, `/bankTransfers`, `/rentalHouses`, `/rentLeaseEntries`, `/incomes`, `/expenses`, `/businessRecords`, `/businessProfiles`, `/businessParties`, `/businessInventory`, `/savingsGoals`, `/loans`, `/moneyGiven`, `/creditCards`, `/creditCardTransactions`, `/creditCardPayments`, `/budgets`, `/vehicles`, `/vehicleTrips`, `/vehicleFuelLogs`, `/vehicleMaintenanceLogs`, `/vehicleServiceSchedules`, `/vehicleDocuments`, `/chittis`, `/reminders`, `/attachments`, `/backups`, `/auditLogs`, `/workspaceMembers`) MUST be readable and writable ONLY by the authenticated non-anonymous workspace owner (`request.auth.uid == userId`) OR an active invited Family Workspace member in `/users/{userId}/workspaceMembers/{request.auth.uid}` whose section/action permission flag (`view`, `add`, `edit`, `delete`, `manageSettings`, `manageAccess`) evaluates to `true`.
3. **Zero Cross-User List / Query Access:** Top-level `/users` listing is disabled (`allow list: if false`). Subcollection `list` queries are strictly locked to owner or verified workspace member queries scoped to `userId`.
4. **PII Isolation:** User email and display name reside strictly in `/users/{userId}/private/profile`, readable/writable solely by `isOwner(userId)`. Invitations (`/familyInvites/{inviteId}`) are readable ONLY by the workspace owner or the verified recipient matching `request.auth.token.email.lower() == existing().invitedEmailLower && request.auth.token.email_verified == true`.
5. **Privilege Escalation Guard:** `role` on `/users/{userId}` MUST equal `'user'` on create and remain immutable on update. Accepted members in `/users/{userId}/workspaceMembers/{memberUid}` CANNOT promote themselves to `'Owner'`, CANNOT modify their own `permissions` or `role`, and self-join creation requires an atomic batch accepting a valid `/familyInvites/{inviteId}` whose exact `role`, `permissions`, `ownerUid`, and `invitedEmailLower` match the authenticated verified caller.
6. **Immutability & Server Timestamp Integrity:** `userId` and `createdAt` (`request.time`) are immutable once written; `updatedAt` MUST equal `request.time`.
7. **Anti-Update-Gap & Ghost Field Prevention:** Every collection enforces strict `keys().hasAll(...)` + `keys().hasOnly(...)` on create/update and field-level type + `.size()` checks + `isValidId(...)` path guard.
8. **Audit Log & Backup Protection:** Audit logs are append-only (no client update or delete); backups validate `checksumSha256`, `sizeBytes`, `source`, `status`, and immutable `userId`/`createdAt`.

## 2. The "Dirty Dozen" + Family RBAC Attack Payloads (All Must Result in `PERMISSION_DENIED`)
1. Unauthenticated read on `/users/userA/incomes/inc-1` -> DENIED.
2. Non-member User B reading User A's income document `/users/userA/incomes/inc-1` -> DENIED.
3. Non-member User B listing User A's collection `/users/userA/expenses` -> DENIED.
4. Any other user (even Family Member) reading User A's PII `/users/userA/private/profile` -> DENIED (`isOwner(userId)` only).
5. User A creating an income inside `/users/userA/incomes/inc-1` with spoofed `userId: "userB"` -> DENIED.
6. User A creating `/users/userA` with privilege escalation `role: "admin"` -> DENIED.
7. User A updating `/users/userA` to mutate `role` to `"admin"` -> DENIED.
8. User A updating `/users/userA/incomes/inc-1` with a ghost field `{ isVerified: true }` -> DENIED.
9. User A forging client timestamp `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> DENIED.
10. User A poisoning document ID `/users/userA/incomes/../../other` or >128-char ID -> DENIED (`isValidId`).
11. User A injecting >550KB string payload into `/users/userA/attachments/att-1` -> DENIED (`dataUrl.size()` guard).
12. User A attempting to modify an existing immutable `/users/userA/auditLogs/log-1` -> DENIED (`allow update: if false`).
13. View-Only Family Member attempting to create/update/delete an expense or rent/lease entry in `/users/userA/expenses/{id}` or `/users/userA/rentLeaseEntries/{id}` -> DENIED.
14. Family Member attempting to self-escalate `/users/userA/workspaceMembers/{memberUid}` `role` or `permissions`, or join without a valid atomic `/familyInvites/{inviteId}` acceptance -> DENIED.
15. Uninvited user or unverified email attempting to read/accept `/familyInvites/{inviteId}` or mutate invite `role`/`permissions` during acceptance -> DENIED.
