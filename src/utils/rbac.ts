import {
  AppSectionId,
  FamilyFinanceDB,
  FamilyMemberPermissions,
  FamilyMemberProfile,
  FamilyWorkspaceMember,
  FamilyWorkspaceRole,
  PermissionAction,
  SectionPermissionSet,
  SectionPermissionsMatrix,
  SyncMutationType,
  VisibilityScope,
} from '../types/finance';

export const APP_SECTIONS: ReadonlyArray<{ id: AppSectionId; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'income', label: 'Income' },
  { id: 'business', label: 'Business' },
  { id: 'vehicles', label: 'Vehicles' },
  { id: 'chitti', label: 'Chitty' },
  { id: 'bankAccounts', label: 'Banks' },
  { id: 'cashManagement', label: 'Cash & Transfers' },
  { id: 'loans', label: 'Loans' },
  { id: 'moneyGiven', label: 'Money Given' },
  { id: 'savings', label: 'Savings' },
  { id: 'rentalHouses', label: 'Rent & Lease' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'reports', label: 'Reports' },
  { id: 'history', label: 'History & Audit' },
  { id: 'settings', label: 'Settings' },
];

export const PERMISSION_ACTIONS: ReadonlyArray<{ id: PermissionAction; label: string }> = [
  { id: 'view', label: 'View' },
  { id: 'add', label: 'Add' },
  { id: 'edit', label: 'Edit' },
  { id: 'delete', label: 'Delete' },
  { id: 'manageSettings', label: 'Manage Settings' },
  { id: 'manageAccess', label: 'Manage Access' },
];

export const DEFAULT_OWNER_PERMISSIONS: FamilyMemberPermissions = {
  canViewAllFamilyRecords: true,
  canAddRecords: true,
  canEditRecords: true,
  canDeleteRecords: true,
  canViewReports: true,
  canManageBankAccounts: true,
  canManageBusiness: true,
  canManageSettings: true,
  canExportBackup: true,
};

export const ROLE_PERMISSION_PRESETS: Record<string, FamilyMemberPermissions> = {
  admin: { ...DEFAULT_OWNER_PERMISSIONS },
  owner: { ...DEFAULT_OWNER_PERMISSIONS },
  'family admin': { ...DEFAULT_OWNER_PERMISSIONS },
  spouse: {
    canViewAllFamilyRecords: true,
    canAddRecords: true,
    canEditRecords: true,
    canDeleteRecords: false,
    canViewReports: true,
    canManageBankAccounts: true,
    canManageBusiness: true,
    canManageSettings: false,
    canExportBackup: true,
  },
  partner: {
    canViewAllFamilyRecords: true,
    canAddRecords: true,
    canEditRecords: true,
    canDeleteRecords: false,
    canViewReports: true,
    canManageBankAccounts: true,
    canManageBusiness: true,
    canManageSettings: false,
    canExportBackup: true,
  },
  accountant: {
    canViewAllFamilyRecords: true,
    canAddRecords: true,
    canEditRecords: true,
    canDeleteRecords: false,
    canViewReports: true,
    canManageBankAccounts: true,
    canManageBusiness: true,
    canManageSettings: false,
    canExportBackup: true,
  },
  member: {
    canViewAllFamilyRecords: true,
    canAddRecords: true,
    canEditRecords: false,
    canDeleteRecords: false,
    canViewReports: true,
    canManageBankAccounts: false,
    canManageBusiness: false,
    canManageSettings: false,
    canExportBackup: false,
  },
  'family member': {
    canViewAllFamilyRecords: true,
    canAddRecords: true,
    canEditRecords: false,
    canDeleteRecords: false,
    canViewReports: true,
    canManageBankAccounts: false,
    canManageBusiness: false,
    canManageSettings: false,
    canExportBackup: false,
  },
  viewer: {
    canViewAllFamilyRecords: true,
    canAddRecords: false,
    canEditRecords: false,
    canDeleteRecords: false,
    canViewReports: true,
    canManageBankAccounts: false,
    canManageBusiness: false,
    canManageSettings: false,
    canExportBackup: false,
  },
  'view only': {
    canViewAllFamilyRecords: true,
    canAddRecords: false,
    canEditRecords: false,
    canDeleteRecords: false,
    canViewReports: true,
    canManageBankAccounts: false,
    canManageBusiness: false,
    canManageSettings: false,
    canExportBackup: false,
  },
};

export function createEmptyPermissionSet(defaultVal: boolean = false): SectionPermissionSet {
  return {
    view: defaultVal,
    add: defaultVal,
    edit: defaultVal,
    delete: defaultVal,
    manageSettings: defaultVal,
    manageAccess: defaultVal,
  };
}

export function createEmptyPermissionsMatrix(defaultVal: boolean = false): SectionPermissionsMatrix {
  const out = {} as SectionPermissionsMatrix;
  for (const s of APP_SECTIONS) {
    out[s.id] = createEmptyPermissionSet(defaultVal);
  }
  return out;
}

/**
 * Safe minimum default permissions for newly invited users (dashboard.view only; all writes false).
 */
export function createMinimalDefaultMatrix(): SectionPermissionsMatrix {
  const matrix = createEmptyPermissionsMatrix(false);
  matrix.dashboard.view = true;
  return matrix;
}

export function createRolePresetMatrix(role: FamilyWorkspaceRole): SectionPermissionsMatrix {
  if (role === 'Owner') {
    return createEmptyPermissionsMatrix(true);
  }
  const matrix = createEmptyPermissionsMatrix(false);
  if (role === 'View Only') {
    for (const s of APP_SECTIONS) {
      if (s.id === 'settings') continue;
      matrix[s.id].view = true;
    }
    return matrix;
  }
  if (role === 'Family Member') {
    for (const s of APP_SECTIONS) {
      if (s.id === 'settings') {
        matrix[s.id].view = true;
        continue;
      }
      matrix[s.id].view = true;
      if (
        s.id === 'expenses' ||
        s.id === 'income' ||
        s.id === 'vehicles' ||
        s.id === 'calendar'
      ) {
        matrix[s.id].add = true;
      }
    }
    return matrix;
  }
  // Family Admin: full view/add/edit across operational sections; settings/access remain off unless explicitly granted by Owner
  for (const s of APP_SECTIONS) {
    matrix[s.id].view = true;
    if (s.id !== 'reports' && s.id !== 'history' && s.id !== 'dashboard') {
      matrix[s.id].add = true;
      matrix[s.id].edit = true;
    }
  }
  return matrix;
}

export function normalizePermissionsMatrix(
  input?: Partial<SectionPermissionsMatrix> | null,
  fallbackRole: FamilyWorkspaceRole = 'View Only'
): SectionPermissionsMatrix {
  const base =
    fallbackRole === 'Owner'
      ? createEmptyPermissionsMatrix(true)
      : createMinimalDefaultMatrix();
  if (!input) return base;
  for (const sec of APP_SECTIONS) {
    const incoming = input[sec.id];
    if (incoming && typeof incoming === 'object') {
      base[sec.id] = {
        view: Boolean(incoming.view),
        add: Boolean(incoming.add),
        edit: Boolean(incoming.edit),
        delete: Boolean(incoming.delete),
        manageSettings: Boolean(incoming.manageSettings),
        manageAccess: Boolean(incoming.manageAccess),
      };
    }
  }
  return base;
}

export function canAccessSection(
  member: FamilyWorkspaceMember | null | undefined,
  section: AppSectionId,
  action: PermissionAction = 'view',
  workspaceMode: 'personal' | 'family' = 'personal'
): boolean {
  // Single-user personal mode or no external workspace member -> full owner access
  if (!member) return true;
  if (!member.active) return false;
  if (member.role === 'Owner') return true;
  if (workspaceMode === 'personal') return false;
  const sec = member.permissions?.[section];
  if (!sec) return false;
  return Boolean(sec[action]);
}

export function mapMutationToSectionAndAction(
  type: SyncMutationType
): { section: AppSectionId; action: PermissionAction } {
  if (
    type === 'update_settings' ||
    type === 'update_branding' ||
    type === 'reset_branding' ||
    type === 'update_notification_settings'
  ) {
    return { section: 'settings', action: 'manageSettings' };
  }
  if (type === 'upsert_bank_account' || type === 'save_reconciliation') {
    return { section: 'bankAccounts', action: 'edit' };
  }
  if (type === 'delete_bank_account') {
    return { section: 'bankAccounts', action: 'delete' };
  }
  if (type === 'upsert_bank_transfer') {
    return { section: 'cashManagement', action: 'add' };
  }
  if (type === 'delete_bank_transfer') {
    return { section: 'cashManagement', action: 'delete' };
  }
  if (type === 'upsert_income') return { section: 'income', action: 'add' };
  if (type === 'delete_income') return { section: 'income', action: 'delete' };
  if (type === 'upsert_expense' || type === 'upsert_category' || type === 'upsert_budget') {
    return { section: 'expenses', action: 'add' };
  }
  if (type === 'delete_expense' || type === 'delete_category' || type === 'delete_budget') {
    return { section: 'expenses', action: 'delete' };
  }
  if (
    type.startsWith('upsert_business') ||
    type === 'rename_business_category' ||
    type === 'settle_business_party'
  ) {
    return { section: 'business', action: 'add' };
  }
  if (type.startsWith('delete_business')) {
    return { section: 'business', action: 'delete' };
  }
  if (
    type.startsWith('upsert_vehicle') ||
    type === 'adjust_vehicle_odometer' ||
    type === 'make_vehicle_service' ||
    type === 'update_vehicle_settings'
  ) {
    return { section: 'vehicles', action: 'add' };
  }
  if (type.startsWith('delete_vehicle')) {
    return { section: 'vehicles', action: 'delete' };
  }
  if (type === 'upsert_chitti' || type === 'upsert_chitti_payment') {
    return { section: 'chitti', action: 'add' };
  }
  if (type === 'delete_chitti' || type === 'delete_chitti_payment') {
    return { section: 'chitti', action: 'delete' };
  }
  if (
    type === 'upsert_house' ||
    type === 'pay_rent' ||
    type === 'pay_house_bescom' ||
    type === 'upsert_house_rent_month' ||
    type === 'upsert_bescom_month' ||
    type === 'upsert_rent_lease_entry'
  ) {
    return { section: 'rentalHouses', action: 'add' };
  }
  if (type === 'delete_house' || type === 'delete_rent_lease_entry') {
    return { section: 'rentalHouses', action: 'delete' };
  }
  if (type === 'upsert_loan' || type === 'pay_loan_emi') {
    return { section: 'loans', action: 'add' };
  }
  if (type === 'delete_loan') {
    return { section: 'loans', action: 'delete' };
  }
  if (type === 'upsert_money_given' || type === 'return_money_given') {
    return { section: 'moneyGiven', action: 'add' };
  }
  if (type === 'delete_money_given') {
    return { section: 'moneyGiven', action: 'delete' };
  }
  if (type === 'upsert_savings' || type === 'deposit_savings') {
    return { section: 'savings', action: 'add' };
  }
  if (type === 'delete_savings') {
    return { section: 'savings', action: 'delete' };
  }
  if (type === 'upsert_reminder') return { section: 'calendar', action: 'add' };
  if (type === 'delete_reminder') return { section: 'calendar', action: 'delete' };
  return { section: 'expenses', action: 'add' };
}

export function resolveMemberPermissions(member?: FamilyMemberProfile | null): FamilyMemberPermissions {
  if (!member) {
    return { ...DEFAULT_OWNER_PERMISSIONS };
  }
  const roleKey = String(member.role || 'admin').trim().toLowerCase();
  if (member.isPrimaryOwner || roleKey === 'admin' || roleKey === 'owner' || roleKey === 'primary') {
    return {
      ...DEFAULT_OWNER_PERMISSIONS,
      ...(member.permissions || {}),
    };
  }
  const preset =
    ROLE_PERMISSION_PRESETS[roleKey] ||
    (roleKey.includes('view')
      ? ROLE_PERMISSION_PRESETS.viewer
      : roleKey.includes('spouse') || roleKey.includes('partner')
        ? ROLE_PERMISSION_PRESETS.spouse
        : roleKey.includes('account') || roleKey.includes('manager')
          ? ROLE_PERMISSION_PRESETS.accountant
          : ROLE_PERMISSION_PRESETS.member);

  return {
    ...preset,
    ...(member.permissions || {}),
  };
}

export function resolveActiveMemberProfile(
  db: FamilyFinanceDB | null | undefined,
  explicitMemberName?: string
): FamilyMemberProfile {
  const members = db?.settings?.familyMembers || [];
  const targetName = (explicitMemberName || db?.settings?.activeMemberName || '').trim().toLowerCase();
  if (members.length === 0) {
    return {
      id: 'member-primary',
      name: db?.settings?.activeMemberName || 'Family Admin',
      role: 'Admin',
      isPrimaryOwner: true,
      permissions: { ...DEFAULT_OWNER_PERMISSIONS },
    };
  }
  const found =
    members.find((m) => m.name.trim().toLowerCase() === targetName) ||
    members.find((m) => m.id === targetName) ||
    members[0];
  return {
    ...found,
    permissions: resolveMemberPermissions(found),
  };
}

export function isRecordVisibleToMember<T extends { visibility?: VisibilityScope; ownerMemberId?: string }>(
  record: T,
  activeMember: FamilyMemberProfile | null | undefined
): boolean {
  if (!record || record.visibility !== 'personal') {
    return true;
  }
  if (!activeMember) return true;
  const ownerId = (record.ownerMemberId || '').trim();
  if (!ownerId) return true;
  return ownerId === activeMember.id || ownerId.toLowerCase() === activeMember.name.trim().toLowerCase();
}

export function filterVisibleRecords<T extends { visibility?: VisibilityScope; ownerMemberId?: string }>(
  records: T[] | undefined,
  activeMember: FamilyMemberProfile | null | undefined
): T[] {
  if (!Array.isArray(records)) return [];
  return records.filter((item) => isRecordVisibleToMember(item, activeMember));
}

export function getRequiredPermissionForMutation(
  type: SyncMutationType
): keyof FamilyMemberPermissions {
  if (type === 'update_settings' || type === 'update_branding' || type === 'reset_branding') {
    return 'canManageSettings';
  }
  if (type.startsWith('delete_')) {
    return 'canDeleteRecords';
  }
  if (
    type === 'upsert_bank_account' ||
    type === 'save_reconciliation' ||
    type === 'upsert_bank_transfer'
  ) {
    return 'canManageBankAccounts';
  }
  if (
    type.startsWith('upsert_business') ||
    type === 'rename_business_category' ||
    type === 'settle_business_party'
  ) {
    return 'canManageBusiness';
  }
  if (type === 'update_notification_settings') {
    return 'canManageSettings';
  }
  return 'canAddRecords';
}

export function checkMutationPermission(
  db: FamilyFinanceDB,
  type: SyncMutationType,
  explicitMemberName?: string,
  workspaceMember?: FamilyWorkspaceMember | null
): { allowed: boolean; member: FamilyMemberProfile; missingPermission?: string } {
  if (workspaceMember) {
    const mapped = mapMutationToSectionAndAction(type);
    const allowedByMatrix = canAccessSection(
      workspaceMember,
      mapped.section,
      mapped.action,
      db.settings?.workspaceMode || 'family'
    );
    const profile: FamilyMemberProfile = {
      id: workspaceMember.uid,
      name: workspaceMember.displayName || workspaceMember.email,
      email: workspaceMember.email,
      role: workspaceMember.role,
      isPrimaryOwner: workspaceMember.role === 'Owner',
      sectionPermissions: workspaceMember.permissions,
    };
    if (!allowedByMatrix) {
      return {
        allowed: false,
        member: profile,
        missingPermission: `${mapped.section}.${mapped.action}`,
      };
    }
    return { allowed: true, member: profile };
  }

  const member = resolveActiveMemberProfile(db, explicitMemberName);
  const perms = resolveMemberPermissions(member);
  const required = getRequiredPermissionForMutation(type);
  if (!perms[required]) {
    return { allowed: false, member, missingPermission: required };
  }
  return { allowed: true, member };
}
