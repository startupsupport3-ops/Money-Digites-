import {
  GoogleAuthProvider,
  User,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  FieldValue,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { adminAuth, adminDb, OperationType } from '../firebase';
import {
  AuditLog,
  BankAccount,
  BankTransferRecord,
  BudgetRule,
  BusinessInventoryItem,
  BusinessParty,
  BusinessProfile,
  BusinessRecord,
  ChittiRecord,
  CreditCardPayment,
  CreditCardRecord,
  CreditCardTransaction,
  ExpenseRecord,
  FamilyFinanceDB,
  IncomeRecord,
  LoanRecord,
  MoneyGivenRecord,
  RecurringReminder,
  RentalHouse,
  SavingsGoal,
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
  serializeVehicle,
  serializeVehicleDocument,
  serializeVehicleFuelLog,
  serializeVehicleMaintenanceLog,
  serializeVehicleServiceSchedule,
  serializeVehicleTrip,
} from './firestoreSerializers';
import { normalizeChittiRecord } from '../utils/chittiFinance';
import { DEFAULT_BRANDING, mergeBrandingWithDefaults } from '../utils/branding';
import { getISTDateString, getISTTimestamp } from '../utils/dateIST';
import {
  DEFAULT_BUSINESS_CATEGORIES,
  DEFAULT_DASHBOARD_CARDS,
  ensureDbMigrations,
} from '../utils/migrations';
import {
  UserActivityStore,
  UserLoginSessionRecord,
  createEmptyActivityStore,
  normalizeActivityStore,
} from '../utils/userActivity';
import {
  AUTHORIZED_ADMIN_CLOUD_EMAIL,
  AdminCloudAttachment,
  AdminCloudCredentials,
  AdminCloudSyncSnapshot,
  MAX_FIRESTORE_ACTIVITY_JSON_LEN,
  MAX_FIRESTORE_ATTACHMENT_DATAURL_LEN,
  isAuthorizedAdminCloudEmail,
  isSafeRelativeUploadPath,
  mergeUserActivityStores,
  sanitizeAdminAttachmentId,
} from './adminCloudHelpers';

const ADMIN_ROOT = 'adminWorkspaces';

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
  return String(value).slice(0, maxLen);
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

function stripMeta<T extends Record<string, any>>(docData: T): T {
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

function serializeSettings(adminUid: string, financeDb: FamilyFinanceDB) {
  const s = financeDb.settings;
  const validLangs = ['en', 'kn', 'ta', 'te', 'ml', 'hi'];
  return stripUndefined({
    userId: adminUid,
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

function serializeBankAccount(adminUid: string, acc: BankAccount) {
  const validSubtypes = ['Savings', 'Current', 'Joint', 'Cash', 'UPI'];
  const validAcctStatuses = ['Active', 'Inactive'];
  return stripUndefined({
    id: toSafeId(acc.id, 'acc'),
    userId: adminUid,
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

function serializeBankTransfer(adminUid: string, tr: BankTransferRecord) {
  return stripUndefined({
    id: toSafeId(tr.id, 'tr'),
    userId: adminUid,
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

function serializeRentalHouse(adminUid: string, h: RentalHouse) {
  const validRentStatuses = ['paid', 'received', 'pending', 'overdue', 'partial'];
  return stripUndefined({
    id: toSafeId(h.id, 'house'),
    userId: adminUid,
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

function serializeIncome(adminUid: string, inc: IncomeRecord) {
  return stripUndefined({
    id: toSafeId(inc.id, 'inc'),
    userId: adminUid,
    date: clampStr(inc.date || getISTDateString(), 20),
    amount: nonNegNum(inc.amount, 0),
    source: clampStr(inc.source || 'Income', 120),
    category: clampStr(inc.category || inc.source || 'Income', 120),
    bankAccountId: optStr(inc.bankAccountId, 128),
    paymentMethod: optStr(inc.paymentMethod, 60),
    description: optStr(inc.description, 500),
    receivedBy: optStr(inc.receivedBy, 80),
    isRecurring: inc.isRecurring !== undefined ? Boolean(inc.isRecurring) : undefined,
    incomeStatus:
      inc.incomeStatus === 'expected' ? 'expected' : inc.incomeStatus === 'received' ? 'received' : undefined,
    notes: optStr(inc.notes, 1000),
    receiptUrl: optStr(inc.receiptUrl, 500),
    visibility: inc.visibility === 'personal' ? 'personal' : inc.visibility === 'family' ? 'family' : undefined,
    ownerMemberId: optStr(inc.ownerMemberId, 128),
    clientUpdatedAt: optStr(inc.updatedAt, 40),
  });
}

function serializeExpense(adminUid: string, exp: ExpenseRecord) {
  const validStatuses = ['paid', 'received', 'pending', 'overdue', 'partial'];
  return stripUndefined({
    id: toSafeId(exp.id, 'exp'),
    userId: adminUid,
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

function serializeBusinessRecord(adminUid: string, biz: BusinessRecord) {
  return stripUndefined({
    id: toSafeId(biz.id, 'biz'),
    userId: adminUid,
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

function serializeSavingsGoal(adminUid: string, sav: SavingsGoal) {
  return stripUndefined({
    id: toSafeId(sav.id, 'sav'),
    userId: adminUid,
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

function serializeLoan(adminUid: string, loan: LoanRecord) {
  return stripUndefined({
    id: toSafeId(loan.id, 'loan'),
    userId: adminUid,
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

function serializeMoneyGiven(adminUid: string, mg: MoneyGivenRecord) {
  const validStatuses = ['pending', 'partial', 'returned'];
  return stripUndefined({
    id: toSafeId(mg.id, 'mg'),
    userId: adminUid,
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

function serializeReminder(adminUid: string, rem: RecurringReminder) {
  const validFreq = ['this_month', 'monthly', 'quarterly', 'annual', 'one-time'];
  const validStatus = ['paid', 'received', 'pending', 'overdue', 'partial'];
  const validRelTypes = ['house_rent', 'house_bescom', 'household_expense', 'money_given', 'custom'];
  return stripUndefined({
    id: toSafeId(rem.id, 'rem'),
    userId: adminUid,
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

function serializeAuditLog(adminUid: string, log: AuditLog) {
  const validActions = ['create', 'update', 'delete', 'settings', 'auth', 'backup'];
  return stripUndefined({
    id: toSafeId(log.id, 'log'),
    userId: adminUid,
    timestamp: clampStr(log.timestamp || getISTTimestamp(), 40),
    action: validActions.includes(log.action) ? log.action : 'update',
    entity: clampStr(log.entity || 'Database', 100),
    details: clampStr(log.details || '', 500),
    user: clampStr(log.user || 'Admin', 120),
  });
}

type BatchOp =
  | { kind: 'set'; path: string; data: Record<string, any> }
  | { kind: 'update'; path: string; data: Record<string, any> }
  | { kind: 'delete'; path: string };

async function commitAdminBatchOps(ops: BatchOp[]): Promise<void> {
  if (ops.length === 0) return;
  const CHUNK_SIZE = 380;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(adminDb);
    for (const op of chunk) {
      const ref = doc(adminDb, op.path);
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
    } catch (err) {
      const firstOp = chunk[0];
      const msg = err instanceof Error ? err.message : String(err);
      const opType =
        firstOp.kind === 'set'
          ? OperationType.CREATE
          : firstOp.kind === 'update'
            ? OperationType.UPDATE
            : OperationType.DELETE;
      throw new Error(`Admin Firestore ${opType} failed at ${firstOp.path}: ${msg}`);
    }
  }
}

async function queryAdminSubcollection(adminUid: string, subcol: string) {
  const colPath = `${ADMIN_ROOT}/${adminUid}/${subcol}`;
  const q = query(collection(adminDb, colPath), where('userId', '==', adminUid));
  return await getDocs(q);
}

export async function verifyAndKeepAuthorizedAdminUser(user: User | null): Promise<User | null> {
  if (!user) return null;
  if (!isAuthorizedAdminCloudEmail(user.email, user.emailVerified)) {
    await signOut(adminAuth).catch(() => {});
    return null;
  }
  return user;
}

export async function signInAdminCloudWithGoogle(
  preferRedirect = false
): Promise<{ success: boolean; user?: User; redirectStarted?: boolean; error?: string }> {
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    if (preferRedirect) {
      await signInWithRedirect(adminAuth, provider);
      return { success: true, redirectStarted: true };
    }
    const cred = await signInWithPopup(adminAuth, provider);
    if (!isAuthorizedAdminCloudEmail(cred.user.email, cred.user.emailVerified)) {
      await signOut(adminAuth).catch(() => {});
      return {
        success: false,
        error: `Access denied. Only verified authorized Admin account (${AUTHORIZED_ADMIN_CLOUD_EMAIL}) can unlock Admin Cloud Sync.`,
      };
    }
    return { success: true, user: cred.user };
  } catch (err: any) {
    const code = String(err?.code || '');
    if (code === 'auth/popup-blocked') {
      return {
        success: false,
        error: 'Popup was blocked by browser. Allow popups or retry Google sign-in.',
      };
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return { success: false, error: 'Google sign-in popup was closed before completing.' };
    }
    return { success: false, error: err?.message || 'Admin Cloud Google Sign-In failed.' };
  }
}

export async function resolvePendingAdminCloudRedirect(): Promise<User | null> {
  try {
    const result = await getRedirectResult(adminAuth);
    if (!result?.user) return null;
    return await verifyAndKeepAuthorizedAdminUser(result.user);
  } catch {
    return null;
  }
}

export async function signOutAdminCloud(): Promise<void> {
  await signOut(adminAuth).catch(() => {});
}

export interface LoadedAdminCloudWorkspace {
  exists: boolean;
  syncRevision: number;
  lastSyncedAt?: string | null;
  snapshot: AdminCloudSyncSnapshot | null;
}

export async function loadAdminWorkspaceFromFirestore(
  adminUid: string
): Promise<LoadedAdminCloudWorkspace> {
  const rootSnap = await getDoc(doc(adminDb, `${ADMIN_ROOT}/${adminUid}`));
  if (!rootSnap.exists()) {
    return { exists: false, syncRevision: 0, snapshot: null };
  }

  const rootData = rootSnap.data() || {};
  const [
    settingsSnap,
    credentialsSnap,
    activitySnap,
    activityArchiveSnap,
    bankSnap,
    transferSnap,
    houseSnap,
    incomeSnap,
    expenseSnap,
    businessSnap,
    bizProfilesSnap,
    bizPartiesSnap,
    bizInventorySnap,
    savingsSnap,
    loanSnap,
    moneyGivenSnap,
    creditCardsSnap,
    ccTxSnap,
    ccPaySnap,
    budgetsSnap,
    vehiclesSnap,
    vehicleTripsSnap,
    vehicleFuelSnap,
    vehicleMaintSnap,
    vehicleSchedSnap,
    vehicleDocsSnap,
    chittisSnap,
    reminderSnap,
    attachmentSnap,
    auditSnap,
  ] = await Promise.all([
    getDoc(doc(adminDb, `${ADMIN_ROOT}/${adminUid}/finance/settings`)),
    getDoc(doc(adminDb, `${ADMIN_ROOT}/${adminUid}/config/credentials`)),
    getDoc(doc(adminDb, `${ADMIN_ROOT}/${adminUid}/config/userActivity`)),
    queryAdminSubcollection(adminUid, 'activityArchive').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'bankAccounts'),
    queryAdminSubcollection(adminUid, 'bankTransfers'),
    queryAdminSubcollection(adminUid, 'rentalHouses'),
    queryAdminSubcollection(adminUid, 'incomes'),
    queryAdminSubcollection(adminUid, 'expenses'),
    queryAdminSubcollection(adminUid, 'businessRecords'),
    queryAdminSubcollection(adminUid, 'businessProfiles').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'businessParties').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'businessInventory').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'savingsGoals'),
    queryAdminSubcollection(adminUid, 'loans'),
    queryAdminSubcollection(adminUid, 'moneyGiven'),
    queryAdminSubcollection(adminUid, 'creditCards').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'creditCardTransactions').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'creditCardPayments').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'budgets').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'vehicles').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'vehicleTrips').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'vehicleFuelLogs').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'vehicleMaintenanceLogs').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'vehicleServiceSchedules').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'vehicleDocuments').catch(() => ({ docs: [] } as any)),
    queryAdminSubcollection(adminUid, 'chittis'),
    queryAdminSubcollection(adminUid, 'reminders'),
    queryAdminSubcollection(adminUid, 'attachments'),
    queryAdminSubcollection(adminUid, 'auditLogs'),
  ]);

  const settingsDoc = settingsSnap.exists() ? stripMeta(settingsSnap.data()) : {};
  const credentials: AdminCloudCredentials | null = credentialsSnap.exists()
    ? {
        salt: String(credentialsSnap.data().salt || ''),
        passwordHash: String(credentialsSnap.data().passwordHash || ''),
        securityQuestion: credentialsSnap.data().securityQuestion
          ? String(credentialsSnap.data().securityQuestion)
          : undefined,
        securityAnswerHash: credentialsSnap.data().securityAnswerHash
          ? String(credentialsSnap.data().securityAnswerHash)
          : undefined,
      }
    : null;

  let userActivityStore: UserActivityStore | null = null;
  if (activitySnap.exists()) {
    try {
      const parsed = JSON.parse(String(activitySnap.data().storeJson || ''));
      if (parsed && typeof parsed === 'object' && parsed.users && parsed.sessions) {
        userActivityStore = normalizeActivityStore(parsed);
      }
    } catch {
      userActivityStore = null;
    }
  }
  if (activityArchiveSnap && Array.isArray(activityArchiveSnap.docs) && activityArchiveSnap.docs.length > 0) {
    let accumulated = userActivityStore || createEmptyActivityStore();
    for (const shardDoc of activityArchiveSnap.docs) {
      try {
        const shardParsed = JSON.parse(String(shardDoc.data().storeJson || ''));
        if (shardParsed && typeof shardParsed === 'object') {
          accumulated = mergeUserActivityStores(accumulated, normalizeActivityStore(shardParsed));
        }
      } catch {
        // Skip corrupt archive shard safely
      }
    }
    userActivityStore = accumulated;
  }

  const syncRevision = Number(rootData.syncRevision || 1);
  const assembledDb = ensureDbMigrations({
    version: Number(rootData.schemaVersion || 2),
    syncRevision,
    lastUpdatedAt: String(rootData.lastSyncedAt || getISTTimestamp()),
    appliedMutationIds: Array.isArray(settingsDoc.appliedMutationIds)
      ? settingsDoc.appliedMutationIds
      : [],
    syncConflicts: Array.isArray(settingsDoc.syncConflicts) ? settingsDoc.syncConflicts : [],
    settings: {
      appTitle: settingsDoc.appTitle || DEFAULT_BRANDING.appName,
      branding: mergeBrandingWithDefaults(settingsDoc.branding, settingsDoc.appTitle),
      modules: settingsDoc.modules || {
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
      dashboardCards: { ...DEFAULT_DASHBOARD_CARDS, ...(settingsDoc.dashboardCards || {}) },
      moduleOrder: settingsDoc.moduleOrder,
      businessCategories: settingsDoc.businessCategories || [...DEFAULT_BUSINESS_CATEGORIES],
      businessNames: settingsDoc.businessNames,
      language: settingsDoc.language,
      familyMembers: settingsDoc.familyMembers,
      activeMemberName: settingsDoc.activeMemberName,
      autoLockMinutes:
        typeof settingsDoc.autoLockMinutes === 'number' ? settingsDoc.autoLockMinutes : 15,
      currency: settingsDoc.currency || 'INR',
      onboarding: settingsDoc.onboarding || undefined,
      aiCoachFeedback: Array.isArray(settingsDoc.aiCoachFeedback) ? settingsDoc.aiCoachFeedback : [],
      vehicleSettings: settingsDoc.vehicleSettings || undefined,
      securityQuestion: credentials?.securityQuestion || 'What is your family security keyword?',
      salt: credentials?.salt,
      passwordHash: credentials?.passwordHash,
      securityAnswerHash: credentials?.securityAnswerHash,
    },
    categories: Array.isArray(settingsDoc.categories) ? settingsDoc.categories : [],
    bankAccounts: bankSnap.docs.map((d) => stripMeta(d.data()) as BankAccount),
    bankTransfers: transferSnap.docs.map((d) => stripMeta(d.data()) as BankTransferRecord),
    rentalHouses: houseSnap.docs.map((d) => stripMeta(d.data()) as RentalHouse),
    incomes: incomeSnap.docs.map((d) => stripMeta(d.data()) as IncomeRecord),
    expenses: expenseSnap.docs.map((d) => stripMeta(d.data()) as ExpenseRecord),
    businessRecords: businessSnap.docs.map((d) => stripMeta(d.data()) as BusinessRecord),
    businessProfiles: bizProfilesSnap.docs.map((d: any) => stripMeta(d.data()) as BusinessProfile),
    businessParties: bizPartiesSnap.docs.map((d: any) => stripMeta(d.data()) as BusinessParty),
    businessInventory: bizInventorySnap.docs.map((d: any) => stripMeta(d.data()) as BusinessInventoryItem),
    savingsGoals: savingsSnap.docs.map((d) => stripMeta(d.data()) as SavingsGoal),
    loans: loanSnap.docs.map((d) => stripMeta(d.data()) as LoanRecord),
    moneyGiven: moneyGivenSnap.docs.map((d) => stripMeta(d.data()) as MoneyGivenRecord),
    creditCards: creditCardsSnap.docs.map((d: any) => stripMeta(d.data()) as CreditCardRecord),
    creditCardTransactions: ccTxSnap.docs.map((d: any) => stripMeta(d.data()) as CreditCardTransaction),
    creditCardPayments: ccPaySnap.docs.map((d: any) => stripMeta(d.data()) as CreditCardPayment),
    budgets: budgetsSnap.docs.map((d: any) => stripMeta(d.data()) as BudgetRule),
    vehicles: vehiclesSnap.docs.map((d: any) => stripMeta(d.data()) as VehicleProfile),
    vehicleTrips: vehicleTripsSnap.docs.map((d: any) => stripMeta(d.data()) as VehicleTripRecord),
    vehicleFuelLogs: vehicleFuelSnap.docs.map((d: any) => stripMeta(d.data()) as VehicleFuelLog),
    vehicleMaintenanceLogs: vehicleMaintSnap.docs.map((d: any) => stripMeta(d.data()) as VehicleMaintenanceLog),
    vehicleServiceSchedules: vehicleSchedSnap.docs.map((d: any) => stripMeta(d.data()) as VehicleServiceSchedule),
    vehicleDocuments: vehicleDocsSnap.docs.map((d: any) => stripMeta(d.data()) as VehicleDocumentRecord),
    chittis: chittisSnap.docs.map((d: any) => normalizeChittiRecord(stripMeta(d.data()) as ChittiRecord)),
    recurringReminders: reminderSnap.docs.map((d) => stripMeta(d.data()) as RecurringReminder),
    auditLogs: auditSnap.docs
      .map((d) => stripMeta(d.data()) as AuditLog)
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || '')),
  });

  const attachments: AdminCloudAttachment[] = attachmentSnap.docs
    .map((d) => d.data())
    .filter(
      (d) =>
        typeof d.relativePath === 'string' &&
        isSafeRelativeUploadPath(d.relativePath) &&
        typeof d.dataUrl === 'string' &&
        d.dataUrl.startsWith('data:')
    )
    .map((d) => ({
      id: String(d.id),
      relativePath: String(d.relativePath),
      documentType: d.documentType ? String(d.documentType) : undefined,
      filename: String(d.filename || 'attachment'),
      mimeType: String(d.mimeType || 'application/octet-stream'),
      dataUrl: String(d.dataUrl),
    }));

  return {
    exists: true,
    syncRevision,
    lastSyncedAt: typeof rootData.lastSyncedAt === 'string' ? rootData.lastSyncedAt : null,
    snapshot: {
      db: assembledDb,
      credentials,
      userActivityStore,
      attachments,
      syncRevision,
    },
  };
}

export async function pushAdminWorkspaceToFirestore(
  adminUid: string,
  snapshot: AdminCloudSyncSnapshot,
  options: { force?: boolean } = {}
): Promise<{
  pushed: boolean;
  conflict?: boolean;
  cloudSyncRevision?: number;
  syncedAtIST?: string;
  opsCommitted?: number;
}> {
  const rootRef = doc(adminDb, `${ADMIN_ROOT}/${adminUid}`);
  const rootSnap = await getDoc(rootRef);
  const existingRoot = rootSnap.exists() ? rootSnap.data() : null;
  const cloudRev = Number(existingRoot?.syncRevision || 0);
  const targetRev = Math.max(1, Number(snapshot.syncRevision || snapshot.db.syncRevision || 1));

  if (existingRoot && cloudRev > targetRev && !options.force) {
    return {
      pushed: false,
      conflict: true,
      cloudSyncRevision: cloudRev,
    };
  }

  const syncedAtIST = getISTTimestamp();
  const nextRootRev = Math.max(targetRev, options.force ? cloudRev + 1 : targetRev);
  const ops: BatchOp[] = [];

  if (!existingRoot) {
    ops.push({
      kind: 'set',
      path: `${ADMIN_ROOT}/${adminUid}`,
      data: stripUndefined({
        userId: adminUid,
        role: 'workspace_admin',
        syncRevision: nextRootRev,
        lastSyncedAt: syncedAtIST,
        schemaVersion: snapshot.db.version || 2,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    });
  } else {
    ops.push({
      kind: 'update',
      path: `${ADMIN_ROOT}/${adminUid}`,
      data: {
        syncRevision: nextRootRev,
        lastSyncedAt: syncedAtIST,
        schemaVersion: snapshot.db.version || 2,
        updatedAt: serverTimestamp(),
      },
    });
  }

  // Settings
  const settingsRef = doc(adminDb, `${ADMIN_ROOT}/${adminUid}/finance/settings`);
  const settingsExisting = await getDoc(settingsRef);
  const serializedSettings = serializeSettings(adminUid, snapshot.db);
  if (!settingsExisting.exists()) {
    ops.push({
      kind: 'set',
      path: `${ADMIN_ROOT}/${adminUid}/finance/settings`,
      data: { ...serializedSettings, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
    });
  } else {
    const { userId: _u, ...updatableSettings } = serializedSettings as any;
    ops.push({
      kind: 'update',
      path: `${ADMIN_ROOT}/${adminUid}/finance/settings`,
      data: { ...updatableSettings, updatedAt: serverTimestamp() },
    });
  }

  // Credentials (isolated doc; never omit existing credentials)
  const credSource =
    snapshot.credentials && snapshot.credentials.salt && snapshot.credentials.passwordHash
      ? snapshot.credentials
      : snapshot.db.settings.salt && snapshot.db.settings.passwordHash
        ? {
            salt: snapshot.db.settings.salt,
            passwordHash: snapshot.db.settings.passwordHash,
            securityQuestion: snapshot.db.settings.securityQuestion,
            securityAnswerHash: snapshot.db.settings.securityAnswerHash,
          }
        : null;
  if (credSource && credSource.salt && credSource.passwordHash) {
    const credSnap = await getDoc(doc(adminDb, `${ADMIN_ROOT}/${adminUid}/config/credentials`));
    const credPayload = stripUndefined({
      salt: clampStr(credSource.salt, 128),
      passwordHash: clampStr(credSource.passwordHash, 256),
      securityQuestion: optStr(credSource.securityQuestion, 200),
      securityAnswerHash: optStr(credSource.securityAnswerHash, 320),
    });
    if (!credSnap.exists()) {
      ops.push({
        kind: 'set',
        path: `${ADMIN_ROOT}/${adminUid}/config/credentials`,
        data: {
          userId: adminUid,
          ...credPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    } else {
      ops.push({
        kind: 'update',
        path: `${ADMIN_ROOT}/${adminUid}/config/credentials`,
        data: { ...credPayload, updatedAt: serverTimestamp() },
      });
    }
  }

  // User Activity store (bounded JSON <= 740KB UTF-8 bytes + monthly archive shards for permanent history)
  if (snapshot.userActivityStore) {
    const allSortedSessions = [...(snapshot.userActivityStore.sessions || [])].sort((a, b) =>
      (b.loginAt || '').localeCompare(a.loginAt || '')
    );
    const compactStore: UserActivityStore = {
      version: snapshot.userActivityStore.version || 1,
      idleTimeoutMs: snapshot.userActivityStore.idleTimeoutMs,
      users: snapshot.userActivityStore.users || {},
      sessions: allSortedSessions.slice(0, 1500),
      usageLimits: snapshot.userActivityStore.usageLimits,
      monitoringAuditLogs: Array.isArray(snapshot.userActivityStore.monitoringAuditLogs)
        ? snapshot.userActivityStore.monitoringAuditLogs.slice(0, 200)
        : undefined,
    };
    const utf8ByteLength = (text: string) => new TextEncoder().encode(text).length;
    let storeJson = JSON.stringify(compactStore);
    if (utf8ByteLength(storeJson) > MAX_FIRESTORE_ACTIVITY_JSON_LEN) {
      storeJson = JSON.stringify({
        ...compactStore,
        sessions: compactStore.sessions.slice(0, 500),
      });
    }
    if (utf8ByteLength(storeJson) > MAX_FIRESTORE_ACTIVITY_JSON_LEN) {
      storeJson = JSON.stringify({
        ...compactStore,
        sessions: compactStore.sessions.slice(0, 150),
      });
    }
    if (utf8ByteLength(storeJson) <= MAX_FIRESTORE_ACTIVITY_JSON_LEN) {
      const actSnap = await getDoc(doc(adminDb, `${ADMIN_ROOT}/${adminUid}/config/userActivity`));
      const actPayload = {
        storeJson,
        userCount: Object.keys(compactStore.users).length,
        sessionCount: allSortedSessions.length,
      };
      if (!actSnap.exists()) {
        ops.push({
          kind: 'set',
          path: `${ADMIN_ROOT}/${adminUid}/config/userActivity`,
          data: {
            userId: adminUid,
            ...actPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      } else {
        ops.push({
          kind: 'update',
          path: `${ADMIN_ROOT}/${adminUid}/config/userActivity`,
          data: { ...actPayload, updatedAt: serverTimestamp() },
        });
      }
    }

    // Monthly archive shards preserve 100% of historical sessions across months/years
    const byMonth = new Map<string, UserLoginSessionRecord[]>();
    for (const sess of allSortedSessions) {
      const ym =
        typeof sess.loginDateIST === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sess.loginDateIST)
          ? sess.loginDateIST.slice(0, 7)
          : getISTDateString().slice(0, 7);
      const list = byMonth.get(ym);
      if (list) list.push(sess);
      else byMonth.set(ym, [sess]);
    }
    const existingArchiveSnap = await queryAdminSubcollection(adminUid, 'activityArchive').catch(
      () => ({ docs: [] } as any)
    );
    const existingArchiveIds = new Set(existingArchiveSnap.docs.map((d: any) => d.id));
    for (const [monthKey, monthSessions] of byMonth.entries()) {
      const shardId = toSafeId(`m_${monthKey.replace(/[^0-9-]/g, '')}`, 'm');
      const shardJson = JSON.stringify({
        version: 1,
        users: snapshot.userActivityStore.users || {},
        sessions: monthSessions,
      });
      if (utf8ByteLength(shardJson) > MAX_FIRESTORE_ACTIVITY_JSON_LEN) continue;
      if (!existingArchiveIds.has(shardId)) {
        ops.push({
          kind: 'set',
          path: `${ADMIN_ROOT}/${adminUid}/activityArchive/${shardId}`,
          data: {
            id: shardId,
            userId: adminUid,
            monthKey,
            storeJson: shardJson,
            sessionCount: monthSessions.length,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
        });
      } else {
        ops.push({
          kind: 'update',
          path: `${ADMIN_ROOT}/${adminUid}/activityArchive/${shardId}`,
          data: {
            storeJson: shardJson,
            sessionCount: monthSessions.length,
            updatedAt: serverTimestamp(),
          },
        });
      }
    }
  }

  // Sync entity collections cleanly (upsert + delete removed IDs)
  const syncCollection = async <T extends { id: string }>(
    subcol: string,
    items: T[],
    serializer: (uid: string, item: T) => Record<string, any>
  ) => {
    const existingSnap = await queryAdminSubcollection(adminUid, subcol);
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const currentIds = new Set<string>();

    for (const item of items) {
      const serialized = serializer(adminUid, item);
      const id = String(serialized.id);
      currentIds.add(id);
      const docPath = `${ADMIN_ROOT}/${adminUid}/${subcol}/${id}`;
      if (!existingIds.has(id)) {
        ops.push({
          kind: 'set',
          path: docPath,
          data: { ...serialized, createdAt: serverTimestamp(), updatedAt: serverTimestamp() },
        });
      } else {
        const { id: _i, userId: _u, ...updatable } = serialized;
        ops.push({
          kind: 'update',
          path: docPath,
          data: { ...updatable, updatedAt: serverTimestamp() },
        });
      }
    }

    for (const staleId of existingIds) {
      if (!currentIds.has(staleId)) {
        ops.push({ kind: 'delete', path: `${ADMIN_ROOT}/${adminUid}/${subcol}/${staleId}` });
      }
    }
  };

  await Promise.all([
    syncCollection('bankAccounts', snapshot.db.bankAccounts || [], serializeBankAccount),
    syncCollection('bankTransfers', snapshot.db.bankTransfers || [], serializeBankTransfer),
    syncCollection('rentalHouses', snapshot.db.rentalHouses || [], serializeRentalHouse),
    syncCollection('incomes', snapshot.db.incomes || [], serializeIncome),
    syncCollection('expenses', snapshot.db.expenses || [], serializeExpense),
    syncCollection('businessRecords', snapshot.db.businessRecords || [], serializeBusinessRecord),
    syncCollection('businessProfiles', snapshot.db.businessProfiles || [], serializeBusinessProfile),
    syncCollection('businessParties', snapshot.db.businessParties || [], serializeBusinessParty),
    syncCollection('businessInventory', snapshot.db.businessInventory || [], serializeBusinessInventory),
    syncCollection('savingsGoals', snapshot.db.savingsGoals || [], serializeSavingsGoal),
    syncCollection('loans', snapshot.db.loans || [], serializeLoan),
    syncCollection('moneyGiven', snapshot.db.moneyGiven || [], serializeMoneyGiven),
    syncCollection('creditCards', snapshot.db.creditCards || [], serializeCreditCard),
    syncCollection('creditCardTransactions', snapshot.db.creditCardTransactions || [], serializeCreditCardTx),
    syncCollection('creditCardPayments', snapshot.db.creditCardPayments || [], serializeCreditCardPayment),
    syncCollection('budgets', snapshot.db.budgets || [], serializeBudget),
    syncCollection('vehicles', snapshot.db.vehicles || [], serializeVehicle),
    syncCollection('vehicleTrips', snapshot.db.vehicleTrips || [], serializeVehicleTrip),
    syncCollection('vehicleFuelLogs', snapshot.db.vehicleFuelLogs || [], serializeVehicleFuelLog),
    syncCollection('vehicleMaintenanceLogs', snapshot.db.vehicleMaintenanceLogs || [], serializeVehicleMaintenanceLog),
    syncCollection('vehicleServiceSchedules', snapshot.db.vehicleServiceSchedules || [], serializeVehicleServiceSchedule),
    syncCollection('vehicleDocuments', snapshot.db.vehicleDocuments || [], serializeVehicleDocument),
    syncCollection('chittis', snapshot.db.chittis || [], serializeChitti),
    syncCollection('reminders', snapshot.db.recurringReminders || [], serializeReminder),
  ]);

  // Append-only audit logs
  const existingAuditSnap = await queryAdminSubcollection(adminUid, 'auditLogs');
  const existingAuditIds = new Set(existingAuditSnap.docs.map((d) => d.id));
  for (const log of (snapshot.db.auditLogs || []).slice(0, 200)) {
    const serialized = serializeAuditLog(adminUid, log);
    const id = String(serialized.id);
    if (!existingAuditIds.has(id)) {
      ops.push({
        kind: 'set',
        path: `${ADMIN_ROOT}/${adminUid}/auditLogs/${id}`,
        data: { ...serialized, createdAt: serverTimestamp() },
      });
    }
  }

  // Immutable bounded attachments (create new attachments if missing; skip oversized)
  const existingAttSnap = await queryAdminSubcollection(adminUid, 'attachments');
  const existingAttIds = new Set(existingAttSnap.docs.map((d) => d.id));
  for (const att of snapshot.attachments || []) {
    if (!isSafeRelativeUploadPath(att.relativePath)) continue;
    if (!att.dataUrl || att.dataUrl.length > MAX_FIRESTORE_ATTACHMENT_DATAURL_LEN) continue;
    const attId = toSafeId(att.id || sanitizeAdminAttachmentId(att.relativePath), 'att');
    if (!existingAttIds.has(attId)) {
      ops.push({
        kind: 'set',
        path: `${ADMIN_ROOT}/${adminUid}/attachments/${attId}`,
        data: stripUndefined({
          id: attId,
          userId: adminUid,
          relativePath: clampStr(att.relativePath, 240),
          documentType: optStr(att.documentType, 60),
          filename: clampStr(att.filename || 'attachment', 160),
          mimeType: clampStr(att.mimeType || 'application/octet-stream', 80),
          dataUrl: att.dataUrl,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      });
    }
  }

  await commitAdminBatchOps(ops);
  return {
    pushed: true,
    cloudSyncRevision: nextRootRev,
    syncedAtIST,
    opsCommitted: ops.length,
  };
}

/**
 * Queries isolated /userActivitySessions directly from Firestore for the verified Workspace Admin email.
 * Never exposes or reads financial data.
 */
export async function loadCustomerActivitySessionsFromFirestore(
  maxRows: number = 1500
): Promise<UserActivityStore | null> {
  const user = adminAuth.currentUser;
  if (!user || !isAuthorizedAdminCloudEmail(user.email, user.emailVerified)) {
    return null;
  }
  try {
    const q = query(
      collection(adminDb, 'userActivitySessions'),
      orderBy('updatedAt', 'desc'),
      limit(Math.max(100, Math.min(3000, maxRows)))
    );
    const snap = await getDocs(q);
    const sessions: UserLoginSessionRecord[] = [];
    for (const d of snap.docs) {
      const data = d.data() as Record<string, any>;
      if (!data || typeof data.sessionId !== 'string' || typeof data.userId !== 'string') continue;
      sessions.push({
        sessionId: data.sessionId,
        uid: data.userId,
        userName: String(data.userName || data.email || 'Kutumba User'),
        email: typeof data.email === 'string' && data.email.trim() ? data.email.trim() : null,
        loginMethod: data.loginMethod || 'Email',
        loginAt: String(data.loginAt || new Date().toISOString()),
        loginDateIST: String(data.loginDateIST || getISTDateString()),
        logoutAt: typeof data.logoutAt === 'string' ? data.logoutAt : null,
        lastHeartbeatAt: String(data.lastHeartbeatAt || data.loginAt || new Date().toISOString()),
        activeSeconds: Number.isFinite(Number(data.activeSeconds)) ? Number(data.activeSeconds) : 0,
        durationSource: data.durationSource === 'measured' ? 'measured' : 'estimated',
        status:
          data.status === 'active' || data.status === 'ended' || data.status === 'timed_out'
            ? data.status
            : 'ended',
        closeReason:
          data.closeReason === 'logout' || data.closeReason === 'browser_close' || data.closeReason === 'timeout'
            ? data.closeReason
            : null,
        deviceId: typeof data.deviceId === 'string' ? data.deviceId : null,
        deviceLabel: typeof data.deviceLabel === 'string' ? data.deviceLabel : null,
        browserName: typeof data.browserName === 'string' ? data.browserName : null,
        osName: typeof data.osName === 'string' ? data.osName : null,
        deviceType: data.deviceType || 'Unknown',
        activeIntervals: Array.isArray(data.activeIntervals) ? data.activeIntervals : undefined,
      });
    }
    return normalizeActivityStore({ version: 1, users: {}, sessions });
  } catch {
    return null;
  }
}
