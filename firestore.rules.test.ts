import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createFreshZeroDatabase } from './src/services/userFirestoreDb';

const RULES_PATH = path.join(process.cwd(), 'firestore.rules');
const BLUEPRINT_PATH = path.join(process.cwd(), 'firebase-blueprint.json');

test('firestore.rules exists and enforces global default-deny catch-all', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf-8');
  assert.match(
    rules,
    /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/,
    'Global default-deny catch-all must deny all unmatched paths'
  );
  assert.equal(
    /allow\s+(read|write|get|list|create|update|delete)\s*:\s*if\s+true\b/.test(rules),
    false,
    'Dirty Dozen check: firestore.rules must never allow unconditional `if true`'
  );
  assert.match(
    rules,
    /sign_in_provider != 'anonymous'/,
    'Dirty Dozen check: must reject anonymous auth sessions'
  );
});

test('firestore.rules covers every collection defined in firebase-blueprint.json', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf-8');
  const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf-8')) as {
    firestore?: Record<string, { schema?: string; description?: string }>;
  };
  const paths = Object.keys(blueprint.firestore || {});
  assert.ok(paths.length >= 15, 'Blueprint should define all workspace subcollections');

  const expectedMatches = [
    'match /test/{docId}',
    'match /users/{userId}',
    'match /private/{docId}',
    'match /finance/{docId}',
    'match /bankAccounts/{accountId}',
    'match /rentalHouses/{houseId}',
    'match /rentLeaseEntries/{entryId}',
    'match /workspaceMembers/{memberUid}',
    'match /familyInvites/{inviteId}',
    'match /userWorkspaceLinks/{uid}',
    'match /incomes/{incomeId}',
    'match /expenses/{expenseId}',
    'match /businessRecords/{recordId}',
    'match /businessProfiles/{profileId}',
    'match /businessParties/{partyId}',
    'match /businessInventory/{itemId}',
    'match /savingsGoals/{goalId}',
    'match /loans/{loanId}',
    'match /moneyGiven/{recordId}',
    'match /chittis/{chittiId}',
    'match /creditCards/{cardId}',
    'match /creditCardTransactions/{txId}',
    'match /creditCardPayments/{paymentId}',
    'match /budgets/{budgetId}',
    'match /vehicles/{vehicleId}',
    'match /vehicleTrips/{tripId}',
    'match /vehicleFuelLogs/{fuelId}',
    'match /vehicleMaintenanceLogs/{maintId}',
    'match /vehicleServiceSchedules/{scheduleId}',
    'match /vehicleDocuments/{docId}',
    'match /reminders/{reminderId}',
    'match /attachments/{attachmentId}',
    'match /backups/{backupId}',
    'match /chunks/{chunkId}',
    'match /auditLogs/{logId}',
  ];

  for (const m of expectedMatches) {
    assert.ok(rules.includes(m), `Missing explicit rule block for ${m}`);
  }
  assert.match(rules, /data\.last4\.matches\('\^\[0-9\]\{4\}\$'\)/);
});

test('firestore.rules enforces list query ownership filter, field whitelists, and immutable audit logs', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf-8');

  // List queries must always bind existing().userId == request.auth.uid
  const listMatches = rules.match(/allow list:[^;]+;/g) || [];
  assert.ok(listMatches.length >= 12, 'Subcollections must define explicit allow list rules');
  for (const lm of listMatches) {
    if (lm.trim() === 'allow list: if false;') continue;
    assert.match(
      lm,
      /existing\(\)\.userId == request\.auth\.uid/,
      `List rule must enforce query userId ownership filter: ${lm}`
    );
  }

  // Immutable auditLogs & backups & attachments
  assert.match(
    rules,
    /match \/auditLogs\/\{logId\}[\s\S]*?allow update, delete: if false;/,
    'Audit logs must be strictly append-only (no update or delete)'
  );
  assert.match(
    rules,
    /match \/backups\/\{backupId\}[\s\S]*?allow update: if false;/,
    'Cloud backup snapshots must be immutable once created'
  );
  assert.match(
    rules,
    /hasOnly\(/,
    'Dirty Dozen check: schemas must whitelist exact allowed fields with hasOnly()'
  );
  assert.match(
    rules,
    /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(/,
    'Dirty Dozen check: updates must restrict mutable keys via affectedKeys().hasOnly()'
  );
  assert.match(
    rules,
    /incoming\(\)\.createdAt == existing\(\)\.createdAt/,
    'Dirty Dozen check: createdAt must remain immutable on update'
  );
});

test('firestore.rules isolates /adminWorkspaces/{adminUid} with verified Admin email enforcement and immutable audit logs', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf-8');
  assert.match(rules, /match \/adminWorkspaces\/\{adminUid\}/);
  assert.match(rules, /match \/config\/\{docId\}/);
  assert.match(rules, /match \/attachments\/\{attachmentId\}/);
  assert.match(rules, /isAuthorizedAdminEmail\(\)/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /incoming\(\)\.role == existing\(\)\.role/);
  assert.match(rules, /data\.role == 'workspace_admin'/);
  assert.match(
    rules,
    /match \/adminWorkspaces\/\{adminUid\}[\s\S]*?match \/auditLogs\/\{logId\}[\s\S]*?allow update, delete: if false;/,
    'Admin audit logs must remain strictly append-only'
  );
});

test('createFreshZeroDatabase never exposes admin password/salt/recovery hashes and matches blueprint', () => {
  const freshDb = createFreshZeroDatabase();
  assert.equal((freshDb.settings as any).passwordHash, undefined);
  assert.equal((freshDb.settings as any).salt, undefined);
  assert.equal((freshDb.settings as any).securityAnswerHash, undefined);
  assert.ok(freshDb.settings.branding);
  assert.ok(freshDb.settings.modules);
  assert.ok(freshDb.settings.dashboardCards);
  assert.equal(freshDb.bankAccounts.length, 1);
  assert.equal(freshDb.bankAccounts[0].currentBalance, 0);
});

test('firestore.rules allows owner legacy PII cleanup on /users/{userId} without allowing role escalation or arbitrary fields', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf-8');
  assert.match(
    rules,
    /match \/users\/\{userId\}[\s\S]*?allow update:[\s\S]*?isOwner\(userId\)[\s\S]*?hasImmutableUserAndCreated\(userId\)[\s\S]*?incoming\(\)\.role == existing\(\)\.role[\s\S]*?!\('email' in incoming\(\)\)[\s\S]*?!\('displayName' in incoming\(\)\)/
  );
  // Role must remain locked to 'user' and /users list must stay denied
  assert.match(rules, /match \/users\/\{userId\}\s*\{\s*allow list: if false;/);
  assert.match(rules, /data\.role == 'user'/);
});

test('firestore.rules enforces strict ownership, parentUserExists, immutable createdAt, and field whitelists across all vehicle subcollections', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf-8');
  const vehicleCollections = [
    'vehicles',
    'vehicleTrips',
    'vehicleFuelLogs',
    'vehicleMaintenanceLogs',
    'vehicleServiceSchedules',
    'vehicleDocuments',
  ];
  for (const col of vehicleCollections) {
    const colRegex = new RegExp(
      `match \\/${col}\\/\\{[^}]+\\}[\\s\\S]*?allow get:[\\s\\S]*?isOwner\\(userId\\)[\\s\\S]*?allow list:[\\s\\S]*?isOwner\\(userId\\) && existing\\(\\)\\.userId == request\\.auth\\.uid[\\s\\S]*?allow create:[\\s\\S]*?isOwner\\(userId\\) && parentUserExists\\(userId\\)[\\s\\S]*?hasCreateTimestamps\\(userId\\)[\\s\\S]*?allow update:[\\s\\S]*?isOwner\\(userId\\)[\\s\\S]*?hasImmutableUserAndCreated\\(userId\\)[\\s\\S]*?affectedKeys\\(\\)\\.hasOnly\\([\\s\\S]*?allow delete:[\\s\\S]*?isOwner\\(userId\\)`
    );
    assert.match(rules, colRegex, `Vehicle subcollection /${col} must enforce complete owner-only CRUD + immutability rules`);
  }
});

test('firestore.rules isolates /userActivitySessions and /adminWorkspaces/{adminUid}/activityArchive permanently with zero delete', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf-8');
  assert.match(rules, /match \/activityArchive\/\{monthKey\}/);
  assert.match(rules, /match \/userActivitySessions\/\{sessionId\}/);
  assert.match(
    rules,
    /match \/userActivitySessions\/\{sessionId\}[\s\S]*?allow get:[\s\S]*?isAuthorizedAdminEmail\(\)[\s\S]*?existing\(\)\.userId == request\.auth\.uid[\s\S]*?allow create:[\s\S]*?isValidUserActivitySession[\s\S]*?allow delete: if false;/
  );
  assert.match(
    rules,
    /match \/activityArchive\/\{monthKey\}[\s\S]*?isAuthorizedAdmin\(adminUid\)[\s\S]*?allow delete: if false;/
  );
});

test('firestore.rules enforces Family Workspace RBAC anti-self-escalation and atomic invite acceptance', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf-8');
  assert.match(rules, /function canMemberSectionAction\(userId, section, action\)/);
  assert.match(rules, /m\.role == 'Owner'/);
  assert.match(rules, /match \/workspaceMembers\/\{memberUid\}/);
  assert.match(rules, /incoming\(\)\.role != 'Owner'/);
  assert.match(rules, /existing\(\)\.role != 'Owner'/);
  assert.match(rules, /invAfterData\.status == 'accepted'/);
  assert.match(rules, /incoming\(\)\.role == invData\.role/);
  assert.match(rules, /incoming\(\)\.permissions == invData\.permissions/);
  assert.match(rules, /match \/familyInvites\/\{inviteId\}[\s\S]*?request\.auth\.token\.email_verified == true/);
  assert.match(rules, /match \/userWorkspaceLinks\/\{uid\}[\s\S]*?allow list: if false;/);
  assert.match(rules, /match \/rentLeaseEntries\/\{entryId\}[\s\S]*?isValidRentLeaseEntry/);
});

test('firestore.rules enforces strict owner isolation, chunk integrity, and immutability on /backups/{backupId}/chunks/{chunkId}', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf-8');
  assert.match(rules, /function isValidCloudBackupChunk\(data, userId, backupId, chunkId\)/);
  assert.match(
    rules,
    /match \/backups\/\{backupId\}[\s\S]*?match \/chunks\/\{chunkId\}[\s\S]*?allow get: if isValidId\(backupId\) && isValidId\(chunkId\) && isOwner\(userId\);[\s\S]*?allow list: if isValidId\(backupId\) && isOwner\(userId\) && existing\(\)\.userId == request\.auth\.uid;[\s\S]*?isValidCloudBackupChunk\(incoming\(\), userId, backupId, chunkId\)[\s\S]*?allow update: if false;[\s\S]*?allow delete: if isValidId\(backupId\) && isValidId\(chunkId\) && isOwner\(userId\);/
  );
  assert.match(rules, /data\.payload is string && data\.payload\.size\(\) >= 1 && data\.payload\.size\(\) <= 450000/);
  assert.match(rules, /data\.chunkSha256 is string && data\.chunkSha256\.size\(\) == 64/);
});

test('firestore.rules and client cloud backup service guard /users/{userId} root existence, legacy cleanup, and auto-backup batch isolation', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf-8');
  assert.match(
    rules,
    /match \/backups\/\{backupId\}[\s\S]*?allow create: if isValidId\(backupId\) &&[\s\S]*?isOwner\(userId\) &&[\s\S]*?parentUserExists\(userId\) &&[\s\S]*?isValidCloudBackup\(incoming\(\), userId, backupId\) &&[\s\S]*?hasCreateTimestamps\(userId\)/
  );
  assert.match(
    rules,
    /function isValidCloudBackup\(data, userId, backupId\)[\s\S]*?'snapshotChunked'[\s\S]*?'chunkCount'[\s\S]*?'chunkFormat'[\s\S]*?data\.source in \['auto', 'manual', 'pre_restore'\]/
  );
  assert.match(
    rules,
    /match \/users\/\{userId\}[\s\S]*?\(!\('createdAt' in existing\(\)\) \|\| !\(existing\(\)\.createdAt is timestamp\)\)[\s\S]*?incoming\(\)\.role == 'user'/
  );

  const userDbSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/services/userFirestoreDb.ts'),
    'utf-8'
  );
  assert.match(userDbSrc, /async function ensureUserWorkspaceRootReady/);
  assert.match(userDbSrc, /async function healUserWorkspaceRootDoc/);
  assert.match(
    userDbSrc,
    /export async function createAndVerifyUserCloudBackup[\s\S]*?ensureUserWorkspaceRootReady[\s\S]*?commitBatchOps\(buildBackupOps\(\)\)/
  );

  const ctxSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/context/FinanceContext.tsx'),
    'utf-8'
  );
  assert.match(ctxSrc, /autoUserCloudBackupInFlightRef/);
  assert.match(ctxSrc, /autoUserCloudBackupRetryAfterRef/);
  assert.match(ctxSrc, /firestoreKnownDocsRef\.current\.has\(USER_ROOT_KNOWN_KEY\)/);
});

