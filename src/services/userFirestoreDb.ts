import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  orderBy,
  limit,
  FieldValue,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AuditLog,
  BackupHistoryEntry,
  BackupStatusSummary,
  BankAccount,
  BankTransferRecord,
  BudgetRule,
  BusinessInventoryItem,
  BusinessParty,
  BusinessProfile,
  BusinessRecord,
  Category,
  ChittiRecord,
  CreditCardPayment,
  CreditCardRecord,
  CreditCardTransaction,
  ExpenseRecord,
  FamilyFinanceDB,
  FamilyWorkspaceInvite,
  FamilyWorkspaceMember,
  IncomeRecord,
  LoanRecord,
  MoneyGivenRecord,
  RecurringReminder,
  RentalHouse,
  RentLeaseEntry,
  RestoreVerificationReport,
  SavingsGoal,
  UserWorkspaceLink,
  VehicleDocumentRecord,
  VehicleFuelLog,
  VehicleMaintenanceLog,
  VehicleProfile,
  VehicleServiceSchedule,
  VehicleTripRecord,
} from '../types/finance';
import {
  serializeBudget,
  serializeBusinessInventory,
  serializeBusinessParty,
  serializeBusinessProfile,
  serializeChitti,
  serializeCreditCard,
  serializeCreditCardPayment,
  serializeCreditCardTx,
  serializeRentLeaseEntry,
  serializeUserWorkspaceLink,
  serializeVehicle,
  serializeVehicleDocument,
  serializeVehicleFuelLog,
  serializeVehicleMaintenanceLog,
  serializeVehicleServiceSchedule,
  serializeVehicleTrip,
  serializeWorkspaceInvite,
  serializeWorkspaceMember,
} from './firestoreSerializers';
import { normalizeChittiRecord } from '../utils/chittiFinance';
import { DEFAULT_BRANDING, mergeBrandingWithDefaults } from '../utils/branding';
import { getISTDateString, getISTTimestamp } from '../utils/dateIST';
import {
  DEFAULT_BUSINESS_CATEGORIES,
  DEFAULT_DASHBOARD_CARDS,
  DEFAULT_HOUSEHOLD_CATEGORIES,
  ensureDbMigrations,
} from '../utils/migrations';
import { decryptPayload } from '../utils/localCrypto';
import {
  getMemoryCachedMediaDataUrl,
  getOfflineMediaItem,
  saveOfflineMediaItem,
} from '../utils/offlineDb';

export const FIRESTORE_ATTACHMENT_PREFIX = 'firestore-attachment://';
export const CHUNKED_ATTACHMENT_PREFIX = 'kutumba-chunked://v1:';
export const USER_BACKUP_RETENTION_COUNT = 30;
export const CLOUD_BACKUP_INLINE_MAX_BYTES = 750_000;
export const CLOUD_BACKUP_DRIVE_LOG_INLINE_MAX_BYTES = 580_000;
export const CLOUD_BACKUP_CHUNK_CHAR_LEN = 320_000;
const CLOUD_BACKUP_CHUNK_MAX_UTF8_BYTES = 420_000;
const CLOUD_BACKUP_MAX_CHUNKS = 500;
const MAX_SINGLE_ATT_DATAURL_LEN = 480_000;
const ATT_CHUNK_SLICE_LEN = 400_000;
const MAX_CHUNKED_RAW_DATAURL_LEN = 6_800_000; // ~5MB raw file encoded in base64 DataURL

const DEFAULT_FRESH_CATEGORIES: Category[] = DEFAULT_HOUSEHOLD_CATEGORIES;

export const USER_ROOT_KNOWN_KEY = '__userRoot__';

export interface UserWorkspaceLoadResult {
  db: FamilyFinanceDB;
  isNewAccount: boolean;
  knownDocKeys: Set<string>;
  lastAutoBackupDateIST: string | null;
}

export interface UserCloudBackupDoc {
  id: string;
  userId: string;
  fileName: string;
  createdAtIST: string;
  sizeBytes: number;
  checksumSha256: string;
  encrypted: boolean;
  verified: boolean;
  source: 'auto' | 'manual' | 'pre_restore';
  destination: 'firebase_cloud' | 'google_drive';
  status: 'success' | 'failed';
  error?: string;
  recordCounts?: RestoreVerificationReport['recordCounts'];
  snapshot?: Record<string, any>;
  snapshotChunked?: boolean;
  chunkCount?: number;
  chunkFormat?: string;
}

export interface UserCloudBackupChunkDoc {
  id: string;
  userId: string;
  backupId: string;
  chunkIndex: number;
  totalChunks: number;
  chunkSha256: string;
  payload: string;
}

/**
 * Generates a completely clean, independent ₹0 financial workspace
 * preserving every module, category, report, menu, and customizable setting.
 */
export function createFreshZeroDatabase(): FamilyFinanceDB {
  const nowIST = getISTTimestamp();
  return {
    version: 2,
    syncRevision: 1,
    lastUpdatedAt: nowIST,
    appliedMutationIds: [],
    syncConflicts: [],
    settings: {
      appTitle: DEFAULT_BRANDING.appName,
      branding: mergeBrandingWithDefaults(DEFAULT_BRANDING, DEFAULT_BRANDING.appName),
      modules: {
        credits: true,
        business: true,
        savings: true,
        loans: true,
        moneyGiven: true,
        rentalHouses: true,
        bankAccounts: true,
        reports: true,
        creditCards: true,
        budgets: true,
        calendar: true,
        aiCoach: true,
        vehicles: true,
        chitti: true,
      },
      dashboardCards: { ...DEFAULT_DASHBOARD_CARDS },
      moduleOrder: [
        'dashboard',
        'calendar',
        'rentalHouses',
        'expenses',
        'budgets',
        'credits',
        'creditCards',
        'bankAccounts',
        'vehicles',
        'business',
        'savings',
        'loans',
        'chitti',
        'moneyGiven',
        'reminders',
        'reports',
      ],
      businessCategories: [...DEFAULT_BUSINESS_CATEGORIES],
      deletedCategoryIds: [],
      workspaceMode: 'personal',
      themeAccent: 'emerald',
      autoLockMinutes: 0,
      securityQuestion: '',
      currency: 'INR',
      updatedAt: nowIST,
    },
    bankAccounts: [
      {
        id: 'acc-cash',
        name: 'Cash in Hand',
        accountType: 'cash',
        accountSubtype: 'Cash',
        accountStatus: 'Active',
        accountNumberMask: 'CASH WALLET',
        openingBalance: 0,
        currentBalance: 0,
        allowOverdraft: false,
        notes: 'Physical cash wallet',
        reconciliationHistory: [],
        updatedAt: nowIST,
      },
    ],
    bankTransfers: [],
    rentalHouses: [],
    rentLeaseEntries: [],
    incomes: [],
    expenses: [],
    recurringReminders: [],
    businessRecords: [],
    businessProfiles: [],
    businessParties: [],
    businessInventory: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    creditCards: [],
    creditCardTransactions: [],
    creditCardPayments: [],
    budgets: [],
    vehicles: [],
    vehicleTrips: [],
    vehicleFuelLogs: [],
    vehicleMaintenanceLogs: [],
    vehicleServiceSchedules: [],
    vehicleDocuments: [],
    chittis: [],
    categories: DEFAULT_FRESH_CATEGORIES.map((c) => ({ ...c })),
    auditLogs: [],
  };
}

function toSafeId(raw: string | undefined, fallbackPrefix: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 128);
  return cleaned.length >= 1 ? cleaned : `${fallbackPrefix}-${Date.now()}`;
}

function clampStr(value: unknown, maxLen: number, fallback: string = ''): string {
  const s = value === undefined || value === null ? fallback : String(value);
  return s.slice(0, maxLen);
}

function optStr(value: unknown, maxLen: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  const s = String(value);
  return s.slice(0, maxLen);
}

function finiteNum(value: unknown, fallback: number = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function nonNegNum(value: unknown, fallback: number = 0): number {
  const n = finiteNum(value, fallback);
  return n < 0 ? 0 : n;
}

function isFieldValue(val: unknown): val is FieldValue {
  return (
    Boolean(val) &&
    typeof val === 'object' &&
    ('_methodName' in (val as any) || (val as any).constructor?.name === 'FieldValue')
  );
}

function stripUndefined<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (isFieldValue(input)) return input;
  if (Array.isArray(input)) {
    return input.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(input as Record<string, any>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return input;
}

function canonicalStringify(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalStringify(v)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>)
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort();
    return `{${keys
      .map((k) => `${JSON.stringify(k)}:${canonicalStringify((value as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return 'null';
}

export async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback hash if SubtleCrypto is unavailable in test runner
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16)}`;
}

// --- STRICT BLUEPRINT SERIALIZERS ---

function serializeSettingsDoc(uid: string, financeDb: FamilyFinanceDB) {
  const s = financeDb.settings;
  const validLangs = ['en', 'kn', 'ta', 'te', 'ml', 'hi'];
  return stripUndefined({
    userId: uid,
    appTitle: clampStr(s.appTitle || DEFAULT_BRANDING.appName, 80, DEFAULT_BRANDING.appName),
    branding: mergeBrandingWithDefaults(s.branding, s.appTitle),
    modules: { ...s.modules },
    dashboardCards: { ...DEFAULT_DASHBOARD_CARDS, ...(s.dashboardCards || {}) },
    moduleOrder: Array.isArray(s.moduleOrder) ? s.moduleOrder.slice(0, 20).map((m) => String(m)) : [],
    businessCategories: Array.isArray(s.businessCategories)
      ? s.businessCategories.slice(0, 100).map((c) => String(c))
      : [...DEFAULT_BUSINESS_CATEGORIES],
    businessNames: Array.isArray(s.businessNames)
      ? s.businessNames.slice(0, 50).map((b) => String(b))
      : undefined,
    deletedCategoryIds: Array.isArray(s.deletedCategoryIds)
      ? s.deletedCategoryIds.slice(0, 200).map((id) => String(id))
      : undefined,
    workspaceMode: s.workspaceMode === 'family' ? 'family' : 'personal',
    themeAccent:
      s.themeAccent === 'emerald' ||
      s.themeAccent === 'teal' ||
      s.themeAccent === 'gold' ||
      s.themeAccent === 'sapphire'
        ? s.themeAccent
        : undefined,
    language: s.language && validLangs.includes(s.language) ? s.language : undefined,
    familyMembers: Array.isArray(s.familyMembers) ? s.familyMembers.slice(0, 30) : undefined,
    activeMemberName: optStr(s.activeMemberName, 80),
    categories: (financeDb.categories || []).slice(0, 100),
    autoLockMinutes: finiteNum(s.autoLockMinutes, 0),
    currency: clampStr(s.currency || 'INR', 10, 'INR'),
    onboarding: s.onboarding || undefined,
    aiCoachFeedback: Array.isArray(s.aiCoachFeedback) ? s.aiCoachFeedback.slice(0, 100) : undefined,
    vehicleSettings: s.vehicleSettings || undefined,
    appliedMutationIds: (financeDb.appliedMutationIds || []).slice(-500).map((m) => String(m)),
    syncConflicts: (financeDb.syncConflicts || []).slice(0, 50),
  });
}

function serializeBankAccount(uid: string, acc: BankAccount) {
  const validSubtypes = ['Savings', 'Current', 'Joint', 'Cash', 'UPI'];
  const validAcctStatuses = ['Active', 'Inactive'];
  return stripUndefined({
    id: toSafeId(acc.id, 'acc'),
    userId: uid,
    name: clampStr(acc.name || 'Bank Account', 120, 'Bank Account'),
    accountType: acc.accountType === 'cash' ? 'cash' : 'bank',
    accountSubtype:
      acc.accountSubtype && validSubtypes.includes(acc.accountSubtype) ? acc.accountSubtype : undefined,
    nickname: optStr(acc.nickname, 80),
    accountHolder: optStr(acc.accountHolder, 120),
    accountStatus:
      acc.accountStatus && validAcctStatuses.includes(acc.accountStatus) ? acc.accountStatus : undefined,
    accountNumberMask: optStr(acc.accountNumberMask, 40),
    openingBalance: acc.openingBalance !== undefined ? finiteNum(acc.openingBalance, 0) : undefined,
    openingBalanceDate: optStr(acc.openingBalanceDate, 30),
    currentBalance: finiteNum(acc.currentBalance, 0),
    allowOverdraft: acc.allowOverdraft !== undefined ? Boolean(acc.allowOverdraft) : undefined,
    lastReconciledAt: optStr(acc.lastReconciledAt, 40),
    lastReconciledBalance:
      acc.lastReconciledBalance !== undefined ? finiteNum(acc.lastReconciledBalance, 0) : undefined,
    reconciliationHistory: Array.isArray(acc.reconciliationHistory)
      ? acc.reconciliationHistory.slice(0, 100)
      : [],
    notes: optStr(acc.notes, 1000),
    clientUpdatedAt: optStr(acc.updatedAt, 40),
  });
}

function serializeBankTransfer(uid: string, tr: BankTransferRecord) {
  return stripUndefined({
    id: toSafeId(tr.id, 'tr'),
    userId: uid,
    date: clampStr(tr.date || getISTDateString(), 20),
    fromAccountId: clampStr(tr.fromAccountId || 'acc-sbi', 128),
    toAccountId: clampStr(tr.toAccountId || 'acc-cash', 128),
    amount: Math.max(0.01, finiteNum(tr.amount, 0.01)),
    paymentMethod: optStr(tr.paymentMethod, 60),
    notes: optStr(tr.notes, 1000),
    enteredBy: optStr(tr.enteredBy, 80),
    visibility: tr.visibility === 'personal' ? 'personal' : tr.visibility === 'family' ? 'family' : undefined,
    ownerMemberId: optStr(tr.ownerMemberId, 128),
    clientUpdatedAt: optStr(tr.updatedAt, 40),
  });
}

function serializeRentalHouse(uid: string, h: RentalHouse) {
  const validRentStatuses = ['paid', 'received', 'pending', 'overdue', 'partial'];
  return stripUndefined({
    id: toSafeId(h.id, 'house'),
    userId: uid,
    name: clampStr(h.name || 'Rental House', 120, 'Rental House'),
    address: optStr(h.address, 300),
    tenantName: optStr(h.tenantName, 120),
    tenantContact: optStr(h.tenantContact, 40),
    monthlyRent: nonNegNum(h.monthlyRent, 0),
    rentDueDate: h.rentDueDate !== undefined ? finiteNum(h.rentDueDate, 5) : undefined,
    rentStatus: validRentStatuses.includes(h.rentStatus) ? h.rentStatus : 'pending',
    rentPaymentDate: optStr(h.rentPaymentDate, 40),
    bescomAccountNumber: optStr(h.bescomAccountNumber, 60),
    bescomAmount: h.bescomAmount !== undefined ? nonNegNum(h.bescomAmount, 0) : undefined,
    bescomDueDate: optStr(h.bescomDueDate, 40),
    bescomStatus: h.bescomStatus === 'paid' ? 'paid' : 'unpaid',
    bescomPaymentDate: optStr(h.bescomPaymentDate, 40),
    otherCharges: h.otherCharges !== undefined ? finiteNum(h.otherCharges, 0) : undefined,
    otherChargesNotes: optStr(h.otherChargesNotes, 500),
    monthlyRecords: h.monthlyRecords || {},
    notes: optStr(h.notes, 1000),
    photos: Array.isArray(h.photos) ? h.photos.slice(0, 30) : [],
    paymentHistory: Array.isArray(h.paymentHistory) ? h.paymentHistory.slice(0, 300) : [],
    clientUpdatedAt: optStr(h.updatedAt, 40),
  });
}

function serializeIncome(uid: string, inc: IncomeRecord) {
  return stripUndefined({
    id: toSafeId(inc.id, 'inc'),
    userId: uid,
    date: clampStr(inc.date || getISTDateString(), 20),
    amount: nonNegNum(inc.amount, 0),
    source: clampStr(inc.source || 'Income', 120),
    category: clampStr(inc.category || inc.source || 'Income', 120),
    bankAccountId: optStr(inc.bankAccountId, 128),
    paymentMethod: optStr(inc.paymentMethod, 60),
    description: optStr(inc.description, 500),
    receivedBy: optStr(inc.receivedBy, 80),
    isRecurring: inc.isRecurring !== undefined ? Boolean(inc.isRecurring) : undefined,
    incomeStatus: inc.incomeStatus === 'expected' ? 'expected' : inc.incomeStatus === 'received' ? 'received' : undefined,
    notes: optStr(inc.notes, 1000),
    receiptUrl: optStr(inc.receiptUrl, 500),
    visibility: inc.visibility === 'personal' ? 'personal' : inc.visibility === 'family' ? 'family' : undefined,
    ownerMemberId: optStr(inc.ownerMemberId, 128),
    clientUpdatedAt: optStr(inc.updatedAt, 40),
  });
}

function serializeExpense(uid: string, exp: ExpenseRecord) {
  const validStatuses = ['paid', 'received', 'pending', 'overdue', 'partial'];
  return stripUndefined({
    id: toSafeId(exp.id, 'exp'),
    userId: uid,
    date: clampStr(exp.date || getISTDateString(), 20),
    categoryId: clampStr(exp.categoryId || 'cat-other-expense', 128),
    categoryName: clampStr(exp.categoryName || 'Household Expense', 120),
    subcategory: optStr(exp.subcategory, 120),
    amount: nonNegNum(exp.amount, 0),
    bankAccountId: optStr(exp.bankAccountId, 128),
    paymentMethod: optStr(exp.paymentMethod, 60),
    expenseScope: exp.expenseScope === 'monthly' ? 'monthly' : 'daily',
    payee: optStr(exp.payee, 120),
    description: optStr(exp.description, 500),
    enteredBy: optStr(exp.enteredBy, 80),
    paymentStatus: validStatuses.includes(exp.paymentStatus) ? exp.paymentStatus : 'paid',
    dueDate: optStr(exp.dueDate, 20),
    isRecurring: Boolean(exp.isRecurring),
    isFixed: Boolean(exp.isFixed),
    receiptUrl: optStr(exp.receiptUrl, 500),
    notes: optStr(exp.notes, 1000),
    visibility: exp.visibility === 'personal' ? 'personal' : exp.visibility === 'family' ? 'family' : undefined,
    ownerMemberId: optStr(exp.ownerMemberId, 128),
    vehicleId: optStr(exp.vehicleId, 128),
    vehicleSourceType:
      exp.vehicleSourceType === 'fuel' ||
      exp.vehicleSourceType === 'maintenance' ||
      exp.vehicleSourceType === 'document'
        ? exp.vehicleSourceType
        : undefined,
    vehicleSourceId: optStr(exp.vehicleSourceId, 128),
    clientUpdatedAt: optStr(exp.updatedAt, 40),
  });
}

function serializeBusinessRecord(uid: string, biz: BusinessRecord) {
  return stripUndefined({
    id: toSafeId(biz.id, 'biz'),
    userId: uid,
    date: clampStr(biz.date || getISTDateString(), 20),
    businessId: optStr(biz.businessId, 128),
    businessName: optStr(biz.businessName, 120),
    entryType:
      biz.entryType === 'income' || biz.entryType === 'expense' ? biz.entryType : 'settlement',
    transferDirection:
      biz.transferDirection === 'owner_contribution' || biz.transferDirection === 'owner_withdrawal'
        ? biz.transferDirection
        : undefined,
    sourceName: clampStr(biz.sourceName || 'Business', 120),
    category: optStr(biz.category, 120),
    partyId: optStr(biz.partyId, 128),
    partyName: optStr(biz.partyName, 120),
    quantity: biz.quantity !== undefined ? finiteNum(biz.quantity, 0) : undefined,
    unitPrice: biz.unitPrice !== undefined ? finiteNum(biz.unitPrice, 0) : undefined,
    grossSales: finiteNum(biz.grossSales, 0),
    otherIncome: biz.otherIncome !== undefined ? finiteNum(biz.otherIncome, 0) : undefined,
    platformCommission:
      biz.platformCommission !== undefined ? finiteNum(biz.platformCommission, 0) : undefined,
    advertisingExpenses:
      biz.advertisingExpenses !== undefined ? finiteNum(biz.advertisingExpenses, 0) : undefined,
    groceryDeductions:
      biz.groceryDeductions !== undefined ? finiteNum(biz.groceryDeductions, 0) : undefined,
    otherExpenses: biz.otherExpenses !== undefined ? finiteNum(biz.otherExpenses, 0) : undefined,
    customFields: Array.isArray(biz.customFields) ? biz.customFields.slice(0, 50) : [],
    netSettlement: finiteNum(biz.netSettlement, 0),
    actualBankReceived: finiteNum(biz.actualBankReceived, 0),
    pendingPayout: finiteNum(biz.pendingPayout, 0),
    paymentStatus: biz.paymentStatus === 'pending' ? 'pending' : 'paid',
    paymentMethod: optStr(biz.paymentMethod, 60),
    settlementDate: optStr(biz.settlementDate, 20),
    bankAccountId: optStr(biz.bankAccountId, 128),
    notes: optStr(biz.notes, 1000),
    receiptUrl: optStr(biz.receiptUrl, 500),
    visibility: biz.visibility === 'personal' ? 'personal' : biz.visibility === 'family' ? 'family' : undefined,
    ownerMemberId: optStr(biz.ownerMemberId, 128),
    clientUpdatedAt: optStr(biz.updatedAt, 40),
  });
}

function serializeSavingsGoal(uid: string, sav: SavingsGoal) {
  return stripUndefined({
    id: toSafeId(sav.id, 'sav'),
    userId: uid,
    name: clampStr(sav.name || 'Savings Goal', 120, 'Savings Goal'),
    investmentType: optStr(sav.investmentType, 80),
    goalCategory:
      sav.goalCategory === 'debt_repayment' || sav.goalCategory === 'savings'
        ? sav.goalCategory
        : undefined,
    linkedLoanId: optStr(sav.linkedLoanId, 128),
    goldGrams: sav.goldGrams !== undefined ? finiteNum(sav.goldGrams, 0) : undefined,
    targetAmount: nonNegNum(sav.targetAmount, 0),
    currentAmount: nonNegNum(sav.currentAmount, 0),
    startDate: optStr(sav.startDate, 20),
    targetDate: optStr(sav.targetDate, 20),
    notes: optStr(sav.notes, 1000),
    bankAccountId: optStr(sav.bankAccountId, 128),
    depositHistory: Array.isArray(sav.depositHistory) ? sav.depositHistory.slice(0, 300) : [],
    visibility: sav.visibility === 'personal' ? 'personal' : sav.visibility === 'family' ? 'family' : undefined,
    ownerMemberId: optStr(sav.ownerMemberId, 128),
    clientUpdatedAt: optStr(sav.updatedAt, 40),
  });
}

function serializeLoan(uid: string, loan: LoanRecord) {
  return stripUndefined({
    id: toSafeId(loan.id, 'loan'),
    userId: uid,
    name: clampStr(loan.name || 'Loan', 120, 'Loan'),
    lender: clampStr(loan.lender || '', 120, ''),
    originalAmount: nonNegNum(loan.originalAmount, 0),
    interestRate: loan.interestRate !== undefined ? finiteNum(loan.interestRate, 0) : undefined,
    emiAmount: nonNegNum(loan.emiAmount, 0),
    paymentDueDate: loan.paymentDueDate !== undefined ? finiteNum(loan.paymentDueDate, 5) : undefined,
    startDate: optStr(loan.startDate, 20),
    amountPaid: nonNegNum(loan.amountPaid, 0),
    remainingBalance: nonNegNum(loan.remainingBalance, 0),
    notes: optStr(loan.notes, 1000),
    bankAccountId: optStr(loan.bankAccountId, 128),
    paymentHistory: Array.isArray(loan.paymentHistory) ? loan.paymentHistory.slice(0, 300) : [],
    visibility: loan.visibility === 'personal' ? 'personal' : loan.visibility === 'family' ? 'family' : undefined,
    ownerMemberId: optStr(loan.ownerMemberId, 128),
    clientUpdatedAt: optStr(loan.updatedAt, 40),
  });
}

function serializeMoneyGiven(uid: string, mg: MoneyGivenRecord) {
  const validStatuses = ['pending', 'partial', 'returned'];
  return stripUndefined({
    id: toSafeId(mg.id, 'mg'),
    userId: uid,
    direction: mg.direction === 'borrowed' ? 'borrowed' : mg.direction === 'given' ? 'given' : undefined,
    personName: clampStr(mg.personName || 'Contact', 120, 'Contact'),
    contact: optStr(mg.contact, 60),
    amountGiven: nonNegNum(mg.amountGiven, 0),
    dateGiven: optStr(mg.dateGiven, 20),
    expectedReturnDate: optStr(mg.expectedReturnDate, 20),
    amountReturned: nonNegNum(mg.amountReturned, 0),
    remainingAmount: nonNegNum(mg.remainingAmount, 0),
    status: validStatuses.includes(mg.status) ? mg.status : 'pending',
    linkedAccountId: optStr(mg.linkedAccountId, 128),
    affectAccountOnCreate:
      mg.affectAccountOnCreate !== undefined ? Boolean(mg.affectAccountOnCreate) : undefined,
    splitDetails: mg.splitDetails || undefined,
    notes: optStr(mg.notes, 1000),
    returnHistory: Array.isArray(mg.returnHistory) ? mg.returnHistory.slice(0, 200) : [],
    visibility: mg.visibility === 'personal' ? 'personal' : mg.visibility === 'family' ? 'family' : undefined,
    ownerMemberId: optStr(mg.ownerMemberId, 128),
    clientUpdatedAt: optStr(mg.updatedAt, 40),
  });
}

function serializeReminder(uid: string, rem: RecurringReminder) {
  const validFreq = ['this_month', 'monthly', 'quarterly', 'annual', 'one-time'];
  const validStatus = ['paid', 'received', 'pending', 'overdue', 'partial'];
  const validRelTypes = ['house_rent', 'house_bescom', 'household_expense', 'money_given', 'custom'];
  return stripUndefined({
    id: toSafeId(rem.id, 'rem'),
    userId: uid,
    title: clampStr(rem.title || 'Reminder', 160, 'Reminder'),
    amount: nonNegNum(rem.amount, 0),
    dueDate: clampStr(rem.dueDate || getISTDateString(), 20),
    frequency: validFreq.includes(rem.frequency) ? rem.frequency : 'monthly',
    reminderDaysBefore:
      rem.reminderDaysBefore !== undefined ? finiteNum(rem.reminderDaysBefore, 1) : undefined,
    reminderTime: optStr(rem.reminderTime, 10),
    reminderMessage: optStr(rem.reminderMessage, 300),
    status: validStatus.includes(rem.status) ? rem.status : 'pending',
    paused: rem.paused !== undefined ? Boolean(rem.paused) : undefined,
    category: optStr(rem.category, 80),
    relatedType: rem.relatedType && validRelTypes.includes(rem.relatedType) ? rem.relatedType : undefined,
    relatedId: optStr(rem.relatedId, 128),
    visibility: rem.visibility === 'personal' ? 'personal' : rem.visibility === 'family' ? 'family' : undefined,
    ownerMemberId: optStr(rem.ownerMemberId, 128),
    clientUpdatedAt: optStr(rem.updatedAt, 40),
  });
}

function serializeAuditLog(uid: string, log: AuditLog) {
  const validActions = ['create', 'update', 'delete', 'settings', 'auth', 'backup'];
  return stripUndefined({
    id: toSafeId(log.id, 'log'),
    userId: uid,
    timestamp: clampStr(log.timestamp || getISTTimestamp(), 40),
    action: validActions.includes(log.action) ? log.action : 'update',
    entity: clampStr(log.entity || 'Database', 100),
    details: clampStr(log.details || '', 500),
    user: clampStr(log.user || 'User', 120),
  });
}

function stripFirestoreMetaFields<T extends Record<string, any>>(docData: T): T {
  const copy: Record<string, any> = { ...docData };
  const clientUpdated = copy.clientUpdatedAt;
  delete copy.userId;
  delete copy.createdAt;
  delete copy.updatedAt;
  delete copy.clientUpdatedAt;
  if (clientUpdated && !copy.updatedAt) {
    copy.updatedAt = clientUpdated;
  }
  return copy as T;
}

// --- BATCH EXECUTION HELPER ---

export type BatchOp =
  | { kind: 'set'; path: string; data: Record<string, any> }
  | { kind: 'update'; path: string; data: Record<string, any> }
  | { kind: 'delete'; path: string };

async function commitBatchOps(ops: BatchOp[]): Promise<void> {
  if (ops.length === 0) return;
  const CHUNK_SIZE = 420;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      const ref = doc(db, op.path);
      if (op.kind === 'set') {
        batch.set(ref, op.data);
      } else if (op.kind === 'update') {
        batch.update(ref, op.data);
      } else {
        batch.delete(ref);
      }
    }
    try {
      await batch.commit();
    } catch (err: any) {
      const code = String(err?.code || '').toLowerCase();
      const msgLower = String(err?.message || '').toLowerCase();
      const isAuthOrPerm =
        code.includes('permission-denied') ||
        code.includes('unauthenticated') ||
        msgLower.includes('permission') ||
        msgLower.includes('insufficient') ||
        msgLower.includes('unauthenticated');
      if (isAuthOrPerm && auth.currentUser) {
        try {
          await auth.currentUser.getIdToken(true);
          const retryBatch = writeBatch(db);
          for (const op of chunk) {
            const ref = doc(db, op.path);
            if (op.kind === 'set') {
              retryBatch.set(ref, op.data);
            } else if (op.kind === 'update') {
              retryBatch.update(ref, op.data);
            } else {
              retryBatch.delete(ref);
            }
          }
          await retryBatch.commit();
          continue;
        } catch {
          // Fall through to structured error reporting with the original context
        }
      }
      const specificOp =
        chunk.find(
          (op) =>
            !/^users\/[^/]+$/.test(op.path) &&
            !op.path.endsWith('/finance/settings') &&
            !/\/auditLogs\/[^/]+$/.test(op.path)
        ) ||
        chunk.find((op) => !/^users\/[^/]+$/.test(op.path)) ||
        chunk[0];
      const opType =
        specificOp.kind === 'set'
          ? OperationType.CREATE
          : specificOp.kind === 'update'
            ? OperationType.UPDATE
            : OperationType.DELETE;
      handleFirestoreError(err, opType, specificOp.path);
    }
  }
}

// --- LOAD OR INITIALIZE FRESH WORKSPACE ---

async function queryUserSubcollection(uid: string, subcol: string) {
  const colPath = `users/${uid}/${subcol}`;
  try {
    const q = query(collection(db, colPath), where('userId', '==', uid));
    return await getDocs(q);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export function formatWorkspaceErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  let message = raw;
  let path = '';
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.error === 'string') {
      message = parsed.error;
      path = parsed.path ? ` (${parsed.path})` : '';
    }
  } catch {
    // Plain error message
  }
  const lower = message.toLowerCase();
  if (lower.includes('quota exceeded') || lower.includes('resource-exhausted')) {
    return 'Daily cloud database quota has been reached for today. Your local data remains safe and will sync automatically when quota resets.';
  }
  if (lower.includes('permission') || lower.includes('insufficient')) {
    return `Cloud database permission check failed${path}. Please verify you are signed in to the matching account and retry.`;
  }
  if (lower.includes('client is offline') || lower.includes('unavailable') || lower.includes('network')) {
    return 'Unable to reach the cloud database right now. Check your internet connection and retry.';
  }
  return message || 'Failed to load your private financial workspace.';
}

export function mapFirebaseAuthError(
  err: any,
  flow: 'google' | 'email' = 'google',
  hostname?: string
): string {
  const code = String(err?.code || '');
  if (code === 'auth/popup-blocked') {
    return 'Sign-in popup was blocked by your browser. Allow popups for this site or use Redirect Sign-In.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in popup was closed before completing sign-in. Please select your Google account again or try Redirect Sign-In.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Previous Google sign-in popup was cancelled because another sign-in request started. Please retry or try Redirect Sign-In.';
  }
  if (code === 'auth/redirect-cancelled-by-user' || code === 'auth/user-cancelled') {
    return 'Google sign-in was cancelled before completing authorization. Please try again when ready.';
  }
  if (code === 'auth/unauthorized-domain') {
    const host =
      hostname ||
      (typeof window !== 'undefined' && window.location?.hostname
        ? window.location.hostname
        : 'this domain');
    return `Domain "${host}" is not authorized in Firebase Authentication. Add "${host}" in Firebase Console -> Authentication -> Settings -> Authorized domains (and ensure "https://${host}" is listed in Google Cloud OAuth Authorized JavaScript origins).`;
  }
  if (code === 'auth/operation-not-allowed') {
    if (flow === 'google') {
      return 'Google Sign-In is not enabled in Firebase Console (Authentication -> Sign-in method -> Google).';
    }
    return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password). Use "Continue with Google" or enable Email/Password in Firebase Console.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account already exists with this email using a different sign-in method.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Google/Firebase authentication. Check your internet connection and retry.';
  }
  if (
    code === 'auth/web-storage-unsupported' ||
    code === 'auth/operation-not-supported-in-this-environment'
  ) {
    return 'Browser storage or cookies required for Google Sign-In are blocked. Enable cookies/site data, open in a regular browser tab, or try Redirect Sign-In.';
  }
  if (code === 'auth/user-disabled') {
    return 'This user account has been disabled in Firebase Authentication.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many sign-in attempts. Please wait a moment and try again.';
  }
  if (code === 'auth/internal-error') {
    return 'Google Sign-In encountered a browser popup/session error. Please retry, allow third-party popups, or try Redirect Sign-In.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Switch to "Sign In" or use Google Sign-In.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Invalid email or password. Please verify and try again.';
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6 characters.';
  }
  if (code === 'auth/invalid-email' || code === 'auth/missing-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/expired-action-code' || code === 'auth/invalid-action-code') {
    return 'This verification or password reset link has expired or already been used. Request a new link.';
  }
  if (!code && err?.message) {
    return formatWorkspaceErrorMessage(err);
  }
  return err?.message || 'Authentication failed. Please try again.';
}

const verifiedUserRootsCache = new Set<string>();

export function clearVerifiedUserRootCache(uid?: string): void {
  if (uid) {
    verifiedUserRootsCache.delete(uid);
  } else {
    verifiedUserRootsCache.clear();
  }
}

const LEGACY_USER_ROOT_KEYS = [
  'email',
  'displayName',
  'uid',
  'lastSyncedAt',
  'lastUpdatedAt',
  'schemaVersion',
  'photoURL',
] as const;

async function healUserWorkspaceRootDoc(params: {
  uid: string;
  wsData: Record<string, any>;
  email?: string | null;
  displayName?: string | null;
}): Promise<boolean> {
  const { uid, wsData, email, displayName } = params;
  const userDocPath = `users/${uid}`;
  const legacyKeysToRemove = LEGACY_USER_ROOT_KEYS.filter((k) => k in wsData);
  const missingCreatedAt =
    !wsData.createdAt || typeof (wsData.createdAt as any)?.toMillis !== 'function';
  const needsRepair =
    legacyKeysToRemove.length > 0 ||
    missingCreatedAt ||
    wsData.userId !== uid ||
    wsData.role !== 'user' ||
    typeof wsData.syncRevision !== 'number' ||
    wsData.syncRevision < 1;

  if (!needsRepair) {
    verifiedUserRootsCache.add(uid);
    return true;
  }

  const cleanupOps: BatchOp[] = [];
  if ('email' in wsData || 'displayName' in wsData) {
    const profilePath = `users/${uid}/private/profile`;
    try {
      const profileSnap = await getDoc(doc(db, profilePath));
      if (!profileSnap.exists()) {
        cleanupOps.push({
          kind: 'set',
          path: profilePath,
          data: stripUndefined({
            userId: uid,
            email: clampStr(wsData.email || email || `${uid}@kutumba.local`, 254),
            displayName: optStr(
              wsData.displayName || displayName || email?.split('@')[0] || 'User',
              120
            ),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        });
      }
    } catch {
      // Non-fatal: continue with root cleanup
    }
  }

  const rootPatch: Record<string, any> = {
    userId: uid,
    role: 'user',
    syncRevision: Math.max(1, finiteNum(wsData.syncRevision, 1)),
    updatedAt: serverTimestamp(),
  };
  if (missingCreatedAt) {
    rootPatch.createdAt = serverTimestamp();
  }
  for (const key of legacyKeysToRemove) {
    rootPatch[key] = deleteField();
  }
  cleanupOps.push({
    kind: 'update',
    path: userDocPath,
    data: rootPatch,
  });

  await commitBatchOps(cleanupOps);
  verifiedUserRootsCache.add(uid);
  return true;
}

async function ensureUserWorkspaceRootReady(params: {
  uid: string;
  email?: string | null;
  displayName?: string | null;
}): Promise<void> {
  const { uid, email, displayName } = params;
  const authUid = await ensureAuthenticatedWorkspaceUser(uid);
  if (authUid !== uid) {
    throw new Error('Only the workspace owner can create cloud backup snapshots.');
  }
  const userDocPath = `users/${uid}`;
  let workspaceSnap;
  try {
    workspaceSnap = await getDoc(doc(db, userDocPath));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userDocPath);
  }

  if (!workspaceSnap.exists()) {
    await commitBatchOps([
      {
        kind: 'set',
        path: userDocPath,
        data: {
          userId: uid,
          role: 'user',
          syncRevision: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
    ]);
    verifiedUserRootsCache.add(uid);
    return;
  }

  await healUserWorkspaceRootDoc({
    uid,
    wsData: workspaceSnap.data() || {},
    email,
    displayName,
  });
}

async function ensureAuthenticatedWorkspaceUser(workspaceUid: string): Promise<string> {
  if (typeof (auth as any).authStateReady === 'function') {
    await (auth as any).authStateReady();
  }
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error(
      'Cloud database permission check failed (not signed in). Please sign in with your Email or Google account.'
    );
  }
  try {
    await currentUser.getIdToken(false);
  } catch {
    try {
      await currentUser.getIdToken(true);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${workspaceUid}`);
    }
  }
  return currentUser.uid;
}

export async function loadOrInitializeUserWorkspace(params: {
  uid: string;
  email: string | null;
  displayName: string | null;
}): Promise<UserWorkspaceLoadResult> {
  const { uid, email, displayName } = params;
  const authUid = await ensureAuthenticatedWorkspaceUser(uid);
  const isSharedMemberAccess = authUid !== uid;
  const userDocPath = `users/${uid}`;
  let workspaceSnap;

  try {
    try {
      workspaceSnap = await getDocFromServer(doc(db, userDocPath));
    } catch {
      workspaceSnap = await getDoc(doc(db, userDocPath));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userDocPath);
  }

  const knownDocKeys = new Set<string>();

  if (!workspaceSnap.exists()) {
    if (isSharedMemberAccess) {
      throw new Error('Shared family workspace could not be accessed or membership has been revoked.');
    }
    const freshDb = createFreshZeroDatabase();

    // Commit root workspace document first so subcollection security rules
    // (parentUserExists) succeed consistently across Standard & Enterprise Firestore.
    await commitBatchOps([
      {
        kind: 'set',
        path: userDocPath,
        data: {
          userId: uid,
          role: 'user',
          syncRevision: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
    ]);
    verifiedUserRootsCache.add(uid);

    const batchOps: BatchOp[] = [
      {
        kind: 'set',
        path: `users/${uid}/private/profile`,
        data: stripUndefined({
          userId: uid,
          email: clampStr(email || `${uid}@kutumba.local`, 254),
          displayName: optStr(displayName || email?.split('@')[0] || 'User', 120),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      },
      {
        kind: 'set',
        path: `users/${uid}/finance/settings`,
        data: {
          ...serializeSettingsDoc(uid, freshDb),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
    ];
    knownDocKeys.add('finance/settings');

    for (const acc of freshDb.bankAccounts) {
      const ser = serializeBankAccount(uid, acc);
      batchOps.push({
        kind: 'set',
        path: `users/${uid}/bankAccounts/${ser.id}`,
        data: {
          ...ser,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
      knownDocKeys.add(`bankAccounts/${ser.id}`);
    }

    await commitBatchOps(batchOps);
    knownDocKeys.add(USER_ROOT_KNOWN_KEY);

    return {
      db: freshDb,
      isNewAccount: true,
      knownDocKeys,
      lastAutoBackupDateIST: null,
    };
  }

  // Existing user workspace: load strictly this user's subcollections
  knownDocKeys.add(USER_ROOT_KNOWN_KEY);
  const wsData = workspaceSnap.data() || {};

  // Heal legacy root documents that stored PII or outdated schema fields directly on /users/{uid}
  if (!isSharedMemberAccess) {
    try {
      await healUserWorkspaceRootDoc({
        uid,
        wsData,
        email,
        displayName,
      });
    } catch {
      // Non-fatal here: backup/sync paths re-verify root before writing
    }
  }

  const settingsPath = `users/${uid}/finance/settings`;
  let settingsSnap;
  try {
    settingsSnap = await getDoc(doc(db, settingsPath));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, settingsPath);
  }
  if (settingsSnap.exists()) {
    knownDocKeys.add('finance/settings');
  }

  const safeQuery = (subcol: string) =>
    isSharedMemberAccess
      ? queryUserSubcollection(uid, subcol).catch(() => ({ forEach: () => {} } as any))
      : queryUserSubcollection(uid, subcol);

  const [
    bankSnap,
    bankTransfersSnap,
    housesSnap,
    rentLeaseSnap,
    incomesSnap,
    expensesSnap,
    businessSnap,
    businessProfilesSnap,
    businessPartiesSnap,
    businessInventorySnap,
    savingsSnap,
    loansSnap,
    moneyGivenSnap,
    creditCardsSnap,
    creditCardTxSnap,
    creditCardPaySnap,
    budgetsSnap,
    vehiclesSnap,
    vehicleTripsSnap,
    vehicleFuelSnap,
    vehicleMaintSnap,
    vehicleSchedSnap,
    vehicleDocsSnap,
    chittisSnap,
    remindersSnap,
    auditSnap,
  ] = await Promise.all([
    safeQuery('bankAccounts'),
    queryUserSubcollection(uid, 'bankTransfers').catch(() => ({ forEach: () => {} } as any)),
    safeQuery('rentalHouses'),
    queryUserSubcollection(uid, 'rentLeaseEntries').catch(() => ({ forEach: () => {} } as any)),
    safeQuery('incomes'),
    safeQuery('expenses'),
    safeQuery('businessRecords'),
    queryUserSubcollection(uid, 'businessProfiles').catch(() => ({ forEach: () => {} } as any)),
    queryUserSubcollection(uid, 'businessParties').catch(() => ({ forEach: () => {} } as any)),
    queryUserSubcollection(uid, 'businessInventory').catch(() => ({ forEach: () => {} } as any)),
    safeQuery('savingsGoals'),
    safeQuery('loans'),
    safeQuery('moneyGiven'),
    queryUserSubcollection(uid, 'creditCards').catch(() => ({ forEach: () => {} } as any)),
    queryUserSubcollection(uid, 'creditCardTransactions').catch(() => ({ forEach: () => {} } as any)),
    queryUserSubcollection(uid, 'creditCardPayments').catch(() => ({ forEach: () => {} } as any)),
    queryUserSubcollection(uid, 'budgets').catch(() => ({ forEach: () => {} } as any)),
    safeQuery('vehicles'),
    safeQuery('vehicleTrips'),
    safeQuery('vehicleFuelLogs'),
    safeQuery('vehicleMaintenanceLogs'),
    safeQuery('vehicleServiceSchedules'),
    safeQuery('vehicleDocuments'),
    safeQuery('chittis'),
    safeQuery('reminders'),
    (async () => {
      const path = `users/${uid}/auditLogs`;
      try {
        return await getDocs(
          query(
            collection(db, path),
            where('userId', '==', uid),
            orderBy('createdAt', 'desc'),
            limit(60)
          )
        );
      } catch (err) {
        try {
          return await getDocs(query(collection(db, path), where('userId', '==', uid), limit(60)));
        } catch (err2) {
          if (isSharedMemberAccess) {
            return { forEach: () => {} } as any;
          }
          handleFirestoreError(err2, OperationType.LIST, path);
        }
      }
    })(),
  ]);

  const base = createFreshZeroDatabase();
  const sData = settingsSnap.exists() ? settingsSnap.data() : null;

  const mapSnap = <T extends Record<string, any>>(
    snap: any,
    colName: string
  ): T[] => {
    const out: T[] = [];
    snap.forEach((d: any) => {
      knownDocKeys.add(`${colName}/${d.id}`);
      out.push(stripFirestoreMetaFields(d.data()) as T);
    });
    return out;
  };

  const reconstructed: FamilyFinanceDB = {
    ...base,
    syncRevision: finiteNum(wsData.syncRevision, 1),
    lastUpdatedAt: getISTTimestamp(),
    appliedMutationIds: Array.isArray(sData?.appliedMutationIds) ? sData.appliedMutationIds : [],
    syncConflicts: Array.isArray(sData?.syncConflicts) ? sData.syncConflicts : [],
    settings: sData
      ? {
          ...base.settings,
          appTitle: sData.appTitle || base.settings.appTitle,
          branding: mergeBrandingWithDefaults(sData.branding, sData.appTitle),
          modules: { ...base.settings.modules, ...(sData.modules || {}) },
          dashboardCards: { ...DEFAULT_DASHBOARD_CARDS, ...(sData.dashboardCards || {}) },
          moduleOrder: Array.isArray(sData.moduleOrder)
            ? sData.moduleOrder
            : base.settings.moduleOrder,
          businessCategories: Array.isArray(sData.businessCategories)
            ? sData.businessCategories
            : base.settings.businessCategories,
          businessNames: Array.isArray(sData.businessNames)
            ? sData.businessNames
            : base.settings.businessNames,
          deletedCategoryIds: Array.isArray(sData.deletedCategoryIds)
            ? sData.deletedCategoryIds
            : [],
          workspaceMode: sData.workspaceMode === 'family' ? 'family' : 'personal',
          themeAccent:
            sData.themeAccent === 'emerald' ||
            sData.themeAccent === 'teal' ||
            sData.themeAccent === 'gold' ||
            sData.themeAccent === 'sapphire'
              ? sData.themeAccent
              : 'emerald',
          language: sData.language || 'en',
          familyMembers: Array.isArray(sData.familyMembers)
            ? sData.familyMembers
            : base.settings.familyMembers,
          activeMemberName: sData.activeMemberName || base.settings.activeMemberName,
          autoLockMinutes: finiteNum(sData.autoLockMinutes, 0),
          currency: sData.currency || 'INR',
          onboarding: sData.onboarding || undefined,
          aiCoachFeedback: Array.isArray(sData.aiCoachFeedback) ? sData.aiCoachFeedback : [],
          vehicleSettings: sData.vehicleSettings || undefined,
        }
      : base.settings,
    categories:
      Array.isArray(sData?.categories) && sData.categories.length > 0
        ? sData.categories
        : base.categories,
    bankAccounts: mapSnap<BankAccount>(bankSnap, 'bankAccounts'),
    bankTransfers: mapSnap<BankTransferRecord>(bankTransfersSnap, 'bankTransfers'),
    rentalHouses: mapSnap<RentalHouse>(housesSnap, 'rentalHouses'),
    rentLeaseEntries: mapSnap<RentLeaseEntry>(rentLeaseSnap, 'rentLeaseEntries'),
    incomes: mapSnap<IncomeRecord>(incomesSnap, 'incomes'),
    expenses: mapSnap<ExpenseRecord>(expensesSnap, 'expenses'),
    businessRecords: mapSnap<BusinessRecord>(businessSnap, 'businessRecords'),
    businessProfiles: mapSnap<BusinessProfile>(businessProfilesSnap, 'businessProfiles'),
    businessParties: mapSnap<BusinessParty>(businessPartiesSnap, 'businessParties'),
    businessInventory: mapSnap<BusinessInventoryItem>(businessInventorySnap, 'businessInventory'),
    savingsGoals: mapSnap<SavingsGoal>(savingsSnap, 'savingsGoals'),
    loans: mapSnap<LoanRecord>(loansSnap, 'loans'),
    moneyGiven: mapSnap<MoneyGivenRecord>(moneyGivenSnap, 'moneyGiven'),
    creditCards: mapSnap<CreditCardRecord>(creditCardsSnap, 'creditCards'),
    creditCardTransactions: mapSnap<CreditCardTransaction>(creditCardTxSnap, 'creditCardTransactions'),
    creditCardPayments: mapSnap<CreditCardPayment>(creditCardPaySnap, 'creditCardPayments'),
    budgets: mapSnap<BudgetRule>(budgetsSnap, 'budgets'),
    vehicles: mapSnap<VehicleProfile>(vehiclesSnap, 'vehicles'),
    vehicleTrips: mapSnap<VehicleTripRecord>(vehicleTripsSnap, 'vehicleTrips'),
    vehicleFuelLogs: mapSnap<VehicleFuelLog>(vehicleFuelSnap, 'vehicleFuelLogs'),
    vehicleMaintenanceLogs: mapSnap<VehicleMaintenanceLog>(vehicleMaintSnap, 'vehicleMaintenanceLogs'),
    vehicleServiceSchedules: mapSnap<VehicleServiceSchedule>(vehicleSchedSnap, 'vehicleServiceSchedules'),
    vehicleDocuments: mapSnap<VehicleDocumentRecord>(vehicleDocsSnap, 'vehicleDocuments'),
    chittis: mapSnap<ChittiRecord>(chittisSnap, 'chittis').map((c) => normalizeChittiRecord(c)),
    recurringReminders: mapSnap<RecurringReminder>(remindersSnap, 'reminders'),
    auditLogs: mapSnap<AuditLog>(auditSnap, 'auditLogs'),
  };

  const migrated = ensureDbMigrations(reconstructed);
  return {
    db: migrated,
    isNewAccount: false,
    knownDocKeys,
    lastAutoBackupDateIST:
      typeof wsData.lastAutoBackupDateIST === 'string' ? wsData.lastAutoBackupDateIST : null,
  };
}

// --- DIFF & PERSIST MUTATIONS TO FIRESTORE ---

function diffEntityCollection<T extends { id: string }>(
  uid: string,
  colName: string,
  prevItems: T[],
  nextItems: T[],
  serializer: (uid: string, item: T) => Record<string, any>,
  knownDocKeys: Set<string>,
  ops: BatchOp[],
  pendingAddedKeys: string[],
  pendingDeletedKeys: string[],
  forceReplace: boolean,
  tsValue: unknown = serverTimestamp()
): void {
  const prevMap = new Map<string, Record<string, any>>();
  for (const item of prevItems) {
    const ser = serializer(uid, item);
    prevMap.set(ser.id, ser);
  }

  const nextMap = new Map<string, Record<string, any>>();
  for (const item of nextItems) {
    const ser = serializer(uid, item);
    nextMap.set(ser.id, ser);
  }

  // Creates & Updates
  for (const [id, nextSer] of nextMap.entries()) {
    const key = `${colName}/${id}`;
    const docPath = `users/${uid}/${colName}/${id}`;
    const prevSer = prevMap.get(id);
    const existsInFirestore = knownDocKeys.has(key);

    if (!existsInFirestore) {
      ops.push({
        kind: 'set',
        path: docPath,
        data: {
          ...nextSer,
          createdAt: tsValue,
          updatedAt: tsValue,
        },
      });
      pendingAddedKeys.push(key);
    } else if (
      forceReplace ||
      !prevSer ||
      canonicalStringify(prevSer) !== canonicalStringify(nextSer)
    ) {
      const updatePayload: Record<string, any> = { ...nextSer };
      delete updatePayload.id;
      delete updatePayload.userId;
      delete updatePayload.createdAt;
      updatePayload.updatedAt = tsValue;
      ops.push({
        kind: 'update',
        path: docPath,
        data: updatePayload,
      });
    }
  }

  // Deletes
  for (const id of prevMap.keys()) {
    if (!nextMap.has(id)) {
      const key = `${colName}/${id}`;
      ops.push({
        kind: 'delete',
        path: `users/${uid}/${colName}/${id}`,
      });
      pendingDeletedKeys.push(key);
    }
  }
}

export interface DiffBuildResult {
  rootBootstrapOp: BatchOp | null;
  ops: BatchOp[];
  nextRevision: number;
  pendingAddedKeys: string[];
  pendingDeletedKeys: string[];
}

export function buildUserWorkspaceDiffOps(params: {
  uid: string;
  prevDb: FamilyFinanceDB;
  nextDb: FamilyFinanceDB;
  knownDocKeys: Set<string>;
  newAuditLog?: AuditLog;
  forceReplaceAll?: boolean;
  timestampToken?: unknown;
}): DiffBuildResult {
  const {
    uid,
    prevDb,
    nextDb,
    knownDocKeys,
    newAuditLog,
    forceReplaceAll = false,
    timestampToken = serverTimestamp(),
  } = params;
  const ops: BatchOp[] = [];
  const pendingAddedKeys: string[] = [];
  const pendingDeletedKeys: string[] = [];
  const nextRevision = Math.max(1, finiteNum(nextDb.syncRevision, (prevDb.syncRevision || 1) + 1));

  let rootBootstrapOp: BatchOp | null = null;
  if (!knownDocKeys.has(USER_ROOT_KNOWN_KEY)) {
    rootBootstrapOp = {
      kind: 'set',
      path: `users/${uid}`,
      data: {
        userId: uid,
        role: 'user',
        syncRevision: nextRevision,
        createdAt: timestampToken,
        updatedAt: timestampToken,
      },
    };
  } else {
    ops.push({
      kind: 'update',
      path: `users/${uid}`,
      data: {
        syncRevision: nextRevision,
        updatedAt: timestampToken,
      },
    });
  }

  const prevSettings = serializeSettingsDoc(uid, prevDb);
  const nextSettings = serializeSettingsDoc(uid, nextDb);
  const settingsMissing = !knownDocKeys.has('finance/settings');
  if (settingsMissing) {
    ops.push({
      kind: 'set',
      path: `users/${uid}/finance/settings`,
      data: {
        ...nextSettings,
        createdAt: timestampToken,
        updatedAt: timestampToken,
      },
    });
    pendingAddedKeys.push('finance/settings');
  } else if (forceReplaceAll || canonicalStringify(prevSettings) !== canonicalStringify(nextSettings)) {
    const settingsUpdate: Record<string, any> = { ...nextSettings };
    delete settingsUpdate.userId;
    delete settingsUpdate.createdAt;
    settingsUpdate.updatedAt = timestampToken;
    ops.push({
      kind: 'update',
      path: `users/${uid}/finance/settings`,
      data: settingsUpdate,
    });
  }

  diffEntityCollection(uid, 'bankAccounts', prevDb.bankAccounts || [], nextDb.bankAccounts || [], serializeBankAccount, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'bankTransfers', prevDb.bankTransfers || [], nextDb.bankTransfers || [], serializeBankTransfer, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'rentalHouses', prevDb.rentalHouses || [], nextDb.rentalHouses || [], serializeRentalHouse, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'rentLeaseEntries', prevDb.rentLeaseEntries || [], nextDb.rentLeaseEntries || [], serializeRentLeaseEntry, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'incomes', prevDb.incomes || [], nextDb.incomes || [], serializeIncome, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'expenses', prevDb.expenses || [], nextDb.expenses || [], serializeExpense, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'businessRecords', prevDb.businessRecords || [], nextDb.businessRecords || [], serializeBusinessRecord, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'businessProfiles', prevDb.businessProfiles || [], nextDb.businessProfiles || [], serializeBusinessProfile, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'businessParties', prevDb.businessParties || [], nextDb.businessParties || [], serializeBusinessParty, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'businessInventory', prevDb.businessInventory || [], nextDb.businessInventory || [], serializeBusinessInventory, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'savingsGoals', prevDb.savingsGoals || [], nextDb.savingsGoals || [], serializeSavingsGoal, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'loans', prevDb.loans || [], nextDb.loans || [], serializeLoan, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'moneyGiven', prevDb.moneyGiven || [], nextDb.moneyGiven || [], serializeMoneyGiven, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'creditCards', prevDb.creditCards || [], nextDb.creditCards || [], serializeCreditCard, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'creditCardTransactions', prevDb.creditCardTransactions || [], nextDb.creditCardTransactions || [], serializeCreditCardTx, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'creditCardPayments', prevDb.creditCardPayments || [], nextDb.creditCardPayments || [], serializeCreditCardPayment, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'budgets', prevDb.budgets || [], nextDb.budgets || [], serializeBudget, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'vehicles', prevDb.vehicles || [], nextDb.vehicles || [], serializeVehicle, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'vehicleTrips', prevDb.vehicleTrips || [], nextDb.vehicleTrips || [], serializeVehicleTrip, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'vehicleFuelLogs', prevDb.vehicleFuelLogs || [], nextDb.vehicleFuelLogs || [], serializeVehicleFuelLog, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'vehicleMaintenanceLogs', prevDb.vehicleMaintenanceLogs || [], nextDb.vehicleMaintenanceLogs || [], serializeVehicleMaintenanceLog, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'vehicleServiceSchedules', prevDb.vehicleServiceSchedules || [], nextDb.vehicleServiceSchedules || [], serializeVehicleServiceSchedule, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'vehicleDocuments', prevDb.vehicleDocuments || [], nextDb.vehicleDocuments || [], serializeVehicleDocument, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'chittis', prevDb.chittis || [], nextDb.chittis || [], serializeChitti, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);
  diffEntityCollection(uid, 'reminders', prevDb.recurringReminders || [], nextDb.recurringReminders || [], serializeReminder, knownDocKeys, ops, pendingAddedKeys, pendingDeletedKeys, forceReplaceAll, timestampToken);

  if (newAuditLog) {
    const serLog = serializeAuditLog(uid, newAuditLog);
    const logKey = `auditLogs/${serLog.id}`;
    if (!knownDocKeys.has(logKey)) {
      ops.push({
        kind: 'set',
        path: `users/${uid}/auditLogs/${serLog.id}`,
        data: {
          ...serLog,
          createdAt: timestampToken,
        },
      });
      pendingAddedKeys.push(logKey);
    }
  }

  return {
    rootBootstrapOp,
    ops,
    nextRevision,
    pendingAddedKeys,
    pendingDeletedKeys,
  };
}

export async function persistDbDiffToFirestore(params: {
  uid: string;
  prevDb: FamilyFinanceDB;
  nextDb: FamilyFinanceDB;
  knownDocKeys: Set<string>;
  newAuditLog?: AuditLog;
  forceReplaceAll?: boolean;
}): Promise<number> {
  await ensureAuthenticatedWorkspaceUser(params.uid);
  const { knownDocKeys } = params;
  const plan = buildUserWorkspaceDiffOps(params);

  if (plan.rootBootstrapOp) {
    await commitBatchOps([plan.rootBootstrapOp]);
    knownDocKeys.add(USER_ROOT_KNOWN_KEY);
  }

  await commitBatchOps(plan.ops);

  for (const key of plan.pendingAddedKeys) {
    knownDocKeys.add(key);
  }
  for (const key of plan.pendingDeletedKeys) {
    knownDocKeys.delete(key);
  }

  return plan.nextRevision;
}

// --- BINARY / BASE64 / CRYPTO HELPERS (BROWSER + NODE COMPATIBLE) ---

export interface ExtractedUserAttachment {
  id: string;
  documentType: string;
  filename: string;
  mimeType: string;
  dataUrl: string;
  sha256: string;
  zipPath: string;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const cleaned = b64.replace(/\s+/g, '');
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(cleaned, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(cleaned);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function parseDataUrlParts(dataUrl: string): { mimeType: string; base64: string; bytes: Uint8Array } | null {
  const match = /^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,(.+)$/s.exec(String(dataUrl || ''));
  if (!match) return null;
  const mimeType = match[1] || 'application/octet-stream';
  const base64 = match[2];
  return { mimeType, base64, bytes: base64ToUint8Array(base64) };
}

function bytesToDataUrl(bytes: Uint8Array, mimeType: string): string {
  return `data:${mimeType || 'application/octet-stream'};base64,${uint8ArrayToBase64(bytes)}`;
}

function inferMimeTypeFromFilename(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

export async function sha256BytesHex(input: Uint8Array | string): Promise<string> {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bufferCopy = new Uint8Array(bytes.byteLength);
    bufferCopy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', bufferCopy.buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return sha256Hex(typeof input === 'string' ? input : uint8ArrayToBase64(bytes));
}

async function derivePassphraseAesKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltCopy.buffer,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptZipBytesWithPassword(
  plainBytes: Uint8Array,
  password: string
): Promise<{
  format: 'kutumba-user-encrypted-zip-v1';
  alg: 'PBKDF2-AES-256-GCM';
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  plainSha256: string;
}> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('WebCrypto AES-GCM encryption is unavailable in this environment.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await derivePassphraseAesKey(password, salt);
  const plainCopy = new Uint8Array(plainBytes.byteLength);
  plainCopy.set(plainBytes);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plainCopy.buffer
  );
  const plainSha256 = await sha256BytesHex(plainBytes);
  return {
    format: 'kutumba-user-encrypted-zip-v1',
    alg: 'PBKDF2-AES-256-GCM',
    saltB64: uint8ArrayToBase64(salt),
    ivB64: uint8ArrayToBase64(iv),
    ciphertextB64: uint8ArrayToBase64(new Uint8Array(ciphertext)),
    plainSha256,
  };
}

async function decryptZipBytesWithPassword(
  envelope: {
    saltB64: string;
    ivB64: string;
    ciphertextB64: string;
    plainSha256?: string;
  },
  password: string
): Promise<Uint8Array> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('WebCrypto AES-GCM decryption is unavailable in this environment.');
  }
  const salt = base64ToUint8Array(envelope.saltB64);
  const iv = base64ToUint8Array(envelope.ivB64);
  const ciphertext = base64ToUint8Array(envelope.ciphertextB64);
  const key = await derivePassphraseAesKey(password, salt);
  const ivCopy = new Uint8Array(iv.byteLength);
  ivCopy.set(iv);
  const cipherCopy = new Uint8Array(ciphertext.byteLength);
  cipherCopy.set(ciphertext);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivCopy },
    key,
    cipherCopy.buffer
  );
  const plainBytes = new Uint8Array(plainBuf);
  if (envelope.plainSha256) {
    const actualSha = await sha256BytesHex(plainBytes);
    if (actualSha !== envelope.plainSha256) {
      throw new Error('Decrypted archive SHA-256 checksum mismatch.');
    }
  }
  return plainBytes;
}

// --- ATTACHMENTS (COMPRESSED RECEIPTS, BILLS & CHUNKED PDFS/LARGE FILES) ---

async function compressFileToBoundedDataUrl(file: File): Promise<{ dataUrl: string; mimeType: string }> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });

  if (rawDataUrl.length > MAX_CHUNKED_RAW_DATAURL_LEN) {
    throw new Error('File exceeds the 5 MB cloud attachment limit. Please upload a smaller PDF or image.');
  }

  if (rawDataUrl.length <= 450_000 || !file.type.startsWith('image/') || typeof document === 'undefined') {
    return { dataUrl: rawDataUrl, mimeType: file.type || inferMimeTypeFromFilename(file.name) };
  }

  // Downscale image cleanly using Canvas so single Firestore doc stays well under 550 KB
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Unable to compress image receipt'));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let compressed = canvas.toDataURL('image/jpeg', 0.78);
      if (compressed.length > 480_000) {
        compressed = canvas.toDataURL('image/jpeg', 0.55);
      }
      if (compressed.length > MAX_CHUNKED_RAW_DATAURL_LEN) {
        reject(new Error('Image remains too large even after compression. Choose a smaller photo.'));
        return;
      }
      resolve({ dataUrl: compressed, mimeType: 'image/jpeg' });
    };
    img.onerror = () => reject(new Error('Invalid image file'));
    img.src = rawDataUrl;
  });
}

async function appendAttachmentWriteOps(params: {
  uid: string;
  id: string;
  documentType: string;
  filename: string;
  mimeType: string;
  dataUrl: string;
  existingIds?: Set<string>;
  ops: BatchOp[];
}): Promise<boolean> {
  const { uid, filename, mimeType, dataUrl, existingIds, ops } = params;
  const id = toSafeId(params.id, 'att');
  if (existingIds?.has(id)) {
    return false;
  }

  const safeDocType = clampStr(params.documentType || 'general', 60, 'general');
  const safeFilename = clampStr(filename || 'attachment.bin', 160, 'attachment.bin');
  const safeMime = clampStr(mimeType || 'application/octet-stream', 80, 'application/octet-stream');

  if (dataUrl.length <= MAX_SINGLE_ATT_DATAURL_LEN) {
    ops.push({
      kind: 'set',
      path: `users/${uid}/attachments/${id}`,
      data: {
        id,
        userId: uid,
        documentType: safeDocType,
        filename: safeFilename,
        mimeType: safeMime,
        dataUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
    existingIds?.add(id);
    return true;
  }

  if (dataUrl.length > MAX_CHUNKED_RAW_DATAURL_LEN) {
    throw new Error(`Attachment "${safeFilename}" exceeds maximum 5 MB cloud attachment limit.`);
  }

  const parts: string[] = [];
  for (let offset = 0, partIdx = 0; offset < dataUrl.length; offset += ATT_CHUNK_SLICE_LEN, partIdx++) {
    const partId = toSafeId(`${id}_part_${partIdx}`, 'attp');
    parts.push(partId);
    if (!existingIds?.has(partId)) {
      ops.push({
        kind: 'set',
        path: `users/${uid}/attachments/${partId}`,
        data: {
          id: partId,
          userId: uid,
          documentType: '__chunk__',
          filename: clampStr(`${safeFilename}.part${partIdx}`, 160),
          mimeType: 'text/plain',
          dataUrl: dataUrl.slice(offset, offset + ATT_CHUNK_SLICE_LEN),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
      existingIds?.add(partId);
    }
  }

  const sha256 = await sha256BytesHex(dataUrl);
  const manifestDataUrl = `${CHUNKED_ATTACHMENT_PREFIX}${JSON.stringify({
    sha256,
    totalLength: dataUrl.length,
    parts,
  })}`;

  ops.push({
    kind: 'set',
    path: `users/${uid}/attachments/${id}`,
    data: {
      id,
      userId: uid,
      documentType: safeDocType,
      filename: safeFilename,
      mimeType: safeMime,
      dataUrl: manifestDataUrl,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
  });
  existingIds?.add(id);
  return true;
}

export async function saveUserCompressedAttachment(
  uid: string,
  file: File,
  documentType: string
): Promise<{ id: string; url: string; filename: string; name: string; dataUrl: string; mimeType: string }> {
  const { dataUrl, mimeType } = await compressFileToBoundedDataUrl(file);
  const id = toSafeId(`att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, 'att');
  const filename = clampStr(file.name || 'receipt.jpg', 160, 'receipt.jpg');

  const ops: BatchOp[] = [];
  await appendAttachmentWriteOps({
    uid,
    id,
    documentType,
    filename,
    mimeType,
    dataUrl,
    ops,
  });
  await commitBatchOps(ops);

  return {
    id,
    url: `${FIRESTORE_ATTACHMENT_PREFIX}${id}`,
    filename,
    name: filename,
    dataUrl,
    mimeType,
  };
}

export async function resolveUserAttachmentDataUrl(
  uid: string,
  url: string
): Promise<string | null> {
  if (!url.startsWith(FIRESTORE_ATTACHMENT_PREFIX)) return url;
  const attId = toSafeId(url.slice(FIRESTORE_ATTACHMENT_PREFIX.length), 'att');

  const cachedMem = getMemoryCachedMediaDataUrl(attId);
  if (cachedMem && !cachedMem.startsWith(CHUNKED_ATTACHMENT_PREFIX)) {
    return cachedMem;
  }

  const attPath = `users/${uid}/attachments/${attId}`;
  try {
    const snap = await getDoc(doc(db, attPath));
    if (!snap.exists()) {
      const localItem = await getOfflineMediaItem(attId).catch(() => null);
      return localItem?.dataUrl || null;
    }
    const rawDataUrl = String(snap.data()?.dataUrl || '');
    if (!rawDataUrl.startsWith(CHUNKED_ATTACHMENT_PREFIX)) {
      return rawDataUrl;
    }
    const meta = JSON.parse(rawDataUrl.slice(CHUNKED_ATTACHMENT_PREFIX.length)) as {
      parts?: string[];
      sha256?: string;
    };
    const partIds = Array.isArray(meta.parts) ? meta.parts : [];
    const partSnaps = await Promise.all(
      partIds.map((pid) => getDoc(doc(db, `users/${uid}/attachments/${toSafeId(pid, 'attp')}`)))
    );
    const reassembled = partSnaps.map((ps) => (ps.exists() ? String(ps.data()?.dataUrl || '') : '')).join('');
    if (!reassembled) return null;
    if (meta.sha256) {
      const actualSha = await sha256BytesHex(reassembled);
      if (actualSha !== meta.sha256) {
        return null;
      }
    }
    return reassembled;
  } catch (err) {
    const localItem = await getOfflineMediaItem(attId).catch(() => null);
    if (localItem?.dataUrl) return localItem.dataUrl;
    handleFirestoreError(err, OperationType.GET, attPath);
  }
}

export function collectReferencedAttachmentUrls(financeDb: FamilyFinanceDB): Array<{
  url: string;
  documentType: string;
  fallbackName: string;
}> {
  const out: Array<{ url: string; documentType: string; fallbackName: string }> = [];
  const seen = new Set<string>();
  const push = (url: unknown, documentType: string, fallbackName: string) => {
    const u = typeof url === 'string' ? url.trim() : '';
    if (!u || seen.has(u)) return;
    if (u.startsWith(FIRESTORE_ATTACHMENT_PREFIX) || u.startsWith('offline-media://')) {
      seen.add(u);
      out.push({ url: u, documentType, fallbackName });
    }
  };

  for (const h of financeDb.rentalHouses || []) {
    for (const p of h.photos || []) {
      push(p.url, p.type || 'rental_photo', p.name || `${h.name || 'house'}.jpg`);
    }
  }
  for (const inc of financeDb.incomes || []) {
    push(inc.receiptUrl, 'income_receipt', `${inc.source || 'income'}_receipt.jpg`);
  }
  for (const exp of financeDb.expenses || []) {
    push(exp.receiptUrl, 'expense_receipt', `${exp.categoryName || 'expense'}_receipt.jpg`);
  }
  for (const biz of financeDb.businessRecords || []) {
    push(biz.receiptUrl, 'business_receipt', `${biz.sourceName || 'business'}_receipt.jpg`);
  }
  for (const v of financeDb.vehicles || []) {
    push(v.photoUrl, 'vehicle_photo', `${v.name || 'vehicle'}.jpg`);
  }
  for (const f of financeDb.vehicleFuelLogs || []) {
    push(f.receiptUrl, 'vehicle_fuel_receipt', `fuel_${f.date || 'receipt'}.jpg`);
  }
  for (const t of financeDb.vehicleTrips || []) {
    push(t.odometerPhotoUrl, 'vehicle_odometer_photo', `odometer_${t.date || 'photo'}.jpg`);
  }
  for (const m of financeDb.vehicleMaintenanceLogs || []) {
    push(m.billUrl, 'vehicle_service_bill', `service_${m.date || 'bill'}.jpg`);
  }
  for (const d of financeDb.vehicleDocuments || []) {
    push(d.fileUrl, `vehicle_doc_${d.documentType || 'other'}`, d.fileName || `${d.title || 'document'}.pdf`);
  }
  return out;
}

export async function listUserAttachmentsForBackup(
  uid: string,
  dbSnapshot?: FamilyFinanceDB
): Promise<ExtractedUserAttachment[]> {
  const byId = new Map<string, Record<string, any>>();
  try {
    const attSnap = await queryUserSubcollection(uid, 'attachments');
    attSnap.forEach((d) => {
      const data = d.data();
      byId.set(String(data.id || d.id), data);
    });
  } catch {
    // Continue gracefully with offline IndexedDB media cache if online query unavailable
  }

  const results: ExtractedUserAttachment[] = [];
  const seenIds = new Set<string>();

  for (const [id, att] of byId.entries()) {
    if (att.documentType === '__chunk__') continue;
    let dataUrl = String(att.dataUrl || '');
    if (dataUrl.startsWith(CHUNKED_ATTACHMENT_PREFIX)) {
      try {
        const meta = JSON.parse(dataUrl.slice(CHUNKED_ATTACHMENT_PREFIX.length)) as {
          parts?: string[];
          sha256?: string;
        };
        const partIds = Array.isArray(meta.parts) ? meta.parts : [];
        const chunks = partIds.map((pid) => String(byId.get(pid)?.dataUrl || ''));
        dataUrl = chunks.join('');
      } catch {
        dataUrl = '';
      }
    }
    const parsed = parseDataUrlParts(dataUrl);
    if (!parsed) continue;
    const filename = clampStr(att.filename || `${id}.bin`, 160);
    const mimeType = clampStr(att.mimeType || parsed.mimeType, 80);
    const documentType = clampStr(att.documentType || 'general', 60);
    const sha256 = await sha256BytesHex(parsed.bytes);
    const safeZipName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const zipPath = `attachments/${id}__${safeZipName}`;
    seenIds.add(id);
    results.push({ id, documentType, filename, mimeType, dataUrl, sha256, zipPath });
  }

  if (dbSnapshot) {
    const refs = collectReferencedAttachmentUrls(dbSnapshot);
    for (const ref of refs) {
      const id = ref.url.startsWith(FIRESTORE_ATTACHMENT_PREFIX)
        ? toSafeId(ref.url.slice(FIRESTORE_ATTACHMENT_PREFIX.length), 'att')
        : ref.url.replace('offline-media://', '');
      if (seenIds.has(id)) continue;
      const offline = await getOfflineMediaItem(id).catch(() => null);
      if (!offline?.dataUrl) continue;
      const parsed = parseDataUrlParts(offline.dataUrl);
      if (!parsed) continue;
      const filename = clampStr(offline.filename || ref.fallbackName, 160);
      const mimeType = clampStr(offline.mimeType || parsed.mimeType, 80);
      const documentType = clampStr(offline.documentType || ref.documentType, 60);
      const sha256 = await sha256BytesHex(parsed.bytes);
      const safeZipName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
      const zipPath = `attachments/${id}__${safeZipName}`;
      seenIds.add(id);
      results.push({ id, documentType, filename, mimeType, dataUrl: offline.dataUrl, sha256, zipPath });
    }
  }

  return results;
}

export async function restoreUserAttachmentsBatch(params: {
  uid: string;
  attachments: ExtractedUserAttachment[];
}): Promise<{ restoredCount: number; skippedExistingCount: number }> {
  const { uid, attachments } = params;
  if (!attachments || attachments.length === 0) {
    return { restoredCount: 0, skippedExistingCount: 0 };
  }

  const existingIds = new Set<string>();
  try {
    const snap = await queryUserSubcollection(uid, 'attachments');
    snap.forEach((d) => existingIds.add(d.id));
  } catch {
    // Proceed with best-effort create; offline cache always populated
  }

  const ops: BatchOp[] = [];
  let restoredCount = 0;
  let skippedExistingCount = 0;

  for (const att of attachments) {
    const safeId = toSafeId(att.id, 'att');
    // Always populate local IndexedDB cache for fast offline/instant rendering
    await saveOfflineMediaItem({
      id: safeId,
      dataUrl: att.dataUrl,
      filename: att.filename,
      documentType: att.documentType,
      mimeType: att.mimeType,
      createdAt: getISTTimestamp(),
      uploadedUrl: `${FIRESTORE_ATTACHMENT_PREFIX}${safeId}`,
      status: 'uploaded',
    }).catch(() => {});

    const wrote = await appendAttachmentWriteOps({
      uid,
      id: safeId,
      documentType: att.documentType,
      filename: att.filename,
      mimeType: att.mimeType,
      dataUrl: att.dataUrl,
      existingIds,
      ops,
    });
    if (wrote) {
      restoredCount++;
    } else {
      skippedExistingCount++;
    }
  }

  if (ops.length > 0) {
    await commitBatchOps(ops);
  }

  return { restoredCount, skippedExistingCount };
}

// --- PER-USER AUTOMATIC & MANUAL CLOUD + GOOGLE DRIVE BACKUPS ---

function buildRecordCounts(financeDb: FamilyFinanceDB): RestoreVerificationReport['recordCounts'] {
  return {
    bankAccounts: (financeDb.bankAccounts || []).length,
    rentalHouses: (financeDb.rentalHouses || []).length,
    incomes: (financeDb.incomes || []).length,
    expenses: (financeDb.expenses || []).length,
    businessRecords: (financeDb.businessRecords || []).length,
    savingsGoals: (financeDb.savingsGoals || []).length,
    loans: (financeDb.loans || []).length,
    moneyGiven: (financeDb.moneyGiven || []).length,
    recurringReminders: (financeDb.recurringReminders || []).length,
    categories: (financeDb.categories || []).length,
    vehicles: (financeDb.vehicles || []).length,
    chittis: (financeDb.chittis || []).length,
    creditCards: (financeDb.creditCards || []).length,
    budgets: (financeDb.budgets || []).length,
    rentLeaseEntries: (financeDb.rentLeaseEntries || []).length,
    bankTransfers: (financeDb.bankTransfers || []).length,
    businessProfiles: (financeDb.businessProfiles || []).length,
    businessParties: (financeDb.businessParties || []).length,
    businessInventory: (financeDb.businessInventory || []).length,
  };
}

function buildCompactCloudSnapshot(financeDb: FamilyFinanceDB): Record<string, any> {
  const cloned = JSON.parse(JSON.stringify(financeDb)) as FamilyFinanceDB;
  if (cloned.settings) {
    delete cloned.settings.passwordHash;
    delete cloned.settings.salt;
    delete cloned.settings.securityAnswerHash;
  }
  // Bound audit logs while preserving full financial collections & chunking oversized snapshots safely
  if (Array.isArray(cloned.auditLogs)) {
    cloned.auditLogs = cloned.auditLogs.slice(0, 60);
  }
  return stripUndefined(cloned) as unknown as Record<string, any>;
}

/**
 * Splits a canonical JSON backup payload into UTF-8 safe, checksummed chunks
 * that strictly satisfy Firestore document size and security-rule bounds.
 */
export async function splitJsonIntoBackupChunks(params: {
  uid: string;
  backupId: string;
  canonicalJson: string;
  chunkCharLen?: number;
}): Promise<UserCloudBackupChunkDoc[]> {
  const { uid, backupId, canonicalJson } = params;
  const maxCharLen = Math.max(1024, Math.min(440_000, params.chunkCharLen || CLOUD_BACKUP_CHUNK_CHAR_LEN));
  if (!canonicalJson) {
    throw new Error('Cannot chunk an empty backup snapshot.');
  }

  const encoder = new TextEncoder();
  const slices: string[] = [];
  let offset = 0;

  while (offset < canonicalJson.length) {
    let end = Math.min(canonicalJson.length, offset + maxCharLen);
    // Never split a UTF-16 surrogate pair across chunk boundaries
    if (end < canonicalJson.length && end > offset + 1) {
      const lastCode = canonicalJson.charCodeAt(end - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
        end -= 1;
      }
    }

    let part = canonicalJson.slice(offset, end);
    // Ensure UTF-8 encoded size stays well within Firestore 1MB & rule 450KB char caps
    while (part.length > 1 && encoder.encode(part).byteLength > CLOUD_BACKUP_CHUNK_MAX_UTF8_BYTES) {
      end = offset + Math.max(1, Math.floor((end - offset) * 0.75));
      if (end < canonicalJson.length && end > offset + 1) {
        const lastCode = canonicalJson.charCodeAt(end - 1);
        if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
          end -= 1;
        }
      }
      part = canonicalJson.slice(offset, end);
    }

    slices.push(part);
    offset = end;
  }

  if (slices.length > CLOUD_BACKUP_MAX_CHUNKS) {
    throw new Error(
      `Backup snapshot requires ${slices.length} chunks, exceeding maximum ${CLOUD_BACKUP_MAX_CHUNKS} chunks.`
    );
  }

  const totalChunks = slices.length;
  const result: UserCloudBackupChunkDoc[] = [];
  for (let idx = 0; idx < totalChunks; idx++) {
    const payload = slices[idx];
    const chunkSha256 = await sha256Hex(payload);
    result.push({
      id: `chunk-${String(idx).padStart(4, '0')}`,
      userId: uid,
      backupId,
      chunkIndex: idx,
      totalChunks,
      chunkSha256,
      payload,
    });
  }
  return result;
}

// --- STAGE 3: PER-CUSTOMER RESTORE LOCKS, CHUNK INTEGRITY ERRORS & SCHEMA VALIDATION ---

const activeCustomerRestoreLocks = new Map<string, number>();

export function isCustomerRestoreRunning(uid: string): boolean {
  return (activeCustomerRestoreLocks.get(uid) || 0) > 0;
}

export function acquireCustomerRestoreLock(uid: string): () => void {
  activeCustomerRestoreLocks.set(uid, (activeCustomerRestoreLocks.get(uid) || 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = (activeCustomerRestoreLocks.get(uid) || 1) - 1;
    if (next <= 0) {
      activeCustomerRestoreLocks.delete(uid);
    } else {
      activeCustomerRestoreLocks.set(uid, next);
    }
  };
}

export async function withCustomerRestoreLock<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  const release = acquireCustomerRestoreLock(uid);
  try {
    return await fn();
  } finally {
    release();
  }
}

export class BackupChunkIntegrityError extends Error {
  reason: 'chunk_missing' | 'checksum_mismatch' | 'corrupted';
  missingChunkIndices?: number[];

  constructor(
    message: string,
    reason: 'chunk_missing' | 'checksum_mismatch' | 'corrupted',
    missingChunkIndices?: number[]
  ) {
    super(message);
    this.name = 'BackupChunkIntegrityError';
    this.reason = reason;
    this.missingChunkIndices = missingChunkIndices;
  }
}

export function assertCustomerBackupOwnership(params: {
  expectedUid?: string | null;
  recordUid?: string | null;
  sourceLabel?: string;
}): void {
  const expected = typeof params.expectedUid === 'string' ? params.expectedUid.trim() : '';
  const actual = typeof params.recordUid === 'string' ? params.recordUid.trim() : '';
  if (!expected) {
    throw new Error('Active customer UID is required before verifying or restoring backups.');
  }
  if (actual && actual !== expected) {
    throw new Error(
      `Unauthorized cross-customer backup access blocked (${params.sourceLabel || 'backup'} belongs to UID "${actual}", active UID is "${expected}").`
    );
  }
}

export function isValidKutumbaBackupShape(candidate: unknown): candidate is FamilyFinanceDB {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
  const obj = candidate as Record<string, any>;
  return (
    Array.isArray(obj.bankAccounts) &&
    Array.isArray(obj.rentalHouses) &&
    Array.isArray(obj.incomes) &&
    Array.isArray(obj.expenses) &&
    Boolean(obj.settings) &&
    typeof obj.settings === 'object'
  );
}

export function computeUserCloudStorageStats(backups: UserCloudBackupDoc[]): {
  totalStorageBytes: number;
  backupCount: number;
  chunkedBackupsCount: number;
  latestSuccessId: string | null;
} {
  let totalStorageBytes = 0;
  let chunkedBackupsCount = 0;
  const sorted = [...backups].sort((a, b) =>
    (b.createdAtIST || '').localeCompare(a.createdAtIST || '')
  );
  let latestSuccessId: string | null = null;
  for (const b of sorted) {
    totalStorageBytes += typeof b.sizeBytes === 'number' && b.sizeBytes > 0 ? b.sizeBytes : 0;
    if (b.snapshotChunked || (typeof b.chunkCount === 'number' && b.chunkCount > 1)) {
      chunkedBackupsCount += 1;
    }
    if (!latestSuccessId && b.status === 'success' && b.verified) {
      latestSuccessId = b.id;
    }
  }
  return {
    totalStorageBytes,
    backupCount: sorted.length,
    chunkedBackupsCount,
    latestSuccessId,
  };
}

/**
 * Reassembles chunked backup documents, verifies every chunk checksum and optional
 * full-snapshot SHA-256 digest, and parses the restored JSON object.
 */
export async function reassembleBackupSnapshotChunks(params: {
  chunks: UserCloudBackupChunkDoc[];
  expectedChecksumSha256?: string;
  expectedChunkCount?: number;
}): Promise<{ canonicalJson: string; snapshot: Record<string, any> }> {
  const { chunks, expectedChecksumSha256, expectedChunkCount } = params;
  if (!Array.isArray(chunks) || chunks.length === 0) {
    const missing =
      typeof expectedChunkCount === 'number' && expectedChunkCount > 0
        ? Array.from({ length: expectedChunkCount }, (_, idx) => idx)
        : [0];
    throw new BackupChunkIntegrityError(
      'Chunked backup has no stored snapshot chunks.',
      'chunk_missing',
      missing
    );
  }

  const declaredTotal =
    typeof expectedChunkCount === 'number' && expectedChunkCount > 0
      ? expectedChunkCount
      : chunks[0].totalChunks;

  if (!Number.isInteger(declaredTotal) || declaredTotal <= 0) {
    throw new BackupChunkIntegrityError(
      'Backup chunk metadata has an invalid total chunk count.',
      'corrupted'
    );
  }

  const chunkByIndex = new Map<number, UserCloudBackupChunkDoc>();
  for (const ch of chunks) {
    if (!Number.isInteger(ch.chunkIndex) || ch.chunkIndex < 0 || ch.chunkIndex >= declaredTotal) {
      throw new BackupChunkIntegrityError(
        `Backup chunk index ${ch.chunkIndex} is out of expected range 0..${declaredTotal - 1}.`,
        'corrupted'
      );
    }
    if (chunkByIndex.has(ch.chunkIndex)) {
      throw new BackupChunkIntegrityError(
        `Duplicate backup chunk detected at index ${ch.chunkIndex}.`,
        'corrupted'
      );
    }
    chunkByIndex.set(ch.chunkIndex, ch);
  }

  const missingIndices: number[] = [];
  for (let i = 0; i < declaredTotal; i++) {
    if (!chunkByIndex.has(i)) {
      missingIndices.push(i);
    }
  }
  if (missingIndices.length > 0) {
    throw new BackupChunkIntegrityError(
      `Backup chunks incomplete: expected ${declaredTotal} chunk(s), missing index ${missingIndices.join(', ')}.`,
      'chunk_missing',
      missingIndices
    );
  }

  const parts: string[] = [];
  for (let i = 0; i < declaredTotal; i++) {
    const chunk = chunkByIndex.get(i)!;
    if (chunk.totalChunks !== declaredTotal) {
      throw new BackupChunkIntegrityError(
        `Backup chunk ${i} totalChunks mismatch (expected ${declaredTotal}, got ${chunk.totalChunks}).`,
        'corrupted'
      );
    }
    if (typeof chunk.payload !== 'string' || chunk.payload.length === 0) {
      throw new BackupChunkIntegrityError(
        `Backup chunk ${i} contains an empty payload.`,
        'chunk_missing',
        [i]
      );
    }
    const actualChunkSha = await sha256Hex(chunk.payload);
    if (actualChunkSha !== chunk.chunkSha256) {
      throw new BackupChunkIntegrityError(
        `Chunk ${i} SHA-256 checksum verification failed.`,
        'checksum_mismatch'
      );
    }
    parts.push(chunk.payload);
  }

  const canonicalJson = parts.join('');
  if (expectedChecksumSha256) {
    const actualFullSha = await sha256Hex(canonicalJson);
    if (actualFullSha !== expectedChecksumSha256) {
      throw new BackupChunkIntegrityError(
        'Reassembled backup SHA-256 checksum does not match manifest checksum.',
        'checksum_mismatch'
      );
    }
  }

  let snapshot: Record<string, any>;
  try {
    snapshot = JSON.parse(canonicalJson) as Record<string, any>;
  } catch {
    throw new BackupChunkIntegrityError(
      'Reassembled backup payload is not valid JSON.',
      'corrupted'
    );
  }
  if (!snapshot || typeof snapshot !== 'object') {
    throw new BackupChunkIntegrityError(
      'Reassembled backup snapshot is not a valid object.',
      'corrupted'
    );
  }

  return { canonicalJson, snapshot };
}

export async function listUserCloudBackups(uid: string): Promise<UserCloudBackupDoc[]> {
  const colPath = `users/${uid}/backups`;
  try {
    const q = query(
      collection(db, colPath),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserCloudBackupDoc);
  } catch {
    try {
      const snap = await getDocs(query(collection(db, colPath), where('userId', '==', uid)));
      return snap.docs
        .map((d) => d.data() as UserCloudBackupDoc)
        .sort((a, b) => (b.createdAtIST || '').localeCompare(a.createdAtIST || ''));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, colPath);
    }
  }
}

export async function createAndVerifyUserCloudBackup(params: {
  uid: string;
  dbSnapshot: FamilyFinanceDB;
  source: 'auto' | 'manual' | 'pre_restore';
  userLabel?: string;
}): Promise<{
  entry: BackupHistoryEntry;
  lastAutoBackupDateIST?: string;
}> {
  const { uid, dbSnapshot, source, userLabel = 'User' } = params;
  const authUid = await ensureAuthenticatedWorkspaceUser(uid);
  if (authUid !== uid) {
    throw new Error('Only the workspace owner can create cloud backup snapshots.');
  }

  const usedRootCache = verifiedUserRootsCache.has(uid);
  if (!usedRootCache) {
    await ensureUserWorkspaceRootReady({
      uid,
      email: auth.currentUser?.email,
      displayName: auth.currentUser?.displayName,
    });
  }

  const nowIST = getISTTimestamp();
  const todayIST = getISTDateString();
  const compactSnapshot = buildCompactCloudSnapshot(dbSnapshot);
  const canonicalJson = canonicalStringify(compactSnapshot);
  const sizeBytes = new TextEncoder().encode(canonicalJson).byteLength;
  const checksumSha256 = await sha256Hex(canonicalJson);

  const backupId = toSafeId(`bkp-${source}-${Date.now()}`, 'bkp');
  const fileName = `kutumba_cloud_${source}_${todayIST}_${backupId.slice(-6)}.json`;
  const backupPath = `users/${uid}/backups/${backupId}`;

  const isChunked = sizeBytes > CLOUD_BACKUP_INLINE_MAX_BYTES;
  const chunkDocs = isChunked
    ? await splitJsonIntoBackupChunks({ uid, backupId, canonicalJson })
    : [];

  const buildBackupOps = (): BatchOp[] => {
    const ops: BatchOp[] = [
      {
        kind: 'set',
        path: backupPath,
        data: stripUndefined({
          id: backupId,
          userId: uid,
          fileName: clampStr(fileName, 180),
          createdAtIST: clampStr(nowIST, 40),
          sizeBytes,
          checksumSha256,
          encrypted: false,
          verified: true,
          source,
          destination: 'firebase_cloud',
          status: 'success',
          recordCounts: buildRecordCounts(dbSnapshot),
          snapshot: isChunked ? undefined : compactSnapshot,
          snapshotChunked: isChunked,
          chunkCount: isChunked ? chunkDocs.length : 0,
          chunkFormat: isChunked ? 'canonical_json_v1' : undefined,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      },
    ];

    for (const ch of chunkDocs) {
      ops.push({
        kind: 'set',
        path: `${backupPath}/chunks/${ch.id}`,
        data: {
          ...ch,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    const auditId = toSafeId(`log-bkp-${Date.now()}`, 'log');
    ops.push({
      kind: 'set',
      path: `users/${uid}/auditLogs/${auditId}`,
      data: {
        id: auditId,
        userId: uid,
        timestamp: nowIST,
        action: 'backup',
        entity:
          source === 'auto'
            ? 'Auto Cloud Backup'
            : source === 'pre_restore'
              ? 'Pre-Restore Backup'
              : 'Manual Cloud Backup',
        details: clampStr(
          `Verified ${source} Firebase Cloud Vault backup (${fileName}, ${sizeBytes} bytes${isChunked ? `, ${chunkDocs.length} chunks` : ''})`,
          500
        ),
        user: clampStr(userLabel, 120),
        createdAt: serverTimestamp(),
      },
    });

    return ops;
  };

  try {
    await commitBatchOps(buildBackupOps());
  } catch (err) {
    if (usedRootCache) {
      verifiedUserRootsCache.delete(uid);
      await ensureUserWorkspaceRootReady({
        uid,
        email: auth.currentUser?.email,
        displayName: auth.currentUser?.displayName,
      });
      await commitBatchOps(buildBackupOps());
    } else {
      throw err;
    }
  }

  if (source === 'auto') {
    await commitBatchOps([
      {
        kind: 'update',
        path: `users/${uid}`,
        data: {
          lastAutoBackupDateIST: todayIST,
          updatedAt: serverTimestamp(),
        },
      },
    ]);
  }

  // Enforce retention policy (skip if restore is active; always keep latest verified + 30 backups + pre_restore)
  if (!isCustomerRestoreRunning(uid)) {
    try {
      const existingBackups = await listUserCloudBackups(uid);
      const latestVerifiedId =
        existingBackups.find((b) => b.status === 'success' && b.verified)?.id || backupId;
      const prunable = existingBackups.filter(
        (b) => b.id !== backupId && b.id !== latestVerifiedId && b.source !== 'pre_restore'
      );
      if (prunable.length > USER_BACKUP_RETENTION_COUNT) {
        const toDelete = prunable.slice(USER_BACKUP_RETENTION_COUNT);
        const deleteOps: BatchOp[] = [];
        for (const b of toDelete) {
          if (b.snapshotChunked || (b.chunkCount && b.chunkCount > 0)) {
            try {
              const chunkSnap = await getDocs(
                query(collection(db, `users/${uid}/backups/${b.id}/chunks`), where('userId', '==', uid))
              );
              for (const cd of chunkSnap.docs) {
                deleteOps.push({
                  kind: 'delete',
                  path: `users/${uid}/backups/${b.id}/chunks/${cd.id}`,
                });
              }
            } catch {
              // Continue deleting parent even if chunk listing fails
            }
          }
          deleteOps.push({ kind: 'delete', path: `users/${uid}/backups/${b.id}` });
        }
        await commitBatchOps(deleteOps);
      }
    } catch {
      // Non-fatal retention cleanup failure
    }
  }

  return {
    entry: {
      id: backupId,
      fileName,
      createdAtIST: nowIST,
      sizeBytes,
      sha256: checksumSha256,
      encrypted: false,
      verified: true,
      source: source === 'auto' ? 'scheduled' : source,
      destination: 'firebase_cloud',
      status: 'success',
    },
    ...(source === 'auto' ? { lastAutoBackupDateIST: todayIST } : {}),
  };
}

export async function recordUserGoogleDriveBackupLog(params: {
  uid: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  encrypted: boolean;
  verified: boolean;
  source: 'auto' | 'manual' | 'pre_restore';
  status: 'success' | 'failed';
  error?: string;
  dbSnapshot?: FamilyFinanceDB;
  userLabel?: string;
}): Promise<{ entry: BackupHistoryEntry; lastAutoBackupDateIST?: string }> {
  const {
    uid,
    fileName,
    sizeBytes,
    sha256,
    encrypted,
    verified,
    source,
    status,
    error,
    dbSnapshot,
    userLabel = 'User',
  } = params;
  const authUid = await ensureAuthenticatedWorkspaceUser(uid);
  if (authUid !== uid) {
    throw new Error('Only the workspace owner can record cloud backup logs.');
  }

  const usedRootCache = verifiedUserRootsCache.has(uid);
  if (!usedRootCache) {
    await ensureUserWorkspaceRootReady({
      uid,
      email: auth.currentUser?.email,
      displayName: auth.currentUser?.displayName,
    });
  }

  const nowIST = getISTTimestamp();
  const todayIST = getISTDateString();
  const backupId = toSafeId(`bkp-gdrive-${source}-${Date.now()}`, 'bkp');
  const backupPath = `users/${uid}/backups/${backupId}`;

  let optionalSnapshot: Record<string, any> | undefined;
  let chunkDocs: UserCloudBackupChunkDoc[] = [];
  let isChunked = false;

  if (dbSnapshot && status === 'success') {
    const compact = buildCompactCloudSnapshot(dbSnapshot);
    const canonicalJson = canonicalStringify(compact);
    const jsonBytes = new TextEncoder().encode(canonicalJson).byteLength;
    if (jsonBytes <= CLOUD_BACKUP_DRIVE_LOG_INLINE_MAX_BYTES) {
      optionalSnapshot = compact;
    } else {
      isChunked = true;
      chunkDocs = await splitJsonIntoBackupChunks({ uid, backupId, canonicalJson });
    }
  }

  const buildDriveLogOps = (): BatchOp[] => {
    const ops: BatchOp[] = [
      {
        kind: 'set',
        path: backupPath,
        data: stripUndefined({
          id: backupId,
          userId: uid,
          fileName: clampStr(fileName, 180),
          createdAtIST: clampStr(nowIST, 40),
          sizeBytes: nonNegNum(sizeBytes, 0),
          checksumSha256: clampStr(sha256, 128),
          encrypted: Boolean(encrypted),
          verified: Boolean(verified),
          source,
          destination: 'google_drive',
          status,
          error: optStr(error, 500),
          recordCounts: dbSnapshot ? buildRecordCounts(dbSnapshot) : undefined,
          snapshot: optionalSnapshot,
          snapshotChunked: dbSnapshot && status === 'success' ? isChunked : undefined,
          chunkCount: dbSnapshot && status === 'success' ? chunkDocs.length : undefined,
          chunkFormat: isChunked ? 'canonical_json_v1' : undefined,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      },
    ];

    for (const ch of chunkDocs) {
      ops.push({
        kind: 'set',
        path: `${backupPath}/chunks/${ch.id}`,
        data: {
          ...ch,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }

    const auditId = toSafeId(`log-gdrive-${Date.now()}`, 'log');
    ops.push({
      kind: 'set',
      path: `users/${uid}/auditLogs/${auditId}`,
      data: {
        id: auditId,
        userId: uid,
        timestamp: nowIST,
        action: 'backup',
        entity: source === 'auto' ? 'Auto Google Drive Backup' : 'Google Drive Backup',
        details: clampStr(
          status === 'success'
            ? `Uploaded & verified Google Drive backup (${fileName}, ${sizeBytes} bytes)`
            : `Google Drive backup attempt failed (${error || 'Upload error'})`,
          500
        ),
        user: clampStr(userLabel, 120),
        createdAt: serverTimestamp(),
      },
    });

    return ops;
  };

  try {
    await commitBatchOps(buildDriveLogOps());
  } catch (err) {
    if (usedRootCache) {
      verifiedUserRootsCache.delete(uid);
      await ensureUserWorkspaceRootReady({
        uid,
        email: auth.currentUser?.email,
        displayName: auth.currentUser?.displayName,
      });
      await commitBatchOps(buildDriveLogOps());
    } else {
      throw err;
    }
  }

  if (source === 'auto' && status === 'success') {
    await commitBatchOps([
      {
        kind: 'update',
        path: `users/${uid}`,
        data: {
          lastAutoBackupDateIST: todayIST,
          updatedAt: serverTimestamp(),
        },
      },
    ]);
  }

  return {
    entry: {
      id: backupId,
      fileName,
      createdAtIST: nowIST,
      sizeBytes,
      sha256,
      encrypted: Boolean(encrypted),
      verified,
      source: source === 'auto' ? 'scheduled' : source,
      destination: 'google_drive',
      status,
      error,
    },
    ...(source === 'auto' && status === 'success' ? { lastAutoBackupDateIST: todayIST } : {}),
  };
}

export async function verifyUserCloudBackup(
  uid: string,
  backupId: string,
  currentDbLastUpdatedAt?: string
): Promise<{
  report: RestoreVerificationReport;
  backupDoc: UserCloudBackupDoc | null;
}> {
  const backupPath = `users/${uid}/backups/${backupId}`;
  let snap;
  try {
    snap = await getDoc(doc(db, backupPath));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, backupPath);
  }

  if (!snap.exists()) {
    return {
      backupDoc: null,
      report: {
        valid: false,
        format: 'json',
        fileName: backupId,
        encrypted: false,
        checksumVerified: false,
        fileCount: 0,
        uploadFileCount: 0,
        hasAdminCredentials: false,
        hasRecoveryQuestion: false,
        recordCounts: buildRecordCounts(createFreshZeroDatabase()),
        warnings: [],
        errors: ['Cloud backup record could not be found.'],
      },
    };
  }

  const backupDoc = snap.data() as UserCloudBackupDoc;
  const warnings: string[] = [];
  const errors: string[] = [];
  let integrityFailureReason: RestoreVerificationReport['integrityFailureReason'] | undefined;
  let missingChunkIndices: number[] | undefined;

  if (backupDoc.userId && backupDoc.userId !== uid) {
    integrityFailureReason = 'unauthorized_uid';
    errors.push(
      `Security rejection: Cloud backup "${backupDoc.fileName}" belongs to UID "${backupDoc.userId}" and cannot be verified or restored for active UID "${uid}".`
    );
  }

  let resolvedSnapshot: Record<string, any> | undefined =
    errors.length === 0 && backupDoc.snapshot && typeof backupDoc.snapshot === 'object'
      ? backupDoc.snapshot
      : undefined;
  let checksumVerified = false;
  let chunkCountLoaded = 0;

  if (errors.length === 0) {
    if (resolvedSnapshot) {
      const computed = await sha256Hex(canonicalStringify(resolvedSnapshot));
      checksumVerified =
        backupDoc.destination === 'google_drive'
          ? Boolean(backupDoc.verified)
          : computed === backupDoc.checksumSha256;
      if (!checksumVerified) {
        integrityFailureReason = 'checksum_mismatch';
        errors.push('Checksum verification failed: backup payload may have been tampered with or corrupted.');
      }
    } else if (backupDoc.snapshotChunked) {
      try {
        const chunksPath = `${backupPath}/chunks`;
        const chunkSnap = await getDocs(query(collection(db, chunksPath), where('userId', '==', uid)));
        const chunkDocs = chunkSnap.docs.map((d) => d.data() as UserCloudBackupChunkDoc);
        chunkCountLoaded = chunkDocs.length;
        const reassembled = await reassembleBackupSnapshotChunks({
          chunks: chunkDocs,
          expectedChecksumSha256:
            backupDoc.destination === 'firebase_cloud' ? backupDoc.checksumSha256 : undefined,
          expectedChunkCount: backupDoc.chunkCount,
        });
        resolvedSnapshot = reassembled.snapshot;
        checksumVerified =
          backupDoc.destination === 'google_drive' ? Boolean(backupDoc.verified) : true;
      } catch (err: any) {
        checksumVerified = false;
        if (err instanceof BackupChunkIntegrityError) {
          integrityFailureReason = err.reason;
          missingChunkIndices = err.missingChunkIndices;
        } else {
          integrityFailureReason = 'corrupted';
        }
        errors.push(err?.message || 'Unable to reassemble chunked cloud snapshot.');
      }
    } else {
      integrityFailureReason = 'corrupted';
      errors.push(
        'Inline snapshot payload is omitted for this entry. Use the matching Google Drive ZIP backup or latest Cloud Vault snapshot to restore.'
      );
    }
  }

  if (errors.length === 0 && resolvedSnapshot && !isValidKutumbaBackupShape(resolvedSnapshot)) {
    integrityFailureReason = 'invalid_schema';
    errors.push('Backup payload is missing required TM Cashbook collections or settings.');
  }

  if (
    currentDbLastUpdatedAt &&
    backupDoc.createdAtIST &&
    backupDoc.createdAtIST < currentDbLastUpdatedAt
  ) {
    warnings.push(
      `This backup (${backupDoc.createdAtIST}) is OLDER than your current workspace state (${currentDbLastUpdatedAt}). Restoring it will overwrite newer changes.`
    );
  }

  const snapDb = (resolvedSnapshot || createFreshZeroDatabase()) as FamilyFinanceDB;
  const resolvedBackupDoc: UserCloudBackupDoc = resolvedSnapshot
    ? { ...backupDoc, snapshot: resolvedSnapshot }
    : backupDoc;

  return {
    backupDoc: resolvedBackupDoc,
    report: {
      valid: errors.length === 0,
      format: 'json',
      fileName: backupDoc.fileName,
      createdAtIST: backupDoc.createdAtIST,
      // Firestore Cloud Vault snapshots (and Drive mirror snapshots stored in Firestore) are unencrypted JSON protected by Auth, Rules, and SHA-256
      encrypted: false,
      checksumVerified,
      integrityFailureReason,
      missingChunkIndices,
      fileCount: chunkCountLoaded > 0 ? chunkCountLoaded : 1,
      uploadFileCount: 0,
      hasAdminCredentials: false,
      hasRecoveryQuestion: false,
      hasBrandingSettings: Boolean(snapDb.settings?.branding),
      hasModuleSettings: Boolean(snapDb.settings?.modules),
      recordCounts: resolvedSnapshot
        ? buildRecordCounts(snapDb)
        : backupDoc.recordCounts || buildRecordCounts(snapDb),
      warnings,
      errors,
    },
  };
}

export async function restoreUserCloudBackup(params: {
  uid: string;
  currentDb: FamilyFinanceDB;
  backupId: string;
  knownDocKeys: Set<string>;
  userLabel?: string;
}): Promise<{ restoredDb: FamilyFinanceDB; preRestoreFileName: string }> {
  const { uid, currentDb, backupId, knownDocKeys, userLabel = 'User' } = params;
  return withCustomerRestoreLock(uid, async () => {
    const verification = await verifyUserCloudBackup(uid, backupId, currentDb.lastUpdatedAt);
    if (!verification.report.valid || !verification.backupDoc?.snapshot) {
      throw new Error(verification.report.errors[0] || 'Backup verification failed before restore.');
    }
    assertCustomerBackupOwnership({
      expectedUid: uid,
      recordUid: verification.backupDoc.userId,
      sourceLabel: `cloud backup "${verification.backupDoc.fileName}"`,
    });
    if (!isValidKutumbaBackupShape(verification.backupDoc.snapshot)) {
      throw new Error('Verified backup snapshot has an invalid schema structure.');
    }

    // Mandatory safety step: create verified pre-restore snapshot of current state first
    const preRestore = await createAndVerifyUserCloudBackup({
      uid,
      dbSnapshot: currentDb,
      source: 'pre_restore',
      userLabel,
    });

    const restoredRaw = verification.backupDoc.snapshot as FamilyFinanceDB;
    const restoredDb = ensureDbMigrations(restoredRaw);
    restoredDb.syncRevision = Math.max(1, (currentDb.syncRevision || 1) + 1);
    restoredDb.lastUpdatedAt = getISTTimestamp();

    const restoreAudit: AuditLog = {
      id: toSafeId(`log-restore-${Date.now()}`, 'log'),
      timestamp: getISTTimestamp(),
      action: 'backup',
      entity: 'Cloud Backup Restore',
      details: `Restored account from verified backup "${verification.backupDoc.fileName}"`,
      user: userLabel,
    };

    await persistDbDiffToFirestore({
      uid,
      prevDb: currentDb,
      nextDb: restoredDb,
      knownDocKeys,
      newAuditLog: restoreAudit,
      forceReplaceAll: true,
    });

    return {
      restoredDb,
      preRestoreFileName: preRestore.entry.fileName,
    };
  });
}

export async function buildUserBackupZipBlob(params: {
  uid: string;
  userEmail?: string | null;
  dbSnapshot: FamilyFinanceDB;
  attachmentsOverride?: ExtractedUserAttachment[];
  encryptionPassword?: string;
}): Promise<{
  blob: Blob;
  fileName: string;
  sha256: string;
  contentSha256: string;
  encrypted: boolean;
  uploadFileCount: number;
  recordCounts: RestoreVerificationReport['recordCounts'];
}> {
  const { uid, userEmail = null, dbSnapshot, attachmentsOverride, encryptionPassword } = params;
  const compact = buildCompactCloudSnapshot(dbSnapshot);
  const dbJson = JSON.stringify(compact, null, 2);
  const contentSha256 = await sha256BytesHex(dbJson);
  const createdAtIST = getISTTimestamp();
  const todayIST = getISTDateString();
  const safeUidShort = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 8) || 'user';
  const fileName = `kutumba_user_${safeUidShort}_${todayIST}_${Date.now().toString(36)}.zip`;

  const attachments =
    attachmentsOverride !== undefined
      ? attachmentsOverride
      : await listUserAttachmentsForBackup(uid, dbSnapshot);

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  zip.file('family_finance.json', dbJson);

  const manifestAttachments: Array<{
    id: string;
    zipPath: string;
    filename: string;
    mimeType: string;
    documentType: string;
    sizeBytes: number;
    sha256: string;
  }> = [];

  for (const att of attachments) {
    const parsed = parseDataUrlParts(att.dataUrl);
    if (!parsed) continue;
    const attSha = att.sha256 || (await sha256BytesHex(parsed.bytes));
    const safeName = (att.filename || `${att.id}.bin`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const zipPath = att.zipPath || `attachments/${toSafeId(att.id, 'att')}__${safeName}`;
    zip.file(zipPath, parsed.bytes);
    manifestAttachments.push({
      id: att.id,
      zipPath,
      filename: att.filename,
      mimeType: att.mimeType || parsed.mimeType,
      documentType: att.documentType || 'general',
      sizeBytes: parsed.bytes.byteLength,
      sha256: attSha,
    });
  }

  const recordCounts = buildRecordCounts(dbSnapshot);
  const manifestPayload = {
    app: 'Kutumba Finance',
    format: 'kutumba-user-zip-v2',
    scope: 'personal_cloud',
    userId: uid,
    userEmail: userEmail || undefined,
    createdAtIST,
    checksumSha256: contentSha256,
    uploadFileCount: manifestAttachments.length,
    fileCount: 1 + manifestAttachments.length,
    recordCounts,
    attachments: manifestAttachments,
  };

  zip.file('manifest.json', JSON.stringify(manifestPayload, null, 2));

  const plainZipBytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  if (encryptionPassword && encryptionPassword.trim().length > 0) {
    const encryptedEnvelope = await encryptZipBytesWithPassword(plainZipBytes, encryptionPassword.trim());
    const outerZip = new JSZip();
    outerZip.file('encrypted_archive.json', JSON.stringify(encryptedEnvelope, null, 2));
    outerZip.file(
      'manifest.json',
      JSON.stringify(
        {
          app: 'Kutumba Finance',
          format: 'kutumba-user-encrypted-zip-v1',
          scope: 'personal_cloud',
          encrypted: true,
          userId: uid,
          userEmail: userEmail || undefined,
          createdAtIST,
          uploadFileCount: manifestAttachments.length,
          fileCount: 1 + manifestAttachments.length,
          recordCounts,
        },
        null,
        2
      )
    );
    const encZipBytes = await outerZip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
    const archiveSha256 = await sha256BytesHex(encZipBytes);
    const encCopy = new Uint8Array(encZipBytes.byteLength);
    encCopy.set(encZipBytes);
    return {
      blob: new Blob([encCopy.buffer], { type: 'application/zip' }),
      fileName,
      sha256: archiveSha256,
      contentSha256,
      encrypted: true,
      uploadFileCount: manifestAttachments.length,
      recordCounts,
    };
  }

  const archiveSha256 = await sha256BytesHex(plainZipBytes);
  const plainCopy = new Uint8Array(plainZipBytes.byteLength);
  plainCopy.set(plainZipBytes);
  return {
    blob: new Blob([plainCopy.buffer], { type: 'application/zip' }),
    fileName,
    sha256: archiveSha256,
    contentSha256,
    encrypted: false,
    uploadFileCount: manifestAttachments.length,
    recordCounts,
  };
}

export function buildUserBackupStatusSummary(params: {
  backups: UserCloudBackupDoc[];
  driveConnectedAccount?: string | null;
  driveDisplayName?: string | null;
  driveFolderId?: string | null;
  driveFolderName?: string | null;
  driveConnectionState?: BackupStatusSummary['driveConnectionState'];
  driveTokenAuthMode?: BackupStatusSummary['driveTokenAuthMode'];
  driveReconnectReason?: string | null;
  lastDriveError?: string | null;
}): BackupStatusSummary {
  const {
    backups,
    driveConnectedAccount = null,
    driveDisplayName = null,
    driveFolderId = null,
    driveFolderName = 'Kutumba Finance Backups',
    driveConnectionState = 'not_connected',
    driveTokenAuthMode = 'none',
    driveReconnectReason = null,
    lastDriveError = null,
  } = params;
  const sorted = [...backups].sort((a, b) =>
    (b.createdAtIST || '').localeCompare(a.createdAtIST || '')
  );
  const latest = sorted[0];
  const latestSuccess = sorted.find((b) => b.status === 'success' && b.verified);
  const latestAuto = sorted.find((b) => b.source === 'auto' && b.status === 'success');
  const latestManual = sorted.find((b) => b.source === 'manual' && b.status === 'success');

  const computedDestination: BackupStatusSummary['lastBackupDestination'] = latest
    ? latest.destination === 'google_drive'
      ? 'google_drive'
      : 'firebase_cloud'
    : null;

  return {
    driveConnectedAccount,
    driveDisplayName,
    driveConnectedAt: null,
    driveFolderId,
    driveFolderName: driveFolderName || 'Kutumba Finance Backups',
    driveConnectionState,
    driveTokenAuthMode,
    driveReconnectReason,
    lastManualBackupAt: latestManual?.createdAtIST || null,
    lastAutoBackupAt: latestAuto?.createdAtIST || null,
    lastSuccessfulBackupAt: latestSuccess?.createdAtIST || null,
    lastBackupStatus: latest ? latest.status : 'never',
    lastBackupFileName: latest?.fileName || null,
    lastBackupFileSize: latest?.sizeBytes ?? null,
    lastBackupVerified: Boolean(latest?.verified),
    lastBackupDestination: computedDestination,
    lastBackupError:
      latest?.status === 'failed'
        ? latest.error || 'Backup failed'
        : lastDriveError || null,
    nextScheduledBackupIST: 'Daily automatic cloud backup active (+ Drive when connected)',
    autoScheduleEnabled: true,
    retentionDays: USER_BACKUP_RETENTION_COUNT,
    history: sorted.slice(0, 60).map((b) => ({
      id: b.id,
      fileName: b.fileName,
      createdAtIST: b.createdAtIST,
      sizeBytes: b.sizeBytes,
      sha256: b.checksumSha256,
      encrypted: b.encrypted,
      verified: b.verified,
      source: b.source === 'auto' ? 'scheduled' : b.source,
      destination: b.destination === 'google_drive' ? 'google_drive' : 'firebase_cloud',
      status: b.status,
      error: b.error,
    })),
    alerts: [],
  };
}

export async function verifyAndParseUserUploadFile(params: {
  fileName: string;
  contentTextOrDataUrl: string | ArrayBuffer | Uint8Array;
  isZip?: boolean;
  currentUserId?: string;
  currentDbLastUpdatedAt?: string;
  password?: string;
}): Promise<{
  report: RestoreVerificationReport;
  snapshot: FamilyFinanceDB | null;
  attachments: ExtractedUserAttachment[];
}> {
  const { fileName, contentTextOrDataUrl, currentUserId, currentDbLastUpdatedAt, password } = params;
  const warnings: string[] = [];
  const errors: string[] = [];
  let parsedSnapshot: FamilyFinanceDB | null = null;
  const extractedAttachments: ExtractedUserAttachment[] = [];
  let checksumVerified = false;
  let encrypted = false;
  let createdAtIST: string | undefined;
  let manifestVersion: string | undefined;
  let backupUserId: string | undefined;
  let backupUserEmail: string | undefined;
  let integrityFailureReason: RestoreVerificationReport['integrityFailureReason'] | undefined;

  const loadZipObject = async (rawInput: string | ArrayBuffer | Uint8Array) => {
    const { default: JSZip } = await import('jszip');
    if (rawInput instanceof ArrayBuffer || rawInput instanceof Uint8Array) {
      return JSZip.loadAsync(rawInput);
    }
    const b64 = rawInput.includes(',') ? rawInput.split(',')[1] : rawInput;
    return JSZip.loadAsync(b64, { base64: true });
  };

  const isZipFile = params.isZip || fileName.toLowerCase().endsWith('.zip');

  try {
    if (isZipFile) {
      let zip = await loadZipObject(contentTextOrDataUrl);

      // Handle encrypted customer archive wrapper if present
      const encEntry = zip.file('encrypted_archive.json');
      if (encEntry) {
        encrypted = true;
        const manifestTopEntry = zip.file('manifest.json');
        if (manifestTopEntry) {
          const mTop = JSON.parse(await manifestTopEntry.async('text'));
          manifestVersion = mTop.format;
          backupUserId = mTop.userId;
          backupUserEmail = mTop.userEmail;
          createdAtIST = mTop.createdAtIST;
        }
        if (!password || !password.trim()) {
          integrityFailureReason = 'invalid_key';
          errors.push('Encrypted archive requires your backup password to verify and restore.');
        } else {
          const envelope = JSON.parse(await encEntry.async('text'));
          const innerBytes = await decryptZipBytesWithPassword(envelope, password.trim());
          zip = await loadZipObject(innerBytes);
        }
      }

      if (errors.length === 0) {
        const dbEntry = zip.file('family_finance.json');
        if (!dbEntry) {
          integrityFailureReason = 'invalid_schema';
          errors.push('ZIP archive does not contain family_finance.json');
        } else {
          const dbText = await dbEntry.async('text');
          parsedSnapshot = JSON.parse(dbText) as FamilyFinanceDB;
          const manifestEntry = zip.file('manifest.json');
          const manifestAttachmentsMap = new Map<string, any>();

          if (manifestEntry) {
            const manifest = JSON.parse(await manifestEntry.async('text'));
            manifestVersion = manifest.format || 'manifest-v1';
            backupUserId = manifest.userId || backupUserId;
            backupUserEmail = manifest.userEmail || backupUserEmail;
            createdAtIST = manifest.createdAtIST || createdAtIST;

            if (Array.isArray(manifest.attachments)) {
              for (const ma of manifest.attachments) {
                if (ma?.zipPath) {
                  manifestAttachmentsMap.set(String(ma.zipPath), ma);
                }
              }
            }

            if (manifest.checksumSha256) {
              const actual = await sha256BytesHex(dbText);
              checksumVerified = actual === manifest.checksumSha256;
              if (!checksumVerified) {
                integrityFailureReason = 'checksum_mismatch';
                errors.push('Archive checksum mismatch: ZIP file may be corrupted or modified.');
              }
            } else {
              checksumVerified = true;
            }
          } else {
            checksumVerified = true;
          }

          // Extract & verify all attachment binaries stored in attachments/*
          const attachmentZipPaths = Object.keys(zip.files)
            .filter((p) => p.startsWith('attachments/') && !zip.files[p].dir)
            .sort();

          for (const zp of attachmentZipPaths) {
            const fileObj = zip.files[zp];
            const bytes = await fileObj.async('uint8array');
            const actualSha = await sha256BytesHex(bytes);
            const meta = manifestAttachmentsMap.get(zp);

            if (meta?.sha256 && actualSha !== meta.sha256) {
              checksumVerified = false;
              integrityFailureReason = 'checksum_mismatch';
              errors.push(`Attachment checksum mismatch for "${meta.filename || zp}".`);
              continue;
            }

            const baseName = zp.slice('attachments/'.length);
            let parsedId = meta?.id ? String(meta.id) : '';
            let parsedFilename = meta?.filename ? String(meta.filename) : '';
            if (!parsedId) {
              const dblIdx = baseName.indexOf('__');
              if (dblIdx > 0) {
                parsedId = baseName.slice(0, dblIdx);
                parsedFilename = baseName.slice(dblIdx + 2);
              } else {
                const sglIdx = baseName.indexOf('_');
                parsedId = sglIdx > 0 ? baseName.slice(0, sglIdx) : baseName;
                parsedFilename = sglIdx > 0 ? baseName.slice(sglIdx + 1) : baseName;
              }
            }
            const mimeType = String(meta?.mimeType || inferMimeTypeFromFilename(parsedFilename));
            const documentType = String(meta?.documentType || 'general');
            const dataUrl = bytesToDataUrl(bytes, mimeType);
            extractedAttachments.push({
              id: toSafeId(parsedId, 'att'),
              documentType,
              filename: clampStr(parsedFilename || `${parsedId}.bin`, 160),
              mimeType: clampStr(mimeType, 80),
              dataUrl,
              sha256: actualSha,
              zipPath: zp,
            });
          }

          if (manifestAttachmentsMap.size > extractedAttachments.length && errors.length === 0) {
            integrityFailureReason = 'corrupted';
            errors.push('One or more manifest-listed attachment files are missing from the ZIP archive.');
            checksumVerified = false;
          }
        }
      }
    } else {
      let jsonStr =
        typeof contentTextOrDataUrl === 'string'
          ? contentTextOrDataUrl
          : new TextDecoder().decode(
              contentTextOrDataUrl instanceof Uint8Array
                ? contentTextOrDataUrl
                : new Uint8Array(contentTextOrDataUrl)
            );
      if (jsonStr.startsWith('data:')) {
        const b64 = jsonStr.split(',')[1] || '';
        jsonStr = new TextDecoder().decode(base64ToUint8Array(b64));
      }
      const raw = JSON.parse(jsonStr);
      if (raw && typeof raw === 'object') {
        if (typeof raw.userId === 'string' && raw.userId.trim()) {
          backupUserId = raw.userId.trim();
        } else if (typeof raw.backupUserId === 'string' && raw.backupUserId.trim()) {
          backupUserId = raw.backupUserId.trim();
        }
        if (typeof raw.userEmail === 'string' && raw.userEmail.trim()) {
          backupUserEmail = raw.userEmail.trim();
        }
      }
      if (raw && raw.alg === 'AES-GCM-256' && raw.ciphertext) {
        encrypted = true;
        const decrypted = await decryptPayload<FamilyFinanceDB>(raw, null);
        parsedSnapshot = decrypted;
      } else {
        parsedSnapshot = raw as FamilyFinanceDB;
      }
      createdAtIST = parsedSnapshot?.lastUpdatedAt;
      checksumVerified = isValidKutumbaBackupShape(parsedSnapshot);
    }
  } catch (err: any) {
    integrityFailureReason = encrypted && password ? 'invalid_key' : 'corrupted';
    errors.push(
      encrypted && password
        ? 'Incorrect backup password or corrupted encrypted archive.'
        : err?.message || 'Unable to parse backup file.'
    );
  }

  if (parsedSnapshot && !isValidKutumbaBackupShape(parsedSnapshot)) {
    integrityFailureReason = integrityFailureReason || 'invalid_schema';
    errors.push('Backup JSON is missing required TM Cashbook collections (bankAccounts, rentalHouses, incomes, expenses, settings).');
  }

  if (currentUserId && backupUserId && backupUserId !== currentUserId) {
    integrityFailureReason = 'unauthorized_uid';
    errors.push(
      `Security rejection: This archive belongs to customer account "${backupUserEmail || backupUserId}" (UID "${backupUserId}") and cannot be restored into active UID "${currentUserId}".`
    );
  }

  if (
    parsedSnapshot &&
    errors.length === 0 &&
    currentDbLastUpdatedAt &&
    createdAtIST &&
    createdAtIST < currentDbLastUpdatedAt
  ) {
    warnings.push(
      `This backup (${createdAtIST}) is OLDER than your current workspace (${currentDbLastUpdatedAt}). Restoring it will replace newer entries.`
    );
  }

  const migrated = parsedSnapshot && isValidKutumbaBackupShape(parsedSnapshot)
    ? ensureDbMigrations(parsedSnapshot)
    : createFreshZeroDatabase();
  const format: RestoreVerificationReport['format'] = isZipFile
    ? encrypted
      ? 'encrypted_zip'
      : 'plain_zip'
    : 'json';

  return {
    snapshot: errors.length === 0 ? migrated : null,
    attachments: errors.length === 0 ? extractedAttachments : [],
    report: {
      valid: errors.length === 0,
      format,
      fileName,
      createdAtIST,
      encrypted,
      checksumVerified,
      integrityFailureReason,
      fileCount: parsedSnapshot ? 1 + extractedAttachments.length : 0,
      uploadFileCount: extractedAttachments.length,
      hasAdminCredentials: false,
      hasRecoveryQuestion: false,
      hasBrandingSettings: Boolean(migrated.settings?.branding),
      hasModuleSettings: Boolean(migrated.settings?.modules),
      manifestVersion,
      backupUserId,
      backupUserEmail,
      attachmentNames: extractedAttachments.map((a) => a.filename),
      recordCounts: buildRecordCounts(migrated),
      warnings,
      errors,
    },
  };
}

export interface SyncUserActivitySessionPayload {
  sessionId: string;
  uid: string;
  userName: string;
  email?: string | null;
  loginMethod: 'Google' | 'Email' | 'Admin';
  loginAt: string;
  loginDateIST: string;
  logoutAt?: string | null;
  lastHeartbeatAt: string;
  activeSeconds: number;
  durationSource: 'measured' | 'estimated';
  status: 'active' | 'ended' | 'timed_out';
  closeReason?: 'logout' | 'browser_close' | 'timeout' | null;
  deviceId?: string | null;
  deviceLabel?: string | null;
  browserName?: string | null;
  osName?: string | null;
  deviceType?: 'Desktop' | 'Mobile' | 'Tablet' | 'Unknown';
  activeIntervals?: Array<{ startMs: number; endMs: number }>;
  isCreate?: boolean;
}

/**
 * Writes/updates ONLY the caller's own isolated /userActivitySessions/{sessionId} doc.
 * Zero financial data is included. Fails silently if offline or not permitted.
 */
export async function syncUserActivitySessionToFirestore(
  payload: SyncUserActivitySessionPayload
): Promise<boolean> {
  try {
    const safeSessionId = toSafeId(payload.sessionId, 'sess');
    const safeUid = toSafeId(payload.uid, 'user');
    const ref = doc(db, 'userActivitySessions', safeSessionId);
    const mutableFields = stripUndefined({
      userName: clampStr(payload.userName || 'Kutumba User', 120, 'Kutumba User'),
      email: optStr(payload.email, 254),
      logoutAt: optStr(payload.logoutAt, 40),
      lastHeartbeatAt: clampStr(payload.lastHeartbeatAt || new Date().toISOString(), 40),
      activeSeconds: nonNegNum(payload.activeSeconds, 0),
      durationSource: payload.durationSource === 'measured' ? 'measured' : 'estimated',
      status:
        payload.status === 'active' || payload.status === 'ended' || payload.status === 'timed_out'
          ? payload.status
          : 'active',
      closeReason:
        payload.closeReason === 'logout' ||
        payload.closeReason === 'browser_close' ||
        payload.closeReason === 'timeout'
          ? payload.closeReason
          : undefined,
      deviceId: optStr(payload.deviceId, 128),
      deviceLabel: optStr(payload.deviceLabel, 120),
      browserName: optStr(payload.browserName, 60),
      osName: optStr(payload.osName, 60),
      deviceType:
        payload.deviceType === 'Desktop' ||
        payload.deviceType === 'Mobile' ||
        payload.deviceType === 'Tablet'
          ? payload.deviceType
          : 'Unknown',
      activeIntervals: Array.isArray(payload.activeIntervals)
        ? payload.activeIntervals.slice(-200).map((sp) => ({
            startMs: finiteNum(sp.startMs, 0),
            endMs: finiteNum(sp.endMs, 0),
          }))
        : undefined,
      updatedAt: serverTimestamp(),
    });

    if (payload.isCreate) {
      await setDoc(
        ref,
        stripUndefined({
          sessionId: safeSessionId,
          userId: safeUid,
          loginMethod:
            payload.loginMethod === 'Google' || payload.loginMethod === 'Admin'
              ? payload.loginMethod
              : 'Email',
          loginAt: clampStr(payload.loginAt || new Date().toISOString(), 40),
          loginDateIST: clampStr(payload.loginDateIST || getISTDateString(), 20),
          ...mutableFields,
          createdAt: serverTimestamp(),
        })
      );
      return true;
    }

    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(
        ref,
        stripUndefined({
          sessionId: safeSessionId,
          userId: safeUid,
          loginMethod:
            payload.loginMethod === 'Google' || payload.loginMethod === 'Admin'
              ? payload.loginMethod
              : 'Email',
          loginAt: clampStr(payload.loginAt || new Date().toISOString(), 40),
          loginDateIST: clampStr(payload.loginDateIST || getISTDateString(), 20),
          ...mutableFields,
          createdAt: serverTimestamp(),
        })
      );
      return true;
    }

    await updateDoc(ref, mutableFields);
    return true;
  } catch {
    return false;
  }
}

// --- FAMILY WORKSPACE MULTI-USER RBAC, INVITES & WORKSPACE SWITCHING ---

export async function fetchWorkspaceMembers(ownerUid: string): Promise<FamilyWorkspaceMember[]> {
  const colPath = `users/${ownerUid}/workspaceMembers`;
  try {
    const snap = await getDocs(query(collection(db, colPath), where('userId', '==', ownerUid)));
    return snap.docs.map((d) => {
      const data = stripFirestoreMetaFields(d.data());
      return {
        uid: String(data.uid || d.id),
        userId: ownerUid,
        email: String(data.email || ''),
        displayName: String(data.displayName || 'Family Member'),
        role: data.role || 'View Only',
        active: data.active !== false,
        permissions: data.permissions,
        invitedByUid: data.invitedByUid,
        joinedAt: String(data.joinedAt || ''),
        updatedAt: data.updatedAt,
      } as FamilyWorkspaceMember;
    });
  } catch {
    return [];
  }
}

export async function saveWorkspaceMember(
  ownerUid: string,
  member: FamilyWorkspaceMember
): Promise<void> {
  const ser = serializeWorkspaceMember(ownerUid, member);
  const path = `users/${ownerUid}/workspaceMembers/${ser.uid}`;
  const ref = doc(db, path);
  const existing = await getDoc(ref).catch(() => null);
  if (existing?.exists()) {
    const patch: Record<string, any> = { ...ser };
    delete patch.uid;
    delete patch.userId;
    delete patch.invitedByUid;
    delete patch.inviteId;
    delete patch.joinedAt;
    patch.updatedAt = serverTimestamp();
    await commitBatchOps([{ kind: 'update', path, data: patch }]);
  } else {
    await commitBatchOps([
      {
        kind: 'set',
        path,
        data: {
          ...ser,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
    ]);
  }
}

export async function removeWorkspaceMember(ownerUid: string, memberUid: string): Promise<void> {
  const safeMemberUid = toSafeId(memberUid, 'member');
  const path = `users/${ownerUid}/workspaceMembers/${safeMemberUid}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchWorkspaceInvites(ownerUid: string): Promise<FamilyWorkspaceInvite[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'familyInvites'), where('userId', '==', ownerUid))
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, any>;
      return {
        id: String(data.id || d.id),
        ownerUid: String(data.ownerUid || ownerUid),
        ownerName: String(data.ownerName || 'Workspace Owner'),
        ownerEmail: data.ownerEmail,
        invitedEmail: String(data.invitedEmail || ''),
        invitedEmailLower: String(data.invitedEmailLower || ''),
        invitedName: data.invitedName,
        role: data.role || 'Family Member',
        permissions: data.permissions,
        status: data.status || 'pending',
        expiresAt: String(data.expiresAt || ''),
        createdAt: String(data.clientCreatedAt || ''),
        acceptedByUid: data.acceptedByUid,
        acceptedAt: data.acceptedAt,
        revokedAt: data.revokedAt,
        updatedAt: data.clientUpdatedAt,
      } as FamilyWorkspaceInvite;
    });
  } catch {
    return [];
  }
}

export async function createWorkspaceInvite(invite: FamilyWorkspaceInvite): Promise<void> {
  const ser = serializeWorkspaceInvite(invite);
  const path = `familyInvites/${ser.id}`;
  await commitBatchOps([
    {
      kind: 'set',
      path,
      data: {
        ...ser,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
  ]);
}

export async function revokeWorkspaceInvite(inviteId: string): Promise<void> {
  const safeId = toSafeId(inviteId, 'finv');
  const path = `familyInvites/${safeId}`;
  const nowIso = new Date().toISOString();
  await commitBatchOps([
    {
      kind: 'update',
      path,
      data: {
        status: 'revoked',
        revokedAt: nowIso,
        clientUpdatedAt: nowIso,
        updatedAt: serverTimestamp(),
      },
    },
  ]);
}

export async function fetchPendingInvitesForEmail(
  email: string | null | undefined
): Promise<FamilyWorkspaceInvite[]> {
  const lower = (email || '').trim().toLowerCase();
  if (!lower) return [];
  try {
    const snap = await getDocs(
      query(collection(db, 'familyInvites'), where('invitedEmailLower', '==', lower))
    );
    const nowIso = new Date().toISOString();
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, any>;
        return {
          id: String(data.id || d.id),
          ownerUid: String(data.ownerUid || data.userId || ''),
          ownerName: String(data.ownerName || 'Workspace Owner'),
          ownerEmail: data.ownerEmail,
          invitedEmail: String(data.invitedEmail || lower),
          invitedEmailLower: String(data.invitedEmailLower || lower),
          invitedName: data.invitedName,
          role: data.role || 'Family Member',
          permissions: data.permissions,
          status: data.status || 'pending',
          expiresAt: String(data.expiresAt || ''),
          createdAt: String(data.clientCreatedAt || ''),
          acceptedByUid: data.acceptedByUid,
          acceptedAt: data.acceptedAt,
          revokedAt: data.revokedAt,
          updatedAt: data.clientUpdatedAt,
        } as FamilyWorkspaceInvite;
      })
      .filter((inv) => inv.status === 'pending' && (!inv.expiresAt || inv.expiresAt > nowIso));
  } catch {
    return [];
  }
}

export async function acceptWorkspaceInvite(params: {
  invite: FamilyWorkspaceInvite;
  acceptorUid: string;
  acceptorEmail: string;
  acceptorName: string;
}): Promise<FamilyWorkspaceMember> {
  const { invite, acceptorUid, acceptorEmail, acceptorName } = params;
  const nowIso = new Date().toISOString();
  const safeInviteId = toSafeId(invite.id, 'finv');
  const member: FamilyWorkspaceMember & { inviteId: string } = {
    uid: acceptorUid,
    userId: invite.ownerUid,
    email: acceptorEmail.trim().toLowerCase(),
    displayName: acceptorName.trim() || invite.invitedName || acceptorEmail.split('@')[0] || 'Family Member',
    role: invite.role,
    active: true,
    permissions: invite.permissions,
    invitedByUid: invite.ownerUid,
    inviteId: safeInviteId,
    joinedAt: nowIso,
    updatedAt: nowIso,
  };
  const serMember = serializeWorkspaceMember(invite.ownerUid, member);
  const serLink = serializeUserWorkspaceLink({
    uid: acceptorUid,
    activeWorkspaceOwnerUid: invite.ownerUid,
    workspaceName: invite.ownerName,
    role: invite.role,
    updatedAt: nowIso,
  });

  await commitBatchOps([
    {
      kind: 'update',
      path: `familyInvites/${safeInviteId}`,
      data: {
        status: 'accepted',
        acceptedByUid: acceptorUid,
        acceptedAt: nowIso,
        clientUpdatedAt: nowIso,
        updatedAt: serverTimestamp(),
      },
    },
    {
      kind: 'set',
      path: `users/${invite.ownerUid}/workspaceMembers/${acceptorUid}`,
      data: {
        ...serMember,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
    {
      kind: 'set',
      path: `userWorkspaceLinks/${acceptorUid}`,
      data: {
        ...serLink,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    },
  ]);

  return member;
}

export async function fetchUserWorkspaceLink(uid: string): Promise<UserWorkspaceLink | null> {
  try {
    const snap = await getDoc(doc(db, `userWorkspaceLinks/${uid}`));
    if (!snap.exists()) return null;
    const data = stripFirestoreMetaFields(snap.data());
    return {
      uid: String(data.uid || uid),
      activeWorkspaceOwnerUid: String(data.activeWorkspaceOwnerUid || uid),
      workspaceName: data.workspaceName,
      role: data.role || 'Owner',
      updatedAt: data.updatedAt,
    };
  } catch {
    return null;
  }
}

export async function setUserWorkspaceLink(link: UserWorkspaceLink): Promise<void> {
  const ser = serializeUserWorkspaceLink(link);
  const path = `userWorkspaceLinks/${ser.uid}`;
  const existing = await getDoc(doc(db, path)).catch(() => null);
  if (existing?.exists()) {
    const patch: Record<string, any> = { ...ser };
    delete patch.uid;
    delete patch.userId;
    patch.updatedAt = serverTimestamp();
    await commitBatchOps([{ kind: 'update', path, data: patch }]);
  } else {
    await commitBatchOps([
      {
        kind: 'set',
        path,
        data: {
          ...ser,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      },
    ]);
  }
}

export async function clearUserWorkspaceLink(uid: string): Promise<void> {
  const path = `userWorkspaceLinks/${uid}`;
  try {
    await deleteDoc(doc(db, path));
  } catch {
    // Non-fatal if doc doesn't exist
  }
}

