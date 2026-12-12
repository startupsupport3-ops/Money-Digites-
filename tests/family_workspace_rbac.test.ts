import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  APP_SECTIONS,
  PERMISSION_ACTIONS,
  canAccessSection,
  checkMutationPermission,
  createMinimalDefaultMatrix,
  createRolePresetMatrix,
  mapMutationToSectionAndAction,
  normalizePermissionsMatrix,
} from '../src/utils/rbac';
import {
  serializeUserWorkspaceLink,
  serializeWorkspaceInvite,
  serializeWorkspaceMember,
} from '../src/services/firestoreSerializers';
import { createFreshZeroDatabase } from '../src/services/userFirestoreDb';
import { FamilyWorkspaceMember } from '../src/types/finance';

const rootDir = path.resolve(import.meta.dirname, '..');

test('16-section x 6-action RBAC matrix presets, normalization, and personal/family mode isolation', () => {
  assert.equal(APP_SECTIONS.length, 16);
  assert.equal(PERMISSION_ACTIONS.length, 6);

  const ownerMatrix = createRolePresetMatrix('Owner');
  const familyAdminMatrix = createRolePresetMatrix('Family Admin');
  const familyMemberMatrix = createRolePresetMatrix('Family Member');
  const viewOnlyMatrix = createRolePresetMatrix('View Only');
  const minimalMatrix = createMinimalDefaultMatrix();

  // Owner has every permission across all 16 sections
  for (const sec of APP_SECTIONS) {
    for (const act of PERMISSION_ACTIONS) {
      assert.equal(ownerMatrix[sec.id][act.id], true);
    }
  }

  // View Only can view everything except settings, and NEVER add/edit/delete/manageSettings/manageAccess
  for (const sec of APP_SECTIONS) {
    assert.equal(viewOnlyMatrix[sec.id].add, false);
    assert.equal(viewOnlyMatrix[sec.id].edit, false);
    assert.equal(viewOnlyMatrix[sec.id].delete, false);
    assert.equal(viewOnlyMatrix[sec.id].manageSettings, false);
    assert.equal(viewOnlyMatrix[sec.id].manageAccess, false);
    if (sec.id === 'settings') {
      assert.equal(viewOnlyMatrix[sec.id].view, false);
    } else {
      assert.equal(viewOnlyMatrix[sec.id].view, true);
    }
  }

  // Family Admin has operational add/edit, but cannot manageAccess or manageSettings by default
  assert.equal(familyAdminMatrix.expenses.add, true);
  assert.equal(familyAdminMatrix.expenses.edit, true);
  assert.equal(familyAdminMatrix.settings.manageAccess, false);
  assert.equal(familyAdminMatrix.settings.manageSettings, false);

  // Family Member can add expenses/income/vehicles/calendar but cannot delete or manage banks
  assert.equal(familyMemberMatrix.expenses.add, true);
  assert.equal(familyMemberMatrix.expenses.delete, false);
  assert.equal(familyMemberMatrix.bankAccounts.add, false);

  // Minimal default safely starts with dashboard.view only
  assert.equal(minimalMatrix.dashboard.view, true);
  assert.equal(minimalMatrix.expenses.add, false);

  // normalizePermissionsMatrix fills missing sections safely without elevation
  const normalizedPartial = normalizePermissionsMatrix(
    { expenses: { view: true, add: true, edit: false, delete: false, manageSettings: false, manageAccess: false } },
    'View Only'
  );
  assert.equal(normalizedPartial.expenses.add, true);
  assert.equal(normalizedPartial.loans.add, false);

  // Workspace mode isolation: non-Owner invited member is blocked when workspaceMode === 'personal'
  const viewMember: FamilyWorkspaceMember = {
    uid: 'mem-uid-1',
    userId: 'owner-uid-1',
    email: 'spouse@example.com',
    displayName: 'Spouse',
    role: 'Family Admin',
    active: true,
    permissions: familyAdminMatrix,
    joinedAt: '2026-11-25T10:00:00Z',
  };
  assert.equal(canAccessSection(viewMember, 'expenses', 'add', 'personal'), false);
  assert.equal(canAccessSection(viewMember, 'expenses', 'add', 'family'), true);

  // Inactive member is always blocked
  const disabledMember: FamilyWorkspaceMember = { ...viewMember, active: false };
  assert.equal(canAccessSection(disabledMember, 'dashboard', 'view', 'family'), false);

  // Solo user (member=null) always has full personal access
  assert.equal(canAccessSection(null, 'settings', 'manageAccess', 'personal'), true);
});

test('checkMutationPermission blocks View Only and missing-section writes while permitting explicit grants', () => {
  const db = createFreshZeroDatabase();
  db.settings.workspaceMode = 'family';

  const viewer: FamilyWorkspaceMember = {
    uid: 'uid-viewer',
    userId: 'uid-owner',
    email: 'viewer@example.com',
    displayName: 'Viewer',
    role: 'View Only',
    active: true,
    permissions: createRolePresetMatrix('View Only'),
    joinedAt: '2026-11-25T10:00:00Z',
  };

  for (const mutType of [
    'upsert_expense',
    'delete_expense',
    'upsert_rent_lease_entry',
    'upsert_chitti_payment',
    'update_settings',
    'upsert_bank_transfer',
  ] as const) {
    const check = checkMutationPermission(db, mutType, undefined, viewer);
    assert.equal(check.allowed, false, `View Only must be blocked for ${mutType}`);
  }

  // Granting explicit add on rentalHouses permits upsert_rent_lease_entry but not delete_rent_lease_entry
  const customMember: FamilyWorkspaceMember = {
    ...viewer,
    role: 'Family Member',
    permissions: {
      ...createRolePresetMatrix('View Only'),
      rentalHouses: {
        view: true,
        add: true,
        edit: false,
        delete: false,
        manageSettings: false,
        manageAccess: false,
      },
    },
  };
  assert.equal(
    checkMutationPermission(db, 'upsert_rent_lease_entry', undefined, customMember).allowed,
    true
  );
  assert.equal(
    checkMutationPermission(db, 'delete_rent_lease_entry', undefined, customMember).allowed,
    false
  );
  assert.deepEqual(mapMutationToSectionAndAction('upsert_rent_lease_entry'), {
    section: 'rentalHouses',
    action: 'add',
  });
  assert.deepEqual(mapMutationToSectionAndAction('update_settings'), {
    section: 'settings',
    action: 'manageSettings',
  });
});

test('Workspace Firestore serializers and security rules enforce multi-user isolation and least privilege', () => {
  const inviteDoc = serializeWorkspaceInvite({
    id: 'inv-1',
    ownerUid: 'owner-1',
    ownerName: 'Harish',
    ownerEmail: 'harish@example.com',
    invitedEmail: 'Spouse@Example.COM ',
    invitedEmailLower: 'spouse@example.com',
    invitedName: 'Lakshmi',
    role: 'Family Member',
    permissions: createRolePresetMatrix('Family Member'),
    status: 'pending',
    expiresAt: '2026-12-10T00:00:00Z',
    createdAt: '2026-12-01T00:00:00Z',
  });
  assert.equal(inviteDoc.invitedEmailLower, 'spouse@example.com');
  assert.equal(inviteDoc.userId, 'owner-1');
  assert.equal(inviteDoc.role, 'Family Member');

  const memberDoc = serializeWorkspaceMember('owner-1', {
    uid: 'mem-1',
    email: 'Spouse@Example.com',
    displayName: 'Lakshmi',
    role: 'Family Member',
    active: true,
    permissions: createRolePresetMatrix('Family Member'),
    joinedAt: '2026-12-01T01:00:00Z',
    inviteId: 'inv-1',
  });
  assert.equal(memberDoc.userId, 'owner-1');
  assert.equal(memberDoc.uid, 'mem-1');
  assert.equal(memberDoc.email, 'spouse@example.com');
  assert.equal(memberDoc.inviteId, 'inv-1');

  const linkDoc = serializeUserWorkspaceLink({
    uid: 'mem-1',
    activeWorkspaceOwnerUid: 'owner-1',
    workspaceName: 'Harish Family',
    role: 'Family Member',
  });
  assert.equal(linkDoc.uid, 'mem-1');
  assert.equal(linkDoc.activeWorkspaceOwnerUid, 'owner-1');

  const rules = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
  assert.ok(rules.includes('match /workspaceMembers/{memberUid}'));
  assert.ok(rules.includes('match /familyInvites/{inviteId}'));
  assert.ok(rules.includes('match /userWorkspaceLinks/{uid}'));
  assert.ok(rules.includes('match /rentLeaseEntries/{entryId}'));
  assert.ok(rules.includes('canMemberSectionAction('));
  assert.ok(rules.includes('canMemberReadBankAccounts('));
  assert.ok(rules.includes('isValidInviteAcceptanceData('));
});
