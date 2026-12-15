import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  ReactNode,
} from 'react';
import {
  GoogleAuthProvider,
  UserCredential,
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  updateProfile,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  hasPendingGoogleRedirectFlag,
  markGoogleRedirectPending,
} from '../utils/firebaseAuthConfig';
import { adminAuth, auth as firebaseAuth } from '../firebase';
import {
  EMAIL_VERIFICATION_REQUIRED_MESSAGE,
  registerWithEmailVerification,
  requiresEmailVerification,
  resendVerificationEmailForUser,
  sendCloudPasswordReset,
  signInWithEmailVerificationCheck,
} from '../services/emailAuthFlow';
import {
  FamilyFinanceDB,
  RentalHouse,
  BankAccount,
  BankTransferRecord,
  IncomeRecord,
  ExpenseRecord,
  BusinessRecord,
  SavingsGoal,
  LoanRecord,
  ChittiBiddingType,
  ChittiHistoryOrigin,
  ChittiPaymentEntry,
  ChittiPaymentStatus,
  ChittiRecord,
  ChittiSetupType,
  MoneyGivenRecord,
  Category,
  RecurringReminder,
  AdminSettings,
  BrandingSettings,
  LanguageCode,
  SyncMutation,
  SyncMutationType,
  SyncStatusState,
  SyncErrorEntry,
  SyncProgressState,
  BackupStatusSummary,
  DriveBackupFileItem,
  RestoreVerificationReport,
  AuditLog,
  HouseRentMonthRecord,
  BescomMonthRecord,
  HouseholdNotificationSettings,
  BusinessProfile,
  BusinessParty,
  BusinessInventoryItem,
  CreditCardRecord,
  CreditCardTransaction,
  BudgetRule,
  OnboardingState,
  AiCoachFeedbackItem,
  FamilyMemberProfile,
  FamilyMemberPermissions,
  VisibilityScope,
  VehicleProfile,
  VehicleTripRecord,
  VehicleFuelLog,
  VehicleMaintenanceLog,
  VehicleServiceSchedule,
  VehicleDocumentRecord,
  VehicleSettings,
  RentLeaseEntry,
  AppSectionId,
  PermissionAction,
  FamilyWorkspaceMember,
  FamilyWorkspaceInvite,
  UserWorkspaceLink,
  FamilyWorkspaceRole,
  SectionPermissionsMatrix,
  NotificationSoundSettings,
  UploadedNotificationSound,
} from '../types/finance';
import {
  canAccessSection,
  checkMutationPermission,
  createRolePresetMatrix,
  isRecordVisibleToMember,
  normalizePermissionsMatrix,
  resolveActiveMemberProfile,
  resolveMemberPermissions,
} from '../utils/rbac';
import { evaluateAccountShortfall, OverdraftCheckResult } from '../utils/overdraftCheck';
import { createIsolatedDemoDatabase } from '../utils/demoData';
import { answerAiCoachQuestion, computeAiCoachMetrics } from '../utils/aiCoachEngine';
import { CsvImportCandidateRow } from '../utils/csvStatementImport';
import {
  DEFAULT_BRANDING,
  mergeBrandingWithDefaults,
  syncDocumentBrandingHead,
} from '../utils/branding';
import {
  DEFAULT_NOTIFICATION_SOUND,
  mergeNotificationSoundWithDefaults,
} from '../utils/notificationSound';
import { setActiveCustomNotificationSoundUrl } from '../utils/reminderNotifications';
import {
  ColdStartTransientError,
  CONNECTION_RETRY_MESSAGE,
  SLOW_SERVER_MESSAGE,
  fetchWithTimeout,
  isTransientColdStartStatus,
  isTransientStartupError,
  parseJsonResponseSafe,
  sanitizeCustomerErrorMessage,
  waitForServerReadiness,
} from '../utils/startupResilience';
import { getISTDateString, getISTTimestamp, getISTYearMonth } from '../utils/dateIST';
import { translateText } from '../utils/i18n';
import { ensureDbMigrations } from '../utils/migrations';
import {
  applyMutationToDb,
  createMutationId,
  isAdminProtectedMutation,
  replaceOfflineMediaUrls,
} from '../utils/syncEngine';
import {
  createOfflinePasswordVerifier,
  verifyOfflinePassword,
} from '../utils/localCrypto';
import { getHouseForMonth } from '../utils/finance';
import { isChittiBankDebitEntry, resolveChittiPaymentAccount } from '../utils/chittiFinance';
import { collectVehicleAlerts } from '../utils/vehicleFinance';
import { computePendingRemindersBadgeCount } from '../utils/reminderNotifications';
import {
  clearStoredTabActivitySession,
  createActivitySessionId,
  flushPendingActivityLogouts,
  getClientDeviceInfo,
  loadStoredTabActivitySession,
  saveStoredTabActivitySession,
  sendTrackBackupHealth,
  sendTrackHeartbeat,
  sendTrackLogin,
  sendTrackLogout,
  sendTrackRegistration,
} from '../utils/activityTrackerClient';
import type { UserLoginSessionRecord } from '../utils/userActivity';
import {
  clearOfflineAdminSession,
  clearOfflineFirebaseSession,
  enqueueSyncMutation,
  getPendingMediaUploads,
  getPendingSyncMutations,
  loadOfflineAuthCache,
  loadOfflineDbSnapshot,
  markOfflineMediaUploaded,
  removeSyncMutations,
  replaceAllSyncMutations,
  saveOfflineAuthCache,
  saveOfflineDbSnapshot,
  saveOfflineMediaItem,
  loadSyncErrorHistory,
  appendSyncErrorHistory,
  clearSyncErrorHistoryStore,
  setActiveOfflineNamespace,
} from '../utils/offlineDb';
import {
  ExtractedUserAttachment,
  USER_ROOT_KNOWN_KEY,
  acceptWorkspaceInvite,
  buildUserBackupStatusSummary,
  buildUserBackupZipBlob,
  clearUserWorkspaceLink,
  clearVerifiedUserRootCache,
  computeUserCloudStorageStats,
  createAndVerifyUserCloudBackup,
  createWorkspaceInvite,
  fetchPendingInvitesForEmail,
  fetchUserWorkspaceLink,
  fetchWorkspaceInvites,
  fetchWorkspaceMembers,
  formatWorkspaceErrorMessage,
  isCustomerRestoreRunning,
  isValidKutumbaBackupShape,
  listUserCloudBackups,
  loadOrInitializeUserWorkspace,
  mapFirebaseAuthError,
  persistDbDiffToFirestore,
  recordUserGoogleDriveBackupLog,
  removeWorkspaceMember,
  resolveUserAttachmentDataUrl,
  restoreUserAttachmentsBatch,
  restoreUserCloudBackup,
  revokeWorkspaceInvite,
  saveUserCompressedAttachment,
  saveWorkspaceMember,
  setUserWorkspaceLink,
  syncUserActivitySessionToFirestore,
  verifyAndParseUserUploadFile,
  verifyUserCloudBackup,
  withCustomerRestoreLock,
} from '../services/userFirestoreDb';
import {
  clearInMemoryDriveToken,
  getCurrentGoogleUser,
  getInMemoryDriveToken,
  signInToGoogleDrive,
  signOutFromGoogleDrive,
} from '../services/googleDriveAuth';
import {
  DriveAuthExpiredError,
  USER_DRIVE_FOLDER_NAME,
  downloadCustomerDriveBackup,
  findOrCreateCustomerDriveFolder,
  listCustomerDriveBackups,
  uploadCustomerBackupToDrive,
  verifyCustomerDriveSession,
} from '../services/userDriveBackup';
import {
  reconcileAdminSyncDecision,
} from '../services/adminCloudHelpers';
import {
  loadAdminWorkspaceFromFirestore,
  pushAdminWorkspaceToFirestore,
  resolvePendingAdminCloudRedirect,
  signInAdminCloudWithGoogle,
  signOutAdminCloud,
  verifyAndKeepAuthorizedAdminUser,
} from '../services/adminFirestoreDb';

export const BRANDING_CACHE_KEY = 'kutumba_branding_cache';
export const BRANDING_LOGO_CACHE_KEY = 'kutumba_branding_logo_cache';
export const NOTIFICATION_SOUND_CACHE_KEY = 'tm_notification_sound_cache';
const LEGACY_DB_CACHE_KEY = 'kutumba_db_cache';
const ACCOUNT_MODE_STORAGE_KEY = 'kutumba_account_mode';
const LAST_FIREBASE_UID_KEY = 'kutumba_last_firebase_uid';

export type AccountMode = 'admin' | 'firebase_user';
export type AdminCloudSyncState = 'idle' | 'hydrating' | 'syncing' | 'synced' | 'error' | 'conflict';

interface CachedLogoEntry {
  url: string;
  dataUrl: string;
}

export function readCachedBranding(): BrandingSettings {
  try {
    const raw = localStorage.getItem(BRANDING_CACHE_KEY);
    if (raw) {
      return mergeBrandingWithDefaults(JSON.parse(raw));
    }
  } catch {
    // Ignore storage errors
  }
  return { ...DEFAULT_BRANDING };
}

export function readCachedNotificationSound(): NotificationSoundSettings {
  try {
    const raw = localStorage.getItem(NOTIFICATION_SOUND_CACHE_KEY);
    if (raw) {
      return mergeNotificationSoundWithDefaults(JSON.parse(raw));
    }
  } catch {
    // Ignore storage errors
  }
  return {
    ...DEFAULT_NOTIFICATION_SOUND,
    uploadedSounds: [],
  };
}

export function readCachedLogoDataUrl(expectedUrl?: string | null): string | null {
  try {
    const raw = localStorage.getItem(BRANDING_LOGO_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedLogoEntry;
    if (!parsed || typeof parsed.dataUrl !== 'string') return null;
    if (expectedUrl && parsed.url !== expectedUrl) return null;
    return parsed.dataUrl;
  } catch {
    return null;
  }
}

interface FinanceContextType {
  db: FamilyFinanceDB | null;
  accountMode: AccountMode;
  firebaseUser: { uid: string; email: string | null; displayName: string | null } | null;
  pendingEmailVerification: { email: string; displayName: string | null } | null;
  branding: BrandingSettings;
  cachedLogoDataUrl: string | null;
  loading: boolean;
  slowStartup: boolean;
  retryStartup: () => Promise<void>;
  authRequired: boolean;
  publicSecurityQuestion: string;
  error: string | null;
  authGateError: string | null;
  clearAuthGateError: () => void;
  actionError: string | null;
  clearActionError: () => void;
  selectedMonth: string; // YYYY-MM (IST)
  setSelectedMonth: (month: string) => void;
  selectedDate: string | null; // YYYY-MM-DD (IST) or null for entire month
  setSelectedDate: (date: string | null) => void;
  isOnline: boolean;
  syncStatus: SyncStatusState;
  pendingSyncCount: number;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  syncProgress: SyncProgressState;
  syncErrorHistory: SyncErrorEntry[];
  clearSyncErrorHistory: () => Promise<void>;
  resolveSyncConflict: (
    conflictId: string,
    resolution: 'keep_server' | 'apply_local'
  ) => Promise<{ success: boolean; error?: string }>;
  getAdminAuthToken: () => string | null;
  syncNow: () => Promise<boolean>;
  isAdmin: boolean;
  masterAdminActive: boolean;
  setMasterAdminActive: (active: boolean) => void;
  loginAdmin: (
    password: string,
    rememberDevice: boolean,
    options?: { portal?: 'admin' | 'master_admin' }
  ) => Promise<{ success: boolean; error?: string }>;
  googleRedirectPending: boolean;
  loginWithGoogleWorkspace: (options?: {
    preferRedirect?: boolean;
    popupCredentialPromise?: Promise<UserCredential>;
  }) => Promise<{ success: boolean; error?: string; canOfferRedirectFallback?: boolean }>;
  retryWorkspaceLoad: () => Promise<{ success: boolean; error?: string }>;
  loginWithEmailPassword: (
    email: string,
    password: string,
    mode: 'signin' | 'register',
    displayName?: string
  ) => Promise<{
    success: boolean;
    verificationRequired?: boolean;
    message?: string;
    error?: string;
  }>;
  resendVerificationEmail: () => Promise<{
    success: boolean;
    alreadyVerified?: boolean;
    message?: string;
    error?: string;
  }>;
  checkEmailVerificationStatus: () => Promise<{ verified: boolean; error?: string }>;
  sendCloudPasswordResetEmail: (email: string) => Promise<{
    success: boolean;
    message?: string;
    error?: string;
  }>;
  logoutAdmin: () => void;
  logoutWorkspace: () => Promise<void>;
  changePassword: (current: string, next: string) => Promise<{ success: boolean; error?: string }>;
  resetPasswordWithSecurity: (answer: string, next: string) => Promise<{ success: boolean; error?: string }>;
  updateSettings: (settings: Partial<AdminSettings>) => Promise<boolean>;
  uploadBrandingLogo: (
    dataUrl: string,
    filename: string
  ) => Promise<{ success: boolean; logoUrl?: string; error?: string }>;
  saveBranding: (
    branding: Partial<BrandingSettings>,
    pendingLogoDataUrl?: string | null
  ) => Promise<{ success: boolean; branding?: BrandingSettings; error?: string }>;
  resetBranding: () => Promise<{ success: boolean; branding?: BrandingSettings; error?: string }>;
  notificationSound: NotificationSoundSettings;
  uploadNotificationSound: (
    dataUrl: string,
    filename: string
  ) => Promise<{
    success: boolean;
    sound?: UploadedNotificationSound;
    notificationSound?: NotificationSoundSettings;
    error?: string;
  }>;
  saveNotificationSound: (
    activeSoundId: string
  ) => Promise<{
    success: boolean;
    notificationSound?: NotificationSoundSettings;
    error?: string;
  }>;
  deleteNotificationSound: (
    soundId: string
  ) => Promise<{
    success: boolean;
    notificationSound?: NotificationSoundSettings;
    error?: string;
  }>;
  saveRentalHouse: (house: Partial<RentalHouse> & { monthKey?: string }) => Promise<boolean>;
  recordRentalPayment: (
    houseId: string,
    params: { amount: number; date?: string; monthKey?: string; bankAccountId?: string; notes?: string }
  ) => Promise<boolean>;
  payHouseBescom: (
    houseId: string,
    params: {
      amount: number;
      date?: string;
      monthKey?: string;
      bankAccountId?: string;
      deductFromAccount?: boolean;
      notes?: string;
    }
  ) => Promise<boolean>;
  deleteRentalHouse: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveBankAccount: (
    acc: Partial<BankAccount> & { recalculateFromOpening?: boolean }
  ) => Promise<boolean>;
  saveReconciliation: (
    bankAccountId: string,
    actualBalance: number,
    date?: string,
    notes?: string
  ) => Promise<{ success: boolean; error?: string }>;
  deleteBankAccount: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveBankTransfer: (transfer: Partial<BankTransferRecord>) => Promise<boolean>;
  deleteBankTransfer: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => Promise<boolean>;
  translate: (key: string, fallback?: string) => string;
  activeFamilyMember: string;
  setActiveFamilyMember: (name: string) => Promise<boolean>;
  saveIncome: (income: Partial<IncomeRecord>) => Promise<boolean>;
  deleteIncome: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveExpense: (expense: Partial<ExpenseRecord>) => Promise<boolean>;
  deleteExpense: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveBusinessRecord: (record: Partial<BusinessRecord>) => Promise<boolean>;
  deleteBusinessRecord: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveSavingsGoal: (goal: Partial<SavingsGoal>) => Promise<boolean>;
  depositSavings: (
    goalId: string,
    params: {
      amount: number;
      date?: string;
      bankAccountId?: string;
      deductFromAccount?: boolean;
      entryType?: 'deposit' | 'withdrawal';
      notes?: string;
    }
  ) => Promise<boolean>;
  deleteSavingsGoal: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveLoan: (loan: Partial<LoanRecord>) => Promise<boolean>;
  payLoanEMI: (
    id: string,
    amount: number,
    bankAccountId: string,
    notes?: string,
    date?: string
  ) => Promise<boolean>;
  deleteLoan: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveChitti: (
    chitti: Partial<ChittiRecord> & {
      setupType?: ChittiSetupType;
      initialPaidMonths?: number;
      initialPaidAmount?: number;
      historicalEntries?: ChittiPaymentEntry[];
      allowExceedTotalMonths?: boolean;
    }
  ) => Promise<boolean>;
  saveChittiPayment: (
    chittiId: string,
    params: {
      paymentId?: string;
      amountPaid: number;
      biddingType: ChittiBiddingType;
      date?: string;
      paymentMethod?: string;
      bankAccountId?: string;
      historyOrigin?: ChittiHistoryOrigin;
      paymentStatus?: ChittiPaymentStatus;
      monthNumber?: number;
      monthLabel?: string;
      allowExceedTotalMonths?: boolean;
      allowDuplicateMonth?: boolean;
      notes?: string;
    }
  ) => Promise<boolean>;
  deleteChittiPayment: (
    chittiId: string,
    paymentId: string,
    adminPassword: string
  ) => Promise<{ success: boolean; error?: string }>;
  deleteChitti: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveMoneyGiven: (record: Partial<MoneyGivenRecord>) => Promise<boolean>;
  returnMoneyGiven: (
    id: string,
    amount: number,
    bankAccountId: string,
    notes?: string,
    date?: string
  ) => Promise<boolean>;
  deleteMoneyGiven: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveCategory: (cat: Partial<Category>) => Promise<boolean>;
  deleteCategory: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveRentLeaseEntry: (entry: Partial<RentLeaseEntry>) => Promise<boolean>;
  deleteRentLeaseEntry: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  upsertBusinessCategory: (name: string) => Promise<boolean>;
  renameBusinessCategory: (oldName: string, newName: string) => Promise<boolean>;
  deleteBusinessCategory: (name: string) => Promise<boolean>;
  saveReminder: (rem: Partial<RecurringReminder> & { autoAdvanceNextMonth?: boolean }) => Promise<boolean>;
  deleteReminder: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveHouseRentMonth: (
    data: Partial<HouseRentMonthRecord> & { dueDay?: number; autoAdvanceNextMonth?: boolean }
  ) => Promise<boolean>;
  saveBescomMonth: (data: Partial<BescomMonthRecord> & { dueDay?: number }) => Promise<boolean>;
  saveNotificationSettings: (
    settings: Partial<HouseholdNotificationSettings>
  ) => Promise<boolean>;
  uploadPhoto: (file: File, documentType: string) => Promise<{ url: string; filename: string; name: string } | null>;
  downloadBackup: () => Promise<{ success: boolean; error?: string }>;
  restoreBackup: (backupData: any) => Promise<boolean>;
  refreshData: () => Promise<void>;
  pendingRemindersCount: number;
  // Per-user Firebase cloud + Google Drive backups & restore
  userCloudBackupStatus: BackupStatusSummary | null;
  userDriveFiles: DriveBackupFileItem[];
  refreshUserCloudBackups: () => Promise<void>;
  connectUserGoogleDrive: () => Promise<{
    success: boolean;
    email?: string | null;
    folderName?: string;
    error?: string;
  }>;
  disconnectUserGoogleDrive: () => Promise<void>;
  refreshUserGoogleDriveBackups: () => Promise<{
    files: DriveBackupFileItem[];
    error?: string;
  }>;
  backupUserToGoogleDriveNow: (params?: {
    encryptionPassword?: string;
    source?: 'manual' | 'pre_restore';
  }) => Promise<{
    success: boolean;
    fileName?: string;
    sizeBytes?: number;
    uploadFileCount?: number;
    error?: string;
  }>;
  downloadUserGoogleDriveBackup: (file: DriveBackupFileItem) => Promise<{
    success: boolean;
    error?: string;
  }>;
  verifyUserGoogleDriveBackup: (
    file: DriveBackupFileItem,
    password?: string
  ) => Promise<{
    report: RestoreVerificationReport;
    snapshot: FamilyFinanceDB | null;
    attachments: ExtractedUserAttachment[];
  }>;
  restoreUserGoogleDriveBackup: (params: {
    file: DriveBackupFileItem;
    password?: string;
  }) => Promise<{
    success: boolean;
    preRestoreFileName?: string;
    restoredAttachments?: number;
    error?: string;
  }>;
  createManualUserCloudBackup: () => Promise<{
    success: boolean;
    error?: string;
    fileName?: string;
    sizeBytes?: number;
  }>;
  verifyUserCloudBackupById: (backupId: string) => Promise<RestoreVerificationReport>;
  restoreUserCloudBackupById: (
    backupId: string
  ) => Promise<{ success: boolean; error?: string; preRestoreFileName?: string }>;
  verifyUploadedUserBackupFile: (
    fileName: string,
    content: string,
    password?: string
  ) => Promise<{
    report: RestoreVerificationReport;
    snapshot: FamilyFinanceDB | null;
    attachments: ExtractedUserAttachment[];
  }>;
  restoreUploadedUserSnapshot: (
    snapshot: FamilyFinanceDB,
    fileName: string,
    attachments?: ExtractedUserAttachment[]
  ) => Promise<{
    success: boolean;
    error?: string;
    preRestoreFileName?: string;
    restoredAttachments?: number;
  }>;
  downloadUserCompleteZipBackup: (encryptionPassword?: string) => Promise<{
    success: boolean;
    error?: string;
    fileName?: string;
    uploadFileCount?: number;
  }>;
  resolveMediaUrl: (url: string) => Promise<string | null>;
  // Role-based access, Demo Sandbox, Undo, Shortfall Guard & New Feature Modules
  activeMemberProfile: FamilyMemberProfile;
  memberPermissions: FamilyMemberPermissions;
  canPerform: (perm: keyof FamilyMemberPermissions) => boolean;
  canSection: (section: AppSectionId, action?: PermissionAction) => boolean;
  isRecordVisible: <T extends { visibility?: VisibilityScope; ownerMemberId?: string }>(record: T) => boolean;
  // Confirmed Toast Notification
  toast: { id: string; message: string; tone: 'success' | 'offline' | 'error' } | null;
  dismissToast: () => void;
  showToast: (message: string, tone?: 'success' | 'offline' | 'error') => void;
  // Family Workspace Collaboration & Granular RBAC
  activeWorkspaceOwnerUid: string | null;
  userWorkspaceLink: UserWorkspaceLink | null;
  workspaceMembers: FamilyWorkspaceMember[];
  workspaceInvites: FamilyWorkspaceInvite[];
  pendingInvitesForMe: FamilyWorkspaceInvite[];
  activeWorkspaceMember: FamilyWorkspaceMember | null;
  refreshFamilyWorkspaceState: () => Promise<void>;
  inviteFamilyMember: (params: {
    email: string;
    invitedName?: string;
    role: Exclude<FamilyWorkspaceRole, 'Owner'>;
    permissions?: SectionPermissionsMatrix;
    expiresDays?: number;
  }) => Promise<{ success: boolean; invite?: FamilyWorkspaceInvite; error?: string }>;
  acceptPendingInvite: (invite: FamilyWorkspaceInvite) => Promise<{ success: boolean; error?: string }>;
  revokeWorkspaceInviteById: (inviteId: string) => Promise<{ success: boolean; error?: string }>;
  updateWorkspaceMemberAccess: (
    memberUid: string,
    updates: {
      role?: FamilyWorkspaceRole;
      active?: boolean;
      permissions?: SectionPermissionsMatrix;
      displayName?: string;
    }
  ) => Promise<{ success: boolean; error?: string }>;
  removeWorkspaceMemberByUid: (memberUid: string) => Promise<{ success: boolean; error?: string }>;
  switchActiveWorkspace: (
    ownerUid: string | null,
    workspaceName?: string,
    role?: FamilyWorkspaceRole
  ) => Promise<{ success: boolean; error?: string }>;
  demoMode: boolean;
  enterDemoMode: () => void;
  exitDemoMode: () => void;
  resetDemoData: () => void;
  canUndo: boolean;
  undoCount: number;
  latestUndoLabel: string | null;
  undoLastAction: () => Promise<{ success: boolean; label?: string; error?: string }>;
  pendingShortfallPrompt: { details: OverdraftCheckResult; actionLabel: string } | null;
  confirmShortfallProceed: () => void;
  cancelShortfallProceed: () => void;
  saveBusinessProfile: (profile: Partial<BusinessProfile>) => Promise<boolean>;
  deleteBusinessProfile: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveBusinessParty: (party: Partial<BusinessParty>) => Promise<boolean>;
  settleBusinessParty: (
    id: string,
    params: {
      amount: number;
      settlementType?: 'credit_sale' | 'payment_received' | 'credit_purchase' | 'payment_made';
      bankAccountId?: string;
      date?: string;
      notes?: string;
    }
  ) => Promise<boolean>;
  deleteBusinessParty: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveBusinessInventoryItem: (item: Partial<BusinessInventoryItem>) => Promise<boolean>;
  deleteBusinessInventoryItem: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveCreditCard: (card: Partial<CreditCardRecord>) => Promise<boolean>;
  deleteCreditCard: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveCreditCardTransaction: (tx: Partial<CreditCardTransaction>) => Promise<boolean>;
  deleteCreditCardTransaction: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  payCreditCardBill: (
    cardId: string,
    params: { amount: number; bankAccountId: string; date?: string; paymentMethod?: string; notes?: string }
  ) => Promise<boolean>;
  saveBudget: (budget: Partial<BudgetRule>) => Promise<boolean>;
  deleteBudget: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  importCsvStatementRows: (
    rows: CsvImportCandidateRow[],
    targetAccountId: string,
    targetType: 'bank' | 'credit_card'
  ) => Promise<{ success: boolean; importedCount: number; error?: string }>;
  saveOnboardingState: (onboarding: OnboardingState) => Promise<boolean>;
  saveAiCoachFeedback: (item: AiCoachFeedbackItem) => Promise<boolean>;
  askAiCoach: (
    question: string
  ) => Promise<{ success: boolean; answer: string; source: 'gemini' | 'deterministic' }>;
  // Vehicle Manager
  vehicleAlertsCount: number;
  saveVehicle: (vehicle: Partial<VehicleProfile>) => Promise<boolean>;
  adjustVehicleOdometer: (
    vehicleId: string,
    params: { newOdometer: number; reason: string; date?: string }
  ) => Promise<boolean>;
  deleteVehicle: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveVehicleTrip: (trip: Partial<VehicleTripRecord> & { allowOdometerDecrease?: boolean; allowHistoricalBackfill?: boolean; addToCurrentOdometer?: boolean }) => Promise<boolean>;
  deleteVehicleTrip: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveVehicleFuel: (fuel: Partial<VehicleFuelLog>) => Promise<boolean>;
  deleteVehicleFuel: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveVehicleMaintenance: (
    maint: Partial<VehicleMaintenanceLog> & {
      completedScheduleIds?: string[];
      customNextIntervals?: Record<
        string,
        { nextDueOdometer?: number; nextDueDate?: string; intervalKm?: number; intervalDays?: number }
      >;
    }
  ) => Promise<boolean>;
  makeVehicleService: (
    service: Partial<VehicleMaintenanceLog> & {
      completedScheduleIds?: string[];
      customNextIntervals?: Record<
        string,
        { nextDueOdometer?: number; nextDueDate?: string; intervalKm?: number; intervalDays?: number }
      >;
    }
  ) => Promise<boolean>;
  deleteVehicleMaintenance: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveVehicleSchedule: (schedule: Partial<VehicleServiceSchedule>) => Promise<boolean>;
  deleteVehicleSchedule: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  saveVehicleDocument: (doc: Partial<VehicleDocumentRecord>) => Promise<boolean>;
  deleteVehicleDocument: (id: string, adminPassword: string) => Promise<{ success: boolean; error?: string }>;
  updateVehicleSettings: (settings: Partial<VehicleSettings>) => Promise<boolean>;
  // Workspace Admin isolated client-side Firestore persistence (Option 1 — Free Tier)
  adminCloudUser: { uid: string; email: string | null; displayName: string | null } | null;
  adminCloudSyncState: AdminCloudSyncState;
  adminCloudLastSyncedAt: string | null;
  adminCloudSyncRevision: number | null;
  adminCloudInitialized: boolean;
  adminCloudError: string | null;
  adminCloudSkippedFiles: string[];
  serverNeedsCloudHydration: boolean;
  connectAdminCloudSync: (
    preferRedirect?: boolean
  ) => Promise<{ success: boolean; error?: string; redirectStarted?: boolean }>;
  disconnectAdminCloudSync: () => Promise<void>;
  syncAdminWorkspaceToCloudNow: (options?: {
    force?: boolean;
  }) => Promise<{ success: boolean; conflict?: boolean; error?: string; syncedAtIST?: string }>;
  restoreAdminWorkspaceFromCloud: (options?: {
    force?: boolean;
  }) => Promise<{ success: boolean; hydrated?: boolean; error?: string }>;
}

const FinanceContext = createContext<FinanceContextType | undefined>(undefined);

async function parseJsonSafe<T = any>(res: Response): Promise<T> {
  return parseJsonResponseSafe<T>(res);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to encode cached logo'));
    reader.readAsDataURL(blob);
  });
}

function isNetworkFailure(err: any): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!err) return false;
  if (err instanceof TypeError) return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('load failed') ||
    msg.includes('offline') ||
    msg.includes('unavailable')
  );
}

function replayMutationsOnDb(
  baseDb: FamilyFinanceDB,
  mutations: SyncMutation[]
): FamilyFinanceDB {
  let working = baseDb;
  for (const mut of mutations) {
    const res = applyMutationToDb(working, mut);
    if (res.applied) {
      working = res.db;
    }
  }
  return working;
}

function ensurePayloadId(type: SyncMutationType, payload: any): any {
  const copy = { ...(payload || {}) };
  if (copy.id) return copy;
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  switch (type) {
    case 'upsert_house':
      copy.id = `house-${suffix}`;
      break;
    case 'upsert_bank_account':
      copy.id = `acc-${suffix}`;
      break;
    case 'upsert_income':
      copy.id = `inc-${suffix}`;
      break;
    case 'upsert_expense':
      copy.id = `exp-${suffix}`;
      break;
    case 'upsert_business':
      copy.id = `biz-${suffix}`;
      break;
    case 'upsert_savings':
      copy.id = `sav-${suffix}`;
      break;
    case 'upsert_loan':
      copy.id = `loan-${suffix}`;
      break;
    case 'upsert_chitti':
      copy.id = `chit-${suffix}`;
      break;
    case 'upsert_money_given':
      copy.id = `mg-${suffix}`;
      break;
    case 'upsert_category':
      copy.id = `cat-${suffix}`;
      break;
    case 'upsert_reminder':
      copy.id = `rem-${suffix}`;
      break;
    case 'pay_rent':
      if (!copy.paymentHistoryId) copy.paymentHistoryId = `ph-${suffix}`;
      if (!copy.incomeId) copy.incomeId = `inc-rent-${suffix}`;
      break;
    case 'pay_loan_emi':
      if (!copy.paymentId) copy.paymentId = `lp-${suffix}`;
      break;
    case 'upsert_chitti_payment':
      if (!copy.paymentId) copy.paymentId = `chitpay-${suffix}`;
      break;
    case 'return_money_given':
      if (!copy.returnId) copy.returnId = `rh-${suffix}`;
      break;
    case 'upsert_business_profile':
      copy.id = `bizp-${suffix}`;
      break;
    case 'upsert_business_party':
      copy.id = `party-${suffix}`;
      break;
    case 'upsert_business_inventory':
      copy.id = `binv-${suffix}`;
      break;
    case 'upsert_credit_card':
      copy.id = `cc-${suffix}`;
      break;
    case 'upsert_credit_card_tx':
      copy.id = `cctx-${suffix}`;
      break;
    case 'pay_credit_card_bill':
      if (!copy.paymentId) copy.paymentId = `ccpay-${suffix}`;
      break;
    case 'upsert_budget':
      copy.id = `bgt-${suffix}`;
      break;
    case 'upsert_vehicle':
      copy.id = `veh-${suffix}`;
      break;
    case 'upsert_vehicle_trip':
      copy.id = `vtrip-${suffix}`;
      break;
    case 'upsert_vehicle_fuel':
      copy.id = `vfuel-${suffix}`;
      break;
    case 'upsert_vehicle_maintenance':
    case 'make_vehicle_service':
      copy.id = `vmaint-${suffix}`;
      break;
    case 'upsert_vehicle_schedule':
      copy.id = `vsched-${suffix}`;
      break;
    case 'upsert_vehicle_document':
      copy.id = `vdoc-${suffix}`;
      break;
    case 'upsert_rent_lease_entry':
      copy.id = `rent-${suffix}`;
      break;
    default:
      break;
  }
  return copy;
}

const DEMO_MODE_SESSION_KEY = 'kutumba_demo_mode_active';
const DEMO_DB_SESSION_KEY = 'kutumba_demo_sandbox_db';
const MAX_LOCAL_UNDO_STEPS = 10;

export const FinanceProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [db, setDb] = useState<FamilyFinanceDB | null>(null);
  const dbRef = useRef<FamilyFinanceDB | null>(null);

  // Isolated Demo Sandbox State (never touches real Firestore or family_finance.json)
  const [demoMode, setDemoMode] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(DEMO_MODE_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });
  const demoModeRef = useRef<boolean>(demoMode);
  const [demoDb, setDemoDb] = useState<FamilyFinanceDB | null>(() => {
    try {
      if (sessionStorage.getItem(DEMO_MODE_SESSION_KEY) !== '1') return null;
      const raw = sessionStorage.getItem(DEMO_DB_SESSION_KEY);
      return raw ? ensureDbMigrations(JSON.parse(raw)) : createIsolatedDemoDatabase('en');
    } catch {
      return null;
    }
  });
  const demoDbRef = useRef<FamilyFinanceDB | null>(demoDb);

  // Undo History Stack (up to 10 steps)
  const undoStackRef = useRef<{ label: string; db: FamilyFinanceDB }[]>([]);
  const [undoMeta, setUndoMeta] = useState<{ count: number; latestLabel: string | null }>({
    count: 0,
    latestLabel: null,
  });

  // Account Overdraft / Shortfall Confirmation Guard
  const [pendingShortfallPrompt, setPendingShortfallPrompt] = useState<{
    details: OverdraftCheckResult;
    actionLabel: string;
  } | null>(null);
  const shortfallResolverRef = useRef<((proceed: boolean) => void) | null>(null);

  const [accountMode, setAccountMode] = useState<AccountMode>(() => {
    const saved = localStorage.getItem(ACCOUNT_MODE_STORAGE_KEY);
    return saved === 'firebase_user' ? 'firebase_user' : 'admin';
  });
  const accountModeRef = useRef<AccountMode>(accountMode);

  const [firebaseUser, setFirebaseUser] = useState<{
    uid: string;
    email: string | null;
    displayName: string | null;
  } | null>(null);
  const firebaseUserRef = useRef<{
    uid: string;
    email: string | null;
    displayName: string | null;
  } | null>(null);
  const [pendingEmailVerification, setPendingEmailVerification] = useState<{
    email: string;
    displayName: string | null;
  } | null>(null);

  const firestoreKnownDocsRef = useRef<Set<string>>(new Set());
  const lastUserAutoBackupISTRef = useRef<string | null>(null);
  const autoUserCloudBackupInFlightRef = useRef<boolean>(false);
  const autoUserCloudBackupRetryAfterRef = useRef<number>(0);
  const [userCloudBackupStatus, setUserCloudBackupStatus] = useState<BackupStatusSummary | null>(
    null
  );
  const [userDriveFiles, setUserDriveFiles] = useState<DriveBackupFileItem[]>([]);
  const userDriveMetaRef = useRef<{
    accountEmail: string | null;
    displayName: string | null;
    folderId: string | null;
    folderName: string;
    reconnectRequired: boolean;
    reconnectReason: string | null;
    lastDriveError: string | null;
  }>({
    accountEmail: null,
    displayName: null,
    folderId: null,
    folderName: USER_DRIVE_FOLDER_NAME,
    reconnectRequired: false,
    reconnectReason: null,
    lastDriveError: null,
  });

  const [cachedLogoDataUrl, setCachedLogoDataUrl] = useState<string | null>(() =>
    readCachedLogoDataUrl(readCachedBranding().logoUrl)
  );
  const [loading, setLoading] = useState(true);
  const [slowStartup, setSlowStartup] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authGateError, setAuthGateError] = useState<string | null>(null);
  const authGateErrorRef = useRef<string | null>(null);
  const [googleRedirectPending, setGoogleRedirectPending] = useState<boolean>(() =>
    hasPendingGoogleRedirectFlag()
  );
  const [actionError, setActionError] = useState<string | null>(null);

  // Confirmed Toast State (never triggers optimistically before persistence completes)
  const [toast, setToast] = useState<{
    id: string;
    message: string;
    tone: 'success' | 'offline' | 'error';
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (message: string, tone: 'success' | 'offline' | 'error' = 'success') => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setToast({
        id: `toast-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        message,
        tone,
      });
      toastTimerRef.current = setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, 3600);
    },
    []
  );

  // Family Workspace Collaboration & RBAC state
  const [activeWorkspaceOwnerUid, setActiveWorkspaceOwnerUid] = useState<string | null>(null);
  const activeWorkspaceOwnerUidRef = useRef<string | null>(null);
  const [userWorkspaceLink, setUserWorkspaceLink] = useState<UserWorkspaceLink | null>(null);
  const [workspaceMembers, setWorkspaceMembers] = useState<FamilyWorkspaceMember[]>([]);
  const [workspaceInvites, setWorkspaceInvites] = useState<FamilyWorkspaceInvite[]>([]);
  const [pendingInvitesForMe, setPendingInvitesForMe] = useState<FamilyWorkspaceInvite[]>([]);
  const [activeWorkspaceMember, setActiveWorkspaceMember] = useState<FamilyWorkspaceMember | null>(null);
  const activeWorkspaceMemberRef = useRef<FamilyWorkspaceMember | null>(null);

  const activitySessionRef = useRef<{
    sessionId: string;
    uid: string;
    closeProof: string | null;
    adminToken?: string | null;
    displayName?: string | null;
    registeredWithServer: boolean;
    startedAtMs: number;
    lastFirestoreSyncMs: number;
  } | null>(null);
  const lastInteractionAtRef = useRef<number>(Date.now());

  const mirrorCustomerSessionToFirestore = useCallback(
    async (session: UserLoginSessionRecord | null | undefined, isCreate: boolean) => {
      if (!session) return;
      const fbCurr = firebaseAuth.currentUser;
      if (accountModeRef.current !== 'firebase_user' || !fbCurr || fbCurr.uid !== session.uid) {
        return;
      }
      await syncUserActivitySessionToFirestore({
        sessionId: session.sessionId,
        uid: session.uid,
        userName: session.userName,
        email: session.email,
        loginMethod: session.loginMethod,
        loginAt: session.loginAt,
        loginDateIST: session.loginDateIST,
        logoutAt: session.logoutAt,
        lastHeartbeatAt: session.lastHeartbeatAt,
        activeSeconds: session.activeSeconds,
        durationSource: session.durationSource,
        status: session.status,
        closeReason: session.closeReason,
        deviceId: session.deviceId,
        deviceLabel: session.deviceLabel,
        browserName: session.browserName,
        osName: session.osName,
        deviceType: session.deviceType,
        activeIntervals: session.activeIntervals,
        isCreate,
      });
    },
    []
  );

  const startTrackedSession = useCallback(
    async (params: {
      uid: string;
      firebaseUser?: FirebaseUser | null;
      adminToken?: string | null;
      displayName?: string | null;
    }) => {
      const current = activitySessionRef.current;
      if (current && current.uid === params.uid) {
        return;
      }
      const existingTabSess = loadStoredTabActivitySession(params.uid);
      const resumeOnRefresh = Boolean(existingTabSess);
      const sessionId = existingTabSess?.sessionId || createActivitySessionId();
      const startedAtMs = existingTabSess?.startedAtMs || Date.now();
      const deviceInfo = getClientDeviceInfo();
      activitySessionRef.current = {
        sessionId,
        uid: params.uid,
        closeProof: existingTabSess?.closeProof || null,
        adminToken: params.adminToken || null,
        displayName: params.displayName || null,
        registeredWithServer: false,
        startedAtMs,
        lastFirestoreSyncMs: 0,
      };
      lastInteractionAtRef.current = Date.now();

      saveStoredTabActivitySession({
        sessionId,
        uid: params.uid,
        closeProof: existingTabSess?.closeProof || null,
        startedAtMs,
        deviceId: deviceInfo.deviceId ?? null,
      });

      void flushPendingActivityLogouts({
        firebaseUser: params.firebaseUser,
        adminToken: params.adminToken,
      });

      const res = await sendTrackLogin({
        sessionId,
        firebaseUser: params.firebaseUser,
        adminToken: params.adminToken,
        displayName: params.displayName,
        deviceInfo,
        resumeOnRefresh,
      });
      if (activitySessionRef.current?.sessionId === sessionId) {
        if (res.usageLimitBlocked && accountModeRef.current === 'firebase_user') {
          showToast(
            res.error || 'Configured usage limit reached. Please contact Master Admin.',
            'error'
          );
          clearStoredTabActivitySession();
          activitySessionRef.current = null;
          setAuthGateError(
            res.error || 'Configured usage limit reached. Please contact Master Admin.'
          );
          void logoutWorkspaceRef.current();
          return;
        }
        if (res.ok) {
          activitySessionRef.current.registeredWithServer = true;
        }
        if (res.closeProof) {
          activitySessionRef.current.closeProof = res.closeProof;
          saveStoredTabActivitySession({
            sessionId,
            uid: params.uid,
            closeProof: res.closeProof,
            startedAtMs,
            deviceId: deviceInfo.deviceId ?? null,
          });
        }
        if (res.session && params.firebaseUser) {
          activitySessionRef.current.lastFirestoreSyncMs = Date.now();
          void mirrorCustomerSessionToFirestore(res.session, !resumeOnRefresh);
        } else if (!res.ok && params.firebaseUser && navigator.onLine) {
          // Best-effort initial Firestore session creation even if server telemetry was briefly unreachable
          const nowIso = new Date(startedAtMs).toISOString();
          void mirrorCustomerSessionToFirestore(
            {
              sessionId,
              uid: params.uid,
              userName: params.displayName || params.firebaseUser.displayName || params.firebaseUser.email || 'Kutumba User',
              email: params.firebaseUser.email || null,
              loginMethod: params.firebaseUser.providerData?.some((p) => p.providerId === 'google.com')
                ? 'Google'
                : 'Email',
              loginAt: nowIso,
              loginDateIST: getISTDateString(new Date(startedAtMs)),
              logoutAt: null,
              lastHeartbeatAt: nowIso,
              activeSeconds: 0,
              durationSource: 'estimated',
              status: 'active',
              closeReason: null,
              ...deviceInfo,
            },
            !resumeOnRefresh
          );
        }
      }
    },
    [mirrorCustomerSessionToFirestore]
  );

  const endTrackedSession = useCallback(
    async (reason: 'logout' | 'browser_close') => {
      if (reason === 'logout') {
        clearStoredTabActivitySession();
      }
      const activeSess = activitySessionRef.current;
      if (!activeSess) return;
      activitySessionRef.current = null;
      const closedSession = await Promise.race([
        sendTrackLogout({
          sessionId: activeSess.sessionId,
          closeProof: activeSess.closeProof,
          firebaseUser: firebaseAuth.currentUser,
          adminToken: activeSess.adminToken,
          reason,
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
      ]);
      if (closedSession && reason === 'logout') {
        await Promise.race([
          mirrorCustomerSessionToFirestore(closedSession, false),
          new Promise<void>((resolve) => setTimeout(resolve, 900)),
        ]);
      }
    },
    [mirrorCustomerSessionToFirestore]
  );

  useEffect(() => {
    if (!loading) {
      setSlowStartup(false);
      return;
    }
    const timer = setTimeout(() => {
      setSlowStartup(true);
    }, 7_000);
    return () => clearTimeout(timer);
  }, [loading]);
  const [selectedMonth, setSelectedMonthState] = useState<string>(() => getISTYearMonth());
  const [selectedDate, setSelectedDateState] = useState<string | null>(null);

  const setSelectedMonth = useCallback((month: string) => {
    setSelectedMonthState(month);
    setSelectedDateState((prev) => (prev && month && prev.startsWith(month) ? prev : null));
  }, []);

  const setSelectedDate = useCallback((date: string | null) => {
    setSelectedDateState(date);
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setSelectedMonthState(date.slice(0, 7));
    }
  }, []);

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatusState>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'OFFLINE_LOCAL' : 'ONLINE_SYNCED'
  );
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [lastSyncError, setLastSyncError] = useState<string | null>(null);
  const [syncProgress, setSyncProgress] = useState<SyncProgressState>({
    active: false,
    total: 0,
    completed: 0,
  });
  const [syncErrorHistory, setSyncErrorHistory] = useState<SyncErrorEntry[]>([]);

  const [isAdmin, setIsAdmin] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(() => {
    return localStorage.getItem('kutumba_admin_token') || sessionStorage.getItem('kutumba_admin_token');
  });
  const [authRequired, setAuthRequired] = useState<boolean>(() => {
    const hasAdminToken = Boolean(
      localStorage.getItem('kutumba_admin_token') || sessionStorage.getItem('kutumba_admin_token')
    );
    const savedMode = localStorage.getItem(ACCOUNT_MODE_STORAGE_KEY);
    return !hasAdminToken && savedMode !== 'firebase_user';
  });
  const [publicBranding, setPublicBranding] = useState<BrandingSettings>(() => readCachedBranding());
  const [publicNotificationSound, setPublicNotificationSound] = useState<NotificationSoundSettings>(() =>
    readCachedNotificationSound()
  );
  const [publicSecurityQuestion, setPublicSecurityQuestion] = useState<string>(
    'What is your family security keyword?'
  );

  const [masterAdminActive, setMasterAdminActiveState] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('kutumba_master_admin_active') === '1';
    } catch {
      return false;
    }
  });
  const setMasterAdminActive = useCallback((active: boolean) => {
    setMasterAdminActiveState(active);
    try {
      if (active) {
        sessionStorage.setItem('kutumba_master_admin_active', '1');
      } else {
        sessionStorage.removeItem('kutumba_master_admin_active');
      }
    } catch {}
  }, []);

  const authTokenRef = useRef<string | null>(authToken);
  const syncTokenRef = useRef<string | null>(null);
  const activeSyncPromiseRef = useRef<Promise<boolean> | null>(null);
  const refreshDataPromiseRef = useRef<Promise<void> | null>(null);
  const authActionInFlightRef = useRef<boolean>(false);
  const googleAuthInFlightRef = useRef<boolean>(false);
  const lastSyncErrorRef = useRef<string | null>(null);
  const scheduleAdminCloudSyncRef = useRef<() => void>(() => {});

  // Admin-only isolated Firestore persistence state (never used in firebase_user mode)
  const [adminCloudUser, setAdminCloudUser] = useState<{
    uid: string;
    email: string | null;
    displayName: string | null;
  } | null>(null);
  const [adminCloudSyncState, setAdminCloudSyncState] = useState<AdminCloudSyncState>('idle');
  const [adminCloudLastSyncedAt, setAdminCloudLastSyncedAt] = useState<string | null>(null);
  const [adminCloudSyncRevision, setAdminCloudSyncRevision] = useState<number | null>(null);
  const [adminCloudInitialized, setAdminCloudInitialized] = useState<boolean>(false);
  const [adminCloudError, setAdminCloudError] = useState<string | null>(null);
  const [adminCloudSkippedFiles, setAdminCloudSkippedFiles] = useState<string[]>([]);
  const [serverNeedsCloudHydration, setServerNeedsCloudHydration] = useState<boolean>(false);

  const adminCloudFirebaseUserRef = useRef<FirebaseUser | null>(null);
  const adminCloudInitializedRef = useRef<boolean>(false);
  const serverNeedsHydrationRef = useRef<boolean>(false);
  const adminCloudSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const adminCloudQueueRef = useRef<Promise<any>>(Promise.resolve());
  const autoHydrateAttemptedRef = useRef<boolean>(false);

  useEffect(() => {
    dbRef.current = db;
  }, [db]);

  useEffect(() => {
    demoModeRef.current = demoMode;
  }, [demoMode]);

  useEffect(() => {
    demoDbRef.current = demoDb;
  }, [demoDb]);

  useEffect(() => {
    authTokenRef.current = authToken;
  }, [authToken]);

  useEffect(() => {
    accountModeRef.current = accountMode;
  }, [accountMode]);

  useEffect(() => {
    firebaseUserRef.current = firebaseUser;
  }, [firebaseUser]);

  useEffect(() => {
    authGateErrorRef.current = authGateError;
  }, [authGateError]);

  const effectiveDb = demoMode && demoDb ? demoDb : db;

  const clearActionError = useCallback(() => setActionError(null), []);
  const clearAuthGateError = useCallback(() => {
    setAuthGateError(null);
    authGateErrorRef.current = null;
  }, []);

  const recordSyncError = useCallback(async (message: string, mutationCount?: number) => {
    const entry: SyncErrorEntry = {
      id: `serr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: getISTTimestamp(),
      message,
      mutationCount,
    };
    const next = await appendSyncErrorHistory(entry);
    setSyncErrorHistory(next);
  }, []);

  const clearSyncErrorHistory = useCallback(async () => {
    await clearSyncErrorHistoryStore();
    setSyncErrorHistory([]);
  }, []);

  const getAdminAuthToken = useCallback(() => authTokenRef.current, []);

  const refreshPendingCounts = useCallback(async () => {
    const [muts, media] = await Promise.all([
      getPendingSyncMutations(),
      getPendingMediaUploads(),
    ]);
    const total = muts.length + media.length;
    setPendingSyncCount(total);
    return { muts, media, total };
  }, []);

  const clearAdminSession = useCallback(() => {
    setAuthToken(null);
    authTokenRef.current = null;
    setIsAdmin(false);
    setMasterAdminActive(false);
    setAuthRequired(true);
    setDb(null);
    dbRef.current = null;
    localStorage.removeItem('kutumba_admin_token');
    sessionStorage.removeItem('kutumba_admin_token');
    clearOfflineAdminSession().catch(() => {});
  }, [setMasterAdminActive]);

  // Derive normalized branding from live (or demo) DB or public/cached branding
  const branding = useMemo<BrandingSettings>(() => {
    if (effectiveDb?.settings) {
      return mergeBrandingWithDefaults(effectiveDb.settings.branding, effectiveDb.settings.appTitle);
    }
    return publicBranding;
  }, [effectiveDb, publicBranding]);

  const notificationSound = useMemo<NotificationSoundSettings>(() => {
    if (db?.settings?.notificationSound) {
      return mergeNotificationSoundWithDefaults(db.settings.notificationSound);
    }
    return publicNotificationSound;
  }, [db?.settings?.notificationSound, publicNotificationSound]);

  useEffect(() => {
    setActiveCustomNotificationSoundUrl(notificationSound.activeSoundUrl);
    try {
      localStorage.setItem(NOTIFICATION_SOUND_CACHE_KEY, JSON.stringify(notificationSound));
    } catch {
      // Ignore storage quota errors
    }
  }, [notificationSound]);

  // Persist branding metadata locally for offline startup & sync
  useEffect(() => {
    if (!db?.settings) return;
    try {
      localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(branding));
    } catch {
      // Ignore storage quota errors
    }
  }, [db?.settings, branding]);

  // Cache logo image locally as base64 Data URL for offline access
  useEffect(() => {
    const logoUrl = branding.logoUrl;
    if (!logoUrl) {
      setCachedLogoDataUrl(null);
      try {
        localStorage.removeItem(BRANDING_LOGO_CACHE_KEY);
      } catch {
        // ignore
      }
      return;
    }

    const existing = readCachedLogoDataUrl(logoUrl);
    if (existing) {
      setCachedLogoDataUrl(existing);
      return;
    }

    if (logoUrl.startsWith('data:')) {
      setCachedLogoDataUrl(logoUrl);
      return;
    }

    let cancelled = false;
    fetch(logoUrl)
      .then((res) => {
        if (!res.ok) throw new Error('Unable to fetch logo for offline cache');
        return res.blob();
      })
      .then((blob) => blobToDataUrl(blob))
      .then((dataUrl) => {
        if (cancelled || !dataUrl) return;
        setCachedLogoDataUrl(dataUrl);
        try {
          localStorage.setItem(
            BRANDING_LOGO_CACHE_KEY,
            JSON.stringify({ url: logoUrl, dataUrl })
          );
        } catch {
          // Ignore quota error
        }
      })
      .catch(() => {
        // Offline or unreachable
      });

    return () => {
      cancelled = true;
    };
  }, [branding.logoUrl]);

  // Sync document title, metadata, favicon & Apple touch icon dynamically when branding changes
  useEffect(() => {
    syncDocumentBrandingHead(branding, cachedLogoDataUrl);
  }, [branding, cachedLogoDataUrl]);

  // Clean up stale dev service workers
  useEffect(() => {
    if (import.meta.env.DEV && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => {
          for (const reg of registrations) {
            if (reg.active?.scriptURL?.includes('dev-sw.js')) {
              reg.unregister().catch(() => {});
            }
          }
        })
        .catch(() => {});
    }
  }, []);

  // --- FIREBASE USER CLOUD + GOOGLE DRIVE BACKUP HELPERS ---

  const updateUserCloudStatusFromBackups = useCallback((backups: Awaited<ReturnType<typeof listUserCloudBackups>>) => {
    const liveToken = Boolean(getInMemoryDriveToken());
    const curUser = getCurrentGoogleUser();
    const meta = userDriveMetaRef.current;
    const driveEmail = meta.accountEmail || curUser.email || null;
    const driveName = meta.displayName || curUser.displayName || null;
    const connectionState: BackupStatusSummary['driveConnectionState'] = liveToken
      ? 'connected'
      : meta.reconnectRequired
        ? 'reconnect_required'
        : 'not_connected';

    setUserCloudBackupStatus(
      buildUserBackupStatusSummary({
        backups,
        driveConnectedAccount: driveEmail,
        driveDisplayName: driveName,
        driveFolderId: meta.folderId,
        driveFolderName: meta.folderName || USER_DRIVE_FOLDER_NAME,
        driveConnectionState: connectionState,
        driveTokenAuthMode: liveToken ? 'browser_session' : 'none',
        driveReconnectReason: meta.reconnectReason,
        lastDriveError: meta.lastDriveError,
      })
    );
  }, []);

  const refreshUserCloudBackups = useCallback(async () => {
    const fUser = firebaseUserRef.current;
    if (!fUser) return;
    try {
      const backups = await listUserCloudBackups(fUser.uid);
      updateUserCloudStatusFromBackups(backups);
    } catch (err) {
      console.warn('Unable to refresh user cloud backups:', err);
    }
  }, [updateUserCloudStatusFromBackups]);

  const ensureDailyAutoCloudBackupForUser = useCallback(
    async (uid: string, snapshotDb: FamilyFinanceDB, userLabel: string) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (autoUserCloudBackupInFlightRef.current) return;
      if (Date.now() < autoUserCloudBackupRetryAfterRef.current) return;
      if (firebaseAuth.currentUser?.uid !== uid) return;
      if (activeWorkspaceOwnerUidRef.current && activeWorkspaceOwnerUidRef.current !== uid) {
        return;
      }
      const todayIST = getISTDateString();
      if (lastUserAutoBackupISTRef.current === todayIST) return;
      autoUserCloudBackupInFlightRef.current = true;
      try {
        const autoCloudRes = await createAndVerifyUserCloudBackup({
          uid,
          dbSnapshot: snapshotDb,
          source: 'auto',
          userLabel,
        });

        // When customer Google Drive is connected in this session, also upload full verified ZIP with attachments
        const driveToken = getInMemoryDriveToken();
        if (driveToken) {
          try {
            const { blob, fileName, sha256, encrypted, uploadFileCount, recordCounts } =
              await buildUserBackupZipBlob({
                uid,
                userEmail: firebaseUserRef.current?.email || userLabel,
                dbSnapshot: snapshotDb,
              });
            const uploaded = await uploadCustomerBackupToDrive({
              accessToken: driveToken,
              uid,
              userEmail: firebaseUserRef.current?.email || userLabel,
              folderId: userDriveMetaRef.current.folderId,
              fileName,
              zipBlob: blob,
              sha256,
              source: 'auto',
              uploadFileCount,
              encrypted,
              recordCounts,
              isRestoreRunning: () => isCustomerRestoreRunning(uid),
            });
            userDriveMetaRef.current.folderId = uploaded.folderId;
            userDriveMetaRef.current.folderName = uploaded.folderName;
            userDriveMetaRef.current.lastDriveError = null;
            userDriveMetaRef.current.reconnectRequired = false;
            userDriveMetaRef.current.reconnectReason = null;

            await recordUserGoogleDriveBackupLog({
              uid,
              fileName: uploaded.driveFile.name,
              sizeBytes: uploaded.driveFile.sizeBytes,
              sha256,
              encrypted,
              verified: uploaded.verified,
              source: 'auto',
              status: 'success',
              dbSnapshot: snapshotDb,
              userLabel,
            });
            const listRes = await listCustomerDriveBackups({
              accessToken: driveToken,
              uid,
              folderId: uploaded.folderId,
            }).catch(() => null);
            if (listRes?.files) {
              setUserDriveFiles(listRes.files);
            }
          } catch (driveErr: any) {
            const msg = driveErr?.message || 'Automatic Google Drive backup upload failed.';
            userDriveMetaRef.current.lastDriveError = msg;
            if (driveErr instanceof DriveAuthExpiredError) {
              clearInMemoryDriveToken();
              userDriveMetaRef.current.reconnectRequired = true;
              userDriveMetaRef.current.reconnectReason = msg;
            }
            await recordUserGoogleDriveBackupLog({
              uid,
              fileName: `kutumba_user_${uid.slice(0, 6)}_${todayIST}_auto_failed.zip`,
              sizeBytes: 0,
              sha256: 'failed',
              encrypted: false,
              verified: false,
              source: 'auto',
              status: 'failed',
              error: msg,
              userLabel,
            }).catch(() => {});
          }
        }

        lastUserAutoBackupISTRef.current = todayIST;
        autoUserCloudBackupRetryAfterRef.current = 0;
        const backups = await listUserCloudBackups(uid);
        updateUserCloudStatusFromBackups(backups);
        const stats = computeUserCloudStorageStats(backups);
        void sendTrackBackupHealth({
          firebaseUser: firebaseAuth.currentUser,
          payload: {
            eventType: 'backup_created',
            destination: 'firebase_cloud',
            fileName: autoCloudRes.entry.fileName,
            sizeBytes: autoCloudRes.entry.sizeBytes,
            encrypted: false,
            encryptionStatus: 'Auth + Rules + SHA-256',
            totalStorageBytes: stats.totalStorageBytes,
            backupCount: stats.backupCount,
            chunkedBackupsCount: stats.chunkedBackupsCount,
            integrityStatus: 'verified',
          },
        });
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        const isPermOrAuth =
          msg.includes('permission') ||
          msg.includes('insufficient') ||
          msg.includes('unauthenticated') ||
          msg.includes('not signed in');
        autoUserCloudBackupRetryAfterRef.current =
          Date.now() + (isPermOrAuth ? 15 * 60_000 : 5 * 60_000);
        console.warn('Automatic user cloud backup deferred:', err);
        void sendTrackBackupHealth({
          firebaseUser: firebaseAuth.currentUser,
          payload: {
            eventType: 'backup_failed',
            destination: 'firebase_cloud',
            integrityStatus: 'unverified',
            error: err?.message || 'Automatic daily backup deferred',
          },
        });
      } finally {
        autoUserCloudBackupInFlightRef.current = false;
      }
    },
    [updateUserCloudStatusFromBackups]
  );

  // Daily 2:00 AM IST background check while personal Firebase user stays active
  useEffect(() => {
    if (accountMode !== 'firebase_user' || !firebaseUser || !db) return;
    const timer = setInterval(() => {
      if (!navigator.onLine || !dbRef.current || !firebaseUserRef.current) return;
      if (
        activeWorkspaceOwnerUidRef.current &&
        activeWorkspaceOwnerUidRef.current !== firebaseUserRef.current.uid
      ) {
        return;
      }
      if (!firestoreKnownDocsRef.current.has(USER_ROOT_KNOWN_KEY)) {
        return;
      }
      const istHour = Number(
        new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          hour12: false,
        }).format(new Date())
      );
      if (istHour >= 2) {
        void ensureDailyAutoCloudBackupForUser(
          firebaseUserRef.current.uid,
          dbRef.current,
          firebaseUserRef.current.email || firebaseUserRef.current.displayName || 'User'
        );
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [accountMode, firebaseUser, db, ensureDailyAutoCloudBackupForUser]);

  // --- ADMIN SYNC TOKEN & SNAPSHOT ---

  const ensureSyncToken = useCallback(async (): Promise<string | null> => {
    if (syncTokenRef.current) return syncTokenRef.current;
    const token = authTokenRef.current;
    if (!token || token.startsWith('offline-admin-')) return null;
    try {
      const res = await fetch('/api/auth/sync-session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      if (!res.ok) return null;
      const data = await parseJsonSafe<{ syncToken?: string }>(res);
      if (data.syncToken) {
        syncTokenRef.current = data.syncToken;
        await saveOfflineAuthCache({ syncToken: data.syncToken });
        return data.syncToken;
      }
    } catch {
      // Offline or unreachable
    }
    return null;
  }, []);

  const fetchServerSnapshot = useCallback(async (): Promise<FamilyFinanceDB> => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (authTokenRef.current && !authTokenRef.current.startsWith('offline-admin-')) {
      headers['Authorization'] = `Bearer ${authTokenRef.current}`;
    }
    if (syncTokenRef.current) {
      headers['X-Sync-Token'] = syncTokenRef.current;
    }
    const res = await fetchWithTimeout(
      '/api/finance/db',
      {
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
      },
      15_000
    );
    if (res.status === 401) {
      const authErr: any = new Error('Authentication required. Please sign in.');
      authErr.status = 401;
      throw authErr;
    }
    if (!res.ok) {
      if (isTransientColdStartStatus(res.status)) {
        throw new ColdStartTransientError(SLOW_SERVER_MESSAGE, res.status);
      }
      throw new Error(CONNECTION_RETRY_MESSAGE);
    }
    const newSyncToken = res.headers.get('X-Sync-Token');
    if (newSyncToken) {
      syncTokenRef.current = newSyncToken;
      saveOfflineAuthCache({ syncToken: newSyncToken }).catch(() => {});
    }
    const rawServerDb = await parseJsonSafe<FamilyFinanceDB>(res);
    const serverDb = ensureDbMigrations(rawServerDb);
    const nowIST = getISTTimestamp();
    await saveOfflineDbSnapshot(serverDb, {
      lastSyncedAt: nowIST,
      serverRevision: serverDb.syncRevision || 1,
    });
    setLastSyncedAt(nowIST);
    return serverDb;
  }, []);

  // --- FIREBASE USER WORKSPACE SYNC ---

  const resolveEffectiveWorkspaceUid = useCallback(async (fUser: { uid: string; email: string | null }) => {
    let targetUid = fUser.uid;
    let link: UserWorkspaceLink | null = null;
    let pendingForMe: FamilyWorkspaceInvite[] = [];

    if (typeof navigator === 'undefined' || navigator.onLine) {
      const [fetchedLink, fetchedPending] = await Promise.all([
        fetchUserWorkspaceLink(fUser.uid).catch(() => null),
        fetchPendingInvitesForEmail(fUser.email).catch(() => []),
      ]);
      link = fetchedLink;
      pendingForMe = fetchedPending;
      setUserWorkspaceLink(link);
      setPendingInvitesForMe(pendingForMe);

      if (link?.activeWorkspaceOwnerUid && link.activeWorkspaceOwnerUid !== fUser.uid) {
        targetUid = link.activeWorkspaceOwnerUid;
      }
    }

    const members = await fetchWorkspaceMembers(targetUid).catch(() => []);
    let selfMember: FamilyWorkspaceMember | null = null;
    if (targetUid !== fUser.uid) {
      selfMember = members.find((m) => m.uid === fUser.uid) || null;
      if (!selfMember || !selfMember.active) {
        await clearUserWorkspaceLink(fUser.uid).catch(() => {});
        targetUid = fUser.uid;
        selfMember = null;
        setUserWorkspaceLink(null);
      }
    }

    const canReadInvites =
      targetUid === fUser.uid || Boolean(selfMember?.permissions?.settings?.manageAccess);
    const invites = canReadInvites
      ? await fetchWorkspaceInvites(targetUid).catch(() => [])
      : [];

    activeWorkspaceOwnerUidRef.current = targetUid;
    setActiveWorkspaceOwnerUid(targetUid);
    activeWorkspaceMemberRef.current = selfMember;
    setActiveWorkspaceMember(selfMember);
    setWorkspaceMembers(members);
    setWorkspaceInvites(invites);
    setActiveOfflineNamespace(`user_${targetUid}`);
    return targetUid;
  }, []);

  const syncFirebaseUserNow = useCallback(async (): Promise<boolean> => {
    const fUser = firebaseUserRef.current;
    if (!fUser) return false;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOnline(false);
      setSyncStatus('OFFLINE_LOCAL');
      return false;
    }

    setSyncStatus('SYNCING');
    setLastSyncError(null);

    try {
      const workspaceUid = await resolveEffectiveWorkspaceUid(fUser);
      const pendingMedia = await getPendingMediaUploads();
      const queuedMutations = await getPendingSyncMutations();

      if (pendingMedia.length === 0 && queuedMutations.length === 0) {
        const loaded = await loadOrInitializeUserWorkspace({
          uid: workspaceUid,
          email: fUser.email,
          displayName: fUser.displayName,
        });
        firestoreKnownDocsRef.current = loaded.knownDocKeys;
        lastUserAutoBackupISTRef.current = loaded.lastAutoBackupDateIST;
        const nowIST = getISTTimestamp();
        await saveOfflineDbSnapshot(loaded.db, {
          lastSyncedAt: nowIST,
          serverRevision: loaded.db.syncRevision || 1,
        });
        setDb(loaded.db);
        dbRef.current = loaded.db;
        setLastSyncedAt(nowIST);
        setSyncStatus('ONLINE_SYNCED');
        setPendingSyncCount(0);
        setLastSyncError(null);
        await refreshUserCloudBackups();
        return true;
      }

      const totalSteps = pendingMedia.length + Math.max(1, queuedMutations.length);
      let completedSteps = 0;
      setSyncProgress({
        active: true,
        total: totalSteps,
        completed: 0,
        label:
          pendingMedia.length > 0
            ? `Uploading ${pendingMedia.length} offline receipt photo(s)...`
            : `Syncing ${queuedMutations.length} pending change(s) to cloud...`,
      });

      const mediaUrlMap: Record<string, string> = {};
      for (const media of pendingMedia) {
        const fetchRes = await fetch(media.dataUrl);
        const blob = await fetchRes.blob();
        const fileObj = new File([blob], media.filename, {
          type: media.mimeType || 'image/jpeg',
        });
        const uploaded = await saveUserCompressedAttachment(
          workspaceUid,
          fileObj,
          media.documentType
        );
        mediaUrlMap[media.id] = uploaded.url;
        await markOfflineMediaUploaded(media.id, uploaded.url);
        completedSteps++;
        setSyncProgress({
          active: true,
          total: totalSteps,
          completed: completedSteps,
          label: `Uploaded photo ${completedSteps} of ${pendingMedia.length}`,
        });
      }

      let updatedMutations = await getPendingSyncMutations();
      if (Object.keys(mediaUrlMap).length > 0 && updatedMutations.length > 0) {
        updatedMutations = updatedMutations.map((mut) => ({
          ...mut,
          payload: replaceOfflineMediaUrls(mut.payload, mediaUrlMap),
        }));
        await replaceAllSyncMutations(updatedMutations);
      }

      const loaded = await loadOrInitializeUserWorkspace({
        uid: workspaceUid,
        email: fUser.email,
        displayName: fUser.displayName,
      });
      firestoreKnownDocsRef.current = loaded.knownDocKeys;
      lastUserAutoBackupISTRef.current = loaded.lastAutoBackupDateIST;

      let workingDb = loaded.db;
      const syncedIds: string[] = [];
      let lastAudit: AuditLog | undefined;

      for (const mut of updatedMutations) {
        const res = applyMutationToDb(workingDb, mut);
        if (res.applied) {
          workingDb = res.db;
          if (res.auditEntity && res.auditDetails) {
            lastAudit = {
              id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              timestamp: getISTTimestamp(),
              action: res.auditAction || 'update',
              entity: res.auditEntity,
              details: res.auditDetails,
              user: fUser.email || fUser.displayName || 'User',
            };
          }
        }
        if (mut.mutationId) {
          syncedIds.push(mut.mutationId);
        }
        completedSteps++;
        setSyncProgress({
          active: true,
          total: totalSteps,
          completed: Math.min(totalSteps, completedSteps),
          label: `Saving change ${completedSteps} of ${totalSteps}...`,
        });
      }

      workingDb.syncRevision = Math.max(1, (loaded.db.syncRevision || 1) + 1);
      workingDb.lastUpdatedAt = getISTTimestamp();

      await persistDbDiffToFirestore({
        uid: workspaceUid,
        prevDb: loaded.db,
        nextDb: workingDb,
        knownDocKeys: firestoreKnownDocsRef.current,
        newAuditLog: lastAudit,
      });

      if (syncedIds.length > 0) {
        await removeSyncMutations(syncedIds);
      }

      const nowIST = getISTTimestamp();
      await saveOfflineDbSnapshot(workingDb, {
        lastSyncedAt: nowIST,
        serverRevision: workingDb.syncRevision,
      });

      setDb(workingDb);
      dbRef.current = workingDb;
      setError(null);
      setPendingSyncCount(0);
      setLastSyncedAt(nowIST);
      setSyncStatus('ONLINE_SYNCED');
      setLastSyncError(null);
      lastSyncErrorRef.current = null;
      if (workspaceUid === fUser.uid) {
        await ensureDailyAutoCloudBackupForUser(
          fUser.uid,
          workingDb,
          fUser.email || fUser.displayName || 'User'
        );
      }
      return true;
    } catch (err: any) {
      if (isNetworkFailure(err)) {
        const netMsg = 'Internet unavailable — changes saved safely on this device';
        setIsOnline(false);
        setSyncStatus('OFFLINE_LOCAL');
        setLastSyncError(netMsg);
        lastSyncErrorRef.current = netMsg;
      } else {
        const msg = formatWorkspaceErrorMessage(err);
        setSyncStatus('SYNC_FAILED');
        setLastSyncError(msg);
        lastSyncErrorRef.current = msg;
        await recordSyncError(msg);
      }
      await refreshPendingCounts();
      return false;
    } finally {
      setSyncProgress({ active: false, total: 0, completed: 0 });
    }
  }, [
    ensureDailyAutoCloudBackupForUser,
    recordSyncError,
    refreshPendingCounts,
    refreshUserCloudBackups,
    resolveEffectiveWorkspaceUid,
  ]);

  // --- UNIFIED CONCURRENCY-LOCKED SYNC ENGINE ---

  const syncNow = useCallback(async (): Promise<boolean> => {
    if (activeSyncPromiseRef.current) {
      return activeSyncPromiseRef.current;
    }

    if (accountModeRef.current === 'firebase_user') {
      const p = syncFirebaseUserNow().finally(() => {
        activeSyncPromiseRef.current = null;
      });
      activeSyncPromiseRef.current = p;
      return p;
    }

    const runAdminSync = async (): Promise<boolean> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOnline(false);
        setSyncStatus('OFFLINE_LOCAL');
        return false;
      }

      const isOfflineAdminToken = Boolean(
        !authTokenRef.current || authTokenRef.current.startsWith('offline-admin-')
      );

      let initialQueue = await getPendingSyncMutations();
      let pendingMedia = await getPendingMediaUploads();

      // Fix offline-admin reconnect bug: allow syncing non-admin mutations if syncTokenRef exists,
      // otherwise surface clear actionable error instead of silently returning false!
      if (isOfflineAdminToken) {
        if (!syncTokenRef.current) {
          const authCache = await loadOfflineAuthCache();
          if (authCache.syncToken) {
            syncTokenRef.current = authCache.syncToken;
          }
        }
        const hasAdminProtected = initialQueue.some((m) => isAdminProtectedMutation(m.type));
        if (!syncTokenRef.current || hasAdminProtected) {
          const msg =
            'Online Admin password unlock required to sync protected offline changes. Click Admin -> Unlock.';
          setSyncStatus('SYNC_FAILED');
          setLastSyncError(msg);
          if (initialQueue.length + pendingMedia.length > 0) {
            await recordSyncError(msg, initialQueue.length + pendingMedia.length);
          }
          return false;
        }
      }

      setSyncStatus('SYNCING');
      setLastSyncError(null);

      try {
        if (!isOfflineAdminToken && !syncTokenRef.current) {
          await ensureSyncToken();
        }

        const totalSteps = pendingMedia.length + (initialQueue.length > 0 ? initialQueue.length : 1);
        let completedSteps = 0;
        setSyncProgress({
          active: true,
          total: totalSteps,
          completed: 0,
          label:
            pendingMedia.length > 0
              ? `Uploading ${pendingMedia.length} offline photo(s)...`
              : initialQueue.length > 0
                ? `Syncing ${initialQueue.length} pending change(s)...`
                : 'Refreshing cloud state...',
        });

        const mediaUrlMap: Record<string, string> = {};

        for (const media of pendingMedia) {
          const uploadHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
          if (authTokenRef.current && !authTokenRef.current.startsWith('offline-admin-')) {
            uploadHeaders['Authorization'] = `Bearer ${authTokenRef.current}`;
          }
          if (syncTokenRef.current) {
            uploadHeaders['X-Sync-Token'] = syncTokenRef.current;
          }
          const uploadRes = await fetch('/api/finance/upload', {
            method: 'POST',
            credentials: 'same-origin',
            headers: uploadHeaders,
            body: JSON.stringify({
              dataUrl: media.dataUrl,
              filename: media.filename,
              documentType: media.documentType,
            }),
          });
          if (!uploadRes.ok) {
            const errBody = await parseJsonSafe<{ error?: string }>(uploadRes).catch(() => ({
              error: `Photo upload failed (HTTP ${uploadRes.status})`,
            }));
            const msg = errBody.error || 'Failed to upload offline photo';
            setSyncStatus('SYNC_FAILED');
            setLastSyncError(msg);
            await recordSyncError(msg, initialQueue.length);
            await refreshPendingCounts();
            return false;
          }
          const uploaded = await parseJsonSafe<{ url: string }>(uploadRes);
          mediaUrlMap[media.id] = uploaded.url;
          await markOfflineMediaUploaded(media.id, uploaded.url);
          completedSteps++;
          setSyncProgress({
            active: true,
            total: totalSteps,
            completed: completedSteps,
            label: `Uploaded photo ${completedSteps} of ${pendingMedia.length}`,
          });
        }

        let queuedMutations = await getPendingSyncMutations();
        if (Object.keys(mediaUrlMap).length > 0 && queuedMutations.length > 0) {
          queuedMutations = queuedMutations.map((mut) => ({
            ...mut,
            payload: replaceOfflineMediaUrls(mut.payload, mediaUrlMap),
          }));
          await replaceAllSyncMutations(queuedMutations);
        }
        if (Object.keys(mediaUrlMap).length > 0 && dbRef.current) {
          const reconciledDb = replaceOfflineMediaUrls(dbRef.current, mediaUrlMap);
          setDb(reconciledDb);
          dbRef.current = reconciledDb;
        }

        if (queuedMutations.length === 0) {
          if (!isOfflineAdminToken) {
            const serverDb = await fetchServerSnapshot();
            setDb(serverDb);
            dbRef.current = serverDb;
            setError(null);
            setSyncStatus('ONLINE_SYNCED');
            setPendingSyncCount(0);
            setLastSyncError(null);
            return true;
          }
          setSyncStatus('ONLINE_SYNCED');
          setPendingSyncCount(0);
          setLastSyncError(null);
          return true;
        }

        const performSyncPost = async () => {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
          };
          if (authTokenRef.current && !authTokenRef.current.startsWith('offline-admin-')) {
            headers['Authorization'] = `Bearer ${authTokenRef.current}`;
          }
          if (syncTokenRef.current) {
            headers['X-Sync-Token'] = syncTokenRef.current;
          }
          const activeName = dbRef.current?.settings?.activeMemberName;
          if (activeName) {
            headers['X-Active-Member'] = encodeURIComponent(activeName);
          }
          return fetch('/api/finance/sync', {
            method: 'POST',
            headers,
            body: JSON.stringify({ mutations: queuedMutations }),
          });
        };

        let syncRes = await performSyncPost();

        if (
          syncRes.status === 401 &&
          !isOfflineAdminToken &&
          !queuedMutations.some((m) => isAdminProtectedMutation(m.type))
        ) {
          syncTokenRef.current = null;
          await ensureSyncToken();
          syncRes = await performSyncPost();
        }

        if (!syncRes.ok) {
          const errData = await parseJsonSafe<{ error?: string }>(syncRes).catch(() => ({
            error: `Sync failed (HTTP ${syncRes.status})`,
          }));
          const msg = errData.error || `Sync failed (HTTP ${syncRes.status})`;
          setSyncStatus('SYNC_FAILED');
          setLastSyncError(msg);
          await recordSyncError(msg, queuedMutations.length);
          await refreshPendingCounts();
          return false;
        }

        const syncData = await parseJsonSafe<{
          success: boolean;
          syncedIds: string[];
          failedMutations: { mutationId: string; error: string }[];
          serverRevision: number;
          syncedAt: string;
          db: FamilyFinanceDB;
        }>(syncRes);

        if (Array.isArray(syncData.syncedIds) && syncData.syncedIds.length > 0) {
          await removeSyncMutations(syncData.syncedIds);
        }

        const remainingMuts = await getPendingSyncMutations();
        const remainingMedia = await getPendingMediaUploads();
        const remainingCount = remainingMuts.length + remainingMedia.length;
        setPendingSyncCount(remainingCount);

        const migratedServerDb = ensureDbMigrations(syncData.db);
        const nextDb =
          remainingMuts.length > 0
            ? replayMutationsOnDb(migratedServerDb, remainingMuts)
            : migratedServerDb;

        await saveOfflineDbSnapshot(nextDb, {
          lastSyncedAt: syncData.syncedAt,
          serverRevision: syncData.serverRevision,
        });

        setDb(nextDb);
        dbRef.current = nextDb;
        setError(null);

        if (syncData.failedMutations?.length > 0 || remainingCount > 0) {
          const msg = syncData.failedMutations?.[0]?.error || 'Some changes could not be synchronized';
          setSyncStatus('SYNC_FAILED');
          setLastSyncError(msg);
          await recordSyncError(msg, remainingCount);
          return false;
        }

        setSyncStatus('ONLINE_SYNCED');
        setLastSyncedAt(syncData.syncedAt);
        setLastSyncError(null);
        scheduleAdminCloudSyncRef.current();
        return true;
      } catch (err: any) {
        if (isNetworkFailure(err)) {
          setIsOnline(false);
          setSyncStatus('OFFLINE_LOCAL');
          setLastSyncError('Internet unavailable — changes are safe locally');
        } else {
          const msg = err?.message || 'Synchronization failed — retry required';
          setSyncStatus('SYNC_FAILED');
          setLastSyncError(msg);
          await recordSyncError(msg);
        }
        await refreshPendingCounts();
        return false;
      } finally {
        setSyncProgress({ active: false, total: 0, completed: 0 });
      }
    };

    const promise = runAdminSync().finally(() => {
      activeSyncPromiseRef.current = null;
    });
    activeSyncPromiseRef.current = promise;
    return promise;
  }, [ensureSyncToken, fetchServerSnapshot, recordSyncError, refreshPendingCounts, syncFirebaseUserNow]);

  // --- HYDRATION / REFRESH ---

  const refreshData = useCallback(async () => {
    if (refreshDataPromiseRef.current) {
      return refreshDataPromiseRef.current;
    }

    const executeRefresh = async () => {
      // Refresh public branding & security question asynchronously so Login/Dashboard open immediately
      // Also syncs global notification sound across all account modes
      if (typeof navigator === 'undefined' || navigator.onLine) {
        void (async () => {
          try {
            const pubRes = await fetchWithTimeout('/api/public/branding', { cache: 'no-store' }, 8_000);
            if (pubRes.ok) {
              const pub = await parseJsonSafe<{
                branding?: BrandingSettings;
                notificationSound?: NotificationSoundSettings;
                securityQuestion?: string;
              }>(pubRes);
              if (pub.branding) {
                const normalized = mergeBrandingWithDefaults(pub.branding);
                setPublicBranding(normalized);
                try {
                  localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(normalized));
                } catch {}
              }
              if (pub.notificationSound) {
                const normalizedSound = mergeNotificationSoundWithDefaults(pub.notificationSound);
                setPublicNotificationSound(normalizedSound);
                setActiveCustomNotificationSoundUrl(normalizedSound.activeSoundUrl);
                try {
                  localStorage.setItem(
                    NOTIFICATION_SOUND_CACHE_KEY,
                    JSON.stringify(normalizedSound)
                  );
                } catch {}
              }
              if (pub.securityQuestion) {
                setPublicSecurityQuestion(pub.securityQuestion);
              }
            }
          } catch {
            // Ignore transient public branding failure
          }
        })();
      }

      try {
        // If Firebase user mode is active, handle isolated user load cleanly
        if (accountModeRef.current === 'firebase_user') {
          if (firebaseAuth.currentUser && requiresEmailVerification(firebaseAuth.currentUser)) {
            setPendingEmailVerification({
              email: firebaseAuth.currentUser.email || '',
              displayName: firebaseAuth.currentUser.displayName || null,
            });
            setFirebaseUser(null);
            firebaseUserRef.current = null;
            setDb(null);
            dbRef.current = null;
            setIsAdmin(false);
            setAuthRequired(true);
            setLoading(false);
            return;
          }
          const fUser =
            firebaseUserRef.current ||
            (firebaseAuth.currentUser
              ? {
                  uid: firebaseAuth.currentUser.uid,
                  email: firebaseAuth.currentUser.email,
                  displayName: firebaseAuth.currentUser.displayName,
                }
              : null);
          const fallbackUid = fUser?.uid || localStorage.getItem(LAST_FIREBASE_UID_KEY);
          if (!fallbackUid) {
            setAuthRequired(true);
            setLoading(false);
            return;
          }
          setActiveOfflineNamespace(`user_${fallbackUid}`);
          const [snapshot, pendingState, errorHist] = await Promise.all([
            loadOfflineDbSnapshot(),
            refreshPendingCounts(),
            loadSyncErrorHistory(),
          ]);
          setSyncErrorHistory(errorHist);

          if (snapshot.db) {
            const migratedSnap = ensureDbMigrations(snapshot.db);
            const replayed =
              pendingState.muts.length > 0
                ? replayMutationsOnDb(migratedSnap, pendingState.muts)
                : migratedSnap;
            setDb(replayed);
            dbRef.current = replayed;
            setLastSyncedAt(snapshot.lastSyncedAt);
            setIsAdmin(true);
            setAuthRequired(false);
            setAuthGateError(null);
            authGateErrorRef.current = null;
            setError(null);
            // Open returning users straight into cached workspace while cloud sync runs
            setLoading(false);
          }

          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setIsOnline(false);
            setSyncStatus('OFFLINE_LOCAL');
            if (!snapshot.db) {
              setAuthRequired(true);
              const offMsg =
                'Internet connection is required to finish setting up your Google account workspace.';
              setAuthGateError(offMsg);
              authGateErrorRef.current = offMsg;
            }
            setLoading(false);
            return;
          }

          if (fUser) {
            const synced = await syncNow();
            if (synced || dbRef.current) {
              setIsAdmin(true);
              setAuthRequired(false);
              setAuthGateError(null);
              authGateErrorRef.current = null;
            } else {
              const failMsg =
                lastSyncErrorRef.current ||
                'Your Google account authenticated, but your financial workspace could not be loaded from cloud storage. Please retry.';
              setIsAdmin(false);
              setAuthRequired(true);
              setAuthGateError(failMsg);
              authGateErrorRef.current = failMsg;
            }
          }
          setLoading(false);
          return;
        }

      // Admin workspace hydration
      setActiveOfflineNamespace('admin');

      const authCache = await loadOfflineAuthCache();
      if (authCache.syncToken && !syncTokenRef.current) {
        syncTokenRef.current = authCache.syncToken;
      }

      let activeToken = authTokenRef.current;
      if (!activeToken && authCache.adminToken && authCache.adminExpiresAt && authCache.adminExpiresAt > Date.now()) {
        activeToken = authCache.adminToken;
        setAuthToken(activeToken);
        authTokenRef.current = activeToken;
      }

      const hasValidOfflineSession = Boolean(
        activeToken &&
          (!activeToken.startsWith('offline-admin-') ||
            (authCache.adminExpiresAt && authCache.adminExpiresAt > Date.now()))
      );

      if (!hasValidOfflineSession) {
        clearAdminSession();
        setLoading(false);
        return;
      }

      const legacyRaw = localStorage.getItem(LEGACY_DB_CACHE_KEY);
      if (legacyRaw) {
        try {
          const parsedLegacy = JSON.parse(legacyRaw) as FamilyFinanceDB;
          const existingSnap = await loadOfflineDbSnapshot();
          if (!existingSnap.db && parsedLegacy && Array.isArray(parsedLegacy.rentalHouses)) {
            await saveOfflineDbSnapshot(parsedLegacy);
          }
        } catch {
          // Ignore corrupt legacy cache
        } finally {
          localStorage.removeItem(LEGACY_DB_CACHE_KEY);
        }
      }

      const [snapshot, pendingState, errorHist] = await Promise.all([
        loadOfflineDbSnapshot(),
        refreshPendingCounts(),
        loadSyncErrorHistory(),
      ]);

      setSyncErrorHistory(errorHist);

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOnline(false);
        setSyncStatus('OFFLINE_LOCAL');
        if (snapshot.db && authCache.adminExpiresAt && authCache.adminExpiresAt > Date.now()) {
          const migratedSnap = ensureDbMigrations(snapshot.db);
          const replayed =
            pendingState.muts.length > 0
              ? replayMutationsOnDb(migratedSnap, pendingState.muts)
              : migratedSnap;
          setDb(replayed);
          dbRef.current = replayed;
          setLastSyncedAt(snapshot.lastSyncedAt);
          setIsAdmin(true);
          setAuthRequired(false);
          setError(null);
        } else {
          setAuthRequired(true);
          setDb(null);
          dbRef.current = null;
        }
        setLoading(false);
        return;
      }

      // Render cached snapshot immediately for returning users while online verification/sync runs
      if (snapshot.db) {
        const migratedSnap = ensureDbMigrations(snapshot.db);
        const replayed =
          pendingState.muts.length > 0
            ? replayMutationsOnDb(migratedSnap, pendingState.muts)
            : migratedSnap;
        setDb(replayed);
        dbRef.current = replayed;
        setLastSyncedAt(snapshot.lastSyncedAt);
        setAuthRequired(false);
        setError(null);
        setLoading(false);
      }

      // Online verification for admin token (and handle offline-admin reconnect cleanly)
      if (activeToken && !activeToken.startsWith('offline-admin-')) {
        try {
          const verifyRes = await fetchWithTimeout(
            '/api/auth/verify',
            {
              method: 'POST',
              credentials: 'same-origin',
              headers: { Authorization: `Bearer ${activeToken}` },
            },
            12_000
          );
          if (verifyRes.ok) {
            const vData = await parseJsonSafe<{ authenticated?: boolean }>(verifyRes);
            if (!vData.authenticated) {
              clearAdminSession();
              setLoading(false);
              return;
            }
            setIsAdmin(true);
            setAuthRequired(false);
          } else if (verifyRes.status === 401) {
            clearAdminSession();
            setLoading(false);
            return;
          }
        } catch {
          // Transient cold start or network hiccup — handled gracefully below
        }
      } else if (activeToken && activeToken.startsWith('offline-admin-')) {
        // Returning from offline-admin session back online: downgrade protected Admin flag until online unlock
        setIsAdmin(false);
        if (snapshot.db) {
          setAuthRequired(false);
        }
      }

      if (pendingState.total > 0) {
        await syncNow();
        setLoading(false);
        return;
      }

      if (activeToken?.startsWith('offline-admin-')) {
        setLoading(false);
        return;
      }

      const maxAttempts = 3;
      let lastError: any = null;
      let waitedForColdStart = false;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const serverDb = await fetchServerSnapshot();
          setDb(serverDb);
          dbRef.current = serverDb;
          setIsAdmin(true);
          setAuthRequired(false);
          setError(null);
          setSyncStatus('ONLINE_SYNCED');
          setPendingSyncCount(0);
          setLastSyncError(null);
          setLoading(false);
          return;
        } catch (err: any) {
          lastError = err;
          if (err?.status === 401) {
            clearAdminSession();
            setLoading(false);
            return;
          }
          if (isTransientStartupError(err) && !waitedForColdStart && navigator.onLine) {
            waitedForColdStart = true;
            const ready = await waitForServerReadiness({
              maxWaitMs: 32_000,
              probeTimeoutMs: 8_000,
              slowThresholdMs: 5_000,
              onSlowServer: () => setSlowStartup(true),
            });
            if (ready) {
              continue;
            }
          }
          if (isNetworkFailure(err)) break;
          if (attempt < maxAttempts) {
            await new Promise((r) => setTimeout(r, attempt * 800));
          }
        }
      }

      if (snapshot.db || dbRef.current) {
        const networkDown = !navigator.onLine || isNetworkFailure(lastError);
        setIsOnline(!networkDown);
        setSyncStatus(networkDown ? 'OFFLINE_LOCAL' : 'SYNC_FAILED');
        setLastSyncError(
          networkDown
            ? 'Internet unavailable — changes are safe locally'
            : sanitizeCustomerErrorMessage(lastError, SLOW_SERVER_MESSAGE)
        );
        setError(null);
      } else {
        setError(sanitizeCustomerErrorMessage(lastError, CONNECTION_RETRY_MESSAGE));
      }
      setLoading(false);
    } catch (err: any) {
      setError(sanitizeCustomerErrorMessage(err, CONNECTION_RETRY_MESSAGE));
      setLoading(false);
    }
    };

    const p = executeRefresh().finally(() => {
      refreshDataPromiseRef.current = null;
    });
    refreshDataPromiseRef.current = p;
    return p;
  }, [clearAdminSession, fetchServerSnapshot, refreshPendingCounts, syncNow]);

  const retryStartup = useCallback(async () => {
    setError(null);
    setSlowStartup(false);
    setLoading(true);
    await refreshData();
  }, [refreshData]);

  // Listen to Firebase Auth state changes & process any pending Google redirect result
  useEffect(() => {
    let active = true;

    const applyFirebaseSessionUser = (user: FirebaseUser) => {
      autoUserCloudBackupRetryAfterRef.current = 0;
      const profile = {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
      };
      setFirebaseUser(profile);
      firebaseUserRef.current = profile;
      setAccountMode('firebase_user');
      accountModeRef.current = 'firebase_user';
      localStorage.setItem(ACCOUNT_MODE_STORAGE_KEY, 'firebase_user');
      localStorage.setItem(LAST_FIREBASE_UID_KEY, user.uid);
      setActiveOfflineNamespace(`user_${user.uid}`);
      return profile;
    };

    void (async () => {
      try {
        const redirectResult = await getRedirectResult(firebaseAuth, browserPopupRedirectResolver);
        if (!active) return;
        if (redirectResult?.user) {
          authActionInFlightRef.current = true;
          try {
            localStorage.removeItem('kutumba_admin_token');
            sessionStorage.removeItem('kutumba_admin_token');
            setMasterAdminActive(false);
            setAuthToken(null);
            authTokenRef.current = null;
            const profile = applyFirebaseSessionUser(redirectResult.user);
            await saveOfflineAuthCache({
              firebaseUid: profile.uid,
              firebaseEmail: profile.email,
              firebaseDisplayName: profile.displayName,
              lastAuthenticatedAt: getISTTimestamp(),
            });
            await refreshData();
            if (!active) return;
            if (dbRef.current) {
              void startTrackedSession({
                uid: profile.uid,
                firebaseUser: redirectResult.user,
                displayName: profile.displayName,
              });
            } else {
              const wsError =
                authGateErrorRef.current ||
                lastSyncErrorRef.current ||
                'Google account signed in, but your financial workspace failed to load. Please retry.';
              setAuthGateError(wsError);
              authGateErrorRef.current = wsError;
              setAuthRequired(true);
              setLoading(false);
            }
          } finally {
            authActionInFlightRef.current = false;
          }
        }
      } catch (err: any) {
        if (!active) return;
        const msg = mapFirebaseAuthError(err, 'google');
        setAuthGateError(msg);
        authGateErrorRef.current = msg;
        setAuthRequired(true);
        setLoading(false);
      } finally {
        markGoogleRedirectPending(false);
        if (active) {
          setGoogleRedirectPending(false);
        }
      }
    })();

    const unsub = onAuthStateChanged(firebaseAuth, async (user: FirebaseUser | null) => {
      if (!active) return;
      const hasExplicitAdminToken = Boolean(
        localStorage.getItem('kutumba_admin_token') ||
          sessionStorage.getItem('kutumba_admin_token')
      );

      if (user && !hasExplicitAdminToken) {
        if (requiresEmailVerification(user)) {
          await user.reload().catch(() => {});
          if (!active) return;
        }
        if (requiresEmailVerification(user)) {
          setPendingEmailVerification({
            email: user.email || '',
            displayName: user.displayName || null,
          });
          setFirebaseUser(null);
          firebaseUserRef.current = null;
          setDb(null);
          dbRef.current = null;
          setUserCloudBackupStatus(null);
          firestoreKnownDocsRef.current.clear();
          setIsAdmin(false);
          setAuthRequired(true);
          setLoading(false);
          return;
        }
        setPendingEmailVerification(null);
        applyFirebaseSessionUser(user);
        // If an explicit login call is currently running, let it finish caching & refreshData cleanly
        if (!authActionInFlightRef.current) {
          await refreshData();
          void startTrackedSession({
            uid: user.uid,
            firebaseUser: user,
            displayName: user.displayName,
          });
        }
      } else if (!user && accountModeRef.current === 'firebase_user') {
        const offlineUid = !navigator.onLine ? localStorage.getItem(LAST_FIREBASE_UID_KEY) : null;
        if (offlineUid) {
          setFirebaseUser({ uid: offlineUid, email: null, displayName: 'Offline User' });
          await refreshData();
        } else {
          setPendingEmailVerification(null);
          setFirebaseUser(null);
          firebaseUserRef.current = null;
          setDb(null);
          dbRef.current = null;
          setUserCloudBackupStatus(null);
          firestoreKnownDocsRef.current.clear();
          setIsAdmin(false);
          setAuthRequired(true);
          setLoading(false);
        }
      } else if (!user) {
        setPendingEmailVerification(null);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, [refreshData]);

  // --- WORKSPACE ADMIN ISOLATED FIRESTORE CLOUD SYNC (OPTION 1) ---

  const enqueueAdminCloudOp = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const run = adminCloudQueueRef.current.then(fn, fn);
    adminCloudQueueRef.current = run.catch(() => {});
    return run;
  }, []);

  const checkAdminCloudServerStatus = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return null;
    }
    try {
      const res = await fetchWithTimeout('/api/admin/cloud/status', { cache: 'no-store' }, 8_000);
      if (!res.ok) return null;
      const data = await parseJsonSafe<{
        needsCloudHydration?: boolean;
        hasPersistedDiskDb?: boolean;
        syncRevision?: number;
        lastUpdatedAt?: string;
      }>(res);
      const needs = Boolean(data.needsCloudHydration);
      setServerNeedsCloudHydration(needs);
      serverNeedsHydrationRef.current = needs;
      return data;
    } catch {
      return null;
    }
  }, []);

  const restoreAdminWorkspaceFromCloudInternal = useCallback(
    async (options?: {
      force?: boolean;
      explicitUser?: FirebaseUser | null;
    }): Promise<{ success: boolean; hydrated?: boolean; error?: string }> => {
      const fbUser =
        options?.explicitUser || adminCloudFirebaseUserRef.current || adminAuth.currentUser;
      if (!fbUser) {
        return {
          success: false,
          error: 'Sign in with the authorized Admin Google account first.',
        };
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { success: false, error: 'Internet connection is required to restore from Firestore.' };
      }

      setAdminCloudSyncState('hydrating');
      setAdminCloudError(null);

      try {
        const verified = await verifyAndKeepAuthorizedAdminUser(fbUser);
        if (!verified) {
          setAdminCloudUser(null);
          adminCloudFirebaseUserRef.current = null;
          setAdminCloudSyncState('error');
          const msg = 'Access denied. Only verified authorized Admin Google email can restore.';
          setAdminCloudError(msg);
          return { success: false, error: msg };
        }

        const loaded = await loadAdminWorkspaceFromFirestore(verified.uid);
        if (!loaded.exists || !loaded.snapshot) {
          setAdminCloudInitialized(false);
          adminCloudInitializedRef.current = false;
          setAdminCloudSyncState('idle');
          return {
            success: false,
            error: 'No Workspace Admin snapshot exists in Firestore yet.',
          };
        }

        setAdminCloudInitialized(true);
        adminCloudInitializedRef.current = true;
        setAdminCloudSyncRevision(loaded.syncRevision);
        setAdminCloudLastSyncedAt(loaded.lastSyncedAt || null);

        const idToken = await verified.getIdToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'x-admin-firebase-token': idToken,
        };
        if (authTokenRef.current && !authTokenRef.current.startsWith('offline-admin-')) {
          headers['Authorization'] = `Bearer ${authTokenRef.current}`;
        }

        const hydrateRes = await fetchWithTimeout(
          '/api/admin/cloud/hydrate',
          {
            method: 'POST',
            credentials: 'same-origin',
            headers,
            body: JSON.stringify({
              db: loaded.snapshot.db,
              credentials: loaded.snapshot.credentials,
              userActivityStore: loaded.snapshot.userActivityStore,
              attachments: loaded.snapshot.attachments,
              forceRestore: Boolean(options?.force),
            }),
          },
          25_000
        );

        const body = await parseJsonSafe<{
          success?: boolean;
          hydrated?: boolean;
          syncRevision?: number;
          db?: FamilyFinanceDB;
          error?: string;
          code?: string;
        }>(hydrateRes);

        if (!hydrateRes.ok) {
          if (hydrateRes.status === 409) {
            setAdminCloudSyncState('conflict');
            const conflictMsg = body.error || 'Server already has newer or initialized Admin data.';
            setAdminCloudError(conflictMsg);
            return { success: false, error: conflictMsg };
          }
          throw new Error(body.error || `Cloud hydration failed (HTTP ${hydrateRes.status})`);
        }

        setServerNeedsCloudHydration(false);
        serverNeedsHydrationRef.current = false;
        setAdminCloudSyncRevision(body.syncRevision || loaded.syncRevision);
        setAdminCloudLastSyncedAt(loaded.lastSyncedAt || getISTTimestamp());
        setAdminCloudSyncState('synced');
        setAdminCloudError(null);

        if (body.db) {
          const restoredBranding = mergeBrandingWithDefaults(
            body.db.settings?.branding,
            body.db.settings?.appTitle
          );
          setPublicBranding(restoredBranding);
          try {
            localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(restoredBranding));
          } catch {}
          if (body.db.settings?.securityQuestion) {
            setPublicSecurityQuestion(body.db.settings.securityQuestion);
          }

          if (accountModeRef.current === 'admin' && authTokenRef.current) {
            const migrated = ensureDbMigrations(body.db);
            setDb(migrated);
            dbRef.current = migrated;
            await saveOfflineDbSnapshot(migrated, {
              lastSyncedAt: getISTTimestamp(),
              serverRevision: migrated.syncRevision || 1,
            });
          }
        }

        return { success: true, hydrated: true };
      } catch (err: any) {
        const msg = err?.message || 'Unable to restore Workspace Admin from Firestore.';
        setAdminCloudSyncState('error');
        setAdminCloudError(msg);
        return { success: false, error: msg };
      }
    },
    []
  );

  const restoreAdminWorkspaceFromCloud = useCallback(
    (options?: { force?: boolean; explicitUser?: FirebaseUser | null }) =>
      enqueueAdminCloudOp(() => restoreAdminWorkspaceFromCloudInternal(options)),
    [enqueueAdminCloudOp, restoreAdminWorkspaceFromCloudInternal]
  );

  const syncAdminWorkspaceToCloudInternal = useCallback(
    async (options?: {
      force?: boolean;
      explicitUser?: FirebaseUser | null;
    }): Promise<{ success: boolean; conflict?: boolean; error?: string; syncedAtIST?: string }> => {
      if (accountModeRef.current !== 'admin') {
        return { success: false, error: 'Admin mode is not active.' };
      }
      if (!authTokenRef.current || authTokenRef.current.startsWith('offline-admin-')) {
        return { success: false, error: 'Online Admin unlock required to sync to Firestore.' };
      }
      const fbUser =
        options?.explicitUser || adminCloudFirebaseUserRef.current || adminAuth.currentUser;
      if (!fbUser) {
        return { success: false, error: 'Connect authorized Admin Google account first.' };
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { success: false, error: 'Internet connection required to sync with Firestore.' };
      }

      setAdminCloudSyncState('syncing');
      setAdminCloudError(null);

      try {
        const verified = await verifyAndKeepAuthorizedAdminUser(fbUser);
        if (!verified) {
          setAdminCloudUser(null);
          adminCloudFirebaseUserRef.current = null;
          const msg = 'Unauthorized Admin cloud Google account signed out.';
          setAdminCloudSyncState('error');
          setAdminCloudError(msg);
          return { success: false, error: msg };
        }

        const status = await checkAdminCloudServerStatus();
        if (status?.needsCloudHydration && !options?.force) {
          // CRITICAL ANTI-OVERWRITE GUARD: never push ephemeral default DB over Firestore
          const loaded = await loadAdminWorkspaceFromFirestore(verified.uid);
          const decision = reconcileAdminSyncDecision({
            serverNeedsHydration: true,
            serverSyncRevision: status.syncRevision || 1,
            cloudExists: loaded.exists,
            cloudSyncRevision: loaded.syncRevision,
          });
          if (decision === 'hydrate_server_from_cloud') {
            await restoreAdminWorkspaceFromCloudInternal({ force: false, explicitUser: verified });
            return { success: true };
          }
          setAdminCloudSyncState('idle');
          return { success: false, error: 'Server waiting for cloud hydration; push skipped safely.' };
        }

        const idToken = await verified.getIdToken();
        const exportRes = await fetchWithTimeout(
          '/api/admin/cloud/export',
          {
            method: 'GET',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: {
              Authorization: `Bearer ${authTokenRef.current}`,
              'x-admin-firebase-token': idToken,
            },
          },
          25_000
        );

        const exportData = await parseJsonSafe<any>(exportRes);
        if (!exportRes.ok) {
          throw new Error(exportData.error || `Export failed (HTTP ${exportRes.status})`);
        }

        setAdminCloudSkippedFiles(
          Array.isArray(exportData.skippedOversizedFiles) ? exportData.skippedOversizedFiles : []
        );

        const pushRes = await pushAdminWorkspaceToFirestore(verified.uid, exportData, {
          force: Boolean(options?.force),
        });

        if (pushRes.conflict) {
          setAdminCloudSyncState('conflict');
          setAdminCloudSyncRevision(pushRes.cloudSyncRevision || null);
          const msg = `Firestore has a newer revision (rev ${pushRes.cloudSyncRevision}). Use Restore from Firestore or Force Sync to resolve.`;
          setAdminCloudError(msg);
          return { success: false, conflict: true, error: msg };
        }

        setAdminCloudInitialized(true);
        adminCloudInitializedRef.current = true;
        setAdminCloudLastSyncedAt(pushRes.syncedAtIST || getISTTimestamp());
        setAdminCloudSyncRevision(pushRes.cloudSyncRevision || exportData.syncRevision || 1);
        setAdminCloudSyncState('synced');
        setAdminCloudError(null);
        return { success: true, syncedAtIST: pushRes.syncedAtIST };
      } catch (err: any) {
        const msg = err?.message || 'Admin Firestore sync failed.';
        setAdminCloudSyncState('error');
        setAdminCloudError(msg);
        return { success: false, error: msg };
      }
    },
    [checkAdminCloudServerStatus, restoreAdminWorkspaceFromCloudInternal]
  );

  const syncAdminWorkspaceToCloudNow = useCallback(
    (options?: { force?: boolean; explicitUser?: FirebaseUser | null }) =>
      enqueueAdminCloudOp(() => syncAdminWorkspaceToCloudInternal(options)),
    [enqueueAdminCloudOp, syncAdminWorkspaceToCloudInternal]
  );

  const scheduleAdminCloudSync = useCallback(() => {
    if (accountModeRef.current !== 'admin') return;
    if (!authTokenRef.current || authTokenRef.current.startsWith('offline-admin-')) return;
    if (!adminCloudFirebaseUserRef.current) return;
    if (serverNeedsHydrationRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    if (adminCloudSyncTimerRef.current) {
      clearTimeout(adminCloudSyncTimerRef.current);
    }
    adminCloudSyncTimerRef.current = setTimeout(() => {
      adminCloudSyncTimerRef.current = null;
      void syncAdminWorkspaceToCloudNow({ force: false });
    }, 800);
  }, [syncAdminWorkspaceToCloudNow]);
  scheduleAdminCloudSyncRef.current = scheduleAdminCloudSync;

  const connectAdminCloudSync = useCallback(
    async (
      preferRedirect = false
    ): Promise<{ success: boolean; error?: string; redirectStarted?: boolean }> => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return { success: false, error: 'Internet connection is required to connect Google.' };
      }
      setAdminCloudError(null);
      const res = await signInAdminCloudWithGoogle(preferRedirect);
      if (!res.success) {
        if (res.error) setAdminCloudError(res.error);
        return { success: false, error: res.error };
      }
      if (res.redirectStarted) {
        return { success: true, redirectStarted: true };
      }
      if (res.user) {
        adminCloudFirebaseUserRef.current = res.user;
        setAdminCloudUser({
          uid: res.user.uid,
          email: res.user.email,
          displayName: res.user.displayName,
        });
        const status = await checkAdminCloudServerStatus();
        const loaded = await loadAdminWorkspaceFromFirestore(res.user.uid).catch(() => null);
        if (loaded?.exists) {
          setAdminCloudInitialized(true);
          adminCloudInitializedRef.current = true;
          setAdminCloudLastSyncedAt(loaded.lastSyncedAt || null);
          setAdminCloudSyncRevision(loaded.syncRevision);
          if (status?.needsCloudHydration) {
            await restoreAdminWorkspaceFromCloud({ force: false, explicitUser: res.user });
          } else {
            setAdminCloudSyncState('synced');
          }
        } else {
          setAdminCloudInitialized(false);
          adminCloudInitializedRef.current = false;
          setAdminCloudSyncState('idle');
        }
      }
      return { success: true };
    },
    [checkAdminCloudServerStatus, restoreAdminWorkspaceFromCloud]
  );

  const disconnectAdminCloudSync = useCallback(async () => {
    if (adminCloudSyncTimerRef.current) {
      clearTimeout(adminCloudSyncTimerRef.current);
      adminCloudSyncTimerRef.current = null;
    }
    await signOutAdminCloud();
    adminCloudFirebaseUserRef.current = null;
    setAdminCloudUser(null);
    setAdminCloudSyncState('idle');
    setAdminCloudError(null);
  }, []);

  // Isolated Admin Cloud Auth listener & automatic Render-restart hydration
  useEffect(() => {
    let active = true;

    void resolvePendingAdminCloudRedirect().catch(() => null);

    const unsub = onAuthStateChanged(adminAuth, async (user: FirebaseUser | null) => {
      if (!active) return;
      const verified = await verifyAndKeepAuthorizedAdminUser(user);
      if (!active) return;

      if (!verified) {
        adminCloudFirebaseUserRef.current = null;
        setAdminCloudUser(null);
        setAdminCloudSyncState('idle');
        if (accountModeRef.current === 'admin') {
          void checkAdminCloudServerStatus();
        }
        return;
      }

      adminCloudFirebaseUserRef.current = verified;
      setAdminCloudUser({
        uid: verified.uid,
        email: verified.email,
        displayName: verified.displayName,
      });

      if (accountModeRef.current !== 'admin') return;

      const status = await checkAdminCloudServerStatus();
      if (!active) return;

      try {
        const loaded = await loadAdminWorkspaceFromFirestore(verified.uid);
        if (!active) return;

        setAdminCloudInitialized(loaded.exists);
        adminCloudInitializedRef.current = loaded.exists;
        if (loaded.exists) {
          setAdminCloudSyncRevision(loaded.syncRevision);
          setAdminCloudLastSyncedAt(loaded.lastSyncedAt || null);
        }

        if (status?.needsCloudHydration && loaded.exists && !autoHydrateAttemptedRef.current) {
          autoHydrateAttemptedRef.current = true;
          await restoreAdminWorkspaceFromCloud({ force: false, explicitUser: verified });
          return;
        }

        if (
          loaded.exists &&
          status &&
          !status.needsCloudHydration &&
          authTokenRef.current &&
          !authTokenRef.current.startsWith('offline-admin-')
        ) {
          const decision = reconcileAdminSyncDecision({
            serverNeedsHydration: false,
            serverSyncRevision: status.syncRevision || 1,
            cloudExists: loaded.exists,
            cloudSyncRevision: loaded.syncRevision,
          });
          if (decision === 'hydrate_server_from_cloud') {
            await restoreAdminWorkspaceFromCloud({ force: false, explicitUser: verified });
          } else if (decision === 'push_server_to_cloud') {
            await syncAdminWorkspaceToCloudNow({ force: false, explicitUser: verified });
          } else {
            setAdminCloudSyncState('synced');
          }
        }
      } catch (err: any) {
        if (!active) return;
        setAdminCloudError(err?.message || 'Unable to inspect Admin cloud workspace.');
      }
    });

    return () => {
      active = false;
      if (adminCloudSyncTimerRef.current) {
        clearTimeout(adminCloudSyncTimerRef.current);
      }
      unsub();
    };
  }, [
    checkAdminCloudServerStatus,
    restoreAdminWorkspaceFromCloud,
    syncAdminWorkspaceToCloudNow,
  ]);

  // Initial load for Admin mode (or offline fallback)
  useEffect(() => {
    if (accountModeRef.current !== 'firebase_user') {
      void checkAdminCloudServerStatus();
      void refreshData();
    }
  }, [checkAdminCloudServerStatus, refreshData]);

  // Online/Offline & visibility listeners for automatic background sync
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      syncNow().catch(() => {});
      void flushPendingActivityLogouts({
        firebaseUser: firebaseAuth.currentUser,
        adminToken: authTokenRef.current,
      });
      const activeSess = activitySessionRef.current;
      if (activeSess && !activeSess.registeredWithServer) {
        void sendTrackLogin({
          sessionId: activeSess.sessionId,
          firebaseUser: firebaseAuth.currentUser,
          adminToken: activeSess.adminToken,
          displayName: activeSess.displayName,
          deviceInfo: getClientDeviceInfo(),
          offlineStartedAtMs: activeSess.startedAtMs,
        }).then((res) => {
          if (activitySessionRef.current?.sessionId === activeSess.sessionId && res.ok) {
            activitySessionRef.current.registeredWithServer = true;
            if (res.closeProof) activitySessionRef.current.closeProof = res.closeProof;
            if (res.session) {
              activitySessionRef.current.lastFirestoreSyncMs = Date.now();
              void mirrorCustomerSessionToFirestore(res.session, true);
            }
          }
        });
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      setSyncStatus('OFFLINE_LOCAL');
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        refreshPendingCounts()
          .then(({ total }) => {
            if (total > 0) syncNow().catch(() => {});
          })
          .catch(() => {});
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [syncNow, refreshPendingCounts, mirrorCustomerSessionToFirestore]);

  // Validate admin token when in admin mode
  useEffect(() => {
    if (accountMode !== 'admin') return;
    let cancelled = false;

    const verifySession = async () => {
      if (!authToken) {
        const authCache = await loadOfflineAuthCache();
        if (
          !cancelled &&
          authCache.adminToken &&
          authCache.adminExpiresAt &&
          authCache.adminExpiresAt > Date.now()
        ) {
          setAuthToken(authCache.adminToken);
          authTokenRef.current = authCache.adminToken;
          if (!navigator.onLine) {
            setIsAdmin(true);
          }
        } else if (!cancelled) {
          setIsAdmin(false);
        }
        return;
      }

      if (authToken.startsWith('offline-admin-')) {
        const authCache = await loadOfflineAuthCache();
        if (authCache.adminExpiresAt && authCache.adminExpiresAt > Date.now()) {
          if (!cancelled) {
            setIsAdmin(!navigator.onLine);
          }
        } else if (!cancelled) {
          clearAdminSession();
        }
        return;
      }

      if (!navigator.onLine) {
        const authCache = await loadOfflineAuthCache();
        if (!cancelled) {
          setIsAdmin(
            Boolean(authCache.adminExpiresAt && authCache.adminExpiresAt > Date.now())
          );
        }
        return;
      }

      try {
        const r = await fetch('/api/auth/verify', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { Authorization: `Bearer ${authToken}` },
        });
        const data = r.ok
          ? await parseJsonSafe<{ authenticated?: boolean }>(r)
          : { authenticated: false };
        if (cancelled) return;
        if (data.authenticated) {
          setIsAdmin(true);
          void startTrackedSession({
            uid: 'workspace-admin',
            adminToken: authToken,
            displayName: 'Workspace Admin',
          });
        } else {
          clearAdminSession();
        }
      } catch {
        const authCache = await loadOfflineAuthCache();
        if (!cancelled) {
          setIsAdmin(
            Boolean(authCache.adminExpiresAt && authCache.adminExpiresAt > Date.now())
          );
        }
      }
    };

    verifySession();
    return () => {
      cancelled = true;
    };
  }, [accountMode, authToken, clearAdminSession, isOnline]);

  // Activity listener for auto-lock (admin only)
  useEffect(() => {
    if (accountMode !== 'admin' || !isAdmin || !db?.settings.autoLockMinutes) return;

    let timer: NodeJS.Timeout;
    const resetTimer = () => {
      clearTimeout(timer);
      const minutes = db.settings.autoLockMinutes;
      if (minutes > 0) {
        timer = setTimeout(() => {
          logoutAdmin();
        }, minutes * 60 * 1000);
      }
    };

    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((evt) => window.addEventListener(evt, resetTimer));
    resetTimer();

    return () => {
      clearTimeout(timer);
      events.forEach((evt) => window.removeEventListener(evt, resetTimer));
    };
  }, [accountMode, isAdmin, db?.settings.autoLockMinutes]);

  // Active usage heartbeat (only sends while visible and active within 2-min window) & pagehide close
  useEffect(() => {
    const markActive = () => {
      lastInteractionAtRef.current = Date.now();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        lastInteractionAtRef.current = Date.now();
      }
    };
    const handlePageHide = () => {
      const activeSess = activitySessionRef.current;
      if (!activeSess) return;
      activitySessionRef.current = null;
      void sendTrackLogout({
        sessionId: activeSess.sessionId,
        closeProof: activeSess.closeProof,
        reason: 'browser_close',
      });
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((evt) => window.addEventListener(evt, markActive, { passive: true }));
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    const hbTimer = setInterval(() => {
      const activeSess = activitySessionRef.current;
      if (!activeSess) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      // Do not record long idle periods as active usage
      if (Date.now() - lastInteractionAtRef.current > 2 * 60 * 1000) return;

      if (!activeSess.registeredWithServer) {
        void sendTrackLogin({
          sessionId: activeSess.sessionId,
          firebaseUser: firebaseAuth.currentUser,
          adminToken: activeSess.adminToken,
          displayName: activeSess.displayName,
          deviceInfo: getClientDeviceInfo(),
          offlineStartedAtMs: activeSess.startedAtMs,
        }).then((res) => {
          if (activitySessionRef.current?.sessionId === activeSess.sessionId && res.ok) {
            activitySessionRef.current.registeredWithServer = true;
            if (res.closeProof) activitySessionRef.current.closeProof = res.closeProof;
            if (res.session) {
              activitySessionRef.current.lastFirestoreSyncMs = Date.now();
              void mirrorCustomerSessionToFirestore(res.session, true);
            }
          }
        });
        return;
      }

      const snapDb = dbRef.current;
      const usageStats = snapDb
        ? {
            dbRecordCount:
              (snapDb.expenses?.length || 0) +
              (snapDb.incomes?.length || 0) +
              (snapDb.bankAccounts?.length || 0) +
              (snapDb.bankTransfers?.length || 0) +
              (snapDb.chittis?.length || 0) +
              (snapDb.recurringReminders?.length || 0) +
              (snapDb.savingsGoals?.length || 0) +
              (snapDb.loans?.length || 0) +
              (snapDb.moneyGiven?.length || 0) +
              (snapDb.creditCards?.length || 0) +
              (snapDb.creditCardTransactions?.length || 0) +
              (snapDb.businessRecords?.length || 0) +
              (snapDb.vehicles?.length || 0) +
              (snapDb.vehicleFuelLogs?.length || 0) +
              (snapDb.vehicleTrips?.length || 0) +
              (snapDb.vehicleMaintenanceLogs?.length || 0) +
              (snapDb.rentalHouses?.length || 0),
            uploadCount: (snapDb.vehicleDocuments?.length || 0),
          }
        : undefined;

      void sendTrackHeartbeat({
        sessionId: activeSess.sessionId,
        firebaseUser: firebaseAuth.currentUser,
        adminToken: activeSess.adminToken,
        usageStats,
      }).then((hb) => {
        if (hb.usageLimitBlocked && accountModeRef.current === 'firebase_user') {
          showToast(
            hb.error || 'Configured usage limit reached. Please contact Master Admin.',
            'error'
          );
          void logoutWorkspaceRef.current();
          return;
        }
        if (
          hb.ok &&
          hb.session &&
          activitySessionRef.current?.sessionId === activeSess.sessionId &&
          Date.now() - activitySessionRef.current.lastFirestoreSyncMs >= 120_000
        ) {
          activitySessionRef.current.lastFirestoreSyncMs = Date.now();
          void mirrorCustomerSessionToFirestore(hb.session, false);
        }
      });
    }, 30_000);

    return () => {
      clearInterval(hbTimer);
      events.forEach((evt) => window.removeEventListener(evt, markActive));
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [mirrorCustomerSessionToFirestore]);

  // --- LOGIN / REGISTER / LOGOUT HANDLERS ---

  const loginWithGoogleWorkspace = async (options?: {
    preferRedirect?: boolean;
    popupCredentialPromise?: Promise<UserCredential>;
  }): Promise<{ success: boolean; error?: string; canOfferRedirectFallback?: boolean }> => {
    if (googleAuthInFlightRef.current) {
      return {
        success: false,
        error: 'Google Sign-In is already in progress. Please finish or close the active sign-in window.',
      };
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return {
        success: false,
        error: 'Internet connection is required for Google Cloud sign-in.',
      };
    }

    const inIframe = typeof window !== 'undefined' && window.self !== window.top;
    if (options?.preferRedirect && inIframe) {
      return {
        success: false,
        error:
          'Google Redirect sign-in cannot run inside an embedded preview frame. Allow popups or open TM Cashbook in a new browser tab.',
      };
    }

    let directPopupPromise = options?.popupCredentialPromise;
    let redirectProvider: GoogleAuthProvider | null = null;

    if (options?.preferRedirect) {
      redirectProvider = new GoogleAuthProvider();
      redirectProvider.setCustomParameters({ prompt: 'select_account' });
    } else if (!directPopupPromise) {
      // Initiate popup synchronously on the click call stack before any state updates or awaits
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      directPopupPromise = signInWithPopup(
        firebaseAuth,
        provider,
        browserPopupRedirectResolver
      );
    }

    googleAuthInFlightRef.current = true;
    authActionInFlightRef.current = true;
    setPendingEmailVerification(null);
    setAuthGateError(null);
    authGateErrorRef.current = null;
    lastSyncErrorRef.current = null;

    try {
      // Clear any leftover admin session cleanly so multi-user isolation is absolute
      localStorage.removeItem('kutumba_admin_token');
      sessionStorage.removeItem('kutumba_admin_token');
      setMasterAdminActive(false);
      setAuthToken(null);
      authTokenRef.current = null;

      if (options?.preferRedirect && redirectProvider) {
        markGoogleRedirectPending(true);
        setGoogleRedirectPending(true);
        await signInWithRedirect(
          firebaseAuth,
          redirectProvider,
          browserPopupRedirectResolver
        );
        return { success: true };
      }

      const cred = await directPopupPromise!;
      const user = cred.user;

      const profile = {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
      };
      setFirebaseUser(profile);
      firebaseUserRef.current = profile;
      setAccountMode('firebase_user');
      accountModeRef.current = 'firebase_user';
      localStorage.setItem(ACCOUNT_MODE_STORAGE_KEY, 'firebase_user');
      localStorage.setItem(LAST_FIREBASE_UID_KEY, user.uid);
      setActiveOfflineNamespace(`user_${user.uid}`);
      await saveOfflineAuthCache({
        firebaseUid: user.uid,
        firebaseEmail: user.email,
        firebaseDisplayName: user.displayName,
        lastAuthenticatedAt: getISTTimestamp(),
      });
      await refreshData();

      if (!dbRef.current) {
        const wsError =
          authGateErrorRef.current ||
          lastSyncErrorRef.current ||
          'Google account signed in, but your financial workspace failed to load. Please retry.';
        setAuthGateError(wsError);
        authGateErrorRef.current = wsError;
        return { success: false, error: wsError };
      }

      void startTrackedSession({
        uid: user.uid,
        firebaseUser: user,
        displayName: user.displayName,
      });
      return { success: true };
    } catch (err: any) {
      if (options?.preferRedirect) {
        markGoogleRedirectPending(false);
        setGoogleRedirectPending(false);
      }
      const code = String(err?.code || '');
      const msg = mapFirebaseAuthError(err, 'google');
      setAuthGateError(msg);
      authGateErrorRef.current = msg;
      const canOfferRedirectFallback =
        !inIframe &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/popup-closed-by-user' ||
          code === 'auth/cancelled-popup-request' ||
          code === 'auth/web-storage-unsupported' ||
          code === 'auth/operation-not-supported-in-this-environment' ||
          code === 'auth/internal-error');
      return { success: false, error: msg, canOfferRedirectFallback };
    } finally {
      googleAuthInFlightRef.current = false;
      authActionInFlightRef.current = false;
    }
  };

  const retryWorkspaceLoad = async (): Promise<{ success: boolean; error?: string }> => {
    setAuthGateError(null);
    authGateErrorRef.current = null;
    lastSyncErrorRef.current = null;
    await refreshData();
    if (!dbRef.current) {
      const msg =
        authGateErrorRef.current ||
        lastSyncErrorRef.current ||
        'Unable to load your workspace yet. Please try again.';
      return { success: false, error: msg };
    }
    return { success: true };
  };

  const activateVerifiedEmailUser = async (
    user: FirebaseUser,
    explicitName?: string
  ): Promise<{ success: boolean; error?: string }> => {
    const resolvedName = explicitName?.trim() || user.displayName || null;
    const profile = {
      uid: user.uid,
      email: user.email,
      displayName: resolvedName,
    };
    setPendingEmailVerification(null);
    setFirebaseUser(profile);
    firebaseUserRef.current = profile;
    setAccountMode('firebase_user');
    accountModeRef.current = 'firebase_user';
    localStorage.setItem(ACCOUNT_MODE_STORAGE_KEY, 'firebase_user');
    localStorage.setItem(LAST_FIREBASE_UID_KEY, user.uid);
    setActiveOfflineNamespace(`user_${user.uid}`);
    await saveOfflineAuthCache({
      firebaseUid: user.uid,
      firebaseEmail: user.email,
      firebaseDisplayName: profile.displayName,
      lastAuthenticatedAt: getISTTimestamp(),
    });
    await refreshData();

    if (!dbRef.current) {
      const wsError =
        authGateErrorRef.current ||
        lastSyncErrorRef.current ||
        'Account authenticated, but your financial workspace failed to load. Please retry.';
      setAuthGateError(wsError);
      authGateErrorRef.current = wsError;
      return { success: false, error: wsError };
    }
    void startTrackedSession({
      uid: user.uid,
      firebaseUser: user,
      displayName: profile.displayName,
    });
    return { success: true };
  };

  const loginWithEmailPassword = async (
    email: string,
    password: string,
    mode: 'signin' | 'register',
    displayName?: string
  ): Promise<{
    success: boolean;
    verificationRequired?: boolean;
    message?: string;
    error?: string;
  }> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return {
        success: false,
        error: 'Internet connection is required to sign in or create an account.',
      };
    }
    authActionInFlightRef.current = true;
    setAuthGateError(null);
    authGateErrorRef.current = null;
    lastSyncErrorRef.current = null;

    try {
      localStorage.removeItem('kutumba_admin_token');
      sessionStorage.removeItem('kutumba_admin_token');
      setAuthToken(null);
      authTokenRef.current = null;

      if (mode === 'register') {
        const regRes = await registerWithEmailVerification(
          {
            createUser: (em, pw) => createUserWithEmailAndPassword(firebaseAuth, em, pw),
            updateDisplayName: (u, name) => updateProfile(u, { displayName: name }),
            sendVerification: (u) => sendEmailVerification(u),
            mapError: (err) => mapFirebaseAuthError(err, 'email'),
          },
          {
            fullName: displayName || '',
            email,
            password,
          }
        );

        if (regRes.verificationRequired && regRes.user) {
          void sendTrackRegistration({
            firebaseUser: regRes.user,
            displayName: displayName?.trim() || regRes.user.displayName || null,
          });
          setPendingEmailVerification({
            email: regRes.user.email || email.trim(),
            displayName: displayName?.trim() || regRes.user.displayName || null,
          });
          setFirebaseUser(null);
          firebaseUserRef.current = null;
          setDb(null);
          dbRef.current = null;
          setIsAdmin(false);
          setAuthRequired(true);
          return {
            success: false,
            verificationRequired: true,
            message: regRes.message || EMAIL_VERIFICATION_REQUIRED_MESSAGE,
            error: regRes.error,
          };
        }

        if (regRes.error) {
          setAuthGateError(regRes.error);
          authGateErrorRef.current = regRes.error;
        }
        return {
          success: false,
          verificationRequired: false,
          error: regRes.error || 'Registration failed.',
        };
      }

      const signInRes = await signInWithEmailVerificationCheck(
        {
          signIn: (em, pw) => signInWithEmailAndPassword(firebaseAuth, em, pw),
          mapError: (err) => mapFirebaseAuthError(err, 'email'),
        },
        { email, password }
      );

      if (signInRes.verificationRequired && signInRes.user) {
        setPendingEmailVerification({
          email: signInRes.user.email || email.trim(),
          displayName: signInRes.user.displayName || null,
        });
        setFirebaseUser(null);
        firebaseUserRef.current = null;
        setDb(null);
        dbRef.current = null;
        setIsAdmin(false);
        setAuthRequired(true);
        return {
          success: false,
          verificationRequired: true,
          error: signInRes.error || EMAIL_VERIFICATION_REQUIRED_MESSAGE,
        };
      }

      if (!signInRes.success || !signInRes.user) {
        const msg = signInRes.error || 'Authentication failed.';
        setAuthGateError(msg);
        authGateErrorRef.current = msg;
        return { success: false, error: msg };
      }

      return await activateVerifiedEmailUser(signInRes.user);
    } catch (err: any) {
      const msg = mapFirebaseAuthError(err, 'email');
      setAuthGateError(msg);
      authGateErrorRef.current = msg;
      return { success: false, error: msg };
    } finally {
      authActionInFlightRef.current = false;
    }
  };

  const resendVerificationEmail = async (): Promise<{
    success: boolean;
    alreadyVerified?: boolean;
    message?: string;
    error?: string;
  }> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { success: false, error: 'Internet connection is required to resend verification email.' };
    }
    const currentUser = firebaseAuth.currentUser;
    const res = await resendVerificationEmailForUser(
      {
        sendVerification: (u) => sendEmailVerification(u),
        mapError: (err) => mapFirebaseAuthError(err, 'email'),
      },
      currentUser
    );
    if (res.success && res.alreadyVerified && currentUser) {
      authActionInFlightRef.current = true;
      try {
        await activateVerifiedEmailUser(currentUser);
      } finally {
        authActionInFlightRef.current = false;
      }
    }
    return res;
  };

  const checkEmailVerificationStatus = async (): Promise<{ verified: boolean; error?: string }> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { verified: false, error: 'Internet connection is required to check verification status.' };
    }
    const currentUser = firebaseAuth.currentUser;
    if (!currentUser) {
      return {
        verified: false,
        error: 'Please sign in with your registered email and password to continue.',
      };
    }
    try {
      await currentUser.reload();
      if (requiresEmailVerification(currentUser)) {
        return { verified: false, error: EMAIL_VERIFICATION_REQUIRED_MESSAGE };
      }
      authActionInFlightRef.current = true;
      try {
        const activated = await activateVerifiedEmailUser(currentUser);
        if (!activated.success) {
          return { verified: false, error: activated.error };
        }
      } finally {
        authActionInFlightRef.current = false;
      }
      return { verified: true };
    } catch (err: any) {
      return { verified: false, error: mapFirebaseAuthError(err, 'email') };
    }
  };

  const sendCloudPasswordResetEmail = async (
    email: string
  ): Promise<{ success: boolean; message?: string; error?: string }> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return {
        success: false,
        error: 'Internet connection is required to send a password reset email.',
      };
    }
    return await sendCloudPasswordReset(
      {
        sendResetEmail: (em) => sendPasswordResetEmail(firebaseAuth, em),
        mapError: (err) => mapFirebaseAuthError(err, 'email'),
      },
      email
    );
  };

  const loginAdmin = async (
    password: string,
    rememberDevice: boolean,
    options?: { portal?: 'admin' | 'master_admin' }
  ) => {
    const isMasterAdminPortal = options?.portal === 'master_admin';
    setPendingEmailVerification(null);
    setAuthGateError(null);
    authGateErrorRef.current = null;
    lastSyncErrorRef.current = null;
    // Switch cleanly to Admin workspace namespace
    if (firebaseAuth.currentUser) {
      await firebaseSignOut(firebaseAuth).catch(() => {});
    }
    setFirebaseUser(null);
    firebaseUserRef.current = null;
    setUserCloudBackupStatus(null);
    firestoreKnownDocsRef.current.clear();
    setAccountMode('admin');
    accountModeRef.current = 'admin';
    localStorage.setItem(ACCOUNT_MODE_STORAGE_KEY, 'admin');
    localStorage.removeItem(LAST_FIREBASE_UID_KEY);
    setActiveOfflineNamespace('admin');

    if (!navigator.onLine) {
      const authCache = await loadOfflineAuthCache();
      if (authCache.offlineVerifierSalt && authCache.offlineVerifierHash) {
        const validOffline = await verifyOfflinePassword(
          password,
          authCache.offlineVerifierSalt,
          authCache.offlineVerifierHash
        );
        if (validOffline) {
          const durationMs = rememberDevice
            ? 30 * 24 * 60 * 60 * 1000
            : (dbRef.current?.settings.autoLockMinutes || 15) * 60 * 1000;
          const offlineToken = `offline-admin-${Date.now()}`;
          await saveOfflineAuthCache({
            adminToken: offlineToken,
            adminExpiresAt: Date.now() + durationMs,
            lastAuthenticatedAt: getISTTimestamp(),
          });
          setAuthToken(offlineToken);
          authTokenRef.current = offlineToken;
          setIsAdmin(true);
          setMasterAdminActive(isMasterAdminPortal);
          setAuthRequired(false);
          await refreshData();
          return { success: true };
        }
        return { success: false, error: 'Incorrect password' };
      }
      return {
        success: false,
        error: 'Internet connection is required for first-time Admin login on this device.',
      };
    }

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password,
          rememberDevice,
          portal: isMasterAdminPortal ? 'master_admin' : 'admin',
        }),
      });
      const data = await parseJsonSafe<{ token?: string; autoLockMinutes?: number; error?: string }>(res);
      if (!res.ok || !data.token) {
        return { success: false, error: data.error || 'Login failed' };
      }

      setAuthToken(data.token);
      authTokenRef.current = data.token;
      setIsAdmin(true);
      setMasterAdminActive(isMasterAdminPortal);
      setAuthRequired(false);
      if (rememberDevice) {
        localStorage.setItem('kutumba_admin_token', data.token);
      } else {
        sessionStorage.setItem('kutumba_admin_token', data.token);
      }

      const durationMs = rememberDevice
        ? 30 * 24 * 60 * 60 * 1000
        : (data.autoLockMinutes || dbRef.current?.settings.autoLockMinutes || 15) * 60 * 1000;
      const verifier = await createOfflinePasswordVerifier(password);
      await saveOfflineAuthCache({
        adminToken: data.token,
        adminExpiresAt: Date.now() + durationMs,
        offlineVerifierSalt: verifier?.salt,
        offlineVerifierHash: verifier?.hash,
        lastAuthenticatedAt: getISTTimestamp(),
      });

      await refreshData();
      void startTrackedSession({
        uid: 'workspace-admin',
        adminToken: data.token,
        displayName: 'Workspace Admin',
      });
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || 'Network error' };
    }
  };

  const logoutWorkspaceRef = useRef<() => Promise<void>>(async () => {});

  const logoutWorkspace = useCallback(async () => {
    await endTrackedSession('logout');
    setAuthGateError(null);
    authGateErrorRef.current = null;
    lastSyncErrorRef.current = null;
    lastUserAutoBackupISTRef.current = null;
    autoUserCloudBackupRetryAfterRef.current = 0;
    clearVerifiedUserRootCache();
    markGoogleRedirectPending(false);
    setGoogleRedirectPending(false);
    setPendingEmailVerification(null);
    if (accountModeRef.current === 'firebase_user' || firebaseAuth.currentUser) {
      await firebaseSignOut(firebaseAuth).catch(() => {});
      await signOutFromGoogleDrive().catch(() => {});
      setFirebaseUser(null);
      firebaseUserRef.current = null;
      setUserCloudBackupStatus(null);
      setUserDriveFiles([]);
      userDriveMetaRef.current = {
        accountEmail: null,
        displayName: null,
        folderId: null,
        folderName: USER_DRIVE_FOLDER_NAME,
        reconnectRequired: false,
        reconnectReason: null,
        lastDriveError: null,
      };
      firestoreKnownDocsRef.current.clear();
      setActiveWorkspaceOwnerUid(null);
      activeWorkspaceOwnerUidRef.current = null;
      setUserWorkspaceLink(null);
      setWorkspaceMembers([]);
      setWorkspaceInvites([]);
      setPendingInvitesForMe([]);
      setActiveWorkspaceMember(null);
      activeWorkspaceMemberRef.current = null;
      localStorage.removeItem(ACCOUNT_MODE_STORAGE_KEY);
      localStorage.removeItem(LAST_FIREBASE_UID_KEY);
      clearOfflineFirebaseSession().catch(() => {});
      setAccountMode('admin');
      accountModeRef.current = 'admin';
      setActiveOfflineNamespace('admin');
      setIsAdmin(false);
      setAuthRequired(true);
      setDb(null);
      dbRef.current = null;
      setLastSyncedAt(null);
      setPendingSyncCount(0);
      setLoading(false);
      setPublicBranding({ ...DEFAULT_BRANDING });
      setCachedLogoDataUrl(null);
      try {
        localStorage.removeItem(BRANDING_CACHE_KEY);
        localStorage.removeItem(BRANDING_LOGO_CACHE_KEY);
      } catch {}
      return;
    }

    const activeAdminToken = authTokenRef.current || authToken;
    if (activeAdminToken && !activeAdminToken.startsWith('offline-admin-') && navigator.onLine) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { Authorization: `Bearer ${activeAdminToken}` },
        });
      } catch {
        // ignore network error
      }
    }
    syncTokenRef.current = null;
    setLastSyncedAt(null);
    setPendingSyncCount(0);
    setLoading(false);
    clearAdminSession();
  }, [authToken, clearAdminSession, endTrackedSession]);

  logoutWorkspaceRef.current = logoutWorkspace;

  const logoutAdmin = () => {
    void logoutWorkspace();
  };

  const changePassword = async (current: string, next: string) => {
    if (accountModeRef.current === 'firebase_user') {
      return {
        success: false,
        error: 'Personal cloud accounts use Google Sign-In / Firebase Authentication.',
      };
    }
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authTokenRef.current && !authTokenRef.current.startsWith('offline-admin-')) {
        headers['Authorization'] = `Bearer ${authTokenRef.current}`;
      }
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = await parseJsonSafe<{ error?: string }>(res);
      if (!res.ok) return { success: false, error: data.error };
      const verifier = await createOfflinePasswordVerifier(next);
      if (verifier) {
        await saveOfflineAuthCache({
          offlineVerifierSalt: verifier.salt,
          offlineVerifierHash: verifier.hash,
        });
      }
      scheduleAdminCloudSync();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  const resetPasswordWithSecurity = async (answer: string, next: string) => {
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ securityAnswer: answer, newPassword: next }),
      });
      const data = await parseJsonSafe<{ error?: string }>(res);
      if (!res.ok) return { success: false, error: data.error };
      const verifier = await createOfflinePasswordVerifier(next);
      if (verifier) {
        await saveOfflineAuthCache({
          offlineVerifierSalt: verifier.salt,
          offlineVerifierHash: verifier.hash,
        });
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message };
    }
  };

  // --- DURABLE MUTATION DISPATCHER (WORKS IDENTICALLY FOR ADMIN SERVER & FIREBASE USER) ---

  const pushLocalUndoSnapshot = useCallback((label: string, snapshotSource: FamilyFinanceDB) => {
    const cleanSnap = JSON.parse(JSON.stringify(snapshotSource)) as FamilyFinanceDB;
    if (cleanSnap.settings) {
      delete cleanSnap.settings.passwordHash;
      delete cleanSnap.settings.salt;
      delete cleanSnap.settings.securityAnswerHash;
    }
    undoStackRef.current = [{ label, db: cleanSnap }, ...undoStackRef.current].slice(
      0,
      MAX_LOCAL_UNDO_STEPS
    );
    setUndoMeta({
      count: undoStackRef.current.length,
      latestLabel: undoStackRef.current[0]?.label || null,
    });
  }, []);

  const confirmShortfallProceed = useCallback(() => {
    setPendingShortfallPrompt(null);
    const resolve = shortfallResolverRef.current;
    shortfallResolverRef.current = null;
    if (resolve) resolve(true);
  }, []);

  const cancelShortfallProceed = useCallback(() => {
    setPendingShortfallPrompt(null);
    const resolve = shortfallResolverRef.current;
    shortfallResolverRef.current = null;
    if (resolve) resolve(false);
  }, []);

  const checkShortfallBeforeOutflow = useCallback(
    async (
      accountId: string | undefined,
      requestedOutflow: number,
      actionLabel: string,
      priorDeductedAmount?: number
    ): Promise<boolean> => {
      const targetDb = demoModeRef.current ? demoDbRef.current : dbRef.current;
      if (!targetDb || !accountId) return true;
      const res = evaluateAccountShortfall(targetDb.bankAccounts, accountId, requestedOutflow, {
        priorDeductedAmount,
      });
      if (!res) return true;
      return new Promise<boolean>((resolve) => {
        shortfallResolverRef.current = resolve;
        setPendingShortfallPrompt({ details: res, actionLabel });
      });
    },
    []
  );

  const performMutation = useCallback(
    async (
      type: SyncMutationType,
      rawPayload: any,
      directEndpoint: string,
      method: 'POST' | 'DELETE',
      extraHeaders?: Record<string, string>
    ): Promise<{ success: boolean; error?: string }> => {
      // Isolated Demo Sandbox execution (never persists to real DB or cloud)
      if (demoModeRef.current && demoDbRef.current) {
        setActionError(null);
        const currentDemo = demoDbRef.current;
        const permCheck = checkMutationPermission(currentDemo, type);
        if (!permCheck.allowed && type !== 'update_settings') {
          const msg = `${permCheck.member.name} does not have permission for this action (${permCheck.missingPermission}).`;
          setActionError(msg);
          return { success: false, error: msg };
        }
        const finalPayload = ensurePayloadId(type, rawPayload);
        const mutation: SyncMutation = {
          mutationId: createMutationId(type),
          type,
          payload: finalPayload,
          clientTimestamp: getISTTimestamp(),
          retryCount: 0,
        };
        const applied = applyMutationToDb(currentDemo, mutation);
        if (!applied.applied) {
          const msg =
            applied.skippedReason === 'duplicate_month_payment'
              ? 'Payment already recorded for this month. Edit the existing entry or confirm an additional payment.'
              : applied.skippedReason === 'exceeds_total_months'
                ? 'Credited months cannot exceed Total Months without explicit confirmation.'
                : applied.skippedReason || 'Unable to apply change in demo mode.';
          setActionError(msg);
          return { success: false, error: msg };
        }
        pushLocalUndoSnapshot(applied.auditDetails || applied.auditEntity || String(type), currentDemo);
        const nextDemo = ensureDbMigrations(applied.db);
        setDemoDb(nextDemo);
        demoDbRef.current = nextDemo;
        try {
          sessionStorage.setItem(DEMO_DB_SESSION_KEY, JSON.stringify(nextDemo));
        } catch {}
        return { success: true };
      }

      const currentDb = dbRef.current;
      if (!currentDb) {
        const msg = 'Database snapshot is not loaded yet.';
        setActionError(msg);
        return { success: false, error: msg };
      }

      // Enforce Member Permissions (allow profile switch to Primary Owner via update_settings if needed)
      const isProfileSwitchOnly =
        type === 'update_settings' &&
        rawPayload?.settings &&
        Object.keys(rawPayload.settings).length === 1 &&
        'activeMemberName' in rawPayload.settings;
      if (!isProfileSwitchOnly) {
        const permCheck = checkMutationPermission(
          currentDb,
          type,
          undefined,
          activeWorkspaceMemberRef.current
        );
        if (!permCheck.allowed) {
          const msg = `${permCheck.member.name} (${permCheck.member.role}) does not have permission (${permCheck.missingPermission}).`;
          setActionError(msg);
          showToast(msg, 'error');
          return { success: false, error: msg };
        }
      }

      setActionError(null);
      const finalPayload = ensurePayloadId(type, rawPayload);
      const mutation: SyncMutation = {
        mutationId: createMutationId(type),
        type,
        payload: finalPayload,
        clientTimestamp: getISTTimestamp(),
        retryCount: 0,
      };

      const applyOfflineQueue = async (): Promise<{ success: boolean; error?: string }> => {
        const applied = applyMutationToDb(dbRef.current!, mutation);
        if (!applied.applied) {
          const msg =
            applied.skippedReason === 'reconciliation_mismatch'
              ? 'Balance mismatch detected! Calculated balance does not match Actual balance.'
              : applied.skippedReason === 'duplicate_month_payment'
                ? 'Payment already recorded for this month. Edit the existing entry or confirm an additional payment.'
                : applied.skippedReason === 'exceeds_total_months'
                  ? 'Credited months cannot exceed Total Months without explicit confirmation.'
                  : applied.skippedReason === 'invalid_payload'
                    ? 'Invalid values entered. Please verify your input.'
                    : applied.skippedReason === 'not_found'
                      ? 'Record could not be found.'
                      : 'Unable to apply update.';
          setActionError(msg);
          return { success: false, error: msg };
        }

        pushLocalUndoSnapshot(applied.auditDetails || applied.auditEntity || String(type), dbRef.current!);
        await saveOfflineDbSnapshot(applied.db);
        await enqueueSyncMutation(mutation);
        setDb(applied.db);
        dbRef.current = applied.db;
        await refreshPendingCounts();
        setSyncStatus(navigator.onLine ? 'SYNCING' : 'OFFLINE_LOCAL');
        if (!isProfileSwitchOnly) {
          showToast('Saved on device — will sync automatically when online', 'offline');
        }
        return { success: true };
      };

      // --- BRANCH 1: PERSONAL FIREBASE USER WORKSPACE ---
      if (accountModeRef.current === 'firebase_user') {
        const fUser = firebaseUserRef.current;
        if (!fUser) {
          const msg = 'Please sign in to save your records.';
          setActionError(msg);
          return { success: false, error: msg };
        }

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setIsOnline(false);
          return applyOfflineQueue();
        }

        const existingPending = await refreshPendingCounts();
        if (existingPending.total > 0) {
          const queuedRes = await applyOfflineQueue();
          if (!queuedRes.success) return queuedRes;
          await syncNow();
          return { success: true };
        }

        const applied = applyMutationToDb(currentDb, mutation);
        if (!applied.applied) {
          const msg =
            applied.skippedReason === 'reconciliation_mismatch'
              ? 'Balance mismatch detected! Calculated balance does not match Actual balance.'
              : applied.skippedReason === 'duplicate_month_payment'
                ? 'Payment already recorded for this month. Edit the existing entry or confirm an additional payment.'
                : applied.skippedReason === 'exceeds_total_months'
                  ? 'Credited months cannot exceed Total Months without explicit confirmation.'
                  : applied.skippedReason === 'invalid_payload'
                    ? 'Invalid values entered. Please verify your input.'
                    : applied.skippedReason === 'not_found'
                      ? 'Record could not be found.'
                      : 'Unable to apply update.';
          setActionError(msg);
          return { success: false, error: msg };
        }

        pushLocalUndoSnapshot(applied.auditDetails || applied.auditEntity || String(type), currentDb);
        const nextDb = ensureDbMigrations(applied.db);
        nextDb.syncRevision = Math.max(1, (currentDb.syncRevision || 1) + 1);
        nextDb.lastUpdatedAt = getISTTimestamp();

        const newAudit: AuditLog | undefined =
          applied.auditEntity && applied.auditDetails
            ? {
                id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                timestamp: getISTTimestamp(),
                action: applied.auditAction || 'update',
                entity: applied.auditEntity,
                details: applied.auditDetails,
                user: fUser.email || fUser.displayName || 'User',
              }
            : undefined;

        if (newAudit) {
          nextDb.auditLogs = [newAudit, ...(nextDb.auditLogs || [])].slice(0, 60);
        }

        try {
          let basePrevDb = currentDb;
          let targetNextDb = nextDb;

          // If opened via IndexedDB cache before cloud workspace finished loading,
          // hydrate knownDocKeys from Firestore so existing docs use `update` instead of `set`.
          const workspaceUid = activeWorkspaceOwnerUidRef.current || fUser.uid;
          if (!firestoreKnownDocsRef.current.has(USER_ROOT_KNOWN_KEY)) {
            const loaded = await loadOrInitializeUserWorkspace({
              uid: workspaceUid,
              email: fUser.email,
              displayName: fUser.displayName,
            });
            firestoreKnownDocsRef.current = loaded.knownDocKeys;
            lastUserAutoBackupISTRef.current = loaded.lastAutoBackupDateIST;
            const reapplied = applyMutationToDb(loaded.db, mutation);
            if (reapplied.applied) {
              basePrevDb = loaded.db;
              targetNextDb = ensureDbMigrations(reapplied.db);
              targetNextDb.syncRevision = Math.max(1, (loaded.db.syncRevision || 1) + 1);
              targetNextDb.lastUpdatedAt = getISTTimestamp();
              if (newAudit) {
                targetNextDb.auditLogs = [newAudit, ...(targetNextDb.auditLogs || [])].slice(0, 60);
              }
            }
          }

          await persistDbDiffToFirestore({
            uid: workspaceUid,
            prevDb: basePrevDb,
            nextDb: targetNextDb,
            knownDocKeys: firestoreKnownDocsRef.current,
            newAuditLog: newAudit,
          });
          const nowIST = getISTTimestamp();
          await saveOfflineDbSnapshot(targetNextDb, {
            lastSyncedAt: nowIST,
            serverRevision: targetNextDb.syncRevision,
          });
          setDb(targetNextDb);
          dbRef.current = targetNextDb;
          setLastSyncedAt(nowIST);
          setSyncStatus('ONLINE_SYNCED');
          setLastSyncError(null);
          setPendingSyncCount(0);
          if (!isProfileSwitchOnly) {
            showToast(applied.auditDetails ? `${applied.auditDetails} saved` : 'Saved to cloud', 'success');
          }
          return { success: true };
        } catch (err: any) {
          if (isNetworkFailure(err)) {
            setIsOnline(false);
            return applyOfflineQueue();
          }
          const rawMsg = err?.message || '';
          const friendlyMsg = formatWorkspaceErrorMessage(err);
          const msg =
            rawMsg.startsWith('{') && friendlyMsg
              ? friendlyMsg
              : rawMsg || 'Unable to save to your Firebase cloud account.';
          setActionError(msg);
          setSyncStatus('SYNC_FAILED');
          setLastSyncError(msg);
          return { success: false, error: msg };
        }
      }

      // --- BRANCH 2: WORKSPACE ADMIN SERVER ---
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsOnline(false);
        return applyOfflineQueue();
      }

      const existingPending = await refreshPendingCounts();
      if (existingPending.total > 0 && method !== 'DELETE') {
        const queuedRes = await applyOfflineQueue();
        if (!queuedRes.success) return queuedRes;
        await syncNow();
        return { success: true };
      }

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          ...(extraHeaders || {}),
        };
        if (authTokenRef.current && !authTokenRef.current.startsWith('offline-admin-')) {
          headers['Authorization'] = `Bearer ${authTokenRef.current}`;
        }
        if (syncTokenRef.current) {
          headers['X-Sync-Token'] = syncTokenRef.current;
        }
        if (!isProfileSwitchOnly && currentDb.settings?.activeMemberName) {
          headers['X-Active-Member'] = encodeURIComponent(currentDb.settings.activeMemberName);
        }

        const res = await fetch(directEndpoint, {
          method,
          headers,
          body: JSON.stringify({
            ...finalPayload,
            mutationId: mutation.mutationId,
            clientTimestamp: mutation.clientTimestamp,
          }),
        });

        if (res.status === 401) {
          const errData = await parseJsonSafe<{ error?: string }>(res).catch(() => ({
            error: 'Admin authorization required for this action.',
          }));
          if (isAdminProtectedMutation(type) && !extraHeaders?.['X-Admin-Password']) {
            clearAdminSession();
          }
          const msg = errData.error || 'Authorization required';
          setActionError(msg);
          return { success: false, error: msg };
        }

        if (!res.ok) {
          const errData = await parseJsonSafe<{ error?: string }>(res).catch(() => ({
            error: `Server error (HTTP ${res.status})`,
          }));
          const msg = errData.error || `Failed to save record (HTTP ${res.status})`;
          setActionError(msg);
          if (res.status >= 500) {
            setSyncStatus('SYNC_FAILED');
            setLastSyncError(msg);
          }
          return { success: false, error: msg };
        }

        const data = await parseJsonSafe<{ db?: FamilyFinanceDB }>(res);
        const preLabel = `${type}`.replace(/_/g, ' ');
        pushLocalUndoSnapshot(preLabel, currentDb);

        const nowIST = getISTTimestamp();
        if (data.db) {
          const migrated = ensureDbMigrations(data.db);
          await saveOfflineDbSnapshot(migrated, {
            lastSyncedAt: nowIST,
            serverRevision: migrated.syncRevision || 1,
          });
          setDb(migrated);
          dbRef.current = migrated;
        } else {
          const freshDb = await fetchServerSnapshot();
          setDb(freshDb);
          dbRef.current = freshDb;
        }

        setLastSyncedAt(nowIST);
        setSyncStatus('ONLINE_SYNCED');
        setLastSyncError(null);
        setPendingSyncCount(0);
        scheduleAdminCloudSync();
        if (!isProfileSwitchOnly) {
          showToast('Saved changes successfully', 'success');
        }
        return { success: true };
      } catch (err: any) {
        if (isNetworkFailure(err)) {
          setIsOnline(false);
          return applyOfflineQueue();
        }
        const msg = err?.message || 'Unable to save to database.';
        setActionError(msg);
        setSyncStatus('SYNC_FAILED');
        setLastSyncError(msg);
        return { success: false, error: msg };
      }
    },
    [
      clearAdminSession,
      fetchServerSnapshot,
      pushLocalUndoSnapshot,
      refreshPendingCounts,
      scheduleAdminCloudSync,
      showToast,
      syncNow,
    ]
  );

  // Protected delete: owner-confirmed for personal Firebase user, password-confirmed for Admin
  const performProtectedDelete = useCallback(
    async (
      type: SyncMutationType,
      id: string,
      adminPassword: string,
      endpoint: string,
      extraPayload?: Record<string, any>
    ): Promise<{ success: boolean; error?: string }> => {
      const deletePayload = { id, ...(extraPayload || {}) };
      if (demoModeRef.current || accountModeRef.current === 'firebase_user') {
        return performMutation(type, deletePayload, endpoint, 'DELETE');
      }

      if (!adminPassword || !adminPassword.trim()) {
        return { success: false, error: 'Please enter the Admin password to confirm deletion.' };
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const authCache = await loadOfflineAuthCache();
        if (!authCache.offlineVerifierSalt || !authCache.offlineVerifierHash) {
          return {
            success: false,
            error:
              'Internet connection or one-time Admin login on this device is required before offline deletes.',
          };
        }
        const validOffline = await verifyOfflinePassword(
          adminPassword,
          authCache.offlineVerifierSalt,
          authCache.offlineVerifierHash
        );
        if (!validOffline) {
          return { success: false, error: 'Incorrect Admin password. Deletion cancelled.' };
        }
        return performMutation(type, deletePayload, endpoint, 'DELETE');
      }

      const res = await performMutation(type, deletePayload, endpoint, 'DELETE', {
        'X-Admin-Password': adminPassword,
      });
      if (res.success) {
        const verifier = await createOfflinePasswordVerifier(adminPassword);
        if (verifier) {
          await saveOfflineAuthCache({
            offlineVerifierSalt: verifier.salt,
            offlineVerifierHash: verifier.hash,
          });
        }
      }
      return res;
    },
    [performMutation]
  );

  const updateSettings = async (settings: Partial<AdminSettings>) => {
    if (accountModeRef.current === 'admin' && !authTokenRef.current) {
      setActionError('Admin authorization required.');
      return false;
    }
    const res = await performMutation('update_settings', { settings }, '/api/finance/settings', 'POST');
    return res.success;
  };

  const uploadBrandingLogo = async (dataUrl: string, filename: string) => {
    if (accountModeRef.current !== 'admin' || !authToken) {
      return { success: false, error: 'Master Admin login required to upload application logo' };
    }
    try {
      const res = await fetch('/api/finance/branding/logo', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ dataUrl, filename }),
      });
      if (res.status === 401) {
        clearAdminSession();
        return { success: false, error: 'Admin session expired. Please unlock Admin Mode again.' };
      }
      const data = await parseJsonSafe<{ success?: boolean; logoUrl?: string; error?: string }>(res);
      if (!res.ok || !data.success || !data.logoUrl) {
        return { success: false, error: data.error || 'Logo upload failed' };
      }
      return { success: true, logoUrl: data.logoUrl };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error while uploading logo' };
    }
  };

  const saveBranding = async (
    nextBranding: Partial<BrandingSettings>,
    pendingLogoDataUrl?: string | null
  ) => {
    if (accountModeRef.current !== 'admin' || !authToken) {
      return { success: false, error: 'Master Admin login required to save branding' };
    }
    try {
      const res = await fetch('/api/finance/branding', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ branding: nextBranding }),
      });
      if (res.status === 401) {
        clearAdminSession();
        return { success: false, error: 'Admin session expired. Please unlock Admin Mode again.' };
      }
      const data = await parseJsonSafe<{
        success?: boolean;
        branding?: BrandingSettings;
        settings?: AdminSettings;
        error?: string;
      }>(res);
      if (!res.ok || !data.success || !data.branding || !data.settings) {
        return { success: false, error: data.error || 'Failed to save branding in database' };
      }

      try {
        localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(data.branding));
        if (!data.branding.logoUrl) {
          localStorage.removeItem(BRANDING_LOGO_CACHE_KEY);
          setCachedLogoDataUrl(null);
        } else if (pendingLogoDataUrl) {
          localStorage.setItem(
            BRANDING_LOGO_CACHE_KEY,
            JSON.stringify({ url: data.branding.logoUrl, dataUrl: pendingLogoDataUrl })
          );
          setCachedLogoDataUrl(pendingLogoDataUrl);
        }
      } catch {}

      if (dbRef.current) {
        const nextDb = { ...dbRef.current, settings: data.settings };
        setDb(nextDb);
        dbRef.current = nextDb;
        saveOfflineDbSnapshot(nextDb).catch(() => {});
      }

      scheduleAdminCloudSync();
      return { success: true, branding: data.branding };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error while saving branding' };
    }
  };

  const resetBranding = async () => {
    if (accountModeRef.current !== 'admin' || !authToken) {
      return { success: false, error: 'Master Admin login required to reset branding' };
    }
    try {
      const res = await fetch('/api/finance/branding/reset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
      });
      if (res.status === 401) {
        clearAdminSession();
        return { success: false, error: 'Admin session expired. Please unlock Admin Mode again.' };
      }
      const data = await parseJsonSafe<{
        success?: boolean;
        branding?: BrandingSettings;
        settings?: AdminSettings;
        error?: string;
      }>(res);
      if (!res.ok || !data.success || !data.branding || !data.settings) {
        return { success: false, error: data.error || 'Failed to reset branding in database' };
      }

      try {
        localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(data.branding));
        localStorage.removeItem(BRANDING_LOGO_CACHE_KEY);
      } catch {}
      setCachedLogoDataUrl(null);

      if (dbRef.current) {
        const nextDb = { ...dbRef.current, settings: data.settings };
        setDb(nextDb);
        dbRef.current = nextDb;
        saveOfflineDbSnapshot(nextDb).catch(() => {});
      }

      scheduleAdminCloudSync();
      return { success: true, branding: data.branding };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error while resetting branding' };
    }
  };

  const uploadNotificationSound = async (dataUrl: string, filename: string) => {
    if (accountModeRef.current !== 'admin' || !authToken) {
      return {
        success: false,
        error: 'Master Admin login required to upload notification MP3 sounds',
      };
    }
    try {
      const res = await fetch('/api/admin/notification-sound/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ dataUrl, filename }),
      });
      if (res.status === 401) {
        clearAdminSession();
        return {
          success: false,
          error: 'Admin session expired. Please unlock Admin Mode again.',
        };
      }
      const data = await parseJsonSafe<{
        success?: boolean;
        sound?: UploadedNotificationSound;
        notificationSound?: NotificationSoundSettings;
        settings?: AdminSettings;
        error?: string;
      }>(res);
      if (!res.ok || !data.success || !data.sound || !data.notificationSound) {
        return { success: false, error: data.error || 'MP3 upload failed' };
      }
      const normalized = mergeNotificationSoundWithDefaults(data.notificationSound);
      setPublicNotificationSound(normalized);
      if (dbRef.current && data.settings) {
        const nextDb = { ...dbRef.current, settings: data.settings };
        setDb(nextDb);
        dbRef.current = nextDb;
        saveOfflineDbSnapshot(nextDb).catch(() => {});
      }
      scheduleAdminCloudSync();
      return { success: true, sound: data.sound, notificationSound: normalized };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error while uploading MP3' };
    }
  };

  const saveNotificationSound = async (activeSoundId: string) => {
    if (accountModeRef.current !== 'admin' || !authToken) {
      return {
        success: false,
        error: 'Master Admin login required to save notification sound',
      };
    }
    try {
      const res = await fetch('/api/admin/notification-sound', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ activeSoundId }),
      });
      if (res.status === 401) {
        clearAdminSession();
        return {
          success: false,
          error: 'Admin session expired. Please unlock Admin Mode again.',
        };
      }
      const data = await parseJsonSafe<{
        success?: boolean;
        notificationSound?: NotificationSoundSettings;
        settings?: AdminSettings;
        error?: string;
      }>(res);
      if (!res.ok || !data.success || !data.notificationSound) {
        return { success: false, error: data.error || 'Failed to save notification sound' };
      }
      const normalized = mergeNotificationSoundWithDefaults(data.notificationSound);
      setPublicNotificationSound(normalized);
      setActiveCustomNotificationSoundUrl(normalized.activeSoundUrl);
      if (dbRef.current && data.settings) {
        const nextDb = { ...dbRef.current, settings: data.settings };
        setDb(nextDb);
        dbRef.current = nextDb;
        saveOfflineDbSnapshot(nextDb).catch(() => {});
      }
      scheduleAdminCloudSync();
      return { success: true, notificationSound: normalized };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Network error while saving notification sound',
      };
    }
  };

  const deleteNotificationSound = async (soundId: string) => {
    if (accountModeRef.current !== 'admin' || !authToken) {
      return {
        success: false,
        error: 'Master Admin login required to delete notification sound',
      };
    }
    try {
      const res = await fetch(`/api/admin/notification-sound/${encodeURIComponent(soundId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });
      if (res.status === 401) {
        clearAdminSession();
        return {
          success: false,
          error: 'Admin session expired. Please unlock Admin Mode again.',
        };
      }
      const data = await parseJsonSafe<{
        success?: boolean;
        notificationSound?: NotificationSoundSettings;
        settings?: AdminSettings;
        error?: string;
      }>(res);
      if (!res.ok || !data.success || !data.notificationSound) {
        return { success: false, error: data.error || 'Failed to delete notification sound' };
      }
      const normalized = mergeNotificationSoundWithDefaults(data.notificationSound);
      setPublicNotificationSound(normalized);
      setActiveCustomNotificationSoundUrl(normalized.activeSoundUrl);
      if (dbRef.current && data.settings) {
        const nextDb = { ...dbRef.current, settings: data.settings };
        setDb(nextDb);
        dbRef.current = nextDb;
        saveOfflineDbSnapshot(nextDb).catch(() => {});
      }
      scheduleAdminCloudSync();
      return { success: true, notificationSound: normalized };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Network error while deleting notification sound',
      };
    }
  };

  // Rental Houses
  const saveRentalHouse = async (house: Partial<RentalHouse> & { monthKey?: string }) =>
    (await performMutation('upsert_house', house, '/api/finance/houses', 'POST')).success;

  const recordRentalPayment = async (
    houseId: string,
    params: { amount: number; date?: string; monthKey?: string; bankAccountId?: string; notes?: string }
  ) =>
    (
      await performMutation(
        'pay_rent',
        {
          houseId,
          amount: params.amount,
          date: params.date || getISTDateString(),
          monthKey: params.monthKey || selectedMonth,
          bankAccountId: params.bankAccountId,
          notes: params.notes,
        },
        `/api/finance/houses/${houseId}/pay-rent`,
        'POST'
      )
    ).success;

  const payHouseBescom = async (
    houseId: string,
    params: {
      amount: number;
      date?: string;
      monthKey?: string;
      bankAccountId?: string;
      deductFromAccount?: boolean;
      notes?: string;
    }
  ) => {
    if (params.deductFromAccount !== false && params.bankAccountId) {
      const ok = await checkShortfallBeforeOutflow(
        params.bankAccountId,
        Number(params.amount || 0),
        'Pay House BESCOM Bill'
      );
      if (!ok) return false;
    }
    return (
      await performMutation(
        'pay_house_bescom',
        {
          houseId,
          amount: params.amount,
          date: params.date || getISTDateString(),
          monthKey: params.monthKey || selectedMonth,
          bankAccountId: params.bankAccountId,
          deductFromAccount: params.deductFromAccount !== false,
          notes: params.notes,
        },
        `/api/finance/houses/${houseId}/pay-bescom`,
        'POST'
      )
    ).success;
  };

  const deleteRentalHouse = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_house', id, adminPassword, `/api/finance/houses/${id}`);

  // Bank Accounts
  const saveBankAccount = async (acc: Partial<BankAccount> & { recalculateFromOpening?: boolean }) =>
    (await performMutation('upsert_bank_account', acc, '/api/finance/bank-accounts', 'POST')).success;

  const saveReconciliation = (
    bankAccountId: string,
    actualBalance: number,
    date?: string,
    notes?: string
  ) =>
    performMutation(
      'save_reconciliation',
      {
        bankAccountId,
        actualBalance,
        date: date || getISTDateString(),
        notes,
      },
      `/api/finance/bank-accounts/${bankAccountId}/reconcile`,
      'POST'
    );

  const deleteBankAccount = (id: string, adminPassword: string) =>
    performProtectedDelete(
      'delete_bank_account',
      id,
      adminPassword,
      `/api/finance/bank-accounts/${id}`
    );

  // Bank Transfers
  const saveBankTransfer = async (transfer: Partial<BankTransferRecord>) => {
    if (transfer.fromAccountId && Number(transfer.amount || 0) > 0) {
      const ok = await checkShortfallBeforeOutflow(
        transfer.fromAccountId,
        Number(transfer.amount || 0),
        'Bank / Cash Transfer'
      );
      if (!ok) return false;
    }
    return (await performMutation('upsert_bank_transfer', transfer, '/api/finance/bank-transfers', 'POST')).success;
  };
  const deleteBankTransfer = (id: string, adminPassword: string) =>
    performProtectedDelete(
      'delete_bank_transfer',
      id,
      adminPassword,
      `/api/finance/bank-transfers/${id}`
    );

  const language: LanguageCode = (effectiveDb?.settings?.language as LanguageCode) || 'en';
  const setLanguage = async (lang: LanguageCode) => updateSettings({ language: lang });
  const activeFamilyMember: string = effectiveDb?.settings?.activeMemberName || 'Family Admin';
  const setActiveFamilyMember = async (name: string) =>
    updateSettings({ activeMemberName: name });

  // RBAC Computed State
  const activeMemberProfile = useMemo(
    () => resolveActiveMemberProfile(effectiveDb),
    [effectiveDb]
  );
  const memberPermissions = useMemo(
    () => resolveMemberPermissions(activeMemberProfile),
    [activeMemberProfile]
  );
  const canPerform = useCallback(
    (perm: keyof FamilyMemberPermissions) => Boolean(memberPermissions[perm]),
    [memberPermissions]
  );
  const canSection = useCallback(
    (section: AppSectionId, action: PermissionAction = 'view') =>
      canAccessSection(
        activeWorkspaceMember,
        section,
        action,
        effectiveDb?.settings?.workspaceMode || 'personal'
      ),
    [activeWorkspaceMember, effectiveDb?.settings?.workspaceMode]
  );
  const isRecordVisible = useCallback(
    <T extends { visibility?: VisibilityScope; ownerMemberId?: string }>(record: T) =>
      isRecordVisibleToMember(record, activeMemberProfile),
    [activeMemberProfile]
  );

  // Family Workspace Collaboration Actions
  const refreshFamilyWorkspaceState = useCallback(async () => {
    const fUser = firebaseUserRef.current;
    if (!fUser) return;
    await resolveEffectiveWorkspaceUid(fUser);
  }, [resolveEffectiveWorkspaceUid]);

  const inviteFamilyMember = useCallback(
    async (params: {
      email: string;
      invitedName?: string;
      role: Exclude<FamilyWorkspaceRole, 'Owner'>;
      permissions?: SectionPermissionsMatrix;
      expiresDays?: number;
    }): Promise<{ success: boolean; invite?: FamilyWorkspaceInvite; error?: string }> => {
      const fUser = firebaseUserRef.current;
      if (!fUser) {
        return { success: false, error: 'Sign in with a cloud account to invite family members.' };
      }
      const ownerUid = activeWorkspaceOwnerUidRef.current || fUser.uid;
      const invitedEmail = params.email.trim();
      const invitedEmailLower = invitedEmail.toLowerCase();
      if (!invitedEmail || !invitedEmail.includes('@')) {
        return { success: false, error: 'Enter a valid family member email address.' };
      }
      if (invitedEmailLower === (fUser.email || '').toLowerCase()) {
        return { success: false, error: 'You cannot invite your own email address.' };
      }
      const now = new Date();
      const expiresAt = new Date(
        now.getTime() + Math.max(1, Math.min(30, params.expiresDays || 7)) * 86400_000
      ).toISOString();
      const invite: FamilyWorkspaceInvite = {
        id: `finv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ownerUid,
        ownerName:
          dbRef.current?.settings.branding?.appName ||
          fUser.displayName ||
          fUser.email ||
          'Family Workspace',
        ownerEmail: fUser.email || undefined,
        invitedEmail,
        invitedEmailLower,
        invitedName: params.invitedName?.trim() || undefined,
        role: params.role,
        permissions: normalizePermissionsMatrix(
          params.permissions || createRolePresetMatrix(params.role)
        ),
        status: 'pending',
        expiresAt,
        createdAt: now.toISOString(),
      };
      try {
        await createWorkspaceInvite(invite);
        const nextInvites = await fetchWorkspaceInvites(ownerUid).catch(() => [invite, ...workspaceInvites]);
        setWorkspaceInvites(nextInvites);
        showToast(`Invitation sent to ${invitedEmail}`, 'success');
        return { success: true, invite };
      } catch (err: any) {
        return { success: false, error: formatWorkspaceErrorMessage(err) };
      }
    },
    [showToast, workspaceInvites]
  );

  const acceptPendingInvite = useCallback(
    async (invite: FamilyWorkspaceInvite): Promise<{ success: boolean; error?: string }> => {
      const fUser = firebaseUserRef.current;
      if (!fUser || !fUser.email) {
        return { success: false, error: 'Sign in with a verified email account first.' };
      }
      try {
        await acceptWorkspaceInvite({
          invite,
          acceptorUid: fUser.uid,
          acceptorEmail: fUser.email,
          acceptorName: fUser.displayName || fUser.email.split('@')[0] || 'Family Member',
        });
        firestoreKnownDocsRef.current.clear();
        activeWorkspaceOwnerUidRef.current = invite.ownerUid;
        setActiveWorkspaceOwnerUid(invite.ownerUid);
        setActiveOfflineNamespace(`user_${invite.ownerUid}`);
        await syncFirebaseUserNow();
        showToast(`Joined ${invite.ownerName} workspace`, 'success');
        return { success: true };
      } catch (err: any) {
        return { success: false, error: formatWorkspaceErrorMessage(err) };
      }
    },
    [showToast, syncFirebaseUserNow]
  );

  const revokeWorkspaceInviteById = useCallback(
    async (inviteId: string): Promise<{ success: boolean; error?: string }> => {
      try {
        await revokeWorkspaceInvite(inviteId);
        const ownerUid = activeWorkspaceOwnerUidRef.current || firebaseUserRef.current?.uid;
        if (ownerUid) {
          const next = await fetchWorkspaceInvites(ownerUid).catch(() => []);
          setWorkspaceInvites(next);
        }
        showToast('Invitation revoked', 'success');
        return { success: true };
      } catch (err: any) {
        return { success: false, error: formatWorkspaceErrorMessage(err) };
      }
    },
    [showToast]
  );

  const updateWorkspaceMemberAccess = useCallback(
    async (
      memberUid: string,
      updates: {
        role?: FamilyWorkspaceRole;
        active?: boolean;
        permissions?: SectionPermissionsMatrix;
        displayName?: string;
      }
    ): Promise<{ success: boolean; error?: string }> => {
      const fUser = firebaseUserRef.current;
      if (!fUser) return { success: false, error: 'Cloud sign-in required.' };
      const ownerUid = activeWorkspaceOwnerUidRef.current || fUser.uid;
      const existing = workspaceMembers.find((m) => m.uid === memberUid);
      if (!existing) return { success: false, error: 'Member not found.' };
      const updated: FamilyWorkspaceMember = {
        ...existing,
        role: updates.role ?? existing.role,
        active: updates.active ?? existing.active,
        displayName: updates.displayName ?? existing.displayName,
        permissions: normalizePermissionsMatrix(updates.permissions ?? existing.permissions),
        updatedAt: new Date().toISOString(),
      };
      try {
        await saveWorkspaceMember(ownerUid, updated);
        const next = await fetchWorkspaceMembers(ownerUid).catch(() =>
          workspaceMembers.map((m) => (m.uid === memberUid ? updated : m))
        );
        setWorkspaceMembers(next);
        showToast(`Updated permissions for ${updated.displayName}`, 'success');
        return { success: true };
      } catch (err: any) {
        return { success: false, error: formatWorkspaceErrorMessage(err) };
      }
    },
    [showToast, workspaceMembers]
  );

  const removeWorkspaceMemberByUid = useCallback(
    async (memberUid: string): Promise<{ success: boolean; error?: string }> => {
      const fUser = firebaseUserRef.current;
      if (!fUser) return { success: false, error: 'Cloud sign-in required.' };
      const ownerUid = activeWorkspaceOwnerUidRef.current || fUser.uid;
      try {
        await removeWorkspaceMember(ownerUid, memberUid);
        setWorkspaceMembers((prev) => prev.filter((m) => m.uid !== memberUid));
        showToast('Family member removed from workspace', 'success');
        return { success: true };
      } catch (err: any) {
        return { success: false, error: formatWorkspaceErrorMessage(err) };
      }
    },
    [showToast]
  );

  const switchActiveWorkspace = useCallback(
    async (
      ownerUid: string | null,
      workspaceName?: string,
      role?: FamilyWorkspaceRole
    ): Promise<{ success: boolean; error?: string }> => {
      const fUser = firebaseUserRef.current;
      if (!fUser) return { success: false, error: 'Sign in first.' };
      try {
        if (!ownerUid || ownerUid === fUser.uid) {
          await clearUserWorkspaceLink(fUser.uid);
        } else {
          await setUserWorkspaceLink({
            uid: fUser.uid,
            activeWorkspaceOwnerUid: ownerUid,
            workspaceName: workspaceName || 'Family Workspace',
            role: role || 'Family Member',
            updatedAt: new Date().toISOString(),
          });
        }
        firestoreKnownDocsRef.current.clear();
        await syncFirebaseUserNow();
        showToast(
          !ownerUid || ownerUid === fUser.uid
            ? 'Switched to Personal Workspace'
            : `Switched to ${workspaceName || 'Family Workspace'}`,
          'success'
        );
        return { success: true };
      } catch (err: any) {
        return { success: false, error: formatWorkspaceErrorMessage(err) };
      }
    },
    [showToast, syncFirebaseUserNow]
  );

  // Isolated Demo Mode Controls
  const enterDemoMode = useCallback(() => {
    const lang: LanguageCode = (dbRef.current?.settings?.language as LanguageCode) || 'en';
    const freshDemo = createIsolatedDemoDatabase(lang === 'kn' ? 'kn' : 'en');
    undoStackRef.current = [];
    setUndoMeta({ count: 0, latestLabel: null });
    setDemoDb(freshDemo);
    demoDbRef.current = freshDemo;
    setDemoMode(true);
    demoModeRef.current = true;
    try {
      sessionStorage.setItem(DEMO_MODE_SESSION_KEY, '1');
      sessionStorage.setItem(DEMO_DB_SESSION_KEY, JSON.stringify(freshDemo));
    } catch {}
  }, []);

  const exitDemoMode = useCallback(() => {
    undoStackRef.current = [];
    setUndoMeta({ count: 0, latestLabel: null });
    setDemoMode(false);
    demoModeRef.current = false;
    setDemoDb(null);
    demoDbRef.current = null;
    try {
      sessionStorage.removeItem(DEMO_MODE_SESSION_KEY);
      sessionStorage.removeItem(DEMO_DB_SESSION_KEY);
    } catch {}
  }, []);

  const resetDemoData = useCallback(() => {
    const lang: LanguageCode = (demoDbRef.current?.settings?.language as LanguageCode) || 'en';
    const freshDemo = createIsolatedDemoDatabase(lang === 'kn' ? 'kn' : 'en');
    undoStackRef.current = [];
    setUndoMeta({ count: 0, latestLabel: null });
    setDemoDb(freshDemo);
    demoDbRef.current = freshDemo;
    try {
      sessionStorage.setItem(DEMO_DB_SESSION_KEY, JSON.stringify(freshDemo));
    } catch {}
  }, []);

  // Undo Last Financial Action (Last 10 steps)
  const undoLastAction = useCallback(async (): Promise<{
    success: boolean;
    label?: string;
    error?: string;
  }> => {
    if (demoModeRef.current) {
      const top = undoStackRef.current[0];
      if (!top) return { success: false, error: 'Nothing left to undo.' };
      undoStackRef.current = undoStackRef.current.slice(1);
      setUndoMeta({
        count: undoStackRef.current.length,
        latestLabel: undoStackRef.current[0]?.label || null,
      });
      const restored = ensureDbMigrations(top.db);
      setDemoDb(restored);
      demoDbRef.current = restored;
      try {
        sessionStorage.setItem(DEMO_DB_SESSION_KEY, JSON.stringify(restored));
      } catch {}
      return { success: true, label: top.label };
    }

    if (
      accountModeRef.current === 'admin' &&
      navigator.onLine &&
      authTokenRef.current &&
      !authTokenRef.current.startsWith('offline-admin-')
    ) {
      try {
        const res = await fetch('/api/finance/undo', {
          method: 'POST',
          headers: { Authorization: `Bearer ${authTokenRef.current}` },
        });
        const data = await parseJsonSafe<{
          success?: boolean;
          undoneLabel?: string;
          db?: FamilyFinanceDB;
          error?: string;
        }>(res);
        if (!res.ok || !data.success) {
          return { success: false, error: data.error || 'Nothing left to undo.' };
        }
        undoStackRef.current = undoStackRef.current.slice(1);
        setUndoMeta({
          count: undoStackRef.current.length,
          latestLabel: undoStackRef.current[0]?.label || null,
        });
        if (data.db) {
          const migrated = ensureDbMigrations(data.db);
          await saveOfflineDbSnapshot(migrated, {
            lastSyncedAt: getISTTimestamp(),
            serverRevision: migrated.syncRevision || 1,
          });
          setDb(migrated);
          dbRef.current = migrated;
        }
        scheduleAdminCloudSync();
        return { success: true, label: data.undoneLabel };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Unable to undo right now.' };
      }
    }

    const top = undoStackRef.current[0];
    if (!top) return { success: false, error: 'Nothing left to undo.' };
    undoStackRef.current = undoStackRef.current.slice(1);
    setUndoMeta({
      count: undoStackRef.current.length,
      latestLabel: undoStackRef.current[0]?.label || null,
    });
    const restored = ensureDbMigrations(top.db);
    restored.syncRevision = Math.max(1, (dbRef.current?.syncRevision || 1) + 1);
    restored.lastUpdatedAt = getISTTimestamp();

    if (accountModeRef.current === 'firebase_user' && firebaseUserRef.current && dbRef.current) {
      try {
        await persistDbDiffToFirestore({
          uid: firebaseUserRef.current.uid,
          prevDb: dbRef.current,
          nextDb: restored,
          knownDocKeys: firestoreKnownDocsRef.current,
          newAuditLog: {
            id: `log-undo-${Date.now()}`,
            timestamp: getISTTimestamp(),
            action: 'update',
            entity: 'Undo Action',
            details: `Undid: ${top.label}`,
            user: firebaseUserRef.current.email || 'User',
          },
          forceReplaceAll: true,
        });
      } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to sync undo to cloud.' };
      }
    }
    await saveOfflineDbSnapshot(restored);
    setDb(restored);
    dbRef.current = restored;
    return { success: true, label: top.label };
  }, [scheduleAdminCloudSync]);

  // Incomes
  const saveIncome = async (income: Partial<IncomeRecord>) =>
    (await performMutation('upsert_income', income, '/api/finance/incomes', 'POST')).success;
  const deleteIncome = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_income', id, adminPassword, `/api/finance/incomes/${id}`);

  // Expenses (with Account Shortfall Guard)
  const saveExpense = async (expense: Partial<ExpenseRecord>) => {
    const activeTargetDb = demoModeRef.current ? demoDbRef.current : dbRef.current;
    const isPayingNow = (expense.paymentStatus || 'paid') === 'paid';
    const targetAccId =
      expense.bankAccountId ||
      (expense.paymentMethod?.toLowerCase() === 'cash' ? 'acc-cash' : undefined);
    if (isPayingNow && targetAccId && Number(expense.amount || 0) > 0) {
      const priorExp = activeTargetDb?.expenses?.find((e) => e.id === expense.id);
      const priorDeducted =
        priorExp && priorExp.paymentStatus === 'paid' && priorExp.bankAccountId === targetAccId
          ? Number(priorExp.amount || 0)
          : 0;
      const ok = await checkShortfallBeforeOutflow(
        targetAccId,
        Number(expense.amount || 0),
        `Pay ${expense.categoryName || 'Expense'}`,
        priorDeducted
      );
      if (!ok) return false;
    }
    return (await performMutation('upsert_expense', expense, '/api/finance/expenses', 'POST')).success;
  };
  const deleteExpense = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_expense', id, adminPassword, `/api/finance/expenses/${id}`);

  // Business Records & Multi-Business Profiles/Parties/Inventory
  const saveBusinessRecord = async (record: Partial<BusinessRecord>) =>
    (await performMutation('upsert_business', record, '/api/finance/business', 'POST')).success;
  const deleteBusinessRecord = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_business', id, adminPassword, `/api/finance/business/${id}`);

  const saveBusinessProfile = async (profile: Partial<BusinessProfile>) =>
    (await performMutation('upsert_business_profile', profile, '/api/finance/business-profiles', 'POST')).success;
  const deleteBusinessProfile = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_business_profile', id, adminPassword, `/api/finance/business-profiles/${id}`);

  const saveBusinessParty = async (party: Partial<BusinessParty>) =>
    (await performMutation('upsert_business_party', party, '/api/finance/business-parties', 'POST')).success;
  const settleBusinessParty = async (
    id: string,
    params: {
      amount: number;
      settlementType?: 'credit_sale' | 'payment_received' | 'credit_purchase' | 'payment_made';
      bankAccountId?: string;
      date?: string;
      notes?: string;
    }
  ) => {
    if (params.settlementType === 'payment_made' && params.bankAccountId) {
      const ok = await checkShortfallBeforeOutflow(
        params.bankAccountId,
        Number(params.amount || 0),
        'Supplier Payment'
      );
      if (!ok) return false;
    }
    return (
      await performMutation(
        'settle_business_party',
        { id, ...params },
        `/api/finance/business-parties/${id}/settle`,
        'POST'
      )
    ).success;
  };
  const deleteBusinessParty = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_business_party', id, adminPassword, `/api/finance/business-parties/${id}`);

  const saveBusinessInventoryItem = async (item: Partial<BusinessInventoryItem>) =>
    (await performMutation('upsert_business_inventory', item, '/api/finance/business-inventory', 'POST')).success;
  const deleteBusinessInventoryItem = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_business_inventory', id, adminPassword, `/api/finance/business-inventory/${id}`);

  // Savings (Supports Deposits & Withdrawals)
  const saveSavingsGoal = async (goal: Partial<SavingsGoal>) =>
    (await performMutation('upsert_savings', goal, '/api/finance/savings', 'POST')).success;
  const depositSavings = async (
    goalId: string,
    params: {
      amount: number;
      date?: string;
      bankAccountId?: string;
      deductFromAccount?: boolean;
      entryType?: 'deposit' | 'withdrawal';
      notes?: string;
    }
  ) => {
    if (params.deductFromAccount && params.bankAccountId && params.entryType !== 'withdrawal') {
      const ok = await checkShortfallBeforeOutflow(
        params.bankAccountId,
        Number(params.amount || 0),
        'Savings Contribution'
      );
      if (!ok) return false;
    }
    return (
      await performMutation(
        'deposit_savings',
        {
          id: goalId,
          amount: params.amount,
          date: params.date || getISTDateString(),
          bankAccountId: params.bankAccountId,
          deductFromAccount: Boolean(params.deductFromAccount),
          entryType: params.entryType || 'deposit',
          notes: params.notes,
        },
        `/api/finance/savings/${goalId}/deposit`,
        'POST'
      )
    ).success;
  };
  const deleteSavingsGoal = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_savings', id, adminPassword, `/api/finance/savings/${id}`);

  // Loans
  const saveLoan = async (loan: Partial<LoanRecord>) =>
    (await performMutation('upsert_loan', loan, '/api/finance/loans', 'POST')).success;
  const payLoanEMI = async (
    id: string,
    amount: number,
    bankAccountId: string,
    notes?: string,
    date?: string
  ) => {
    if (bankAccountId && amount > 0) {
      const ok = await checkShortfallBeforeOutflow(bankAccountId, amount, 'Pay Loan EMI');
      if (!ok) return false;
    }
    return (
      await performMutation(
        'pay_loan_emi',
        { id, amount, bankAccountId, notes, date: date || getISTDateString() },
        `/api/finance/loans/${id}/pay`,
        'POST'
      )
    ).success;
  };
  const deleteLoan = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_loan', id, adminPassword, `/api/finance/loans/${id}`);

  // Chitty Management
  const saveChitti = async (
    chitti: Partial<ChittiRecord> & {
      setupType?: ChittiSetupType;
      initialPaidMonths?: number;
      initialPaidAmount?: number;
      historicalEntries?: ChittiPaymentEntry[];
      allowExceedTotalMonths?: boolean;
    }
  ) => (await performMutation('upsert_chitti', chitti, '/api/finance/chittis', 'POST')).success;

  const saveChittiPayment = async (
    chittiId: string,
    params: {
      paymentId?: string;
      amountPaid: number;
      biddingType: ChittiBiddingType;
      date?: string;
      paymentMethod?: string;
      bankAccountId?: string;
      historyOrigin?: ChittiHistoryOrigin;
      paymentStatus?: ChittiPaymentStatus;
      monthNumber?: number;
      monthLabel?: string;
      allowExceedTotalMonths?: boolean;
      allowDuplicateMonth?: boolean;
      notes?: string;
    }
  ) => {
    const activeTargetDb = demoModeRef.current ? demoDbRef.current : dbRef.current;
    const amountPaid = Number(params.amountPaid || 0);
    const targetChitti = (activeTargetDb?.chittis || []).find((c) => c.id === chittiId);
    const priorPay = params.paymentId
      ? (targetChitti?.paymentHistory || []).find((p) => p.id === params.paymentId)
      : undefined;

    const resolvedOrigin: ChittiHistoryOrigin =
      params.historyOrigin === 'historical'
        ? 'historical'
        : params.historyOrigin === 'current'
          ? 'current'
          : priorPay?.historyOrigin === 'historical'
            ? 'historical'
            : 'current';
    const resolvedStatus: ChittiPaymentStatus =
      params.paymentStatus === 'pending'
        ? 'pending'
        : params.paymentStatus === 'paid'
          ? 'paid'
          : priorPay?.paymentStatus === 'pending'
            ? 'pending'
            : 'paid';

    const accountRes =
      resolvedOrigin === 'historical'
        ? {
            bankAccountId: params.bankAccountId || priorPay?.bankAccountId || 'historical',
            paymentMethod: params.paymentMethod || priorPay?.paymentMethod || 'Historical',
          }
        : resolveChittiPaymentAccount(
            activeTargetDb?.bankAccounts || [],
            params.paymentMethod || priorPay?.paymentMethod,
            params.bankAccountId || priorPay?.bankAccountId
          );

    // Deduct / check shortfall ONLY for current + paid payments (never historical or pending!)
    if (
      resolvedOrigin === 'current' &&
      resolvedStatus === 'paid' &&
      accountRes.bankAccountId &&
      amountPaid > 0
    ) {
      const priorDeducted =
        priorPay && isChittiBankDebitEntry(priorPay) && priorPay.bankAccountId === accountRes.bankAccountId
          ? Number(priorPay.amountPaid || 0)
          : 0;
      const ok = await checkShortfallBeforeOutflow(
        accountRes.bankAccountId,
        amountPaid,
        `Pay ${targetChitti?.name || 'Chitty'} Installment`,
        priorDeducted
      );
      if (!ok) return false;
    }

    return (
      await performMutation(
        'upsert_chitti_payment',
        {
          id: chittiId,
          paymentId: params.paymentId,
          amountPaid,
          biddingType: params.biddingType === 'double' ? 'double' : 'single',
          date: params.date || priorPay?.date || getISTDateString(),
          paymentMethod: accountRes.paymentMethod,
          bankAccountId: accountRes.bankAccountId,
          historyOrigin: resolvedOrigin,
          paymentStatus: resolvedStatus,
          monthNumber: params.monthNumber ?? priorPay?.monthNumber,
          monthLabel: params.monthLabel ?? priorPay?.monthLabel,
          allowExceedTotalMonths: Boolean(params.allowExceedTotalMonths),
          allowDuplicateMonth: Boolean(params.allowDuplicateMonth),
          notes: params.notes,
        },
        `/api/finance/chittis/${chittiId}/payments`,
        'POST'
      )
    ).success;
  };

  const deleteChittiPayment = (chittiId: string, paymentId: string, adminPassword: string) =>
    performProtectedDelete(
      'delete_chitti_payment',
      chittiId,
      adminPassword,
      `/api/finance/chittis/${chittiId}/payments/${paymentId}`,
      { paymentId }
    );

  const deleteChitti = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_chitti', id, adminPassword, `/api/finance/chittis/${id}`);

  // Money Given
  const saveMoneyGiven = async (record: Partial<MoneyGivenRecord>) => {
    if (!record.id && record.affectAccountOnCreate && record.linkedAccountId && record.direction !== 'borrowed') {
      const ok = await checkShortfallBeforeOutflow(
        record.linkedAccountId,
        Number(record.amountGiven || 0),
        `Lend to ${record.personName || 'Contact'}`
      );
      if (!ok) return false;
    }
    return (await performMutation('upsert_money_given', record, '/api/finance/money-given', 'POST')).success;
  };
  const returnMoneyGiven = async (
    id: string,
    amount: number,
    bankAccountId: string,
    notes?: string,
    date?: string
  ) =>
    (
      await performMutation(
        'return_money_given',
        { id, amount, bankAccountId, notes, date: date || getISTDateString() },
        `/api/finance/money-given/${id}/return`,
        'POST'
      )
    ).success;
  const deleteMoneyGiven = (id: string, adminPassword: string) =>
    performProtectedDelete(
      'delete_money_given',
      id,
      adminPassword,
      `/api/finance/money-given/${id}`
    );

  // Credit Cards & Bill Payments
  const saveCreditCard = async (card: Partial<CreditCardRecord>) =>
    (await performMutation('upsert_credit_card', card, '/api/finance/credit-cards', 'POST')).success;
  const deleteCreditCard = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_credit_card', id, adminPassword, `/api/finance/credit-cards/${id}`);

  const saveCreditCardTransaction = async (tx: Partial<CreditCardTransaction>) =>
    (await performMutation('upsert_credit_card_tx', tx, '/api/finance/credit-card-transactions', 'POST')).success;
  const deleteCreditCardTransaction = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_credit_card_tx', id, adminPassword, `/api/finance/credit-card-transactions/${id}`);

  const payCreditCardBill = async (
    cardId: string,
    params: { amount: number; bankAccountId: string; date?: string; paymentMethod?: string; notes?: string }
  ) => {
    if (params.bankAccountId && params.amount > 0) {
      const ok = await checkShortfallBeforeOutflow(
        params.bankAccountId,
        params.amount,
        'Pay Credit Card Bill'
      );
      if (!ok) return false;
    }
    return (
      await performMutation(
        'pay_credit_card_bill',
        { cardId, ...params },
        `/api/finance/credit-cards/${cardId}/pay`,
        'POST'
      )
    ).success;
  };

  // Budgets
  const saveBudget = async (budget: Partial<BudgetRule>) =>
    (await performMutation('upsert_budget', budget, '/api/finance/budgets', 'POST')).success;
  const deleteBudget = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_budget', id, adminPassword, `/api/finance/budgets/${id}`);

  // Vehicle Manager
  const saveVehicle = async (vehicle: Partial<VehicleProfile>) =>
    (await performMutation('upsert_vehicle', vehicle, '/api/finance/vehicles', 'POST')).success;

  const adjustVehicleOdometer = async (
    vehicleId: string,
    params: { newOdometer: number; reason: string; date?: string }
  ) =>
    (
      await performMutation(
        'adjust_vehicle_odometer',
        { vehicleId, ...params },
        `/api/finance/vehicles/${vehicleId}/adjust-odometer`,
        'POST'
      )
    ).success;

  const deleteVehicle = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_vehicle', id, adminPassword, `/api/finance/vehicles/${id}`);

  const saveVehicleTrip = async (
    trip: Partial<VehicleTripRecord> & {
      allowOdometerDecrease?: boolean;
      allowHistoricalBackfill?: boolean;
      addToCurrentOdometer?: boolean;
    }
  ) =>
    (await performMutation('upsert_vehicle_trip', trip, '/api/finance/vehicle-trips', 'POST')).success;

  const deleteVehicleTrip = (id: string, adminPassword: string) =>
    performProtectedDelete(
      'delete_vehicle_trip',
      id,
      adminPassword,
      `/api/finance/vehicle-trips/${id}`
    );

  const saveVehicleFuel = async (fuel: Partial<VehicleFuelLog>) => {
    const activeTargetDb = demoModeRef.current ? demoDbRef.current : dbRef.current;
    const totalAmt = Number(
      fuel.totalAmount ?? Number(fuel.quantity || 0) * Number(fuel.pricePerUnit || 0)
    );
    const shouldLink = fuel.recordAsExpense !== false && totalAmt > 0;
    const targetAccId =
      fuel.bankAccountId ||
      (fuel.paymentMethod?.toLowerCase() === 'cash' ? 'acc-cash' : undefined);
    if (shouldLink && targetAccId) {
      const priorFuel = activeTargetDb?.vehicleFuelLogs?.find((f) => f.id === fuel.id);
      const priorDeducted =
        priorFuel && priorFuel.recordAsExpense !== false && priorFuel.bankAccountId === targetAccId
          ? Number(priorFuel.totalAmount || 0)
          : 0;
      const ok = await checkShortfallBeforeOutflow(
        targetAccId,
        totalAmt,
        'Vehicle Fuel Expense',
        priorDeducted
      );
      if (!ok) return false;
    }
    return (await performMutation('upsert_vehicle_fuel', fuel, '/api/finance/vehicle-fuel', 'POST')).success;
  };

  const deleteVehicleFuel = (id: string, adminPassword: string) =>
    performProtectedDelete(
      'delete_vehicle_fuel',
      id,
      adminPassword,
      `/api/finance/vehicle-fuel/${id}`
    );

  const saveVehicleMaintenance = async (
    maint: Partial<VehicleMaintenanceLog> & {
      completedScheduleIds?: string[];
      customNextIntervals?: Record<
        string,
        { nextDueOdometer?: number; nextDueDate?: string; intervalKm?: number; intervalDays?: number }
      >;
    }
  ) => {
    const activeTargetDb = demoModeRef.current ? demoDbRef.current : dbRef.current;
    const jobsSum = (maint.jobs || []).reduce((s, j) => s + Number(j.cost || 0), 0);
    const totalCost = Number(
      maint.totalCost ??
        jobsSum +
          Number(maint.partsCost || 0) +
          Number(maint.labourCost || 0) +
          Number(maint.additionalCharges || 0)
    );
    const shouldLink = maint.recordAsExpense !== false && totalCost > 0;
    const targetAccId =
      maint.bankAccountId ||
      (maint.paymentMethod?.toLowerCase() === 'cash' ? 'acc-cash' : undefined);
    if (shouldLink && targetAccId) {
      const prior = activeTargetDb?.vehicleMaintenanceLogs?.find((m) => m.id === maint.id);
      const priorDeducted =
        prior && prior.recordAsExpense !== false && prior.bankAccountId === targetAccId
          ? Number(prior.totalCost || 0)
          : 0;
      const ok = await checkShortfallBeforeOutflow(
        targetAccId,
        totalCost,
        'Vehicle Maintenance Expense',
        priorDeducted
      );
      if (!ok) return false;
    }
    return (
      await performMutation(
        'upsert_vehicle_maintenance',
        maint,
        '/api/finance/vehicle-maintenance',
        'POST'
      )
    ).success;
  };

  const makeVehicleService = async (
    service: Partial<VehicleMaintenanceLog> & {
      completedScheduleIds?: string[];
      customNextIntervals?: Record<
        string,
        { nextDueOdometer?: number; nextDueDate?: string; intervalKm?: number; intervalDays?: number }
      >;
    }
  ) => {
    const jobsSum = (service.jobs || []).reduce((s, j) => s + Number(j.cost || 0), 0);
    const totalCost = Number(
      service.totalCost ??
        jobsSum +
          Number(service.partsCost || 0) +
          Number(service.labourCost || 0) +
          Number(service.additionalCharges || 0)
    );
    const shouldLink = service.recordAsExpense !== false && totalCost > 0;
    const targetAccId =
      service.bankAccountId ||
      (service.paymentMethod?.toLowerCase() === 'cash' ? 'acc-cash' : undefined);
    if (shouldLink && targetAccId) {
      const ok = await checkShortfallBeforeOutflow(
        targetAccId,
        totalCost,
        'Make Vehicle Service'
      );
      if (!ok) return false;
    }
    return (
      await performMutation(
        'make_vehicle_service',
        service,
        '/api/finance/vehicle-maintenance/make-service',
        'POST'
      )
    ).success;
  };

  const deleteVehicleMaintenance = (id: string, adminPassword: string) =>
    performProtectedDelete(
      'delete_vehicle_maintenance',
      id,
      adminPassword,
      `/api/finance/vehicle-maintenance/${id}`
    );

  const saveVehicleSchedule = async (schedule: Partial<VehicleServiceSchedule>) =>
    (
      await performMutation(
        'upsert_vehicle_schedule',
        schedule,
        '/api/finance/vehicle-schedules',
        'POST'
      )
    ).success;

  const deleteVehicleSchedule = (id: string, adminPassword: string) =>
    performProtectedDelete(
      'delete_vehicle_schedule',
      id,
      adminPassword,
      `/api/finance/vehicle-schedules/${id}`
    );

  const saveVehicleDocument = async (doc: Partial<VehicleDocumentRecord>) => {
    const activeTargetDb = demoModeRef.current ? demoDbRef.current : dbRef.current;
    const fee = Number(doc.feeAmount || 0);
    const shouldLink = doc.recordAsExpense !== false && fee > 0;
    const targetAccId =
      doc.bankAccountId ||
      (doc.paymentMethod?.toLowerCase() === 'cash' ? 'acc-cash' : undefined);
    if (shouldLink && targetAccId) {
      const prior = activeTargetDb?.vehicleDocuments?.find((d) => d.id === doc.id);
      const priorDeducted =
        prior && prior.recordAsExpense !== false && prior.bankAccountId === targetAccId
          ? Number(prior.feeAmount || 0)
          : 0;
      const ok = await checkShortfallBeforeOutflow(
        targetAccId,
        fee,
        'Vehicle Document Fee',
        priorDeducted
      );
      if (!ok) return false;
    }
    return (
      await performMutation(
        'upsert_vehicle_document',
        doc,
        '/api/finance/vehicle-documents',
        'POST'
      )
    ).success;
  };

  const deleteVehicleDocument = (id: string, adminPassword: string) =>
    performProtectedDelete(
      'delete_vehicle_document',
      id,
      adminPassword,
      `/api/finance/vehicle-documents/${id}`
    );

  const updateVehicleSettings = async (settings: Partial<VehicleSettings>) =>
    (
      await performMutation(
        'update_vehicle_settings',
        settings,
        '/api/finance/vehicle-settings',
        'POST'
      )
    ).success;

  // CSV Statement Atomic Batch Import (ZERO SMS)
  const importCsvStatementRows = async (
    rows: CsvImportCandidateRow[],
    targetAccountId: string,
    targetType: 'bank' | 'credit_card'
  ): Promise<{ success: boolean; importedCount: number; error?: string }> => {
    const selected = rows.filter((r) => r.selected && Number(r.amount) > 0);
    if (selected.length === 0) {
      return { success: false, importedCount: 0, error: 'Please select at least one valid row to import.' };
    }
    const targetDb = demoModeRef.current ? demoDbRef.current : dbRef.current;
    if (!targetDb) return { success: false, importedCount: 0, error: 'Workspace not loaded yet.' };

    // Use atomic server batch endpoint for online Admin
    if (
      !demoModeRef.current &&
      accountModeRef.current === 'admin' &&
      navigator.onLine &&
      authTokenRef.current &&
      !authTokenRef.current.startsWith('offline-admin-')
    ) {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authTokenRef.current}`,
        };
        if (targetDb.settings?.activeMemberName) {
          headers['X-Active-Member'] = encodeURIComponent(targetDb.settings.activeMemberName);
        }
        const res = await fetch('/api/finance/import-statement', {
          method: 'POST',
          headers,
          body: JSON.stringify({ rows: selected, targetAccountId, targetType }),
        });
        const data = await parseJsonSafe<{
          success?: boolean;
          importedCount?: number;
          db?: FamilyFinanceDB;
          error?: string;
        }>(res);
        if (!res.ok || !data.success) {
          return { success: false, importedCount: 0, error: data.error || 'CSV import failed.' };
        }
        pushLocalUndoSnapshot(`Imported ${data.importedCount || selected.length} CSV rows`, targetDb);
        if (data.db) {
          const migrated = ensureDbMigrations(data.db);
          await saveOfflineDbSnapshot(migrated);
          setDb(migrated);
          dbRef.current = migrated;
        }
        scheduleAdminCloudSync();
        return { success: true, importedCount: data.importedCount || selected.length };
      } catch (err: any) {
        return { success: false, importedCount: 0, error: err?.message || 'CSV import failed.' };
      }
    }

    // Apply atomically for Firebase user / offline / demo mode
    let importedCount = 0;
    for (const row of selected) {
      if (targetType === 'credit_card') {
        const ok = await saveCreditCardTransaction({
          cardId: targetAccountId,
          date: row.date,
          amount: row.amount,
          categoryName: row.categoryName || 'Imported Spend',
          merchant: row.payee || row.description,
          description: row.description,
        });
        if (ok) importedCount += 1;
      } else if (row.type === 'credit') {
        const ok = await saveIncome({
          date: row.date,
          amount: row.amount,
          source: row.payee || 'Bank Deposit',
          category: row.categoryName || 'Imported Income',
          bankAccountId: targetAccountId,
          paymentMethod: 'Bank Transfer',
          description: row.description,
          incomeStatus: 'received',
        });
        if (ok) importedCount += 1;
      } else {
        const ok = await performMutation(
          'upsert_expense',
          {
            date: row.date,
            categoryId: row.categoryId || 'cat-other-expense',
            categoryName: row.categoryName || 'Other household expenses',
            amount: row.amount,
            bankAccountId: targetAccountId,
            paymentMethod: 'Bank Transfer',
            payee: row.payee || row.description,
            description: row.description,
            paymentStatus: 'paid',
          },
          '/api/finance/expenses',
          'POST'
        );
        if (ok.success) importedCount += 1;
      }
    }
    return { success: importedCount > 0, importedCount };
  };

  // Onboarding & AI Coach
  const saveOnboardingState = async (onboarding: OnboardingState) =>
    updateSettings({ onboarding });

  const saveAiCoachFeedback = async (item: AiCoachFeedbackItem) => {
    const existing = effectiveDb?.settings?.aiCoachFeedback || [];
    const filtered = existing.filter((f) => f.insightId !== item.insightId);
    return updateSettings({ aiCoachFeedback: [item, ...filtered].slice(0, 60) });
  };

  const askAiCoach = async (
    question: string
  ): Promise<{ success: boolean; answer: string; source: 'gemini' | 'deterministic' }> => {
    const current = demoModeRef.current ? demoDbRef.current : dbRef.current;
    if (!current) {
      return { success: false, answer: 'Please wait until your ledger finishes loading.', source: 'deterministic' };
    }
    const lang: 'en' | 'kn' = current.settings?.language === 'kn' ? 'kn' : 'en';
    const localAnswer = answerAiCoachQuestion(question, current, lang);

    if (demoModeRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return { success: true, answer: localAnswer, source: 'deterministic' };
    }

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (accountModeRef.current === 'firebase_user' && firebaseAuth.currentUser) {
        const idToken = await firebaseAuth.currentUser.getIdToken();
        headers['Authorization'] = `Bearer ${idToken}`;
      } else if (authTokenRef.current && !authTokenRef.current.startsWith('offline-admin-')) {
        headers['Authorization'] = `Bearer ${authTokenRef.current}`;
      }
      const res = await fetch('/api/ai/coach', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          question,
          language: lang,
          metricsSummary: computeAiCoachMetrics(current),
          fallbackAnswer: localAnswer,
        }),
      });
      if (!res.ok) {
        return { success: true, answer: localAnswer, source: 'deterministic' };
      }
      const data = await parseJsonSafe<{ answer?: string; source?: 'gemini' | 'deterministic' }>(res);
      return {
        success: true,
        answer: data.answer || localAnswer,
        source: data.source || 'deterministic',
      };
    } catch {
      return { success: true, answer: localAnswer, source: 'deterministic' };
    }
  };

  // Categories & Rent/Lease & Business Categories
  const saveCategory = async (cat: Partial<Category>) =>
    (await performMutation('upsert_category', cat, '/api/finance/categories', 'POST')).success;
  const deleteCategory = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_category', id, adminPassword, `/api/finance/categories/${id}`);
  const saveRentLeaseEntry = async (entry: Partial<RentLeaseEntry>) =>
    (await performMutation('upsert_rent_lease_entry', entry, '/api/finance/rent-lease', 'POST')).success;
  const deleteRentLeaseEntry = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_rent_lease_entry', id, adminPassword, `/api/finance/rent-lease/${id}`);
  const upsertBusinessCategory = async (name: string) =>
    (await performMutation('upsert_business_category', { name }, '/api/finance/business-categories', 'POST')).success;
  const renameBusinessCategory = async (oldName: string, newName: string) =>
    (await performMutation('rename_business_category', { oldName, newName }, '/api/finance/business-categories/rename', 'POST')).success;
  const deleteBusinessCategory = async (name: string) =>
    (await performMutation('delete_business_category', { name }, '/api/finance/business-categories/delete', 'POST')).success;

  // Reminders
  const saveReminder = async (rem: Partial<RecurringReminder> & { autoAdvanceNextMonth?: boolean }) =>
    (await performMutation('upsert_reminder', rem, '/api/finance/reminders', 'POST')).success;
  const deleteReminder = (id: string, adminPassword: string) =>
    performProtectedDelete('delete_reminder', id, adminPassword, `/api/finance/reminders/${id}`);

  // House Rent, BESCOM & Notification Settings
  const saveHouseRentMonth = async (
    data: Partial<HouseRentMonthRecord> & { dueDay?: number; autoAdvanceNextMonth?: boolean }
  ) =>
    (await performMutation('upsert_house_rent_month', data, '/api/finance/house-rent', 'POST'))
      .success;
  const saveBescomMonth = async (data: Partial<BescomMonthRecord> & { dueDay?: number }) =>
    (await performMutation('upsert_bescom_month', data, '/api/finance/bescom', 'POST')).success;
  const saveNotificationSettings = async (settings: Partial<HouseholdNotificationSettings>) =>
    (
      await performMutation(
        'update_notification_settings',
        settings,
        '/api/finance/notification-settings',
        'POST'
      )
    ).success;

  // Photo / File Upload (Firebase User attachments OR Admin Server uploads + offline queue)
  const uploadPhoto = async (file: File, documentType: string) => {
    const saveLocallyForSync = async (dataUrl: string) => {
      const mediaId = `media-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      await saveOfflineMediaItem({
        id: mediaId,
        dataUrl,
        filename: file.name,
        documentType,
        mimeType: file.type || 'image/jpeg',
        createdAt: getISTTimestamp(),
        status: 'pending',
      });
      await refreshPendingCounts();
      setSyncStatus(navigator.onLine ? 'SYNC_FAILED' : 'OFFLINE_LOCAL');
      return {
        url: `offline-media://${mediaId}`,
        filename: file.name,
        name: file.name,
      };
    };

    if (accountModeRef.current === 'firebase_user') {
      const fUser = firebaseUserRef.current;
      if (!fUser) return null;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => resolve('');
          reader.readAsDataURL(file);
        });
        return dataUrl ? saveLocallyForSync(dataUrl) : null;
      }
      try {
        const saved = await saveUserCompressedAttachment(fUser.uid, file, documentType);
        await saveOfflineMediaItem({
          id: saved.id,
          dataUrl: saved.dataUrl,
          filename: saved.filename,
          documentType,
          mimeType: saved.mimeType || file.type || 'image/jpeg',
          createdAt: getISTTimestamp(),
          uploadedUrl: saved.url,
          status: 'uploaded',
        }).catch(() => {});
        return { url: saved.url, filename: saved.filename, name: saved.name };
      } catch (err: any) {
        if (isNetworkFailure(err)) {
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => resolve('');
            reader.readAsDataURL(file);
          });
          return dataUrl ? saveLocallyForSync(dataUrl) : null;
        }
        setActionError(err?.message || 'Failed to upload compressed receipt.');
        return null;
      }
    }

    return new Promise<{ url: string; filename: string; name: string } | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = async () => {
        const dataUrl = reader.result as string;
        if (!dataUrl) {
          resolve(null);
          return;
        }

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setIsOnline(false);
          const localResult = await saveLocallyForSync(dataUrl);
          resolve(localResult);
          return;
        }

        try {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (authTokenRef.current && !authTokenRef.current.startsWith('offline-admin-')) {
            headers['Authorization'] = `Bearer ${authTokenRef.current}`;
          }
          if (syncTokenRef.current) {
            headers['X-Sync-Token'] = syncTokenRef.current;
          }
          const res = await fetch('/api/finance/upload', {
            method: 'POST',
            credentials: 'same-origin',
            headers,
            body: JSON.stringify({ dataUrl, filename: file.name, documentType }),
          });
          if (res.status === 401) {
            clearAdminSession();
            setActionError('Session expired. Please sign in again.');
            resolve(null);
            return;
          }
          if (!res.ok) {
            setActionError(`Photo upload failed (HTTP ${res.status})`);
            resolve(null);
            return;
          }
          const result = await parseJsonSafe<{ url: string; filename: string; name: string }>(res);
          resolve(result);
        } catch (err) {
          if (isNetworkFailure(err)) {
            setIsOnline(false);
            const localResult = await saveLocallyForSync(dataUrl);
            resolve(localResult);
          } else {
            setActionError('Failed to upload photo');
            resolve(null);
          }
        }
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  };

  const resolveMediaUrl = useCallback(async (url: string): Promise<string | null> => {
    if (!url) return null;
    const fUser = firebaseUserRef.current;
    if (fUser && url.startsWith('firestore-attachment://')) {
      return resolveUserAttachmentDataUrl(fUser.uid, url);
    }
    return url;
  }, []);

  // JSON Export
  const downloadBackup = async () => {
    try {
      let jsonBlob: Blob;
      if (
        accountModeRef.current === 'admin' &&
        navigator.onLine &&
        authTokenRef.current &&
        !authTokenRef.current.startsWith('offline-admin-')
      ) {
        const res = await fetch('/api/finance/backup', {
          headers: { Authorization: `Bearer ${authTokenRef.current}` },
        });
        if (res.status === 401) {
          clearAdminSession();
          return { success: false, error: 'Admin authorization expired. Please unlock Admin Mode again.' };
        }
        if (!res.ok) {
          return { success: false, error: `Backup export failed (HTTP ${res.status})` };
        }
        jsonBlob = await res.blob();
      } else if (dbRef.current) {
        const sanitized = JSON.parse(JSON.stringify(dbRef.current));
        if (sanitized.settings) {
          delete sanitized.settings.passwordHash;
          delete sanitized.settings.salt;
          delete sanitized.settings.securityAnswerHash;
        }
        jsonBlob = new Blob([JSON.stringify(sanitized, null, 2)], {
          type: 'application/json',
        });
      } else {
        return { success: false, error: 'No database available to export.' };
      }

      const url = URL.createObjectURL(jsonBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kutumba_finance_backup_${getISTDateString()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Backup export failed' };
    }
  };

  // --- PER-USER CLOUD & GOOGLE DRIVE BACKUP & RESTORE METHODS ---

  const refreshUserGoogleDriveBackups = async (): Promise<{
    files: DriveBackupFileItem[];
    error?: string;
  }> => {
    const fUser = firebaseUserRef.current;
    const driveToken = getInMemoryDriveToken();
    if (!fUser || !driveToken) {
      return { files: userDriveFiles };
    }
    try {
      const res = await listCustomerDriveBackups({
        accessToken: driveToken,
        uid: fUser.uid,
        folderId: userDriveMetaRef.current.folderId,
      });
      userDriveMetaRef.current.folderId = res.folderId;
      userDriveMetaRef.current.folderName = res.folderName;
      userDriveMetaRef.current.reconnectRequired = false;
      userDriveMetaRef.current.reconnectReason = null;
      setUserDriveFiles(res.files);
      await refreshUserCloudBackups();
      return { files: res.files };
    } catch (err: any) {
      const msg = err?.message || 'Unable to load Google Drive backups.';
      if (err instanceof DriveAuthExpiredError) {
        clearInMemoryDriveToken();
        userDriveMetaRef.current.reconnectRequired = true;
        userDriveMetaRef.current.reconnectReason = msg;
      }
      userDriveMetaRef.current.lastDriveError = msg;
      await refreshUserCloudBackups();
      return { files: [], error: msg };
    }
  };

  const connectUserGoogleDrive = async (): Promise<{
    success: boolean;
    email?: string | null;
    folderName?: string;
    error?: string;
  }> => {
    const fUser = firebaseUserRef.current;
    if (!fUser) {
      return { success: false, error: 'Sign in with your TM Cashbook account first.' };
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { success: false, error: 'Internet connection is required to authorize Google Drive.' };
    }
    try {
      const authRes = await signInToGoogleDrive();
      const verified = await verifyCustomerDriveSession(authRes.accessToken).catch(() => ({
        email: authRes.email,
        displayName: authRes.displayName,
      }));
      const folder = await findOrCreateCustomerDriveFolder(authRes.accessToken);
      userDriveMetaRef.current = {
        accountEmail: verified.email || authRes.email || fUser.email || null,
        displayName: verified.displayName || authRes.displayName || null,
        folderId: folder.folderId,
        folderName: folder.folderName,
        reconnectRequired: false,
        reconnectReason: null,
        lastDriveError: null,
      };
      const listRes = await listCustomerDriveBackups({
        accessToken: authRes.accessToken,
        uid: fUser.uid,
        folderId: folder.folderId,
      });
      setUserDriveFiles(listRes.files);
      await refreshUserCloudBackups();
      return {
        success: true,
        email: userDriveMetaRef.current.accountEmail,
        folderName: folder.folderName,
      };
    } catch (err: any) {
      const msg = err?.message || 'Google Drive connection failed.';
      userDriveMetaRef.current.lastDriveError = msg;
      await refreshUserCloudBackups();
      return { success: false, error: msg };
    }
  };

  const disconnectUserGoogleDrive = async () => {
    await signOutFromGoogleDrive();
    userDriveMetaRef.current = {
      accountEmail: null,
      displayName: null,
      folderId: null,
      folderName: USER_DRIVE_FOLDER_NAME,
      reconnectRequired: false,
      reconnectReason: null,
      lastDriveError: null,
    };
    setUserDriveFiles([]);
    await refreshUserCloudBackups();
  };

  const backupUserToGoogleDriveNow = async (params?: {
    encryptionPassword?: string;
    source?: 'manual' | 'pre_restore';
  }): Promise<{
    success: boolean;
    fileName?: string;
    sizeBytes?: number;
    uploadFileCount?: number;
    error?: string;
  }> => {
    const fUser = firebaseUserRef.current;
    if (!fUser || !dbRef.current) {
      return { success: false, error: 'Sign in with your TM Cashbook account first.' };
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { success: false, error: 'Internet is offline. Cannot upload to Google Drive right now.' };
    }
    const driveToken = getInMemoryDriveToken();
    if (!driveToken) {
      return {
        success: false,
        error: 'Click "Connect Google Drive" first to authorize your personal Google Drive backup folder.',
      };
    }
    const source = params?.source || 'manual';
    const userLabel = fUser.email || fUser.displayName || 'User';

    try {
      const { blob, fileName, sha256, encrypted, uploadFileCount, recordCounts } =
        await buildUserBackupZipBlob({
          uid: fUser.uid,
          userEmail: fUser.email,
          dbSnapshot: dbRef.current,
          encryptionPassword: params?.encryptionPassword,
        });

      const uploaded = await uploadCustomerBackupToDrive({
        accessToken: driveToken,
        uid: fUser.uid,
        userEmail: fUser.email,
        folderId: userDriveMetaRef.current.folderId,
        fileName,
        zipBlob: blob,
        sha256,
        source,
        uploadFileCount,
        encrypted,
        recordCounts,
        isRestoreRunning: () => isCustomerRestoreRunning(fUser.uid),
      });

      userDriveMetaRef.current.folderId = uploaded.folderId;
      userDriveMetaRef.current.folderName = uploaded.folderName;
      userDriveMetaRef.current.reconnectRequired = false;
      userDriveMetaRef.current.reconnectReason = null;
      userDriveMetaRef.current.lastDriveError = null;

      await recordUserGoogleDriveBackupLog({
        uid: fUser.uid,
        fileName: uploaded.driveFile.name,
        sizeBytes: uploaded.driveFile.sizeBytes,
        sha256,
        encrypted,
        verified: uploaded.verified,
        source,
        status: 'success',
        dbSnapshot: dbRef.current,
        userLabel,
      });

      const listRes = await listCustomerDriveBackups({
        accessToken: driveToken,
        uid: fUser.uid,
        folderId: uploaded.folderId,
      }).catch(() => null);
      if (listRes?.files) setUserDriveFiles(listRes.files);
      const latestBackups = await listUserCloudBackups(fUser.uid).catch(() => []);
      if (latestBackups.length > 0) updateUserCloudStatusFromBackups(latestBackups);
      const stats = computeUserCloudStorageStats(latestBackups);
      void sendTrackBackupHealth({
        firebaseUser: firebaseAuth.currentUser,
        payload: {
          eventType: 'backup_created',
          destination: 'google_drive',
          fileName: uploaded.driveFile.name,
          sizeBytes: uploaded.driveFile.sizeBytes,
          encrypted,
          encryptionStatus: encrypted ? 'AES-256-GCM' : 'Unencrypted',
          totalStorageBytes: stats.totalStorageBytes,
          backupCount: stats.backupCount,
          chunkedBackupsCount: stats.chunkedBackupsCount,
          integrityStatus: uploaded.verified ? 'verified' : 'unverified',
        },
      });

      return {
        success: true,
        fileName: uploaded.driveFile.name,
        sizeBytes: uploaded.driveFile.sizeBytes,
        uploadFileCount,
      };
    } catch (err: any) {
      const msg = err?.message || 'Google Drive backup failed.';
      userDriveMetaRef.current.lastDriveError = msg;
      if (err instanceof DriveAuthExpiredError) {
        clearInMemoryDriveToken();
        userDriveMetaRef.current.reconnectRequired = true;
        userDriveMetaRef.current.reconnectReason = msg;
      }
      await recordUserGoogleDriveBackupLog({
        uid: fUser.uid,
        fileName: `kutumba_user_${fUser.uid.slice(0, 6)}_${getISTDateString()}_failed.zip`,
        sizeBytes: 0,
        sha256: 'failed',
        encrypted: Boolean(params?.encryptionPassword),
        verified: false,
        source,
        status: 'failed',
        error: msg,
        userLabel,
      }).catch(() => {});
      void sendTrackBackupHealth({
        firebaseUser: firebaseAuth.currentUser,
        payload: {
          eventType: 'backup_failed',
          destination: 'google_drive',
          encrypted: Boolean(params?.encryptionPassword),
          encryptionStatus: params?.encryptionPassword ? 'AES-256-GCM' : 'Unencrypted',
          integrityStatus: 'unverified',
          error: msg,
        },
      });
      await refreshUserCloudBackups();
      return { success: false, error: msg };
    }
  };

  const downloadUserGoogleDriveBackup = async (
    file: DriveBackupFileItem
  ): Promise<{ success: boolean; error?: string }> => {
    const fUser = firebaseUserRef.current;
    const driveToken = getInMemoryDriveToken();
    if (!driveToken) {
      return { success: false, error: 'Connect Google Drive first to download files from Drive.' };
    }
    try {
      const { bytes } = await downloadCustomerDriveBackup({
        accessToken: driveToken,
        fileId: file.id,
        uid: fUser?.uid,
      });
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy.buffer], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name || 'kutumba_drive_backup.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to download from Google Drive.' };
    }
  };

  const verifyUserGoogleDriveBackup = async (
    file: DriveBackupFileItem,
    password?: string
  ): Promise<{
    report: RestoreVerificationReport;
    snapshot: FamilyFinanceDB | null;
    attachments: ExtractedUserAttachment[];
  }> => {
    const fUser = firebaseUserRef.current;
    const driveToken = getInMemoryDriveToken();
    if (!fUser || !driveToken) {
      throw new Error('Connect Google Drive first to verify Drive backups.');
    }
    try {
      const { bytes } = await downloadCustomerDriveBackup({
        accessToken: driveToken,
        fileId: file.id,
        uid: fUser.uid,
      });
      const parsed = await verifyAndParseUserUploadFile({
        fileName: file.name,
        contentTextOrDataUrl: bytes,
        isZip: file.name.toLowerCase().endsWith('.zip'),
        currentUserId: fUser.uid,
        currentDbLastUpdatedAt: dbRef.current?.lastUpdatedAt,
        password,
      });
      void sendTrackBackupHealth({
        firebaseUser: firebaseAuth.currentUser,
        payload: {
          eventType:
            parsed.report.integrityFailureReason === 'unauthorized_uid'
              ? 'security_validation_failed'
              : parsed.report.valid
                ? 'backup_verified'
                : 'backup_failed',
          destination: 'google_drive',
          fileName: file.name,
          encrypted: parsed.report.encrypted,
          encryptionStatus: parsed.report.encrypted ? 'AES-256-GCM' : 'Unencrypted',
          integrityStatus: parsed.report.valid
            ? 'verified'
            : parsed.report.integrityFailureReason === 'checksum_mismatch'
              ? 'checksum_mismatch'
              : parsed.report.integrityFailureReason === 'chunk_missing'
                ? 'chunk_missing'
                : 'corrupted',
          error: parsed.report.errors[0] || null,
        },
      });
      return parsed;
    } catch (err: any) {
      const msg = err?.message || 'Google Drive verification failed.';
      const isSecurityReject =
        msg.toLowerCase().includes('unauthorized') || msg.toLowerCase().includes('belongs to');
      void sendTrackBackupHealth({
        firebaseUser: firebaseAuth.currentUser,
        payload: {
          eventType: isSecurityReject ? 'security_validation_failed' : 'backup_failed',
          destination: 'google_drive',
          fileName: file.name,
          integrityStatus: 'unverified',
          error: msg,
        },
      });
      throw err;
    }
  };

  const restoreUserGoogleDriveBackup = async (params: {
    file: DriveBackupFileItem;
    password?: string;
  }): Promise<{
    success: boolean;
    preRestoreFileName?: string;
    restoredAttachments?: number;
    error?: string;
  }> => {
    try {
      const verified = await verifyUserGoogleDriveBackup(params.file, params.password);
      if (!verified.report.valid || !verified.snapshot) {
        return {
          success: false,
          error: verified.report.errors[0] || 'Google Drive archive verification failed.',
        };
      }
      return await restoreUploadedUserSnapshot(
        verified.snapshot,
        params.file.name,
        verified.attachments
      );
    } catch (err: any) {
      return { success: false, error: err?.message || 'Google Drive restore failed.' };
    }
  };

  const createManualUserCloudBackup = async () => {
    const fUser = firebaseUserRef.current;
    if (!fUser || !dbRef.current) {
      return { success: false, error: 'Sign in with your cloud account first.' };
    }
    try {
      const res = await createAndVerifyUserCloudBackup({
        uid: fUser.uid,
        dbSnapshot: dbRef.current,
        source: 'manual',
        userLabel: fUser.email || fUser.displayName || 'User',
      });
      const latestBackups = await listUserCloudBackups(fUser.uid).catch(() => []);
      if (latestBackups.length > 0) updateUserCloudStatusFromBackups(latestBackups);
      const stats = computeUserCloudStorageStats(latestBackups);
      void sendTrackBackupHealth({
        firebaseUser: firebaseAuth.currentUser,
        payload: {
          eventType: 'backup_created',
          destination: 'firebase_cloud',
          fileName: res.entry.fileName,
          sizeBytes: res.entry.sizeBytes,
          encrypted: false,
          encryptionStatus: 'Auth + Rules + SHA-256',
          totalStorageBytes: stats.totalStorageBytes,
          backupCount: stats.backupCount,
          chunkedBackupsCount: stats.chunkedBackupsCount,
          integrityStatus: 'verified',
        },
      });
      return {
        success: true,
        fileName: res.entry.fileName,
        sizeBytes: res.entry.sizeBytes,
      };
    } catch (err: any) {
      const msg = err?.message || 'Cloud backup failed';
      void sendTrackBackupHealth({
        firebaseUser: firebaseAuth.currentUser,
        payload: {
          eventType: 'backup_failed',
          destination: 'firebase_cloud',
          integrityStatus: 'unverified',
          error: msg,
        },
      });
      return { success: false, error: msg };
    }
  };

  const verifyUserCloudBackupById = async (backupId: string) => {
    const fUser = firebaseUserRef.current;
    if (!fUser) {
      throw new Error('User authentication required');
    }
    const { report } = await verifyUserCloudBackup(fUser.uid, backupId, dbRef.current?.lastUpdatedAt);
    void sendTrackBackupHealth({
      firebaseUser: firebaseAuth.currentUser,
      payload: {
        eventType:
          report.integrityFailureReason === 'unauthorized_uid'
            ? 'security_validation_failed'
            : report.valid
              ? 'backup_verified'
              : 'backup_failed',
        destination: 'firebase_cloud',
        fileName: report.fileName,
        encrypted: report.encrypted,
        encryptionStatus: report.encrypted ? 'AES-256-GCM' : 'Auth + Rules + SHA-256',
        integrityStatus: report.valid
          ? 'verified'
          : report.integrityFailureReason === 'chunk_missing'
            ? 'chunk_missing'
            : report.integrityFailureReason === 'checksum_mismatch'
              ? 'checksum_mismatch'
              : 'corrupted',
        missingChunksCount: report.missingChunkIndices?.length || 0,
        error: report.errors[0] || null,
      },
    });
    return report;
  };

  const restoreUserCloudBackupById = async (backupId: string) => {
    const fUser = firebaseUserRef.current;
    if (!fUser || !dbRef.current) {
      return { success: false, error: 'Sign in required' };
    }
    void sendTrackBackupHealth({
      firebaseUser: firebaseAuth.currentUser,
      payload: {
        eventType: 'restore_initiated',
        destination: 'firebase_cloud',
        fileName: backupId,
        restoreInProgress: true,
        details: 'Verified Cloud Vault restore started.',
      },
    });
    try {
      const { restoredDb, preRestoreFileName } = await restoreUserCloudBackup({
        uid: fUser.uid,
        currentDb: dbRef.current,
        backupId,
        knownDocKeys: firestoreKnownDocsRef.current,
        userLabel: fUser.email || fUser.displayName || 'User',
      });
      await saveOfflineDbSnapshot(restoredDb, {
        lastSyncedAt: getISTTimestamp(),
        serverRevision: restoredDb.syncRevision || 1,
      });
      setDb(restoredDb);
      dbRef.current = restoredDb;
      await refreshUserCloudBackups();
      void sendTrackBackupHealth({
        firebaseUser: firebaseAuth.currentUser,
        payload: {
          eventType: 'restore_completed',
          destination: 'firebase_cloud',
          fileName: backupId,
          restoreInProgress: false,
          integrityStatus: 'verified',
          details: `Restored Cloud Vault backup with pre-restore checkpoint ${preRestoreFileName}.`,
        },
      });
      return { success: true, preRestoreFileName };
    } catch (err: any) {
      const msg = err?.message || 'Cloud restore failed';
      const isSecurityReject =
        msg.toLowerCase().includes('security rejection') || msg.toLowerCase().includes('unauthorized');
      void sendTrackBackupHealth({
        firebaseUser: firebaseAuth.currentUser,
        payload: {
          eventType: isSecurityReject ? 'security_validation_failed' : 'restore_failed',
          destination: 'firebase_cloud',
          fileName: backupId,
          restoreInProgress: false,
          integrityStatus: 'unverified',
          error: msg,
        },
      });
      return { success: false, error: msg };
    }
  };

  const verifyUploadedUserBackupFile = async (
    fileName: string,
    content: string,
    password?: string
  ) => {
    const fUser = firebaseUserRef.current;
    const res = await verifyAndParseUserUploadFile({
      fileName,
      contentTextOrDataUrl: content,
      currentUserId: fUser?.uid,
      currentDbLastUpdatedAt: dbRef.current?.lastUpdatedAt,
      password,
    });
    if (fUser) {
      void sendTrackBackupHealth({
        firebaseUser: firebaseAuth.currentUser,
        payload: {
          eventType:
            res.report.integrityFailureReason === 'unauthorized_uid'
              ? 'security_validation_failed'
              : res.report.valid
                ? 'backup_verified'
                : 'backup_failed',
          destination: 'upload',
          fileName,
          encrypted: res.report.encrypted,
          encryptionStatus: res.report.encrypted ? 'AES-256-GCM' : 'Unencrypted',
          integrityStatus: res.report.valid
            ? 'verified'
            : res.report.integrityFailureReason === 'checksum_mismatch'
              ? 'checksum_mismatch'
              : res.report.integrityFailureReason === 'chunk_missing'
                ? 'chunk_missing'
                : 'corrupted',
          error: res.report.errors[0] || null,
        },
      });
    }
    return res;
  };

  const restoreUploadedUserSnapshot = async (
    snapshot: FamilyFinanceDB,
    fileName: string,
    attachments: ExtractedUserAttachment[] = []
  ) => {
    const fUser = firebaseUserRef.current;
    if (!fUser || !dbRef.current) {
      return { success: false, error: 'Sign in required' };
    }
    if (!isValidKutumbaBackupShape(snapshot)) {
      const schemaError = 'Backup snapshot is invalid or missing required financial collections.';
      void sendTrackBackupHealth({
        firebaseUser: firebaseAuth.currentUser,
        payload: {
          eventType: 'restore_failed',
          destination: 'upload',
          fileName,
          integrityStatus: 'corrupted',
          error: schemaError,
        },
      });
      return { success: false, error: schemaError };
    }

    return withCustomerRestoreLock(fUser.uid, async () => {
      void sendTrackBackupHealth({
        firebaseUser: firebaseAuth.currentUser,
        payload: {
          eventType: 'restore_initiated',
          destination: 'upload',
          fileName,
          restoreInProgress: true,
          details: `Verified restore started from "${fileName}".`,
        },
      });
      try {
        const preRestore = await createAndVerifyUserCloudBackup({
          uid: fUser.uid,
          dbSnapshot: dbRef.current!,
          source: 'pre_restore',
          userLabel: fUser.email || fUser.displayName || 'User',
        });

        // Also save a pre-restore ZIP backup to Google Drive if connected in session
        if (getInMemoryDriveToken()) {
          await backupUserToGoogleDriveNow({ source: 'pre_restore' }).catch(() => undefined);
        }

        // Restore all backed up receipts, vehicle photos, service bills & PDFs first
        let restoredAttachments = 0;
        if (attachments.length > 0) {
          const attRes = await restoreUserAttachmentsBatch({
            uid: fUser.uid,
            attachments,
          });
          restoredAttachments = attRes.restoredCount + attRes.skippedExistingCount;
        }

        const restoredDb = ensureDbMigrations(snapshot);
        restoredDb.syncRevision = Math.max(1, (dbRef.current!.syncRevision || 1) + 1);
        restoredDb.lastUpdatedAt = getISTTimestamp();
        // Commit atomically to Firestore BEFORE overwriting local offline snapshot or live state
        await persistDbDiffToFirestore({
          uid: fUser.uid,
          prevDb: dbRef.current!,
          nextDb: restoredDb,
          knownDocKeys: firestoreKnownDocsRef.current,
          newAuditLog: {
            id: `log-uprestore-${Date.now()}`,
            timestamp: getISTTimestamp(),
            action: 'backup',
            entity: 'Uploaded Backup Restore',
            details: `Restored account from "${fileName}" (${restoredAttachments} attachment(s) verified)`,
            user: fUser.email || fUser.displayName || 'User',
          },
          forceReplaceAll: true,
        });
        await saveOfflineDbSnapshot(restoredDb, {
          lastSyncedAt: getISTTimestamp(),
          serverRevision: restoredDb.syncRevision || 1,
        });
        setDb(restoredDb);
        dbRef.current = restoredDb;
        await refreshUserCloudBackups();
        void sendTrackBackupHealth({
          firebaseUser: firebaseAuth.currentUser,
          payload: {
            eventType: 'restore_completed',
            destination: 'upload',
            fileName,
            restoreInProgress: false,
            integrityStatus: 'verified',
            details: `Restored from "${fileName}" (${restoredAttachments} attachment(s), checkpoint ${preRestore.entry.fileName}).`,
          },
        });
        return {
          success: true,
          preRestoreFileName: preRestore.entry.fileName,
          restoredAttachments,
        };
      } catch (err: any) {
        const msg = err?.message || 'Restore failed';
        void sendTrackBackupHealth({
          firebaseUser: firebaseAuth.currentUser,
          payload: {
            eventType: 'restore_failed',
            destination: 'upload',
            fileName,
            restoreInProgress: false,
            integrityStatus: 'unverified',
            error: msg,
          },
        });
        return { success: false, error: msg };
      }
    });
  };

  const downloadUserCompleteZipBackup = async (encryptionPassword?: string) => {
    const fUser = firebaseUserRef.current;
    if (!fUser || !dbRef.current) {
      return { success: false, error: 'No active workspace to download' };
    }
    try {
      const { blob, fileName, uploadFileCount } = await buildUserBackupZipBlob({
        uid: fUser.uid,
        userEmail: fUser.email,
        dbSnapshot: dbRef.current,
        encryptionPassword,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return { success: true, fileName, uploadFileCount };
    } catch (err: any) {
      return { success: false, error: err?.message || 'ZIP export failed' };
    }
  };

  // Legacy Admin JSON Restore
  const restoreBackup = async (backupData: any) => {
    if (accountModeRef.current === 'firebase_user') {
      const res = await restoreUploadedUserSnapshot(backupData, 'manual_json_restore.json');
      return res.success;
    }
    if (!authTokenRef.current) {
      setActionError('Admin authorization required to restore backup.');
      return false;
    }
    try {
      const res = await fetch('/api/finance/restore', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authTokenRef.current}`,
        },
        body: JSON.stringify({ backupData }),
      });
      if (res.status === 401) {
        clearAdminSession();
        setActionError('Admin session expired. Please unlock Admin Mode again.');
        return false;
      }
      if (!res.ok) return false;
      await refreshData();
      scheduleAdminCloudSync();
      return true;
    } catch {
      return false;
    }
  };

  // Resolve sync conflict
  const resolveSyncConflict = async (
    conflictId: string,
    resolution: 'keep_server' | 'apply_local'
  ): Promise<{ success: boolean; error?: string }> => {
    if (accountModeRef.current === 'firebase_user') {
      if (!dbRef.current || !firebaseUserRef.current) {
        return { success: false, error: 'Not signed in' };
      }
      const nextConflicts = (dbRef.current.syncConflicts || []).map((c) =>
        c.id === conflictId ? { ...c, resolved: true, resolution } : c
      );
      const updated = { ...dbRef.current, syncConflicts: nextConflicts };
      await persistDbDiffToFirestore({
        uid: firebaseUserRef.current.uid,
        prevDb: dbRef.current,
        nextDb: updated,
        knownDocKeys: firestoreKnownDocsRef.current,
      });
      setDb(updated);
      dbRef.current = updated;
      return { success: true };
    }

    if (!authTokenRef.current || authTokenRef.current.startsWith('offline-admin-')) {
      return { success: false, error: 'Online Admin session is required to resolve conflicts.' };
    }
    try {
      const res = await fetch('/api/finance/sync/resolve-conflict', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authTokenRef.current}`,
        },
        body: JSON.stringify({ conflictId, resolution }),
      });
      if (!res.ok) {
        const err = await parseJsonSafe<{ error?: string }>(res).catch(() => ({
          error: `HTTP ${res.status}`,
        }));
        return { success: false, error: err.error || 'Failed to resolve conflict' };
      }
      await refreshData();
      scheduleAdminCloudSync();
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to resolve conflict offline' };
    }
  };

  // Pending reminders badge (zero-amount items never count; respects House Rent / BESCOM toggles)
  const pendingRemindersCount = useMemo(
    () => computePendingRemindersBadgeCount(effectiveDb, selectedMonth),
    [effectiveDb, selectedMonth]
  );

  // Active Vehicle Manager alerts (due/overdue/expired/expiring soon, respecting snooze/dismiss)
  const vehicleAlertsCount = useMemo(() => {
    if (!effectiveDb || effectiveDb.settings?.modules?.vehicles === false) return 0;
    return collectVehicleAlerts(effectiveDb).filter((a) => !a.dismissed && !a.snoozed).length;
  }, [effectiveDb]);

  return (
    <FinanceContext.Provider
      value={{
        db: effectiveDb,
        accountMode,
        firebaseUser,
        pendingEmailVerification,
        branding,
        cachedLogoDataUrl,
        loading,
        slowStartup,
        retryStartup,
        authRequired: demoMode ? false : authRequired,
        publicSecurityQuestion,
        error: demoMode ? null : error,
        authGateError,
        clearAuthGateError,
        actionError,
        clearActionError,
        selectedMonth,
        setSelectedMonth,
        selectedDate,
        setSelectedDate,
        isOnline,
        syncStatus,
        pendingSyncCount,
        lastSyncedAt,
        lastSyncError,
        syncProgress,
        syncErrorHistory,
        clearSyncErrorHistory,
        resolveSyncConflict,
        getAdminAuthToken,
        syncNow,
        isAdmin: demoMode ? true : isAdmin,
        masterAdminActive: demoMode ? false : masterAdminActive,
        setMasterAdminActive,
        loginAdmin,
        googleRedirectPending,
        loginWithGoogleWorkspace,
        retryWorkspaceLoad,
        loginWithEmailPassword,
        resendVerificationEmail,
        checkEmailVerificationStatus,
        sendCloudPasswordResetEmail,
        logoutAdmin,
        logoutWorkspace,
        changePassword,
        resetPasswordWithSecurity,
        updateSettings,
        uploadBrandingLogo,
        saveBranding,
        resetBranding,
        notificationSound,
        uploadNotificationSound,
        saveNotificationSound,
        deleteNotificationSound,
        saveRentalHouse,
        recordRentalPayment,
        payHouseBescom,
        deleteRentalHouse,
        saveBankAccount,
        saveReconciliation,
        deleteBankAccount,
        saveBankTransfer,
        deleteBankTransfer,
        language,
        setLanguage,
        translate: (key: string, fallback?: string) => translateText(language, key, fallback ?? key),
        activeFamilyMember,
        setActiveFamilyMember,
        saveIncome,
        deleteIncome,
        saveExpense,
        deleteExpense,
        saveBusinessRecord,
        deleteBusinessRecord,
        saveSavingsGoal,
        depositSavings,
        deleteSavingsGoal,
        saveLoan,
        payLoanEMI,
        deleteLoan,
        saveChitti,
        saveChittiPayment,
        deleteChittiPayment,
        deleteChitti,
        saveMoneyGiven,
        returnMoneyGiven,
        deleteMoneyGiven,
        saveCategory,
        deleteCategory,
        saveRentLeaseEntry,
        deleteRentLeaseEntry,
        upsertBusinessCategory,
        renameBusinessCategory,
        deleteBusinessCategory,
        saveReminder,
        deleteReminder,
        saveHouseRentMonth,
        saveBescomMonth,
        saveNotificationSettings,
        uploadPhoto,
        downloadBackup,
        restoreBackup,
        refreshData,
        pendingRemindersCount,
        userCloudBackupStatus,
        userDriveFiles,
        refreshUserCloudBackups,
        connectUserGoogleDrive,
        disconnectUserGoogleDrive,
        refreshUserGoogleDriveBackups,
        backupUserToGoogleDriveNow,
        downloadUserGoogleDriveBackup,
        verifyUserGoogleDriveBackup,
        restoreUserGoogleDriveBackup,
        createManualUserCloudBackup,
        verifyUserCloudBackupById,
        restoreUserCloudBackupById,
        verifyUploadedUserBackupFile,
        restoreUploadedUserSnapshot,
        downloadUserCompleteZipBackup,
        resolveMediaUrl,
        activeMemberProfile,
        memberPermissions,
        canPerform,
        canSection,
        isRecordVisible,
        toast,
        dismissToast,
        showToast,
        activeWorkspaceOwnerUid,
        userWorkspaceLink,
        workspaceMembers,
        workspaceInvites,
        pendingInvitesForMe,
        activeWorkspaceMember,
        refreshFamilyWorkspaceState,
        inviteFamilyMember,
        acceptPendingInvite,
        revokeWorkspaceInviteById,
        updateWorkspaceMemberAccess,
        removeWorkspaceMemberByUid,
        switchActiveWorkspace,
        demoMode,
        enterDemoMode,
        exitDemoMode,
        resetDemoData,
        canUndo: undoMeta.count > 0,
        undoCount: undoMeta.count,
        latestUndoLabel: undoMeta.latestLabel,
        undoLastAction,
        pendingShortfallPrompt,
        confirmShortfallProceed,
        cancelShortfallProceed,
        saveBusinessProfile,
        deleteBusinessProfile,
        saveBusinessParty,
        settleBusinessParty,
        deleteBusinessParty,
        saveBusinessInventoryItem,
        deleteBusinessInventoryItem,
        saveCreditCard,
        deleteCreditCard,
        saveCreditCardTransaction,
        deleteCreditCardTransaction,
        payCreditCardBill,
        saveBudget,
        deleteBudget,
        importCsvStatementRows,
        saveOnboardingState,
        saveAiCoachFeedback,
        askAiCoach,
        vehicleAlertsCount,
        saveVehicle,
        adjustVehicleOdometer,
        deleteVehicle,
        saveVehicleTrip,
        deleteVehicleTrip,
        saveVehicleFuel,
        deleteVehicleFuel,
        saveVehicleMaintenance,
        makeVehicleService,
        deleteVehicleMaintenance,
        saveVehicleSchedule,
        deleteVehicleSchedule,
        saveVehicleDocument,
        deleteVehicleDocument,
        updateVehicleSettings,
        adminCloudUser,
        adminCloudSyncState,
        adminCloudLastSyncedAt,
        adminCloudSyncRevision,
        adminCloudInitialized,
        adminCloudError,
        adminCloudSkippedFiles,
        serverNeedsCloudHydration,
        connectAdminCloudSync,
        disconnectAdminCloudSync,
        syncAdminWorkspaceToCloudNow,
        restoreAdminWorkspaceFromCloud,
      }}
    >
      {children}
    </FinanceContext.Provider>
  );
};

export const useFinance = () => {
  const context = useContext(FinanceContext);
  if (!context) {
    throw new Error('useFinance must be used within a FinanceProvider');
  }
  return context;
};

export const useOptionalLanguage = (): LanguageCode => {
  const context = useContext(FinanceContext);
  return context?.language ?? 'en';
};
