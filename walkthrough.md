# Security Summary

**Reviewed Files**: 19
**Issues Resolved**: 4

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Ephemeral Restart Hydration Guard | `server.ts` | 895 | Background backup scheduler audit logs (`5s` after startup) and backup exports called `saveDatabase(db)`, flipping `hasAdminMutationSinceBoot` to `true` and disabling pre-unlock Firestore hydration on an empty Render restart. | High | Fixed | Added `{ markAdminMutation: false }` option on `saveDatabase` for non-mutating background scheduler and backup audit writes, backed by `shouldNeedAdminCloudHydration` in `src/utils/adminCloudServer.ts`. |
| Credential & Settings Revision Sync | `server.ts` | 1249 | Password changes, security-question password resets, settings updates, and branding updates saved `family_finance.json` without incrementing `syncRevision`, causing cloud reconciliation to miss pushing updated credentials or settings. | Medium | Fixed | Incremented `db.syncRevision` and refreshed `db.lastUpdatedAt` across `/api/auth/change-password`, `/api/auth/reset-password`, `/api/finance/settings`, `/api/finance/branding`, and `/api/finance/branding/reset`. |
| Activity Log UTF-8 Size Check | `src/services/adminFirestoreDb.ts` | 773 | Measured `storeJson.length` in UTF-16 code units rather than UTF-8 bytes, risking rejection by Firestore security rules (`data.storeJson.size() <= 750000`) when names contain multi-byte Unicode characters. | Low | Fixed | Replaced `.length` checks with `new TextEncoder().encode(storeJson).length` plus an extra 150-session trim fallback before writing `config/userActivity`. |
| Upload Filename & Path Confinement | `server.ts` | 1939 | `/api/finance/upload` accepted raw `documentType` text and MIME subtypes into output filenames, and ZIP restore checked `dest.startsWith(UPLOADS_DIR)` without a trailing path separator. | Medium | Fixed | Restricted uploads to an explicit MIME-to-extension map (`jpg`, `png`, `webp`, `gif`, `pdf`), sanitized `documentType`, and enforced `path.resolve(...)` trailing-separator directory confinement on both uploads and ZIP restores. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Firestore Customer Isolation | `firestore.rules` | `/users/{userId}/**` permissions remain intact: strict `isOwner(userId)` non-anonymous Firebase UID ownership, immutable `userId`/`createdAt`, strict field allowlists, and append-only `auditLogs`. |
| Firestore Admin Isolation | `firestore.rules` | All Admin cloud data resides under `/adminWorkspaces/{adminUid}/**`, enforced by `isAuthorizedAdmin(adminUid)` requiring `request.auth.uid == adminUid`, `email_verified == true`, and exact lowercase email `startupsupport3@gmail.com`. |
| Dual Auth App Isolation | `src/firebase.ts` | Customer authentication runs on the `[DEFAULT]` Firebase app while Admin cloud sync runs on a separate named app (`[KUTUMBA_ADMIN_CLOUD]`), preventing session crossover. |
| Anti-Overwrite & Conflict Guards | `src/services/adminCloudHelpers.ts`, `src/utils/adminCloudServer.ts` | Empty ephemeral restarts return `skip_empty` if no cloud snapshot exists; unauthenticated `/api/admin/cloud/hydrate` is rejected with `409 SERVER_ALREADY_INITIALIZED` whenever persistent disk records or Admin mutations exist. |
| Server-Side Firebase Token Check | `src/utils/userActivityServer.ts`, `server.ts` | `/api/admin/cloud/export` requires both a valid Admin session and a cryptographically verified (RS256) Firebase ID token for `startupsupport3@gmail.com`; `/api/admin/cloud/hydrate` always verifies the Admin Firebase ID token. |
| Password & Key Handling | `server.ts`, `src/utils/backupArchive.ts` | Passwords and security answers use per-record random salts with `crypto.scryptSync` + `crypto.timingSafeEqual`; Admin credential hashes are stored in `config/credentials`, never inside customer collections or unauthenticated endpoints. |

## PoC Verification

### Ephemeral Render Restart Hydration Preserved Across Background Scheduler Ticks

#### Summary
| Field | Value |
|---|---|
| Issue Type | Ephemeral Restart Recovery Bypass |
| Impact | High |
| Affected File | `server.ts:895`, `server.ts:3370`, `src/utils/adminCloudServer.ts:18` |
| Test Scenario | Container restarts after 06:00 AM IST with empty local disk, then the background backup scheduler runs its startup tick 5 seconds later before Admin connects Google. |

#### How It Was Fixed
`saveDatabase` now accepts `options.markAdminMutation`, defaulting to `false` for `Initial Setup`, background scheduler ticks (`onAuditLog`), retry queue logs, and read-only backup exports so background housekeeping never marks an unhydrated default container as Admin-mutated.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Server boots with empty disk (`dbLoadedFromExistingDisk = false`, `hasAdminMutationSinceBoot = false`) | Hydration flag starts `true` |
| 2 | 5 seconds later, `startDailyBackupScheduler` runs `tick()` and invokes `onAuditLog` at `server.ts:3370` | Enters scheduler audit save |
| 3 | `saveDatabase(db, undefined, { markAdminMutation: false })` checks `options?.markAdminMutation` at `server.ts:901` | `hasAdminMutationSinceBoot` stays `false` |
| 4 | `GET /api/admin/cloud/status` evaluates `shouldNeedAdminCloudHydration(false, false)` at `server.ts:3120` | **Handled Safely (`needsCloudHydration: true` preserved)** |

#### Conclusion
**Fix Verified** - Background scheduled backup checks after an ephemeral Render restart no longer block automatic or pre-unlock Workspace Admin restoration from Firestore.

### Security-Question Password Reset Syncs Updated Hash to Firestore

#### Summary
| Field | Value |
|---|---|
| Issue Type | Revision Desynchronization on Credential Recovery |
| Impact | Medium |
| Affected File | `server.ts:1270` |
| Test Scenario | Admin resets password via `POST /api/auth/reset-password` while locked out (`syncRevision` previously stayed unchanged). |

#### How It Was Fixed
`/api/auth/change-password`, `/api/auth/reset-password`, `/api/finance/settings`, `/api/finance/branding`, and `/api/finance/branding/reset` now increment `db.syncRevision` and update `db.lastUpdatedAt` before persisting to disk.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Valid security answer submitted to `POST /api/auth/reset-password` | New scrypt salt & hash computed |
| 2 | `db.syncRevision = (db.syncRevision || 1) + 1` runs at `server.ts:1275` | Server revision strictly exceeds cloud revision |
| 3 | On subsequent Admin sign-in, `reconcileAdminSyncDecision` compares `serverSyncRevision > cloudSyncRevision` | **Handled Safely (`push_server_to_cloud` triggered)** |

#### Conclusion
**Fix Verified** - Password resets and settings/branding changes always advance `syncRevision` so updated credentials and preferences replicate to Firestore cleanly.

### Multi-Byte User Activity Payload Respects Firestore UTF-8 Byte Rule Limit

#### Summary
| Field | Value |
|---|---|
| Issue Type | Boundary Mismatch Between Client Budget and Rules Limit |
| Impact | Low |
| Affected File | `src/services/adminFirestoreDb.ts:773` |
| Test Scenario | `userActivityStore` contains multi-byte Unicode names (`260,000` Kannada characters = `780,000` UTF-8 bytes despite `.length < 740,000`). |

#### How It Was Fixed
`pushAdminWorkspaceToFirestore` now measures serialized `storeJson` using `new TextEncoder().encode(storeJson).length` and trims sessions progressively (`1500 -> 500 -> 150`) before queueing the Firestore write.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `snapshot.userActivityStore` enters `pushAdminWorkspaceToFirestore` at `src/services/adminFirestoreDb.ts:774` | `storeJson` serialized |
| 2 | `utf8ByteLength(storeJson)` evaluates UTF-8 byte length at `src/services/adminFirestoreDb.ts:781` | Exceeding payloads trimmed safely |
| 3 | Final write only occurs if `utf8ByteLength(storeJson) <= 740_000` (< Firestore `750_000` byte rule) | **Handled Safely (No batch rule rejection)** |

#### Conclusion
**Fix Verified** - Multi-byte Unicode user profiles cannot cause Firestore batch rejections against `data.storeJson.size() <= 750000`.

### Upload Filename Sanitization & Directory Prefix Confinement

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsanitized Upload Subpath & Prefix Confinement |
| Impact | Medium |
| Affected File | `server.ts:1939`, `server.ts:2890` |
| Test Scenario | Authenticated upload request passes `documentType: "../../evil"` or malicious MIME subtype, or ZIP extract tests sibling prefix directory match. |

#### How It Was Fixed
Restricted `/api/finance/upload` to an explicit MIME-to-extension allowlist, stripped non-alphanumeric characters from `documentType`, and validated resolved paths against `path.resolve(UPLOADS_DIR) + path.sep` in both upload and ZIP restore handlers.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request with `documentType: "../../evil"` arrives at `POST /api/finance/upload` | `requireSyncAuth` checks auth |
| 2 | `safeDocType` strips traversal characters and `extMap` validates MIME at `server.ts:1941` | Path normalized to flat safe name |
| 3 | `filePath.startsWith(uploadsRoot + path.sep)` verifies directory confinement at `server.ts:1961` | **Handled Safely (Confined to `UPLOADS_DIR`)** |

#### Conclusion
**Fix Verified** - Neither uploaded receipts nor restored archive entries can escape `UPLOADS_DIR`.
