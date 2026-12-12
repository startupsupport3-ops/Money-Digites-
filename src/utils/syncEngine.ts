import {
  FamilyFinanceDB,
  SyncMutation,
  SyncMutationType,
  RentalHouse,
  RentalMonthlySnapshot,
  BankAccount,
  BankReconciliationEntry,
  BankTransferRecord,
  IncomeRecord,
  ExpenseRecord,
  BusinessRecord,
  BusinessProfile,
  BusinessParty,
  BusinessInventoryItem,
  SavingsGoal,
  SavingsDeposit,
  LoanRecord,
  MoneyGivenRecord,
  CreditCardRecord,
  CreditCardTransaction,
  CreditCardPayment,
  BudgetRule,
  Category,
  RecurringReminder,
  SyncConflictRecord,
  VisibilityScope,
  VehicleProfile,
  VehicleTripRecord,
  VehicleFuelLog,
  VehicleMaintenanceJob,
  VehicleMaintenanceLog,
  VehicleServiceSchedule,
  VehicleDocumentRecord,
  ChittiBiddingType,
  ChittiPaymentEntry,
  ChittiRecord,
  RentLeaseDirection,
  RentLeaseEntry,
} from '../types/finance';
import { getISTDateString, getISTTimeString, getISTTimestamp, getISTYearMonth, isTimestampNewerOrEqual, shiftYearMonth } from './dateIST';
import {
  DEFAULT_BRANDING,
  mergeBrandingWithDefaults,
  normalizeBrandingInput,
} from './branding';
import { computeRawAccountFlows, DEFAULT_BUSINESS_CATEGORIES, DEFAULT_DASHBOARD_CARDS } from './migrations';
import { computeBusinessRecordFields, evaluateBankReconciliation } from './finance';
import { isCashPaymentMethod, resolveAccountIdForExpense } from './expenseHelpers';
import {
  addDaysToISTDate,
  buildVehicleLinkedExpenseId,
  extractVehicleTripTime,
  normalizeVehiclePaymentMethod,
  resolveExpenseCategoryForVehicle,
} from './vehicleFinance';
import {
  buildHistoricalPaymentSchedule,
  formatChittiMonthLabel,
  isChittiBankDebitEntry,
  isChittiPaidEntry,
  normalizeChittiPaymentEntry,
  resolveBiddingMonthsCredited,
  resolveChittiPaymentAccount,
  resolveCurrentBiddingType,
  validateChittiPaymentCandidate,
} from './chittiFinance';
import {
  BESCOM_CONFIG_ID,
  BESCOM_EXPENSE_PREFIX,
  BESCOM_REMINDER_PREFIX,
  buildMonthDueDate,
  extractDayFromDate,
  findBescomCategory,
  getBescomConfig,
  getHouseRentConfig,
  getNotificationSettings,
  HOUSE_RENT_CATEGORY_ID,
  HOUSE_RENT_CONFIG_ID,
  HOUSE_RENT_EXPENSE_PREFIX,
  HOUSE_RENT_REMINDER_PREFIX,
  HOUSEHOLD_NOTIF_CONFIG_ID,
  isBescomExpenseRecord,
  isHouseRentExpenseRecord,
  safeParseMeta,
} from './houseRentBescom';

const ADMIN_MUTATION_TYPES: ReadonlySet<SyncMutationType> = new Set([
  'update_settings',
  'update_branding',
  'reset_branding',
  'delete_house',
  'delete_rent_lease_entry',
  'delete_bank_account',
  'delete_bank_transfer',
  'delete_income',
  'delete_expense',
  'delete_business',
  'delete_business_category',
  'delete_business_profile',
  'delete_business_party',
  'delete_business_inventory',
  'delete_savings',
  'delete_loan',
  'delete_money_given',
  'delete_credit_card',
  'delete_credit_card_tx',
  'delete_budget',
  'delete_category',
  'delete_reminder',
  'delete_vehicle',
  'delete_vehicle_trip',
  'delete_vehicle_fuel',
  'delete_vehicle_maintenance',
  'delete_vehicle_schedule',
  'delete_vehicle_document',
  'delete_chitti',
  'delete_chitti_payment',
]);

export function isAdminProtectedMutation(type: SyncMutationType): boolean {
  return ADMIN_MUTATION_TYPES.has(type);
}

export function createMutationId(prefix: string = 'mut'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function cloneDb(db: FamilyFinanceDB): FamilyFinanceDB {
  return JSON.parse(JSON.stringify(db)) as FamilyFinanceDB;
}

/**
 * Recursively replace any 'offline-media://<id>' placeholder URLs inside a value
 * using the supplied resolved map.
 */
export function replaceOfflineMediaUrls<T>(value: T, mediaUrlMap: Record<string, string>): T {
  if (!mediaUrlMap || Object.keys(mediaUrlMap).length === 0) return value;

  if (typeof value === 'string') {
    if (value.startsWith('offline-media://')) {
      const mediaId = value.slice('offline-media://'.length);
      return (mediaUrlMap[mediaId] || value) as unknown as T;
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => replaceOfflineMediaUrls(item, mediaUrlMap)) as unknown as T;
  }

  if (value && typeof value === 'object') {
    const result: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      result[k] = replaceOfflineMediaUrls(v, mediaUrlMap);
    }
    return result as T;
  }

  return value;
}

/**
 * Extract all 'offline-media://<id>' identifiers present in any object graph.
 */
export function collectOfflineMediaIds(value: unknown, found = new Set<string>()): string[] {
  if (typeof value === 'string') {
    if (value.startsWith('offline-media://')) {
      found.add(value.slice('offline-media://'.length));
    }
  } else if (Array.isArray(value)) {
    for (const item of value) collectOfflineMediaIds(item, found);
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) collectOfflineMediaIds(v, found);
  }
  return Array.from(found);
}

export interface ApplyMutationResult {
  db: FamilyFinanceDB;
  applied: boolean;
  conflict?: SyncConflictRecord;
  skippedReason?:
    | 'duplicate_mutation'
    | 'stale_timestamp'
    | 'not_found'
    | 'invalid_payload'
    | 'reconciliation_mismatch'
    | 'category_in_use'
    | 'duplicate_month_payment'
    | 'exceeds_total_months';
  auditEntity?: string;
  auditAction?: 'create' | 'update' | 'delete' | 'settings';
  auditDetails?: string;
}

const MAX_APPLIED_IDS = 500;

function recordAppliedId(db: FamilyFinanceDB, mutationId: string) {
  const existing = db.appliedMutationIds || [];
  if (!existing.includes(mutationId)) {
    db.appliedMutationIds = [...existing, mutationId].slice(-MAX_APPLIED_IDS);
  }
}

function recordSyncConflict(
  db: FamilyFinanceDB,
  entityType: string,
  recordId: string,
  mutation: SyncMutation,
  serverTimestamp: string | undefined,
  serverRecord: any
): ApplyMutationResult {
  if (mutation.mutationId) {
    recordAppliedId(db, mutation.mutationId);
  }
  const conflict: SyncConflictRecord = {
    id: `conf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    entityType,
    recordId: recordId || 'unknown',
    mutationId: mutation.mutationId,
    mutationType: mutation.type,
    clientTimestamp: mutation.clientTimestamp || '',
    serverTimestamp: serverTimestamp || '',
    localPayload: mutation.payload,
    serverRecord,
    detectedAt: getISTTimestamp(),
    resolved: false,
  };
  db.syncConflicts = [conflict, ...(db.syncConflicts || [])].slice(0, 50);
  return { db, applied: false, conflict, skippedReason: 'stale_timestamp' };
}

function getLatestMonthKey(records: Record<string, RentalMonthlySnapshot> | undefined): string {
  const keys = Object.keys(records || {}).filter((k) => /^\d{4}-\d{2}$/.test(k)).sort();
  return keys.length > 0 ? keys[keys.length - 1] : '';
}

function getBusinessPaidDeduction(biz: BusinessRecord): number {
  if (biz.entryType !== 'expense' || biz.paymentStatus === 'pending') return 0;
  return (
    Number(biz.advertisingExpenses || 0) +
    Number(biz.groceryDeductions || 0) +
    Number(biz.otherExpenses || 0) +
    (biz.customFields || [])
      .filter((cf) => cf.type === 'deduction')
      .reduce((s, cf) => s + Number(cf.amount || 0), 0)
  );
}

function buildCompactReminderMeta(
  fields: Record<string, any>,
  maxTotalLen: number = 295
): string {
  const clean: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null && v !== '') {
      clean[k] = v;
    }
  }
  let encoded = JSON.stringify(clean);
  if (encoded.length <= maxTotalLen) return encoded;

  if (typeof clean.n === 'string') {
    let notes = clean.n;
    while (notes.length > 0 && JSON.stringify({ ...clean, n: notes }).length > maxTotalLen) {
      notes = notes.slice(0, Math.max(0, notes.length - 15));
    }
    if (notes.length > 0) {
      clean.n = notes;
    } else {
      delete clean.n;
    }
    encoded = JSON.stringify(clean);
  }
  return encoded.slice(0, maxTotalLen);
}

function upsertReminderDoc(db: FamilyFinanceDB, doc: RecurringReminder): void {
  const idx = db.recurringReminders.findIndex((r) => r.id === doc.id);
  if (idx >= 0) {
    db.recurringReminders[idx] = doc;
  } else {
    db.recurringReminders.push(doc);
  }
}

/**
 * Pure deterministic reducer applying a single SyncMutation onto FamilyFinanceDB.
 * Enforces:
 * - Idempotency via appliedMutationIds (zero duplicate incomes/expenses/balance updates)
 * - Timestamp conflict checks (older updates never overwrite newer records)
 * - Atomic multi-entity updates & balance reversals on edit/delete
 * - Strict bank reconciliation mismatch blocking
 */
export function applyMutationToDb(
  sourceDb: FamilyFinanceDB,
  mutation: SyncMutation
): ApplyMutationResult {
  const db = cloneDb(sourceDb);
  const appliedIds = db.appliedMutationIds || [];

  if (mutation.mutationId && appliedIds.includes(mutation.mutationId)) {
    return {
      db,
      applied: false,
      skippedReason: 'duplicate_mutation',
    };
  }

  const ts = mutation.clientTimestamp || getISTTimestamp();
  const payload = mutation.payload || {};
  let auditEntity = 'Database';
  let auditAction: 'create' | 'update' | 'delete' | 'settings' = 'update';
  let auditDetails = '';

  db.chittis = Array.isArray(db.chittis) ? db.chittis : [];
  db.rentLeaseEntries = Array.isArray(db.rentLeaseEntries) ? db.rentLeaseEntries : [];

  switch (mutation.type) {
    case 'upsert_house': {
      const idx = db.rentalHouses.findIndex((h) => h.id === payload.id);
      const existing = idx >= 0 ? db.rentalHouses[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Rental House', existing.id, mutation, existing.updatedAt, existing);
      }

      const monthKey =
        payload.monthKey && /^\d{4}-\d{2}$/.test(payload.monthKey) ? payload.monthKey : null;
      const monthlyRecords: Record<string, RentalMonthlySnapshot> = {
        ...(existing?.monthlyRecords || {}),
        ...(payload.monthlyRecords || {}),
      };

      const monthlyRent = Number(payload.monthlyRent ?? existing?.monthlyRent ?? 0);
      const bescomAmount = Number(payload.bescomAmount ?? existing?.bescomAmount ?? 0);
      const otherCharges = Number(payload.otherCharges ?? existing?.otherCharges ?? 0);
      const otherChargesNotes =
        payload.otherChargesNotes ?? existing?.otherChargesNotes ?? '';

      if (monthKey) {
        const prevSnap = monthlyRecords[monthKey];
        const rentStatus = payload.rentStatus ?? prevSnap?.rentStatus ?? 'pending';
        const rentReceivedAmount =
          payload.rentReceivedAmount !== undefined
            ? Number(payload.rentReceivedAmount)
            : rentStatus === 'received'
              ? monthlyRent
              : prevSnap?.rentReceivedAmount ?? 0;

        monthlyRecords[monthKey] = {
          monthKey,
          monthlyRent: Number.isFinite(monthlyRent) ? monthlyRent : 0,
          rentReceivedAmount: Number.isFinite(rentReceivedAmount) ? rentReceivedAmount : 0,
          rentStatus,
          rentPaymentDate: payload.rentPaymentDate ?? prevSnap?.rentPaymentDate,
          bescomAmount: Number.isFinite(bescomAmount) ? bescomAmount : 0,
          bescomStatus: payload.bescomStatus ?? prevSnap?.bescomStatus ?? 'unpaid',
          bescomPaymentDate: payload.bescomPaymentDate ?? prevSnap?.bescomPaymentDate,
          bescomBankAccountId: payload.bescomBankAccountId ?? prevSnap?.bescomBankAccountId,
          otherCharges: Number.isFinite(otherCharges) ? otherCharges : 0,
          otherChargesNotes,
          updatedAt: ts,
        };
      }

      const latestMonth = getLatestMonthKey(monthlyRecords);
      const shouldUpdateTopLevelStatus = !monthKey || !latestMonth || monthKey >= latestMonth;

      const processed: RentalHouse = {
        id: payload.id || `house-${Date.now()}`,
        name: String(payload.name || existing?.name || 'Rental House').trim(),
        address: payload.address ?? existing?.address ?? '',
        tenantName: payload.tenantName ?? existing?.tenantName ?? '',
        tenantContact: payload.tenantContact ?? existing?.tenantContact ?? '',
        monthlyRent: Number.isFinite(monthlyRent) ? monthlyRent : 0,
        rentDueDate: Number(payload.rentDueDate ?? existing?.rentDueDate ?? 5) || 5,
        rentStatus: shouldUpdateTopLevelStatus
          ? payload.rentStatus ?? existing?.rentStatus ?? 'pending'
          : existing?.rentStatus ?? 'pending',
        rentPaymentDate: shouldUpdateTopLevelStatus
          ? payload.rentPaymentDate ?? existing?.rentPaymentDate
          : existing?.rentPaymentDate,
        bescomAccountNumber: payload.bescomAccountNumber ?? existing?.bescomAccountNumber ?? '',
        bescomAmount: shouldUpdateTopLevelStatus
          ? Number.isFinite(bescomAmount)
            ? bescomAmount
            : 0
          : existing?.bescomAmount ?? 0,
        bescomDueDate: payload.bescomDueDate ?? existing?.bescomDueDate ?? '',
        bescomStatus: shouldUpdateTopLevelStatus
          ? payload.bescomStatus ?? existing?.bescomStatus ?? 'unpaid'
          : existing?.bescomStatus ?? 'unpaid',
        bescomPaymentDate: shouldUpdateTopLevelStatus
          ? payload.bescomPaymentDate ?? existing?.bescomPaymentDate
          : existing?.bescomPaymentDate,
        otherCharges: shouldUpdateTopLevelStatus
          ? Number.isFinite(otherCharges)
            ? otherCharges
            : 0
          : existing?.otherCharges ?? 0,
        otherChargesNotes: shouldUpdateTopLevelStatus
          ? otherChargesNotes
          : existing?.otherChargesNotes ?? '',
        monthlyRecords,
        notes: payload.notes ?? existing?.notes ?? '',
        photos: Array.isArray(payload.photos) ? payload.photos : existing?.photos || [],
        paymentHistory: Array.isArray(payload.paymentHistory)
          ? payload.paymentHistory
          : existing?.paymentHistory || [],
        updatedAt: ts,
      };

      if (idx >= 0) {
        db.rentalHouses[idx] = processed;
        auditAction = 'update';
        auditDetails = `Updated house: ${processed.name}${monthKey ? ` (${monthKey})` : ''} (Rent: ₹${processed.monthlyRent}, BESCOM: ₹${bescomAmount})`;
      } else {
        db.rentalHouses.push(processed);
        auditAction = 'create';
        auditDetails = `Added new house: ${processed.name} (Rent: ₹${processed.monthlyRent})`;
      }
      auditEntity = 'Rental House';
      break;
    }

    case 'pay_rent': {
      const houseId = payload.houseId;
      const idx = db.rentalHouses.findIndex((h) => h.id === houseId);
      if (idx < 0) {
        return { db, applied: false, skippedReason: 'not_found' };
      }
      const house = db.rentalHouses[idx];
      if (!isTimestampNewerOrEqual(ts, house.updatedAt)) {
        return recordSyncConflict(db, 'Rental House', house.id, mutation, house.updatedAt, house);
      }

      const amount = Number(payload.amount ?? house.monthlyRent ?? 0);
      if (!Number.isFinite(amount) || amount <= 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const paymentDate = payload.date || getISTDateString();
      const monthKey =
        payload.monthKey && /^\d{4}-\d{2}$/.test(payload.monthKey)
          ? payload.monthKey
          : paymentDate.slice(0, 7);
      const bankAccountId =
        payload.bankAccountId ||
        db.bankAccounts.find((b) => b.id === 'acc-canara')?.id ||
        db.bankAccounts[0]?.id ||
        'acc-canara';
      const paymentHistoryId = payload.paymentHistoryId || `ph-${Date.now()}`;
      const incomeId = payload.incomeId || `inc-rent-${Date.now()}`;

      const monthlyRecords: Record<string, RentalMonthlySnapshot> = {
        ...(house.monthlyRecords || {}),
      };
      const existingSnap = monthlyRecords[monthKey];
      const expectedRent = Number(existingSnap?.monthlyRent ?? house.monthlyRent ?? amount);
      const nextReceived = Number(existingSnap?.rentReceivedAmount || 0) + amount;
      const nextRentStatus =
        nextReceived >= expectedRent ? 'received' : nextReceived > 0 ? 'partial' : 'pending';

      monthlyRecords[monthKey] = {
        monthKey,
        monthlyRent: expectedRent,
        rentReceivedAmount: nextReceived,
        rentStatus: nextRentStatus,
        rentPaymentDate: paymentDate,
        bescomAmount: Number(existingSnap?.bescomAmount ?? 0),
        bescomStatus: existingSnap?.bescomStatus || 'unpaid',
        bescomPaymentDate: existingSnap?.bescomPaymentDate,
        bescomBankAccountId: existingSnap?.bescomBankAccountId,
        otherCharges: Number(existingSnap?.otherCharges ?? 0),
        otherChargesNotes: existingSnap?.otherChargesNotes || '',
        updatedAt: ts,
      };

      const latestMonth = getLatestMonthKey(monthlyRecords);
      const updateTopLevel = !latestMonth || monthKey >= latestMonth;

      const updatedHouse: RentalHouse = {
        ...house,
        rentStatus: updateTopLevel ? nextRentStatus : house.rentStatus,
        rentPaymentDate: updateTopLevel ? paymentDate : house.rentPaymentDate,
        monthlyRecords,
        paymentHistory: [
          {
            id: paymentHistoryId,
            date: paymentDate,
            monthKey,
            amount,
            type: 'rent',
            bankAccountId,
            notes: payload.notes || `Rent received for ${house.name} (${monthKey})`,
          },
          ...(house.paymentHistory || []).filter((p) => p.id !== paymentHistoryId),
        ],
        updatedAt: ts,
      };
      db.rentalHouses[idx] = updatedHouse;

      // Record matching rental income credit atomically if not already created
      if (!db.incomes.some((inc) => inc.id === incomeId)) {
        db.incomes.push({
          id: incomeId,
          date: paymentDate,
          amount,
          source: 'Rental income',
          category: `${house.name} Rent`,
          bankAccountId,
          paymentMethod:
            bankAccountId === 'acc-cash' ? 'Cash' : payload.paymentMethod || 'Bank Transfer',
          description:
            payload.notes ||
            `Rent payment from ${house.tenantName || 'Tenant'} (${house.name} - ${monthKey})`,
          updatedAt: ts,
        });
        const bank = db.bankAccounts.find((b) => b.id === bankAccountId);
        if (bank) {
          bank.currentBalance = Number(bank.currentBalance || 0) + amount;
          bank.updatedAt = ts;
        }
      }

      auditEntity = 'Rent Collection';
      auditAction = 'create';
      auditDetails = `Recorded rent of ₹${amount} for ${house.name} (${monthKey}) into ${bankAccountId}`;
      break;
    }

    case 'pay_house_bescom': {
      const houseId = payload.houseId;
      const idx = db.rentalHouses.findIndex((h) => h.id === houseId);
      if (idx < 0) {
        return { db, applied: false, skippedReason: 'not_found' };
      }
      const house = db.rentalHouses[idx];
      if (!isTimestampNewerOrEqual(ts, house.updatedAt)) {
        return recordSyncConflict(db, 'Rental House', house.id, mutation, house.updatedAt, house);
      }

      const amount = Number(payload.amount ?? house.bescomAmount ?? 0);
      if (!Number.isFinite(amount) || amount <= 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const paymentDate = payload.date || getISTDateString();
      const monthKey =
        payload.monthKey && /^\d{4}-\d{2}$/.test(payload.monthKey)
          ? payload.monthKey
          : paymentDate.slice(0, 7);
      const bankAccountId =
        payload.bankAccountId || db.bankAccounts[0]?.id || 'acc-sbi';
      const deductFromAccount = payload.deductFromAccount !== false;
      const paymentHistoryId = payload.paymentHistoryId || `ph-bescom-${Date.now()}`;

      const monthlyRecords: Record<string, RentalMonthlySnapshot> = {
        ...(house.monthlyRecords || {}),
      };
      const existingSnap = monthlyRecords[monthKey];
      monthlyRecords[monthKey] = {
        monthKey,
        monthlyRent: Number(existingSnap?.monthlyRent ?? house.monthlyRent ?? 0),
        rentReceivedAmount: Number(existingSnap?.rentReceivedAmount ?? 0),
        rentStatus: existingSnap?.rentStatus || 'pending',
        rentPaymentDate: existingSnap?.rentPaymentDate,
        bescomAmount: amount,
        bescomStatus: 'paid',
        bescomPaymentDate: paymentDate,
        bescomBankAccountId: bankAccountId,
        otherCharges: Number(existingSnap?.otherCharges ?? 0),
        otherChargesNotes: existingSnap?.otherChargesNotes || '',
        updatedAt: ts,
      };

      const latestMonth = getLatestMonthKey(monthlyRecords);
      const updateTopLevel = !latestMonth || monthKey >= latestMonth;

      const updatedHouse: RentalHouse = {
        ...house,
        bescomAmount: updateTopLevel ? amount : house.bescomAmount,
        bescomStatus: updateTopLevel ? 'paid' : house.bescomStatus,
        bescomPaymentDate: updateTopLevel ? paymentDate : house.bescomPaymentDate,
        monthlyRecords,
        paymentHistory: [
          {
            id: paymentHistoryId,
            date: paymentDate,
            monthKey,
            amount,
            type: 'bescom',
            bankAccountId,
            deductFromAccount,
            notes: payload.notes || `BESCOM paid for ${house.name} (${monthKey})`,
          } as any,
          ...(house.paymentHistory || []).filter((p) => p.id !== paymentHistoryId),
        ],
        updatedAt: ts,
      };
      db.rentalHouses[idx] = updatedHouse;

      if (deductFromAccount && bankAccountId) {
        const bank = db.bankAccounts.find((b) => b.id === bankAccountId);
        if (bank) {
          bank.currentBalance = Number(bank.currentBalance || 0) - amount;
          bank.updatedAt = ts;
        }
      }

      auditEntity = 'Rental BESCOM';
      auditAction = 'create';
      auditDetails = `Paid BESCOM ₹${amount} for ${house.name} (${monthKey})`;
      break;
    }

    case 'delete_house': {
      const old = db.rentalHouses.find((h) => h.id === payload.id);
      if (old) {
        // Reverse any direct BESCOM deductions recorded under paymentHistory
        for (const ph of old.paymentHistory || []) {
          if (ph.type === 'bescom' && (ph as any).deductFromAccount && ph.bankAccountId) {
            const bank = db.bankAccounts.find((b) => b.id === ph.bankAccountId);
            if (bank) {
              bank.currentBalance = Number(bank.currentBalance || 0) + Number(ph.amount || 0);
              bank.updatedAt = ts;
            }
          }
        }
      }
      db.rentalHouses = db.rentalHouses.filter((h) => h.id !== payload.id);
      auditEntity = 'Rental House';
      auditAction = 'delete';
      auditDetails = `Deleted rental house: ${old?.name || payload.id}`;
      break;
    }

    case 'upsert_rent_lease_entry': {
      db.rentLeaseEntries = Array.isArray(db.rentLeaseEntries) ? db.rentLeaseEntries : [];
      const idx = db.rentLeaseEntries.findIndex((r) => r.id === payload.id);
      const existing = idx >= 0 ? db.rentLeaseEntries[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Rent & Lease', existing.id, mutation, existing.updatedAt, existing);
      }

      const validTypes: RentLeaseDirection[] = [
        'rent_paid',
        'rent_received',
        'lease_paid',
        'lease_received',
      ];
      const entryType: RentLeaseDirection = validTypes.includes(payload.entryType)
        ? payload.entryType
        : existing?.entryType || 'rent_paid';
      const propertyName = String(payload.propertyName ?? existing?.propertyName ?? '').trim();
      const amount = Number(payload.amount ?? existing?.amount ?? 0);
      if (!propertyName || !Number.isFinite(amount) || amount <= 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const date = String(payload.date || existing?.date || getISTDateString()).slice(0, 10);
      const monthKey =
        payload.monthKey && /^\d{4}-\d{2}$/.test(String(payload.monthKey))
          ? String(payload.monthKey)
          : date.slice(0, 7);
      const rawMethod = String(
        payload.paymentMethod ||
          existing?.paymentMethod ||
          (payload.bankAccountId === 'acc-cash' ? 'Cash' : 'Bank Transfer')
      ).trim();
      const paymentMethod = isCashPaymentMethod(rawMethod) ? 'Cash' : rawMethod || 'Bank Transfer';
      const bankAccountId = resolveAccountIdForExpense(
        db.bankAccounts,
        paymentMethod,
        payload.bankAccountId || existing?.bankAccountId
      );
      const isInflow = entryType === 'rent_received' || entryType === 'lease_received';
      const status: 'paid' | 'received' | 'pending' =
        payload.status === 'pending' ? 'pending' : isInflow ? 'received' : 'paid';

      const processed: RentLeaseEntry = {
        id: payload.id || `rl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        entryType,
        propertyName,
        partyName: String(payload.partyName ?? existing?.partyName ?? '').trim() || undefined,
        amount: Math.round(amount * 100) / 100,
        date,
        monthKey,
        description: String(payload.description ?? existing?.description ?? '').trim() || undefined,
        paymentMethod,
        bankAccountId,
        status,
        enteredBy: payload.enteredBy ?? existing?.enteredBy ?? db.settings?.activeMemberName,
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      if (idx >= 0 && existing) {
        if (existing.status !== 'pending' && existing.bankAccountId) {
          const oldBank = db.bankAccounts.find((b) => b.id === existing.bankAccountId);
          if (oldBank) {
            const oldWasInflow =
              existing.entryType === 'rent_received' || existing.entryType === 'lease_received';
            oldBank.currentBalance = oldWasInflow
              ? Number(oldBank.currentBalance || 0) - Number(existing.amount || 0)
              : Number(oldBank.currentBalance || 0) + Number(existing.amount || 0);
            oldBank.updatedAt = ts;
          }
        }
        db.rentLeaseEntries[idx] = processed;
        auditAction = 'update';
      } else {
        db.rentLeaseEntries.push(processed);
        auditAction = 'create';
      }

      if (processed.status !== 'pending' && processed.bankAccountId) {
        const newBank = db.bankAccounts.find((b) => b.id === processed.bankAccountId);
        if (newBank) {
          newBank.currentBalance = isInflow
            ? Number(newBank.currentBalance || 0) + processed.amount
            : Number(newBank.currentBalance || 0) - processed.amount;
          newBank.updatedAt = ts;
        }
      }

      auditEntity = 'Rent & Lease';
      auditDetails = `${entryType.replace('_', ' ')}: ${processed.propertyName} ₹${processed.amount} (${processed.status})`;
      break;
    }

    case 'delete_rent_lease_entry': {
      db.rentLeaseEntries = Array.isArray(db.rentLeaseEntries) ? db.rentLeaseEntries : [];
      const old = db.rentLeaseEntries.find((r) => r.id === payload.id);
      if (old && old.status !== 'pending' && old.bankAccountId) {
        const bank = db.bankAccounts.find((b) => b.id === old.bankAccountId);
        if (bank) {
          const oldWasInflow =
            old.entryType === 'rent_received' || old.entryType === 'lease_received';
          bank.currentBalance = oldWasInflow
            ? Number(bank.currentBalance || 0) - Number(old.amount || 0)
            : Number(bank.currentBalance || 0) + Number(old.amount || 0);
          bank.updatedAt = ts;
        }
      }
      db.rentLeaseEntries = db.rentLeaseEntries.filter((r) => r.id !== payload.id);
      auditEntity = 'Rent & Lease';
      auditAction = 'delete';
      auditDetails = `Deleted Rent & Lease entry: ${old?.propertyName || payload.id}`;
      break;
    }

    case 'upsert_bank_account': {
      const idx = db.bankAccounts.findIndex((a) => a.id === payload.id);
      const existing = idx >= 0 ? db.bankAccounts[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Bank Account', existing.id, mutation, existing.updatedAt, existing);
      }

      const accountId = payload.id || `acc-${Date.now()}`;
      const accountType =
        payload.accountType ||
        existing?.accountType ||
        (accountId === 'acc-cash' ? 'cash' : 'bank');

      let openingBalance = Number(
        payload.openingBalance ?? existing?.openingBalance ?? payload.currentBalance ?? 0
      );
      if (!Number.isFinite(openingBalance)) openingBalance = 0;

      let currentBalance: number;
      if (payload.recalculateFromOpening) {
        const { credits, debits } = computeRawAccountFlows(db, accountId);
        currentBalance = openingBalance + credits - debits;
      } else if (payload.currentBalance !== undefined && payload.currentBalance !== null) {
        currentBalance = Number(payload.currentBalance);
        if (payload.openingBalance === undefined && !existing) {
          openingBalance = currentBalance;
        } else if (payload.openingBalance === undefined && existing) {
          // Keep invariant Opening + Credits - Debits = CurrentBalance if balance was explicitly edited
          const { credits, debits } = computeRawAccountFlows(db, accountId);
          openingBalance = currentBalance - credits + debits;
        }
      } else if (!existing) {
        currentBalance = openingBalance;
      } else {
        currentBalance = Number(existing.currentBalance || 0);
      }

      const processed: BankAccount = {
        id: accountId,
        name: String(payload.name || existing?.name || 'Bank Account').trim(),
        accountType,
        accountSubtype:
          payload.accountSubtype ??
          existing?.accountSubtype ??
          (accountType === 'cash' ? 'Cash' : 'Savings'),
        nickname: payload.nickname ?? existing?.nickname ?? '',
        accountHolder: payload.accountHolder ?? existing?.accountHolder ?? '',
        accountStatus: payload.accountStatus ?? existing?.accountStatus ?? 'Active',
        accountNumberMask: payload.accountNumberMask ?? existing?.accountNumberMask ?? '',
        openingBalance,
        openingBalanceDate:
          payload.openingBalanceDate ?? existing?.openingBalanceDate ?? getISTDateString(),
        currentBalance: Number.isFinite(currentBalance) ? currentBalance : 0,
        allowOverdraft:
          payload.allowOverdraft !== undefined
            ? Boolean(payload.allowOverdraft)
            : Boolean(existing?.allowOverdraft ?? false),
        lastReconciledAt: existing?.lastReconciledAt,
        lastReconciledBalance: existing?.lastReconciledBalance,
        reconciliationHistory: existing?.reconciliationHistory || [],
        notes: payload.notes ?? existing?.notes ?? '',
        updatedAt: ts,
      };

      if (idx >= 0) {
        const prevBal = db.bankAccounts[idx].currentBalance;
        db.bankAccounts[idx] = processed;
        auditAction = 'update';
        auditDetails = `Updated ${processed.name} (Opening: ₹${processed.openingBalance}, Balance: ₹${prevBal} -> ₹${processed.currentBalance})`;
      } else {
        db.bankAccounts.push(processed);
        auditAction = 'create';
        auditDetails = `Added account: ${processed.name} (Balance: ₹${processed.currentBalance})`;
      }
      auditEntity = 'Bank Account';
      break;
    }

    case 'save_reconciliation': {
      const accountId = payload.bankAccountId || payload.id;
      const bank = db.bankAccounts.find((b) => b.id === accountId);
      if (!bank) {
        return { db, applied: false, skippedReason: 'not_found' };
      }

      const actualBalance = Number(payload.actualBalance);
      if (!Number.isFinite(actualBalance)) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const { credits, debits } = computeRawAccountFlows(db, bank.id);
      const openingBalance = Number(bank.openingBalance ?? 0);
      const calculatedBalance = openingBalance + credits - debits;
      const evaluation = evaluateBankReconciliation(calculatedBalance, actualBalance);

      // CRITICAL: Block saving reconciliation if mismatch exists and NEVER alter ledger balance
      if (!evaluation.matched) {
        return { db, applied: false, skippedReason: 'reconciliation_mismatch' };
      }

      const entry: BankReconciliationEntry = {
        id: payload.reconciliationId || `rec-${Date.now()}`,
        date: payload.date || getISTDateString(),
        openingBalance,
        totalCredits: credits,
        totalDebits: debits,
        calculatedBalance,
        actualBalance,
        difference: 0,
        matched: true,
        notes: payload.notes || 'Balanced & reconciled',
        reconciledAt: ts,
      };

      bank.lastReconciledAt = ts;
      bank.lastReconciledBalance = actualBalance;
      bank.reconciliationHistory = [entry, ...(bank.reconciliationHistory || []).slice(0, 49)];
      bank.updatedAt = ts;

      auditEntity = 'Bank Reconciliation';
      auditAction = 'update';
      auditDetails = `Reconciled ${bank.name} at ₹${actualBalance}`;
      break;
    }

    case 'delete_bank_account': {
      const old = db.bankAccounts.find((a) => a.id === payload.id);
      db.bankAccounts = db.bankAccounts.filter((a) => a.id !== payload.id);
      auditEntity = 'Bank Account';
      auditAction = 'delete';
      auditDetails = `Deleted bank account: ${old?.name || payload.id}`;
      break;
    }

    case 'upsert_bank_transfer': {
      db.bankTransfers = Array.isArray(db.bankTransfers) ? db.bankTransfers : [];
      const idx = db.bankTransfers.findIndex((t) => t.id === payload.id);
      const existing = idx >= 0 ? db.bankTransfers[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Bank Transfer', existing.id, mutation, existing.updatedAt, existing);
      }

      const amount = Number(payload.amount ?? existing?.amount ?? 0);
      const fromAccountId = String(payload.fromAccountId || existing?.fromAccountId || '').trim();
      const toAccountId = String(payload.toAccountId || existing?.toAccountId || '').trim();
      if (!Number.isFinite(amount) || amount <= 0 || !fromAccountId || !toAccountId || fromAccountId === toAccountId) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const fromAcc = db.bankAccounts.find((a) => a.id === fromAccountId);
      const toAcc = db.bankAccounts.find((a) => a.id === toAccountId);
      if (!fromAcc || !toAcc) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const processed: BankTransferRecord = {
        id: payload.id || `tr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: payload.date || existing?.date || getISTDateString(),
        fromAccountId,
        toAccountId,
        amount,
        paymentMethod: payload.paymentMethod || existing?.paymentMethod || 'Bank Transfer',
        notes: payload.notes ?? existing?.notes ?? '',
        enteredBy: payload.enteredBy ?? existing?.enteredBy ?? db.settings?.activeMemberName,
        updatedAt: ts,
      };

      if (idx >= 0 && existing) {
        const oldFrom = db.bankAccounts.find((a) => a.id === existing.fromAccountId);
        const oldTo = db.bankAccounts.find((a) => a.id === existing.toAccountId);
        if (oldFrom) {
          oldFrom.currentBalance = Number(oldFrom.currentBalance || 0) + Number(existing.amount || 0);
          oldFrom.updatedAt = ts;
        }
        if (oldTo) {
          oldTo.currentBalance = Number(oldTo.currentBalance || 0) - Number(existing.amount || 0);
          oldTo.updatedAt = ts;
        }
        db.bankTransfers[idx] = processed;
        auditAction = 'update';
      } else {
        db.bankTransfers.push(processed);
        auditAction = 'create';
      }

      fromAcc.currentBalance = Number(fromAcc.currentBalance || 0) - processed.amount;
      fromAcc.updatedAt = ts;
      toAcc.currentBalance = Number(toAcc.currentBalance || 0) + processed.amount;
      toAcc.updatedAt = ts;

      auditEntity = 'Bank Transfer';
      auditDetails = `Transferred ₹${processed.amount} from ${fromAcc.name} to ${toAcc.name}`;
      break;
    }

    case 'delete_bank_transfer': {
      db.bankTransfers = Array.isArray(db.bankTransfers) ? db.bankTransfers : [];
      const old = db.bankTransfers.find((t) => t.id === payload.id);
      if (old) {
        const fromAcc = db.bankAccounts.find((a) => a.id === old.fromAccountId);
        const toAcc = db.bankAccounts.find((a) => a.id === old.toAccountId);
        if (fromAcc) {
          fromAcc.currentBalance = Number(fromAcc.currentBalance || 0) + Number(old.amount || 0);
          fromAcc.updatedAt = ts;
        }
        if (toAcc) {
          toAcc.currentBalance = Number(toAcc.currentBalance || 0) - Number(old.amount || 0);
          toAcc.updatedAt = ts;
        }
      }
      db.bankTransfers = db.bankTransfers.filter((t) => t.id !== payload.id);
      auditEntity = 'Bank Transfer';
      auditAction = 'delete';
      auditDetails = `Deleted bank transfer ₹${old?.amount || 0}`;
      break;
    }

    case 'upsert_income': {
      const idx = db.incomes.findIndex((i) => i.id === payload.id);
      const existing = idx >= 0 ? db.incomes[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Income', existing.id, mutation, existing.updatedAt, existing);
      }

      const amount = Number(payload.amount ?? existing?.amount ?? 0);
      const source = String(payload.source || existing?.source || 'Salary').trim();
      const bankAccountId =
        payload.bankAccountId || existing?.bankAccountId || db.bankAccounts[0]?.id || 'acc-sbi';
      const incomeStatus: 'received' | 'expected' =
        (payload.incomeStatus ?? existing?.incomeStatus) === 'expected' ? 'expected' : 'received';

      const processed: IncomeRecord = {
        id: payload.id || `inc-${Date.now()}`,
        date: payload.date || existing?.date || getISTDateString(),
        amount: Number.isFinite(amount) ? amount : 0,
        source,
        category: payload.category || existing?.category || source,
        bankAccountId,
        paymentMethod:
          payload.paymentMethod ||
          existing?.paymentMethod ||
          (bankAccountId === 'acc-cash' ? 'Cash' : 'Bank Transfer'),
        description: payload.description ?? existing?.description ?? source,
        receivedBy: payload.receivedBy ?? existing?.receivedBy ?? db.settings?.activeMemberName,
        isRecurring: Boolean(payload.isRecurring ?? existing?.isRecurring ?? false),
        incomeStatus,
        notes: payload.notes ?? existing?.notes ?? '',
        receiptUrl: payload.receiptUrl ?? existing?.receiptUrl,
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      if (idx >= 0 && existing) {
        if (existing.incomeStatus !== 'expected' && existing.bankAccountId) {
          const oldBank = db.bankAccounts.find((b) => b.id === existing.bankAccountId);
          if (oldBank) {
            oldBank.currentBalance =
              Number(oldBank.currentBalance || 0) - Number(existing.amount || 0);
            oldBank.updatedAt = ts;
          }
        }
        if (processed.incomeStatus !== 'expected' && processed.bankAccountId) {
          const newBank = db.bankAccounts.find((b) => b.id === processed.bankAccountId);
          if (newBank) {
            newBank.currentBalance = Number(newBank.currentBalance || 0) + processed.amount;
            newBank.updatedAt = ts;
          }
        }
        db.incomes[idx] = processed;
        auditAction = 'update';
        auditDetails = `Updated income: ${processed.source} (₹${processed.amount}, ${incomeStatus})`;
      } else {
        db.incomes.push(processed);
        if (processed.incomeStatus !== 'expected' && processed.bankAccountId) {
          const bank = db.bankAccounts.find((b) => b.id === processed.bankAccountId);
          if (bank) {
            bank.currentBalance = Number(bank.currentBalance || 0) + processed.amount;
            bank.updatedAt = ts;
          }
        }
        auditAction = 'create';
        auditDetails = `Added income: ${processed.source} (₹${processed.amount}, ${incomeStatus}) into ${processed.bankAccountId}`;
      }
      auditEntity = 'Income';
      break;
    }

    case 'delete_income': {
      const old = db.incomes.find((i) => i.id === payload.id);
      if (old && old.incomeStatus !== 'expected' && old.bankAccountId) {
        const bank = db.bankAccounts.find((b) => b.id === old.bankAccountId);
        if (bank) {
          bank.currentBalance = Number(bank.currentBalance || 0) - Number(old.amount || 0);
          bank.updatedAt = ts;
        }
      }
      db.incomes = db.incomes.filter((i) => i.id !== payload.id);
      auditEntity = 'Income';
      auditAction = 'delete';
      auditDetails = `Deleted income: ${old?.source || payload.id} (₹${old?.amount || 0})`;
      break;
    }

    case 'upsert_expense': {
      const idx = db.expenses.findIndex((e) => e.id === payload.id);
      const existing = idx >= 0 ? db.expenses[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Expense', existing.id, mutation, existing.updatedAt, existing);
      }

      const amount = Number(payload.amount ?? existing?.amount ?? 0);
      if (!Number.isFinite(amount) || amount <= 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const categoryId = payload.categoryId || existing?.categoryId || 'cat-other-expense';
      const resolvedCat = db.categories.find((c) => c.id === categoryId);
      const explicitCategoryName =
        typeof payload.categoryName === 'string' ? payload.categoryName.trim() : '';
      const categoryName =
        explicitCategoryName ||
        (payload.categoryId && payload.categoryId !== existing?.categoryId
          ? resolvedCat?.name
          : existing?.categoryName || resolvedCat?.name) ||
        'Household Expense';

      const rawMethod = String(
        payload.paymentMethod ||
          existing?.paymentMethod ||
          (payload.bankAccountId === 'acc-cash' ? 'Cash' : 'UPI')
      ).trim();
      const paymentMethod = isCashPaymentMethod(rawMethod) ? 'Cash' : rawMethod || 'UPI';

      const bankAccountId = resolveAccountIdForExpense(
        db.bankAccounts,
        paymentMethod,
        payload.bankAccountId || existing?.bankAccountId
      );

      const paymentStatus = payload.paymentStatus || existing?.paymentStatus || 'paid';
      const isFixed = Boolean(payload.isFixed ?? existing?.isFixed ?? false);
      const expenseScope =
        payload.expenseScope || existing?.expenseScope || (isFixed ? 'monthly' : 'daily');
      const payeeText = String(payload.payee ?? existing?.payee ?? categoryName).trim() || categoryName;
      const descriptionText = String(payload.description ?? existing?.description ?? '').trim();

      const processed: ExpenseRecord = {
        id: payload.id || `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: payload.date || existing?.date || getISTDateString(),
        categoryId,
        categoryName,
        subcategory: payload.subcategory ?? existing?.subcategory,
        amount,
        bankAccountId,
        paymentMethod,
        expenseScope,
        payee: payeeText,
        description: descriptionText,
        enteredBy: payload.enteredBy ?? existing?.enteredBy ?? db.settings?.activeMemberName,
        paymentStatus,
        dueDate: payload.dueDate ?? existing?.dueDate,
        isRecurring: Boolean(payload.isRecurring ?? existing?.isRecurring ?? false),
        isFixed,
        receiptUrl:
          payload.receiptUrl === undefined ? existing?.receiptUrl : payload.receiptUrl || undefined,
        notes: payload.notes ?? existing?.notes ?? '',
        vehicleId: payload.vehicleId ?? existing?.vehicleId,
        vehicleSourceType: payload.vehicleSourceType ?? existing?.vehicleSourceType,
        vehicleSourceId: payload.vehicleSourceId ?? existing?.vehicleSourceId,
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      if (idx >= 0 && existing) {
        if (existing.paymentStatus === 'paid' && existing.bankAccountId) {
          const oldBank = db.bankAccounts.find((b) => b.id === existing.bankAccountId);
          if (oldBank) {
            oldBank.currentBalance =
              Number(oldBank.currentBalance || 0) + Number(existing.amount || 0);
            oldBank.updatedAt = ts;
          }
        }
        if (processed.paymentStatus === 'paid' && processed.bankAccountId) {
          const newBank = db.bankAccounts.find((b) => b.id === processed.bankAccountId);
          if (newBank) {
            newBank.currentBalance = Number(newBank.currentBalance || 0) - processed.amount;
            newBank.updatedAt = ts;
          }
        }
        db.expenses[idx] = processed;
        auditAction = 'update';
        auditDetails = `Updated expense: ${processed.categoryName} - ${processed.payee} (₹${processed.amount})`;
      } else {
        db.expenses.push(processed);
        if (processed.paymentStatus === 'paid' && processed.bankAccountId) {
          const bank = db.bankAccounts.find((b) => b.id === processed.bankAccountId);
          if (bank) {
            bank.currentBalance = Number(bank.currentBalance || 0) - processed.amount;
            bank.updatedAt = ts;
          }
        }
        auditAction = 'create';
        auditDetails = `Added expense: ${processed.categoryName} - ${processed.payee} (₹${processed.amount}) [${processed.paymentStatus}]`;
      }
      auditEntity = 'Expense';
      break;
    }

    case 'delete_expense': {
      const old = db.expenses.find((e) => e.id === payload.id);
      if (old && old.paymentStatus === 'paid' && old.bankAccountId) {
        const bank = db.bankAccounts.find((b) => b.id === old.bankAccountId);
        if (bank) {
          bank.currentBalance = Number(bank.currentBalance || 0) + Number(old.amount || 0);
          bank.updatedAt = ts;
        }
      }
      if (old?.vehicleSourceId) {
        if (old.vehicleSourceType === 'fuel') {
          db.vehicleFuelLogs = (db.vehicleFuelLogs || []).map((f) =>
            f.id === old.vehicleSourceId
              ? { ...f, recordAsExpense: false, linkedExpenseId: undefined, updatedAt: ts }
              : f
          );
        } else if (old.vehicleSourceType === 'maintenance') {
          db.vehicleMaintenanceLogs = (db.vehicleMaintenanceLogs || []).map((m) =>
            m.id === old.vehicleSourceId
              ? { ...m, recordAsExpense: false, linkedExpenseId: undefined, updatedAt: ts }
              : m
          );
        } else if (old.vehicleSourceType === 'document') {
          db.vehicleDocuments = (db.vehicleDocuments || []).map((d) =>
            d.id === old.vehicleSourceId
              ? { ...d, recordAsExpense: false, linkedExpenseId: undefined, updatedAt: ts }
              : d
          );
        }
      }
      db.expenses = db.expenses.filter((e) => e.id !== payload.id);
      auditEntity = 'Expense';
      auditAction = 'delete';
      auditDetails = `Deleted expense: ${old?.categoryName || payload.id} (₹${old?.amount || 0})`;
      break;
    }

    case 'upsert_house_rent_month': {
      const monthKey = /^\d{4}-\d{2}$/.test(String(payload.monthKey || ''))
        ? String(payload.monthKey)
        : getISTYearMonth();
      const amount = Number(payload.amount ?? 0);
      if (!Number.isFinite(amount) || amount < 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const config = getHouseRentConfig(db);
      const rawDueDate = typeof payload.dueDate === 'string' ? payload.dueDate.trim() : '';
      const hasValidDueDate =
        /^\d{4}-\d{2}-\d{2}$/.test(rawDueDate) && rawDueDate.startsWith(monthKey);
      const dueDay = hasValidDueDate
        ? extractDayFromDate(rawDueDate, config.dueDay)
        : Math.min(31, Math.max(1, Math.round(Number(payload.dueDay || config.dueDay || 5))));
      const dueDate = hasValidDueDate ? rawDueDate : buildMonthDueDate(monthKey, dueDay);

      const status: 'paid' | 'pending' =
        amount > 0 && payload.status === 'paid' ? 'paid' : 'pending';
      const rawMethod = String(
        payload.paymentMethod || config.defaultPaymentMethod || 'Bank Account'
      ).trim();
      const paymentMethod = isCashPaymentMethod(rawMethod)
        ? 'Cash'
        : rawMethod || 'Bank Account';
      const bankAccountId = resolveAccountIdForExpense(
        db.bankAccounts,
        paymentMethod,
        payload.bankAccountId || config.defaultBankAccountId
      );
      const paymentDate =
        status === 'paid'
          ? /^\d{4}-\d{2}-\d{2}$/.test(String(payload.paymentDate || ''))
            ? String(payload.paymentDate)
            : getISTDateString()
          : /^\d{4}-\d{2}-\d{2}$/.test(String(payload.paymentDate || ''))
            ? String(payload.paymentDate)
            : '';
      const notes = String(payload.notes ?? '').trim();

      const remId = `${HOUSE_RENT_REMINDER_PREFIX}${monthKey}`;
      const existingRem = db.recurringReminders.find((r) => r.id === remId);
      const remMeta = safeParseMeta(existingRem?.reminderMessage);
      const defaultExpId = `${HOUSE_RENT_EXPENSE_PREFIX}${monthKey}`;
      const expIdx = db.expenses.findIndex(
        (e) =>
          (remMeta.eid && e.id === remMeta.eid) ||
          e.id === defaultExpId ||
          (isHouseRentExpenseRecord(e) &&
            ((e.dueDate && e.dueDate.startsWith(monthKey)) ||
              (e.date && e.date.startsWith(monthKey))))
      );
      const existingExp = expIdx >= 0 ? db.expenses[expIdx] : null;

      // Always reverse any prior paid deduction atomically first
      if (existingExp && existingExp.paymentStatus === 'paid' && existingExp.bankAccountId) {
        const oldBank = db.bankAccounts.find((b) => b.id === existingExp.bankAccountId);
        if (oldBank) {
          oldBank.currentBalance =
            Number(oldBank.currentBalance || 0) + Number(existingExp.amount || 0);
          oldBank.updatedAt = ts;
        }
      }

      let linkedExpId: string | undefined;
      if (amount > 0) {
        const rentCat = db.categories.find(
          (c) =>
            c.id === HOUSE_RENT_CATEGORY_ID || c.name.toLowerCase().includes('house rent')
        );
        const processedExp: ExpenseRecord = {
          id: existingExp?.id || defaultExpId,
          date: status === 'paid' && paymentDate ? paymentDate : dueDate,
          categoryId: existingExp?.categoryId || rentCat?.id || HOUSE_RENT_CATEGORY_ID,
          categoryName: existingExp?.categoryName || rentCat?.name || 'House Rent',
          amount,
          bankAccountId,
          paymentMethod,
          expenseScope: 'monthly',
          payee: existingExp?.payee || 'House Owner (Monthly Rent)',
          description: existingExp?.description || `Monthly House Rent (${monthKey})`,
          paymentStatus: status,
          dueDate,
          isRecurring: true,
          isFixed: true,
          receiptUrl: existingExp?.receiptUrl,
          notes,
          updatedAt: ts,
        };

        if (expIdx >= 0) {
          db.expenses[expIdx] = processedExp;
        } else {
          db.expenses.push(processedExp);
        }

        if (status === 'paid' && bankAccountId) {
          const newBank = db.bankAccounts.find((b) => b.id === bankAccountId);
          if (newBank) {
            newBank.currentBalance = Number(newBank.currentBalance || 0) - amount;
            newBank.updatedAt = ts;
          }
        }
        linkedExpId = processedExp.id;
      } else if (existingExp) {
        db.expenses = db.expenses.filter((e) => e.id !== existingExp.id);
      }

      // Save defaults for future months without touching any other month's history
      upsertReminderDoc(db, {
        id: HOUSE_RENT_CONFIG_ID,
        title: 'House Rent Config',
        amount,
        dueDate: buildMonthDueDate(monthKey, dueDay),
        frequency: 'monthly',
        reminderDaysBefore: 0,
        reminderTime: '09:00',
        reminderMessage: buildCompactReminderMeta({
          dd: dueDay,
          pm: paymentMethod,
          ba: bankAccountId,
        }),
        status: 'paid',
        category: 'House Rent',
        relatedType: 'house_rent',
        updatedAt: ts,
      });

      // Month-scoped tracker state (0 amount never enters pending status)
      upsertReminderDoc(db, {
        id: remId,
        title: `House Rent (${monthKey})`,
        amount,
        dueDate,
        frequency: payload.frequency || existingRem?.frequency || 'monthly',
        reminderDaysBefore: getNotificationSettings(db).daysBefore,
        reminderTime: '09:00',
        reminderMessage: buildCompactReminderMeta({
          st: status,
          pd: paymentDate || undefined,
          pm: paymentMethod,
          ba: bankAccountId,
          eid: linkedExpId,
          n: notes,
        }),
        status: amount > 0 && status === 'pending' ? 'pending' : 'paid',
        paused: Boolean(payload.paused ?? existingRem?.paused ?? false),
        category: 'House Rent',
        relatedType: 'house_rent',
        relatedId: linkedExpId,
        updatedAt: ts,
      });

      // Auto-advance next month's pending rent schedule cleanly without duplicates when paid
      const isPausedRent = Boolean(payload.paused ?? existingRem?.paused ?? false);
      const shouldAdvanceRent =
        amount > 0 &&
        status === 'paid' &&
        !isPausedRent &&
        payload.autoAdvanceNextMonth === true &&
        (payload.frequency || existingRem?.frequency || 'monthly') === 'monthly';

      if (shouldAdvanceRent) {
        const nextMonthKey = shiftYearMonth(monthKey, 1);
        const nextRemId = `${HOUSE_RENT_REMINDER_PREFIX}${nextMonthKey}`;
        if (!db.recurringReminders.some((r) => r.id === nextRemId)) {
          const nextDueDate = buildMonthDueDate(nextMonthKey, dueDay);
          upsertReminderDoc(db, {
            id: nextRemId,
            title: `House Rent (${nextMonthKey})`,
            amount,
            dueDate: nextDueDate,
            frequency: 'monthly',
            reminderDaysBefore: getNotificationSettings(db).daysBefore,
            reminderTime: '09:00',
            reminderMessage: buildCompactReminderMeta({
              st: 'pending',
              pm: paymentMethod,
              ba: bankAccountId,
            }),
            status: 'pending',
            paused: false,
            category: 'House Rent',
            relatedType: 'house_rent',
            updatedAt: ts,
          });
        }
      }

      auditEntity = 'House Rent';
      auditAction = existingRem ? 'update' : 'create';
      auditDetails =
        amount === 0
          ? `Cleared House Rent for ${monthKey} (₹0 — no reminder)`
          : `Saved House Rent ${monthKey}: ₹${amount} [${status}] via ${paymentMethod}`;
      break;
    }

    case 'upsert_bescom_month': {
      const monthKey = /^\d{4}-\d{2}$/.test(String(payload.monthKey || ''))
        ? String(payload.monthKey)
        : getISTYearMonth();
      const amount = Number(payload.amount ?? 0);
      if (!Number.isFinite(amount) || amount < 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const config = getBescomConfig(db);
      const consumerNumber = String(payload.consumerNumber ?? config.consumerNumber ?? '').trim();
      const rawDueDate = typeof payload.dueDate === 'string' ? payload.dueDate.trim() : '';
      const hasValidDueDate =
        /^\d{4}-\d{2}-\d{2}$/.test(rawDueDate) && rawDueDate.startsWith(monthKey);
      const dueDay = hasValidDueDate
        ? extractDayFromDate(rawDueDate, config.dueDay)
        : Math.min(31, Math.max(1, Math.round(Number(payload.dueDay || config.dueDay || 18))));
      const dueDate = hasValidDueDate ? rawDueDate : buildMonthDueDate(monthKey, dueDay);

      const status: 'paid' | 'pending' =
        amount > 0 && payload.status === 'paid' ? 'paid' : 'pending';
      const rawMethod = String(
        payload.paymentMethod || config.defaultPaymentMethod || 'UPI'
      ).trim();
      const paymentMethod = isCashPaymentMethod(rawMethod) ? 'Cash' : rawMethod || 'UPI';
      const bankAccountId = resolveAccountIdForExpense(
        db.bankAccounts,
        paymentMethod,
        payload.bankAccountId || config.defaultBankAccountId
      );
      const paymentDate =
        status === 'paid'
          ? /^\d{4}-\d{2}-\d{2}$/.test(String(payload.paymentDate || ''))
            ? String(payload.paymentDate)
            : getISTDateString()
          : /^\d{4}-\d{2}-\d{2}$/.test(String(payload.paymentDate || ''))
            ? String(payload.paymentDate)
            : '';
      const notes = String(payload.notes ?? '').trim();

      const remId = `${BESCOM_REMINDER_PREFIX}${monthKey}`;
      const existingRem = db.recurringReminders.find((r) => r.id === remId);
      const remMeta = safeParseMeta(existingRem?.reminderMessage);
      const defaultExpId = `${BESCOM_EXPENSE_PREFIX}${monthKey}`;
      const expIdx = db.expenses.findIndex(
        (e) =>
          (remMeta.eid && e.id === remMeta.eid) ||
          e.id === defaultExpId ||
          (isBescomExpenseRecord(e) &&
            ((e.dueDate && e.dueDate.startsWith(monthKey)) ||
              (e.date && e.date.startsWith(monthKey))))
      );
      const existingExp = expIdx >= 0 ? db.expenses[expIdx] : null;

      // Always reverse any prior paid deduction atomically first
      if (existingExp && existingExp.paymentStatus === 'paid' && existingExp.bankAccountId) {
        const oldBank = db.bankAccounts.find((b) => b.id === existingExp.bankAccountId);
        if (oldBank) {
          oldBank.currentBalance =
            Number(oldBank.currentBalance || 0) + Number(existingExp.amount || 0);
          oldBank.updatedAt = ts;
        }
      }

      let linkedExpId: string | undefined;
      if (amount > 0) {
        const bescomCat = findBescomCategory(db);
        const processedExp: ExpenseRecord = {
          id: existingExp?.id || defaultExpId,
          date: status === 'paid' && paymentDate ? paymentDate : dueDate,
          categoryId: existingExp?.categoryId || bescomCat.id,
          categoryName: existingExp?.categoryName || bescomCat.name,
          amount,
          bankAccountId,
          paymentMethod,
          expenseScope: 'monthly',
          payee:
            existingExp?.payee ||
            (consumerNumber ? `BESCOM (${consumerNumber})` : 'BESCOM Electricity Board'),
          description:
            existingExp?.description ||
            `Monthly Home BESCOM Bill (${monthKey})${consumerNumber ? ` • Acc: ${consumerNumber}` : ''}`,
          paymentStatus: status,
          dueDate,
          isRecurring: true,
          isFixed: true,
          receiptUrl: existingExp?.receiptUrl,
          notes,
          updatedAt: ts,
        };

        if (expIdx >= 0) {
          db.expenses[expIdx] = processedExp;
        } else {
          db.expenses.push(processedExp);
        }

        if (status === 'paid' && bankAccountId) {
          const newBank = db.bankAccounts.find((b) => b.id === bankAccountId);
          if (newBank) {
            newBank.currentBalance = Number(newBank.currentBalance || 0) - amount;
            newBank.updatedAt = ts;
          }
        }
        linkedExpId = processedExp.id;
      } else if (existingExp) {
        db.expenses = db.expenses.filter((e) => e.id !== existingExp.id);
      }

      // Update remembered consumer number & preferences without touching any past months
      upsertReminderDoc(db, {
        id: BESCOM_CONFIG_ID,
        title: 'BESCOM Bill Config',
        amount: 0,
        dueDate: buildMonthDueDate(monthKey, dueDay),
        frequency: 'monthly',
        reminderDaysBefore: 0,
        reminderTime: '09:00',
        reminderMessage: buildCompactReminderMeta({
          cn: consumerNumber,
          dd: dueDay,
          pm: paymentMethod,
          ba: bankAccountId,
        }),
        status: 'paid',
        category: 'BESCOM Electricity',
        relatedType: 'house_bescom',
        relatedId: consumerNumber.slice(0, 128) || undefined,
        updatedAt: ts,
      });

      upsertReminderDoc(db, {
        id: remId,
        title: `BESCOM Electricity (${monthKey})`,
        amount,
        dueDate,
        frequency: 'monthly',
        reminderDaysBefore: getNotificationSettings(db).daysBefore,
        reminderTime: '09:00',
        reminderMessage: buildCompactReminderMeta({
          cn: consumerNumber,
          st: status,
          pd: paymentDate || undefined,
          pm: paymentMethod,
          ba: bankAccountId,
          eid: linkedExpId,
          n: notes,
        }),
        status: amount > 0 && status === 'pending' ? 'pending' : 'paid',
        paused: Boolean(payload.paused ?? existingRem?.paused ?? false),
        category: 'BESCOM Electricity',
        relatedType: 'house_bescom',
        relatedId: linkedExpId,
        updatedAt: ts,
      });

      auditEntity = 'BESCOM Bill';
      auditAction = existingRem ? 'update' : 'create';
      auditDetails =
        amount === 0
          ? `Cleared BESCOM Bill for ${monthKey} (₹0 — no reminder)`
          : `Saved BESCOM Bill ${monthKey}: ₹${amount} [${status}]${consumerNumber ? ` (${consumerNumber})` : ''}`;
      break;
    }

    case 'update_notification_settings': {
      const current = getNotificationSettings(db);
      const next = {
        enabled: payload.enabled !== undefined ? Boolean(payload.enabled) : current.enabled,
        houseRentEnabled:
          payload.houseRentEnabled !== undefined
            ? Boolean(payload.houseRentEnabled)
            : current.houseRentEnabled,
        bescomEnabled:
          payload.bescomEnabled !== undefined
            ? Boolean(payload.bescomEnabled)
            : current.bescomEnabled,
        soundEnabled:
          payload.soundEnabled !== undefined ? Boolean(payload.soundEnabled) : current.soundEnabled,
        daysBefore:
          payload.daysBefore !== undefined && Number.isFinite(Number(payload.daysBefore))
            ? Math.min(15, Math.max(0, Math.round(Number(payload.daysBefore))))
            : current.daysBefore,
      };

      upsertReminderDoc(db, {
        id: HOUSEHOLD_NOTIF_CONFIG_ID,
        title: 'Household Reminder Settings',
        amount: 0,
        dueDate: getISTDateString(),
        frequency: 'monthly',
        reminderDaysBefore: next.daysBefore,
        reminderTime: '09:00',
        reminderMessage: buildCompactReminderMeta({
          en: next.enabled,
          hr: next.houseRentEnabled,
          bs: next.bescomEnabled,
          snd: next.soundEnabled,
          db: next.daysBefore,
        }),
        status: 'paid',
        category: 'Settings',
        relatedType: 'custom',
        updatedAt: ts,
      });

      auditEntity = 'Notification Settings';
      auditAction = 'settings';
      auditDetails = `Updated household reminder notifications (Active: ${next.enabled}, Rent: ${next.houseRentEnabled}, BESCOM: ${next.bescomEnabled}, Chime: ${next.soundEnabled})`;
      break;
    }

    case 'upsert_business': {
      const idx = db.businessRecords.findIndex((b) => b.id === payload.id);
      const existing = idx >= 0 ? db.businessRecords[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Business Finance', existing.id, mutation, existing.updatedAt, existing);
      }

      const sourceName = String(payload.sourceName || existing?.sourceName || 'Personal Business').trim();
      const mergedInput: Partial<BusinessRecord> = {
        entryType: payload.entryType ?? existing?.entryType ?? 'settlement',
        grossSales: payload.grossSales ?? existing?.grossSales ?? 0,
        otherIncome: payload.otherIncome ?? existing?.otherIncome ?? 0,
        platformCommission: payload.platformCommission ?? existing?.platformCommission ?? 0,
        advertisingExpenses: payload.advertisingExpenses ?? existing?.advertisingExpenses ?? 0,
        groceryDeductions: payload.groceryDeductions ?? existing?.groceryDeductions ?? 0,
        otherExpenses: payload.otherExpenses ?? existing?.otherExpenses ?? 0,
        customFields: Array.isArray(payload.customFields)
          ? payload.customFields
          : existing?.customFields || [],
        actualBankReceived: payload.actualBankReceived,
        paymentStatus: payload.paymentStatus ?? existing?.paymentStatus,
      };

      const computed = computeBusinessRecordFields(mergedInput);
      const bankAccountId =
        payload.bankAccountId || existing?.bankAccountId || db.bankAccounts[0]?.id || 'acc-hdfc';

      const processed: BusinessRecord = {
        id: payload.id || `biz-${Date.now()}`,
        date: payload.date || existing?.date || getISTDateString(),
        businessId: payload.businessId ?? existing?.businessId,
        businessName: payload.businessName ?? existing?.businessName ?? 'Primary Business',
        entryType: computed.entryType,
        transferDirection: payload.transferDirection ?? existing?.transferDirection ?? 'none',
        sourceName,
        category: payload.category ?? existing?.category,
        partyId: payload.partyId ?? existing?.partyId,
        partyName: payload.partyName ?? existing?.partyName,
        quantity:
          payload.quantity !== undefined ? Number(payload.quantity) : existing?.quantity,
        unitPrice:
          payload.unitPrice !== undefined ? Number(payload.unitPrice) : existing?.unitPrice,
        grossSales: computed.grossSales,
        otherIncome: computed.otherIncome,
        platformCommission: computed.platformCommission,
        advertisingExpenses: computed.advertisingExpenses,
        groceryDeductions: computed.groceryDeductions,
        otherExpenses: computed.otherExpenses,
        customFields: mergedInput.customFields,
        netSettlement: computed.netSettlement,
        actualBankReceived: computed.actualBankReceived,
        pendingPayout: computed.pendingPayout,
        paymentStatus: computed.paymentStatus,
        paymentMethod:
          payload.paymentMethod ||
          existing?.paymentMethod ||
          (bankAccountId === 'acc-cash' ? 'Cash' : 'Bank Transfer'),
        settlementDate:
          payload.settlementDate ||
          existing?.settlementDate ||
          payload.date ||
          getISTDateString(),
        bankAccountId,
        notes: payload.notes ?? existing?.notes ?? '',
        receiptUrl: payload.receiptUrl ?? existing?.receiptUrl,
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      // Persist custom category name & business name automatically
      const existingCats = db.settings.businessCategories || [...DEFAULT_BUSINESS_CATEGORIES];
      if (sourceName && !existingCats.includes(sourceName)) {
        db.settings.businessCategories = [...existingCats, sourceName];
      }
      const existingBizNames = db.settings.businessNames || ['Primary Business'];
      if (processed.businessName && !existingBizNames.includes(processed.businessName)) {
        db.settings.businessNames = [...existingBizNames, processed.businessName];
      }

      if (idx >= 0 && existing) {
        // Reverse previous bank impact (positive credit or expense deduction)
        if (existing.bankAccountId) {
          const oldBank = db.bankAccounts.find((b) => b.id === existing.bankAccountId);
          if (oldBank) {
            const oldExpensePaid = getBusinessPaidDeduction(existing);
            if (oldExpensePaid > 0) {
              oldBank.currentBalance = Number(oldBank.currentBalance || 0) + oldExpensePaid;
            }
            if (existing.entryType !== 'expense' && Number(existing.actualBankReceived || 0) > 0) {
              oldBank.currentBalance =
                Number(oldBank.currentBalance || 0) - Number(existing.actualBankReceived || 0);
            }
            oldBank.updatedAt = ts;
          }
        }
        // Apply new bank impact
        if (processed.bankAccountId) {
          const newBank = db.bankAccounts.find((b) => b.id === processed.bankAccountId);
          if (newBank) {
            const newExpensePaid = getBusinessPaidDeduction(processed);
            if (newExpensePaid > 0) {
              newBank.currentBalance = Number(newBank.currentBalance || 0) - newExpensePaid;
            }
            if (processed.entryType !== 'expense' && processed.actualBankReceived > 0) {
              newBank.currentBalance =
                Number(newBank.currentBalance || 0) + processed.actualBankReceived;
            }
            newBank.updatedAt = ts;
          }
        }
        db.businessRecords[idx] = processed;
        auditAction = 'update';
        auditDetails = `Updated ${processed.sourceName} (${processed.entryType}) (Net: ₹${processed.netSettlement}, Bank: ₹${processed.actualBankReceived})`;
      } else {
        db.businessRecords.push(processed);
        if (processed.bankAccountId) {
          const bank = db.bankAccounts.find((b) => b.id === processed.bankAccountId);
          if (bank) {
            const newExpensePaid = getBusinessPaidDeduction(processed);
            if (newExpensePaid > 0) {
              bank.currentBalance = Number(bank.currentBalance || 0) - newExpensePaid;
            }
            if (processed.entryType !== 'expense' && processed.actualBankReceived > 0) {
              bank.currentBalance = Number(bank.currentBalance || 0) + processed.actualBankReceived;
            }
            bank.updatedAt = ts;
          }
        }
        auditAction = 'create';
        auditDetails = `Recorded ${processed.sourceName} (${processed.entryType}) (Gross: ₹${processed.grossSales}, Bank: ₹${processed.actualBankReceived})`;
      }
      auditEntity = 'Business Finance';
      break;
    }

    case 'delete_business': {
      const old = db.businessRecords.find((b) => b.id === payload.id);
      if (old && old.bankAccountId) {
        const bank = db.bankAccounts.find((b) => b.id === old.bankAccountId);
        if (bank) {
          const oldExpensePaid = getBusinessPaidDeduction(old);
          if (oldExpensePaid > 0) {
            bank.currentBalance = Number(bank.currentBalance || 0) + oldExpensePaid;
          }
          if (old.entryType !== 'expense' && Number(old.actualBankReceived || 0) > 0) {
            bank.currentBalance =
              Number(bank.currentBalance || 0) - Number(old.actualBankReceived || 0);
          }
          bank.updatedAt = ts;
        }
      }
      db.businessRecords = db.businessRecords.filter((b) => b.id !== payload.id);
      auditEntity = 'Business Finance';
      auditAction = 'delete';
      auditDetails = `Deleted business record: ${old?.sourceName || payload.id}`;
      break;
    }

    case 'upsert_business_category': {
      const name = String(payload.name || '').trim();
      if (!name) return { db, applied: false, skippedReason: 'invalid_payload' };
      const list = Array.isArray(db.settings.businessCategories)
        ? [...db.settings.businessCategories]
        : [...DEFAULT_BUSINESS_CATEGORIES];
      if (!list.some((c) => c.trim().toLowerCase() === name.toLowerCase())) {
        list.push(name);
      }
      db.settings = {
        ...db.settings,
        businessCategories: list,
        updatedAt: ts,
      };
      auditEntity = 'Business Category';
      auditAction = 'create';
      auditDetails = `Added business category: ${name}`;
      break;
    }

    case 'rename_business_category': {
      const oldName = String(payload.oldName || '').trim();
      const newName = String(payload.newName || '').trim();
      if (!oldName || !newName) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }
      const list = Array.isArray(db.settings.businessCategories)
        ? [...db.settings.businessCategories]
        : [...DEFAULT_BUSINESS_CATEGORIES];
      const nextList: string[] = [];
      let replaced = false;
      for (const item of list) {
        if (item.trim().toLowerCase() === oldName.toLowerCase()) {
          if (!nextList.some((x) => x.trim().toLowerCase() === newName.toLowerCase())) {
            nextList.push(newName);
          }
          replaced = true;
        } else if (!nextList.some((x) => x.trim().toLowerCase() === item.trim().toLowerCase())) {
          nextList.push(item);
        }
      }
      if (!replaced && !nextList.some((x) => x.trim().toLowerCase() === newName.toLowerCase())) {
        nextList.push(newName);
      }
      db.settings = {
        ...db.settings,
        businessCategories: nextList,
        updatedAt: ts,
      };
      db.businessRecords = db.businessRecords.map((rec) =>
        rec.sourceName.trim().toLowerCase() === oldName.toLowerCase()
          ? { ...rec, sourceName: newName, updatedAt: ts }
          : rec
      );
      auditEntity = 'Business Category';
      auditAction = 'update';
      auditDetails = `Renamed business category "${oldName}" to "${newName}"`;
      break;
    }

    case 'delete_business_category': {
      const targetName = String(payload.name || '').trim();
      if (!targetName) return { db, applied: false, skippedReason: 'invalid_payload' };
      const list = Array.isArray(db.settings.businessCategories)
        ? db.settings.businessCategories
        : [...DEFAULT_BUSINESS_CATEGORIES];
      const nextList = list.filter((c) => c.trim().toLowerCase() !== targetName.toLowerCase());
      db.settings = {
        ...db.settings,
        businessCategories: nextList,
        updatedAt: ts,
      };
      auditEntity = 'Business Category';
      auditAction = 'delete';
      auditDetails = `Deleted business category: ${targetName} (historical records preserved)`;
      break;
    }

    case 'upsert_savings': {
      const idx = db.savingsGoals.findIndex((s) => s.id === payload.id);
      const existing = idx >= 0 ? db.savingsGoals[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Savings Goal', existing.id, mutation, existing.updatedAt, existing);
      }

      const targetAmount = Number(payload.targetAmount ?? existing?.targetAmount ?? 0);
      const currentAmount = Number(payload.currentAmount ?? existing?.currentAmount ?? 0);
      const processed: SavingsGoal = {
        id: payload.id || `sav-${Date.now()}`,
        name: String(payload.name || existing?.name || 'Savings Goal').trim(),
        investmentType: payload.investmentType ?? existing?.investmentType ?? 'Goal',
        goalCategory: payload.goalCategory ?? existing?.goalCategory ?? 'savings',
        linkedLoanId: payload.linkedLoanId ?? existing?.linkedLoanId,
        goldGrams:
          payload.goldGrams !== undefined
            ? Number(payload.goldGrams)
            : existing?.goldGrams,
        targetAmount: Number.isFinite(targetAmount) ? targetAmount : 0,
        currentAmount: Number.isFinite(currentAmount) ? currentAmount : 0,
        startDate: payload.startDate || existing?.startDate || getISTDateString(),
        targetDate: payload.targetDate || existing?.targetDate || '2027-12-31',
        notes: payload.notes ?? existing?.notes ?? '',
        bankAccountId:
          payload.bankAccountId || existing?.bankAccountId || db.bankAccounts[0]?.id || 'acc-hdfc',
        depositHistory: Array.isArray(payload.depositHistory)
          ? payload.depositHistory
          : existing?.depositHistory || [],
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      if (idx >= 0) {
        db.savingsGoals[idx] = processed;
        auditAction = 'update';
        auditDetails = `Updated savings goal: ${processed.name} (₹${processed.currentAmount}/${processed.targetAmount})`;
      } else {
        db.savingsGoals.push(processed);
        auditAction = 'create';
        auditDetails = `Created savings goal: ${processed.name} (Target: ₹${processed.targetAmount})`;
      }
      auditEntity = 'Savings Goal';
      break;
    }

    case 'deposit_savings': {
      const targetGoalId = payload.id || payload.goalId;
      const goal = db.savingsGoals.find((s) => s.id === targetGoalId);
      if (!goal) return { db, applied: false, skippedReason: 'not_found' };
      const depAmt = Number(payload.amount || 0);
      if (!Number.isFinite(depAmt) || depAmt <= 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const entryType: 'deposit' | 'withdrawal' =
        payload.entryType === 'withdrawal' ? 'withdrawal' : 'deposit';

      const deposit: SavingsDeposit = {
        id: payload.depositId || `sd-${Date.now()}`,
        date: payload.date || getISTDateString(),
        amount: depAmt,
        entryType,
        bankAccountId: payload.bankAccountId || goal.bankAccountId,
        deductFromAccount: Boolean(payload.deductFromAccount),
        notes: payload.notes || (entryType === 'withdrawal' ? 'Savings withdrawal' : 'Savings deposit'),
      };

      goal.currentAmount =
        entryType === 'withdrawal'
          ? Math.max(0, Number(goal.currentAmount || 0) - depAmt)
          : Number(goal.currentAmount || 0) + depAmt;
      goal.depositHistory = [deposit, ...(goal.depositHistory || [])];
      goal.updatedAt = ts;

      if (deposit.deductFromAccount && deposit.bankAccountId) {
        const bank = db.bankAccounts.find((b) => b.id === deposit.bankAccountId);
        if (bank) {
          bank.currentBalance =
            entryType === 'withdrawal'
              ? Number(bank.currentBalance || 0) + depAmt
              : Number(bank.currentBalance || 0) - depAmt;
          bank.updatedAt = ts;
        }
      }

      auditEntity = entryType === 'withdrawal' ? 'Savings Withdrawal' : 'Savings Deposit';
      auditAction = 'update';
      auditDetails =
        entryType === 'withdrawal'
          ? `Withdrew ₹${depAmt} from ${goal.name}`
          : `Deposited ₹${depAmt} into ${goal.name}`;
      break;
    }

    case 'delete_savings': {
      const old = db.savingsGoals.find((s) => s.id === payload.id);
      if (old) {
        for (const dep of old.depositHistory || []) {
          if (dep.deductFromAccount && dep.bankAccountId) {
            const bank = db.bankAccounts.find((b) => b.id === dep.bankAccountId);
            if (bank) {
              bank.currentBalance =
                dep.entryType === 'withdrawal'
                  ? Number(bank.currentBalance || 0) - Number(dep.amount || 0)
                  : Number(bank.currentBalance || 0) + Number(dep.amount || 0);
              bank.updatedAt = ts;
            }
          }
        }
      }
      db.savingsGoals = db.savingsGoals.filter((s) => s.id !== payload.id);
      auditEntity = 'Savings Goal';
      auditAction = 'delete';
      auditDetails = `Deleted savings goal: ${old?.name || payload.id}`;
      break;
    }

    case 'upsert_loan': {
      const idx = db.loans.findIndex((l) => l.id === payload.id);
      const existing = idx >= 0 ? db.loans[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Loan', existing.id, mutation, existing.updatedAt, existing);
      }

      const originalAmount = Number(payload.originalAmount ?? existing?.originalAmount ?? 0);
      const amountPaid = Number(payload.amountPaid ?? existing?.amountPaid ?? 0);
      const remainingBalance = Math.max(0, originalAmount - amountPaid);
      const emiAmount = Number(
        payload.emiAmount ?? payload.monthlyEmi ?? existing?.emiAmount ?? 0
      );
      const interestRate = Number(
        payload.interestRate ?? payload.interestRatePercent ?? existing?.interestRate ?? 0
      );
      const paymentDueDate = Number(
        payload.paymentDueDate ?? payload.emiDueDay ?? existing?.paymentDueDate ?? 5
      );

      const processed: LoanRecord = {
        id: payload.id || `loan-${Date.now()}`,
        name: String(payload.name || existing?.name || 'Loan').trim(),
        lender: payload.lender || existing?.lender || 'Bank',
        originalAmount: Number.isFinite(originalAmount) ? originalAmount : 0,
        interestRate: Number.isFinite(interestRate) ? interestRate : 0,
        emiAmount: Number.isFinite(emiAmount) ? emiAmount : 0,
        paymentDueDate: Number.isFinite(paymentDueDate) ? paymentDueDate : 5,
        startDate: payload.startDate ?? existing?.startDate ?? getISTDateString(),
        amountPaid: Number.isFinite(amountPaid) ? amountPaid : 0,
        remainingBalance: Number.isFinite(remainingBalance) ? remainingBalance : 0,
        notes: payload.notes ?? existing?.notes ?? '',
        bankAccountId:
          payload.bankAccountId ||
          existing?.bankAccountId ||
          db.bankAccounts[0]?.id ||
          'acc-canara',
        paymentHistory: Array.isArray(payload.paymentHistory)
          ? payload.paymentHistory
          : existing?.paymentHistory || [],
        updatedAt: ts,
      };

      if (idx >= 0) {
        db.loans[idx] = processed;
        auditAction = 'update';
        auditDetails = `Updated loan: ${processed.name} (Remaining: ₹${remainingBalance})`;
      } else {
        db.loans.push(processed);
        auditAction = 'create';
        auditDetails = `Added loan: ${processed.name} (Original: ₹${processed.originalAmount})`;
      }
      auditEntity = 'Loan Tracker';
      break;
    }

    case 'pay_loan_emi': {
      const loan = db.loans.find((l) => l.id === payload.id);
      if (!loan) return { db, applied: false, skippedReason: 'not_found' };
      const payAmt = Number(payload.amount || loan.emiAmount || 0);
      if (!Number.isFinite(payAmt) || payAmt <= 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      loan.amountPaid = (loan.amountPaid || 0) + payAmt;
      loan.remainingBalance = Math.max(0, (loan.originalAmount || 0) - loan.amountPaid);
      loan.paymentHistory = loan.paymentHistory || [];
      loan.paymentHistory.push({
        id: payload.paymentId || `lp-${Date.now()}`,
        date: payload.date || getISTDateString(),
        amount: payAmt,
        bankAccountId: payload.bankAccountId || loan.bankAccountId,
        notes: payload.notes || 'EMI Payment',
      });
      loan.updatedAt = ts;

      const targetBank = payload.bankAccountId || loan.bankAccountId;
      if (targetBank) {
        const bank = db.bankAccounts.find((b) => b.id === targetBank);
        if (bank) {
          bank.currentBalance = Number(bank.currentBalance || 0) - payAmt;
          bank.updatedAt = ts;
        }
      }
      auditEntity = 'Loan Payment';
      auditAction = 'update';
      auditDetails = `Paid EMI of ₹${payAmt} for loan: ${loan.name}`;
      break;
    }

    case 'delete_loan': {
      const old = db.loans.find((l) => l.id === payload.id);
      if (old) {
        for (const lp of old.paymentHistory || []) {
          if (lp.bankAccountId) {
            const bank = db.bankAccounts.find((b) => b.id === lp.bankAccountId);
            if (bank) {
              bank.currentBalance = Number(bank.currentBalance || 0) + Number(lp.amount || 0);
              bank.updatedAt = ts;
            }
          }
        }
      }
      db.loans = db.loans.filter((l) => l.id !== payload.id);
      auditEntity = 'Loan Tracker';
      auditAction = 'delete';
      auditDetails = `Deleted loan: ${old?.name || payload.id}`;
      break;
    }

    case 'upsert_chitti': {
      db.chittis = Array.isArray(db.chittis) ? db.chittis : [];
      const idx = db.chittis.findIndex((c) => c.id === payload.id);
      const existing = idx >= 0 ? db.chittis[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Chitty', existing.id, mutation, existing.updatedAt, existing);
      }

      const name = String(payload.name ?? existing?.name ?? '').trim();
      if (!name) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }
      const totalPotAmount = Number(payload.totalPotAmount ?? existing?.totalPotAmount ?? 0);
      const monthlyInstallment = Number(payload.monthlyInstallment ?? existing?.monthlyInstallment ?? 0);
      const totalMonthsRaw = Math.round(Number(payload.totalMonths ?? existing?.totalMonths ?? 0));
      if (
        !Number.isFinite(totalPotAmount) ||
        totalPotAmount < 0 ||
        !Number.isFinite(monthlyInstallment) ||
        monthlyInstallment < 0 ||
        !Number.isFinite(totalMonthsRaw) ||
        totalMonthsRaw <= 0
      ) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const startDate = String(payload.startDate ?? existing?.startDate ?? getISTDateString()).slice(
        0,
        20
      );
      const existingHistory: ChittiPaymentEntry[] = Array.isArray(existing?.paymentHistory)
        ? existing!.paymentHistory.map((item) => normalizeChittiPaymentEntry(item || {}))
        : [];
      const currentEntriesOnly = existingHistory.filter((p) => p.historyOrigin !== 'historical');

      let paymentHistory: ChittiPaymentEntry[];
      if (Array.isArray(payload.paymentHistory)) {
        paymentHistory = payload.paymentHistory.map((item: any) =>
          normalizeChittiPaymentEntry(item || {})
        );
      } else if (Array.isArray(payload.historicalEntries)) {
        const histNormalized = payload.historicalEntries.map((item: any) =>
          normalizeChittiPaymentEntry({
            ...(item || {}),
            historyOrigin: 'historical',
            paymentMethod: item?.paymentMethod || 'Historical',
            bankAccountId: item?.bankAccountId || 'historical',
          })
        );
        paymentHistory = [...histNormalized, ...currentEntriesOnly];
      } else if (
        (payload.setupType === 'running' || existing?.setupType === 'running') &&
        payload.initialPaidMonths !== undefined
      ) {
        const generatedHist = buildHistoricalPaymentSchedule({
          startDate,
          totalMonths: totalMonthsRaw,
          monthlyInstallment,
          initialPaidMonths: Number(payload.initialPaidMonths || 0),
          initialPaidAmount:
            payload.initialPaidAmount !== undefined
              ? Number(payload.initialPaidAmount)
              : undefined,
          existingEntries: existingHistory,
        });
        paymentHistory = [...generatedHist, ...currentEntriesOnly];
      } else {
        paymentHistory = existingHistory;
      }

      const setupType: 'new' | 'running' =
        payload.setupType === 'running'
          ? 'running'
          : payload.setupType === 'new' && !paymentHistory.some((p) => p.historyOrigin === 'historical')
            ? 'new'
            : paymentHistory.some((p) => p.historyOrigin === 'historical')
              ? 'running'
              : existing?.setupType === 'running'
                ? 'running'
                : 'new';

      const totalCredited = paymentHistory
        .filter((p) => isChittiPaidEntry(p))
        .reduce((sum, p) => sum + resolveBiddingMonthsCredited(p.biddingType), 0);

      if (
        totalMonthsRaw > 0 &&
        totalCredited > totalMonthsRaw &&
        !payload.allowExceedTotalMonths
      ) {
        return { db, applied: false, skippedReason: 'exceeds_total_months' };
      }

      const prizeTaken =
        payload.prizeTaken !== undefined
          ? Boolean(payload.prizeTaken)
          : Boolean(existing?.prizeTaken);
      const actualCashReceived =
        payload.actualCashReceived !== undefined
          ? Number(payload.actualCashReceived)
          : existing?.actualCashReceived;

      const requestedBidding: ChittiBiddingType =
        payload.currentBiddingType === 'double'
          ? 'double'
          : payload.currentBiddingType === 'single'
            ? 'single'
            : resolveCurrentBiddingType(existing || {}, paymentHistory);

      const processed: ChittiRecord = {
        id: payload.id || `chit-${Date.now()}`,
        name,
        setupType,
        totalPotAmount,
        monthlyInstallment,
        totalMonths: totalMonthsRaw,
        startDate,
        prizeTaken,
        prizeReceivedDate: prizeTaken
          ? (payload.prizeReceivedDate ?? existing?.prizeReceivedDate) || undefined
          : undefined,
        actualCashReceived:
          prizeTaken && actualCashReceived !== undefined && Number.isFinite(actualCashReceived)
            ? Math.max(0, actualCashReceived)
            : undefined,
        prizeBankAccountId: prizeTaken
          ? (payload.prizeBankAccountId ?? existing?.prizeBankAccountId) || undefined
          : undefined,
        currentBiddingType: requestedBidding,
        status: totalCredited >= totalMonthsRaw ? 'completed' : 'active',
        paymentHistory,
        notes: payload.notes !== undefined ? String(payload.notes || '').trim() || undefined : existing?.notes,
        visibility:
          payload.visibility === 'personal'
            ? 'personal'
            : payload.visibility === 'family'
              ? 'family'
              : existing?.visibility || 'family',
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      if (idx >= 0) {
        db.chittis[idx] = processed;
        auditAction = 'update';
        auditDetails = `Updated chitty: ${processed.name}`;
      } else {
        db.chittis.push(processed);
        auditAction = 'create';
        auditDetails = `Added chitty: ${processed.name} (Total ₹${processed.totalPotAmount}, ${processed.totalMonths} months, ${setupType === 'running' ? 'Already Running' : 'New'})`;
      }
      auditEntity = 'Chitty';
      break;
    }

    case 'upsert_chitti_payment': {
      db.chittis = Array.isArray(db.chittis) ? db.chittis : [];
      const chittiId = String(payload.id || payload.chittiId || '');
      const chitti = db.chittis.find((c) => c.id === chittiId);
      if (!chitti) return { db, applied: false, skippedReason: 'not_found' };

      chitti.paymentHistory = Array.isArray(chitti.paymentHistory) ? chitti.paymentHistory : [];
      const targetPaymentId = payload.paymentId ? String(payload.paymentId) : '';
      const existingPayIdx = targetPaymentId
        ? chitti.paymentHistory.findIndex((p) => p.id === targetPaymentId)
        : -1;
      const oldPay = existingPayIdx >= 0 ? chitti.paymentHistory[existingPayIdx] : undefined;

      const historyOrigin =
        payload.historyOrigin === 'historical'
          ? 'historical'
          : payload.historyOrigin === 'current'
            ? 'current'
            : oldPay?.historyOrigin === 'historical'
              ? 'historical'
              : 'current';
      const paymentStatus =
        payload.paymentStatus === 'pending'
          ? 'pending'
          : payload.paymentStatus === 'paid'
            ? 'paid'
            : oldPay?.paymentStatus === 'pending'
              ? 'pending'
              : 'paid';

      const amountPaid = Number(
        payload.amountPaid ?? (paymentStatus === 'pending' ? chitti.monthlyInstallment : 0) ?? 0
      );
      if (
        !Number.isFinite(amountPaid) ||
        amountPaid < 0 ||
        (paymentStatus === 'paid' && amountPaid <= 0)
      ) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const biddingType: ChittiBiddingType =
        payload.biddingType === 'double' ? 'double' : 'single';
      const monthsCredited = resolveBiddingMonthsCredited(biddingType);
      const entryDate = String(payload.date || oldPay?.date || getISTDateString()).slice(0, 20);
      const monthNumCandidate =
        payload.monthNumber !== undefined ? Number(payload.monthNumber) : oldPay?.monthNumber;
      const monthNumber =
        monthNumCandidate !== undefined && Number.isFinite(monthNumCandidate) && monthNumCandidate >= 1
          ? Math.round(monthNumCandidate)
          : undefined;
      const monthLabel =
        typeof payload.monthLabel === 'string' && payload.monthLabel.trim()
          ? payload.monthLabel.trim().slice(0, 40)
          : monthNumber
            ? formatChittiMonthLabel(chitti.startDate, monthNumber)
            : oldPay?.monthLabel;

      const validation = validateChittiPaymentCandidate(chitti, {
        paymentId: oldPay?.id,
        date: entryDate,
        biddingType,
        historyOrigin,
        paymentStatus,
        monthNumber,
        allowExceedTotalMonths: Boolean(payload.allowExceedTotalMonths),
        allowDuplicateMonth: Boolean(payload.allowDuplicateMonth),
      });
      if (!validation.valid) {
        return { db, applied: false, skippedReason: validation.reason || 'invalid_payload' };
      }

      const accountRes =
        historyOrigin === 'historical'
          ? {
              bankAccountId: String(payload.bankAccountId || oldPay?.bankAccountId || 'historical'),
              paymentMethod: String(payload.paymentMethod || oldPay?.paymentMethod || 'Historical'),
            }
          : resolveChittiPaymentAccount(
              db.bankAccounts,
              payload.paymentMethod || oldPay?.paymentMethod,
              payload.bankAccountId || oldPay?.bankAccountId
            );

      // Reverse prior live Bank/Cash deduction ONLY if the old entry actually debited Bank/Cash
      if (oldPay && isChittiBankDebitEntry(oldPay) && oldPay.bankAccountId) {
        const oldBank = db.bankAccounts.find((b) => b.id === oldPay.bankAccountId);
        if (oldBank) {
          oldBank.currentBalance =
            Number(oldBank.currentBalance || 0) + Number(oldPay.amountPaid || 0);
          oldBank.updatedAt = ts;
        }
      }

      const nextEntry: ChittiPaymentEntry = normalizeChittiPaymentEntry({
        id: oldPay?.id || targetPaymentId || `chitpay-${Date.now()}`,
        date: entryDate,
        amountPaid,
        biddingType,
        monthsCredited,
        paymentMethod: accountRes.paymentMethod,
        bankAccountId: accountRes.bankAccountId,
        historyOrigin,
        paymentStatus,
        monthNumber,
        monthLabel,
        notes:
          payload.notes !== undefined
            ? String(payload.notes || '').trim() || undefined
            : oldPay?.notes,
        updatedAt: ts,
      });

      if (existingPayIdx >= 0) {
        chitti.paymentHistory[existingPayIdx] = nextEntry;
        auditAction = 'update';
        auditDetails = `Updated ${historyOrigin === 'historical' ? 'historical ' : ''}chitty entry of ₹${amountPaid} (${paymentStatus}, ${biddingType === 'double' ? 'Double Bidding · 2 Months' : 'Single Bidding · 1 Month'}) for ${chitti.name}`;
      } else {
        chitti.paymentHistory.push(nextEntry);
        auditAction = 'create';
        auditDetails = `${historyOrigin === 'historical' ? 'Recorded historical ' : 'Paid '}₹${amountPaid} (${paymentStatus}, ${biddingType === 'double' ? 'Double Bidding · 2 Months' : 'Single Bidding · 1 Month'}) for chitty: ${chitti.name}`;
      }

      // Deduct Bank/Cash ONLY for current + paid entries (never historical or pending!)
      if (isChittiBankDebitEntry(nextEntry) && nextEntry.bankAccountId) {
        const targetBank = db.bankAccounts.find((b) => b.id === nextEntry.bankAccountId);
        if (targetBank) {
          targetBank.currentBalance = Number(targetBank.currentBalance || 0) - nextEntry.amountPaid;
          targetBank.updatedAt = ts;
        }
      }

      if (chitti.paymentHistory.some((p) => p.historyOrigin === 'historical')) {
        chitti.setupType = 'running';
      }

      const creditedTotal = chitti.paymentHistory
        .filter((p) => isChittiPaidEntry(p))
        .reduce((sum, p) => sum + resolveBiddingMonthsCredited(p.biddingType), 0);
      chitti.currentBiddingType = resolveCurrentBiddingType(chitti, chitti.paymentHistory);
      chitti.status =
        chitti.totalMonths > 0 && creditedTotal >= chitti.totalMonths ? 'completed' : 'active';
      chitti.updatedAt = ts;
      auditEntity = 'Chitty Payment';
      break;
    }

    case 'delete_chitti_payment': {
      db.chittis = Array.isArray(db.chittis) ? db.chittis : [];
      const chittiId = String(payload.id || payload.chittiId || '');
      const chitti = db.chittis.find((c) => c.id === chittiId);
      if (!chitti) return { db, applied: false, skippedReason: 'not_found' };
      const payId = String(payload.paymentId || '');
      const oldPay = (chitti.paymentHistory || []).find((p) => p.id === payId);
      if (!oldPay) return { db, applied: false, skippedReason: 'not_found' };

      if (isChittiBankDebitEntry(oldPay) && oldPay.bankAccountId) {
        const bank = db.bankAccounts.find((b) => b.id === oldPay.bankAccountId);
        if (bank) {
          bank.currentBalance =
            Number(bank.currentBalance || 0) + Number(oldPay.amountPaid || 0);
          bank.updatedAt = ts;
        }
      }

      chitti.paymentHistory = (chitti.paymentHistory || []).filter((p) => p.id !== payId);
      const creditedTotal = chitti.paymentHistory
        .filter((p) => isChittiPaidEntry(p))
        .reduce((sum, p) => sum + resolveBiddingMonthsCredited(p.biddingType), 0);
      chitti.currentBiddingType =
        chitti.paymentHistory.length > 0
          ? resolveCurrentBiddingType(chitti, chitti.paymentHistory)
          : 'single';
      chitti.status =
        chitti.totalMonths > 0 && creditedTotal >= chitti.totalMonths ? 'completed' : 'active';
      chitti.updatedAt = ts;
      auditEntity = 'Chitty Payment';
      auditAction = 'delete';
      auditDetails = `Deleted ${oldPay.historyOrigin === 'historical' ? 'historical ' : ''}chitty payment of ₹${oldPay.amountPaid} from ${chitti.name}`;
      break;
    }

    case 'delete_chitti': {
      db.chittis = Array.isArray(db.chittis) ? db.chittis : [];
      const old = db.chittis.find((c) => c.id === payload.id);
      if (old) {
        for (const cp of old.paymentHistory || []) {
          if (isChittiBankDebitEntry(cp) && cp.bankAccountId) {
            const bank = db.bankAccounts.find((b) => b.id === cp.bankAccountId);
            if (bank) {
              bank.currentBalance =
                Number(bank.currentBalance || 0) + Number(cp.amountPaid || 0);
              bank.updatedAt = ts;
            }
          }
        }
      }
      db.chittis = db.chittis.filter((c) => c.id !== payload.id);
      auditEntity = 'Chitty';
      auditAction = 'delete';
      auditDetails = `Deleted chitty: ${old?.name || payload.id}`;
      break;
    }

    case 'upsert_money_given': {
      const idx = db.moneyGiven.findIndex((m) => m.id === payload.id);
      const existing = idx >= 0 ? db.moneyGiven[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Money Given', existing.id, mutation, existing.updatedAt, existing);
      }

      const amountGiven = Number(payload.amountGiven ?? existing?.amountGiven ?? 0);
      const amountReturned = Number(payload.amountReturned ?? existing?.amountReturned ?? 0);
      const remainingAmount = Math.max(0, amountGiven - amountReturned);

      let status: 'pending' | 'partial' | 'returned' = 'pending';
      if (remainingAmount === 0 && amountGiven > 0) status = 'returned';
      else if (amountReturned > 0) status = 'partial';

      const direction: 'given' | 'borrowed' =
        (payload.direction ?? existing?.direction) === 'borrowed' ? 'borrowed' : 'given';
      const affectAccountOnCreate = Boolean(
        payload.affectAccountOnCreate ?? existing?.affectAccountOnCreate ?? false
      );
      const linkedAccountId = payload.linkedAccountId ?? existing?.linkedAccountId;
      const processed: MoneyGivenRecord = {
        id: payload.id || `mg-${Date.now()}`,
        direction,
        personName: String(payload.personName || existing?.personName || 'Recipient').trim(),
        contact: payload.contact ?? payload.contactNumber ?? existing?.contact ?? '',
        amountGiven: Number.isFinite(amountGiven) ? amountGiven : 0,
        amountReturned: Number.isFinite(amountReturned) ? amountReturned : 0,
        remainingAmount: Number.isFinite(remainingAmount) ? remainingAmount : 0,
        dateGiven: payload.dateGiven || existing?.dateGiven || getISTDateString(),
        expectedReturnDate: payload.expectedReturnDate ?? existing?.expectedReturnDate ?? '',
        status: payload.status || status,
        linkedAccountId,
        affectAccountOnCreate,
        splitDetails: payload.splitDetails ?? existing?.splitDetails,
        notes: payload.notes ?? existing?.notes ?? '',
        returnHistory: Array.isArray(payload.returnHistory)
          ? payload.returnHistory
          : existing?.returnHistory || [],
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      if (idx >= 0 && existing) {
        if (existing.affectAccountOnCreate && existing.linkedAccountId) {
          const oldBank = db.bankAccounts.find((b) => b.id === existing.linkedAccountId);
          if (oldBank) {
            oldBank.currentBalance =
              existing.direction === 'borrowed'
                ? Number(oldBank.currentBalance || 0) - Number(existing.amountGiven || 0)
                : Number(oldBank.currentBalance || 0) + Number(existing.amountGiven || 0);
            oldBank.updatedAt = ts;
          }
        }
        if (processed.affectAccountOnCreate && processed.linkedAccountId) {
          const newBank = db.bankAccounts.find((b) => b.id === processed.linkedAccountId);
          if (newBank) {
            newBank.currentBalance =
              direction === 'borrowed'
                ? Number(newBank.currentBalance || 0) + processed.amountGiven
                : Number(newBank.currentBalance || 0) - processed.amountGiven;
            newBank.updatedAt = ts;
          }
        }
        db.moneyGiven[idx] = processed;
        auditAction = 'update';
        auditDetails = `Updated ${direction === 'borrowed' ? 'money borrowed' : 'money given'} record for ${processed.personName}`;
      } else {
        db.moneyGiven.push(processed);
        if (processed.affectAccountOnCreate && processed.linkedAccountId) {
          const newBank = db.bankAccounts.find((b) => b.id === processed.linkedAccountId);
          if (newBank) {
            newBank.currentBalance =
              direction === 'borrowed'
                ? Number(newBank.currentBalance || 0) + processed.amountGiven
                : Number(newBank.currentBalance || 0) - processed.amountGiven;
            newBank.updatedAt = ts;
          }
        }
        auditAction = 'create';
        auditDetails = `Recorded ${direction === 'borrowed' ? 'money borrowed from' : 'money given to'} ${processed.personName}: ₹${processed.amountGiven}`;
      }
      auditEntity = direction === 'borrowed' ? 'Money Borrowed' : 'Money Given';
      break;
    }

    case 'return_money_given': {
      const record = db.moneyGiven.find((m) => m.id === payload.id);
      if (!record) return { db, applied: false, skippedReason: 'not_found' };
      const retAmt = Number(payload.amount || 0);
      if (!Number.isFinite(retAmt) || retAmt <= 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const isBorrowed = record.direction === 'borrowed';
      record.amountReturned = (record.amountReturned || 0) + retAmt;
      record.remainingAmount = Math.max(0, (record.amountGiven || 0) - record.amountReturned);
      if (record.remainingAmount === 0 && record.amountGiven > 0) record.status = 'returned';
      else record.status = 'partial';

      record.returnHistory = record.returnHistory || [];
      record.returnHistory.push({
        id: payload.returnId || `rh-${Date.now()}`,
        date: payload.date || getISTDateString(),
        amount: retAmt,
        bankAccountId: payload.bankAccountId || 'acc-sbi',
        notes: payload.notes || (isBorrowed ? 'Debt repayment paid' : 'Repayment received'),
      });
      record.updatedAt = ts;

      if (payload.bankAccountId) {
        const bank = db.bankAccounts.find((b) => b.id === payload.bankAccountId);
        if (bank) {
          bank.currentBalance = isBorrowed
            ? Number(bank.currentBalance || 0) - retAmt
            : Number(bank.currentBalance || 0) + retAmt;
          bank.updatedAt = ts;
        }
      }
      auditEntity = isBorrowed ? 'Debt Repayment' : 'Money Repayment';
      auditAction = 'update';
      auditDetails = isBorrowed
        ? `Repaid ₹${retAmt} to ${record.personName}`
        : `Received ₹${retAmt} from ${record.personName}`;
      break;
    }

    case 'delete_money_given': {
      const old = db.moneyGiven.find((m) => m.id === payload.id);
      if (old) {
        const isBorrowed = old.direction === 'borrowed';
        if (old.affectAccountOnCreate && old.linkedAccountId) {
          const initBank = db.bankAccounts.find((b) => b.id === old.linkedAccountId);
          if (initBank) {
            initBank.currentBalance = isBorrowed
              ? Number(initBank.currentBalance || 0) - Number(old.amountGiven || 0)
              : Number(initBank.currentBalance || 0) + Number(old.amountGiven || 0);
            initBank.updatedAt = ts;
          }
        }
        for (const rh of old.returnHistory || []) {
          if (rh.bankAccountId) {
            const bank = db.bankAccounts.find((b) => b.id === rh.bankAccountId);
            if (bank) {
              bank.currentBalance = isBorrowed
                ? Number(bank.currentBalance || 0) + Number(rh.amount || 0)
                : Number(bank.currentBalance || 0) - Number(rh.amount || 0);
              bank.updatedAt = ts;
            }
          }
        }
      }
      db.moneyGiven = db.moneyGiven.filter((m) => m.id !== payload.id);
      auditEntity = old?.direction === 'borrowed' ? 'Money Borrowed' : 'Money Given';
      auditAction = 'delete';
      auditDetails = `Deleted record for ${old?.personName || payload.id}`;
      break;
    }

    case 'upsert_category': {
      const idx = db.categories.findIndex((c) => c.id === payload.id);
      const existing = idx >= 0 ? db.categories[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Category', existing.id, mutation, existing.updatedAt, existing);
      }

      const name = String(payload.name ?? existing?.name ?? '').trim();
      if (!name) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const archived = payload.archived !== undefined ? Boolean(payload.archived) : Boolean(existing?.archived ?? false);
      const isEnabled =
        payload.isEnabled !== undefined
          ? Boolean(payload.isEnabled)
          : archived
            ? false
            : Boolean(existing?.isEnabled ?? true);

      const processed: Category = {
        id: payload.id || `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        color: payload.color || existing?.color || '#10B981',
        iconName: payload.iconName || existing?.iconName || 'Tag',
        isHouseholdExpense: Boolean(
          payload.isHouseholdExpense ?? existing?.isHouseholdExpense ?? true
        ),
        isEnabled,
        parentCategoryId: payload.parentCategoryId ?? existing?.parentCategoryId,
        archived,
        monthlyBudget:
          payload.monthlyBudget !== undefined
            ? Math.max(0, Number(payload.monthlyBudget) || 0)
            : existing?.monthlyBudget,
        updatedAt: ts,
      };

      if (idx >= 0) {
        db.categories[idx] = processed;
        auditAction = 'update';
        auditDetails = `Updated category: ${processed.name}`;
      } else {
        db.categories.push(processed);
        auditAction = 'create';
        auditDetails = `Created category: ${processed.name}`;
      }
      auditEntity = 'Category';
      break;
    }

    case 'delete_category': {
      const old = db.categories.find((c) => c.id === payload.id);
      if (!old) {
        return { db, applied: false, skippedReason: 'not_found' };
      }
      // Stamp categoryName on historical expenses so expense history & reports remain intact after deleting the category
      db.expenses = db.expenses.map((exp) =>
        exp.categoryId === payload.id
          ? { ...exp, categoryName: exp.categoryName || old.name, updatedAt: exp.updatedAt || ts }
          : exp
      );
      db.categories = db.categories.filter((c) => c.id !== payload.id);
      const deletedIds = Array.isArray(db.settings.deletedCategoryIds)
        ? [...db.settings.deletedCategoryIds]
        : [];
      if (!deletedIds.includes(payload.id)) {
        deletedIds.push(payload.id);
      }
      db.settings = {
        ...db.settings,
        deletedCategoryIds: deletedIds,
        updatedAt: ts,
      };
      auditEntity = 'Category';
      auditAction = 'delete';
      auditDetails = `Deleted category: ${old.name} (historical expense records preserved)`;
      break;
    }

    case 'upsert_reminder': {
      const idx = db.recurringReminders.findIndex((r) => r.id === payload.id);
      const existing = idx >= 0 ? db.recurringReminders[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Reminder', existing.id, mutation, existing.updatedAt, existing);
      }

      const title = String(payload.title || existing?.title || 'Reminder').trim();
      const processed: RecurringReminder = {
        id: payload.id || `rem-${Date.now()}`,
        title,
        amount: Number(payload.amount ?? existing?.amount ?? 0),
        dueDate: payload.dueDate || existing?.dueDate || getISTDateString(),
        frequency: payload.frequency || existing?.frequency || 'monthly',
        reminderDaysBefore: Number(
          payload.reminderDaysBefore ?? existing?.reminderDaysBefore ?? 1
        ),
        reminderTime: payload.reminderTime || existing?.reminderTime || '09:00',
        reminderMessage:
          payload.reminderMessage ?? existing?.reminderMessage ?? `${title} payment is due`,
        status: payload.status || existing?.status || 'pending',
        paused: Boolean(payload.paused ?? existing?.paused ?? false),
        category: payload.category || existing?.category || 'General',
        relatedType: payload.relatedType ?? existing?.relatedType,
        relatedId: payload.relatedId ?? existing?.relatedId,
        updatedAt: ts,
      };

      if (idx >= 0) {
        db.recurringReminders[idx] = processed;
        auditAction = 'update';
        auditDetails = `Updated reminder: ${processed.title}`;
      } else {
        db.recurringReminders.push(processed);
        auditAction = 'create';
        auditDetails = `Created reminder: ${processed.title}`;
      }

      // If a non-paused monthly/annual reminder is marked paid & autoAdvanceNextMonth is requested, create next occurrence safely without duplicates
      if (
        payload.autoAdvanceNextMonth &&
        processed.status === 'paid' &&
        !processed.paused &&
        (processed.frequency === 'monthly' || processed.frequency === 'annual') &&
        /^\d{4}-\d{2}-\d{2}$/.test(processed.dueDate)
      ) {
        const curYm = processed.dueDate.slice(0, 7);
        const dayPart = extractDayFromDate(processed.dueDate, 5);
        const nextYm = shiftYearMonth(curYm, processed.frequency === 'annual' ? 12 : 1);
        const nextDue = buildMonthDueDate(nextYm, dayPart);
        const duplicateExists = db.recurringReminders.some(
          (r) => r.title === processed.title && r.dueDate === nextDue && r.id !== processed.id
        );
        if (!duplicateExists) {
          db.recurringReminders.push({
            ...processed,
            id: `rem-next-${processed.id.slice(0, 40)}-${nextYm}`,
            dueDate: nextDue,
            status: 'pending',
            updatedAt: ts,
          });
        }
      }

      auditEntity = 'Reminder';
      break;
    }

    case 'delete_reminder': {
      const old = db.recurringReminders.find((r) => r.id === payload.id);
      db.recurringReminders = db.recurringReminders.filter((r) => r.id !== payload.id);
      auditEntity = 'Reminder';
      auditAction = 'delete';
      auditDetails = `Deleted reminder: ${old?.title || payload.id}`;
      break;
    }

    case 'update_settings': {
      if (!isTimestampNewerOrEqual(ts, db.settings.updatedAt)) {
        return recordSyncConflict(db, 'Settings', 'settings', mutation, db.settings.updatedAt, db.settings);
      }
      const nextSettings = payload.settings || payload;
      const currentBranding = mergeBrandingWithDefaults(
        db.settings.branding,
        db.settings.appTitle
      );
      const nextBranding = nextSettings.branding
        ? normalizeBrandingInput(nextSettings.branding, currentBranding)
        : currentBranding;

      const mergedPerUser = {
        ...(db.settings.dashboardCards?.perUserCustomizations || {}),
        ...(nextSettings.dashboardCards?.perUserCustomizations || {}),
      };

      db.settings = {
        ...db.settings,
        ...nextSettings,
        dashboardCards: {
          ...DEFAULT_DASHBOARD_CARDS,
          ...(db.settings.dashboardCards || {}),
          ...(nextSettings.dashboardCards || {}),
          ...(Object.keys(mergedPerUser).length > 0 ? { perUserCustomizations: mergedPerUser } : {}),
        },
        branding: nextBranding,
        appTitle: nextBranding.appName,
        passwordHash: db.settings.passwordHash,
        salt: db.settings.salt,
        securityAnswerHash: db.settings.securityAnswerHash,
        updatedAt: ts,
      };
      auditEntity = 'Settings';
      auditAction = 'settings';
      auditDetails = 'Updated Admin Settings & Module configurations';
      break;
    }

    case 'update_branding': {
      const currentBranding = mergeBrandingWithDefaults(
        db.settings.branding,
        db.settings.appTitle
      );
      if (!isTimestampNewerOrEqual(ts, currentBranding.updatedAt)) {
        return recordSyncConflict(db, 'Branding', 'branding', mutation, currentBranding.updatedAt, currentBranding);
      }
      const updatedBranding = normalizeBrandingInput(payload.branding || payload, currentBranding);
      updatedBranding.updatedAt = ts;
      db.settings = {
        ...db.settings,
        branding: updatedBranding,
        appTitle: updatedBranding.appName,
        passwordHash: db.settings.passwordHash,
        salt: db.settings.salt,
        securityAnswerHash: db.settings.securityAnswerHash,
        updatedAt: ts,
      };
      auditEntity = 'Branding';
      auditAction = 'settings';
      auditDetails = `Updated branding: ${updatedBranding.appName}`;
      break;
    }

    case 'reset_branding': {
      const resetBranding = { ...DEFAULT_BRANDING, updatedAt: ts };
      db.settings = {
        ...db.settings,
        branding: resetBranding,
        appTitle: resetBranding.appName,
        passwordHash: db.settings.passwordHash,
        salt: db.settings.salt,
        securityAnswerHash: db.settings.securityAnswerHash,
        updatedAt: ts,
      };
      auditEntity = 'Branding';
      auditAction = 'settings';
      auditDetails = 'Reset branding settings to default';
      break;
    }

    case 'upsert_business_profile': {
      db.businessProfiles = Array.isArray(db.businessProfiles) ? db.businessProfiles : [];
      const idx = db.businessProfiles.findIndex((p) => p.id === payload.id);
      const existing = idx >= 0 ? db.businessProfiles[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Business Profile', existing.id, mutation, existing.updatedAt, existing);
      }
      const name = String(payload.name || existing?.name || '').trim();
      if (!name) return { db, applied: false, skippedReason: 'invalid_payload' };
      const processed: BusinessProfile = {
        id: payload.id || `bizp-${Date.now()}`,
        name,
        industryType: payload.industryType || existing?.industryType || 'custom',
        usesOnlineDeliveryPlatforms:
          payload.usesOnlineDeliveryPlatforms !== undefined
            ? Boolean(payload.usesOnlineDeliveryPlatforms)
            : Boolean(existing?.usesOnlineDeliveryPlatforms ?? false),
        defaultBankAccountId: payload.defaultBankAccountId ?? existing?.defaultBankAccountId,
        customCategories: Array.isArray(payload.customCategories)
          ? payload.customCategories
          : existing?.customCategories || [],
        notes: payload.notes ?? existing?.notes ?? '',
        active: payload.active !== undefined ? Boolean(payload.active) : Boolean(existing?.active ?? true),
        updatedAt: ts,
      };
      if (idx >= 0) db.businessProfiles[idx] = processed;
      else db.businessProfiles.push(processed);

      const names = db.settings.businessNames || [];
      if (!names.includes(processed.name)) {
        db.settings.businessNames = [...names, processed.name];
      }
      auditEntity = 'Business Profile';
      auditAction = idx >= 0 ? 'update' : 'create';
      auditDetails = `${idx >= 0 ? 'Updated' : 'Created'} business profile: ${processed.name}`;
      break;
    }

    case 'delete_business_profile': {
      db.businessProfiles = Array.isArray(db.businessProfiles) ? db.businessProfiles : [];
      const old = db.businessProfiles.find((p) => p.id === payload.id);
      db.businessProfiles = db.businessProfiles.filter((p) => p.id !== payload.id);
      auditEntity = 'Business Profile';
      auditAction = 'delete';
      auditDetails = `Deleted business profile: ${old?.name || payload.id}`;
      break;
    }

    case 'upsert_business_party': {
      db.businessParties = Array.isArray(db.businessParties) ? db.businessParties : [];
      const idx = db.businessParties.findIndex((p) => p.id === payload.id);
      const existing = idx >= 0 ? db.businessParties[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Business Party', existing.id, mutation, existing.updatedAt, existing);
      }
      const name = String(payload.name || existing?.name || '').trim();
      if (!name) return { db, applied: false, skippedReason: 'invalid_payload' };
      const processed: BusinessParty = {
        id: payload.id || `party-${Date.now()}`,
        businessId: payload.businessId ?? existing?.businessId,
        businessName: payload.businessName ?? existing?.businessName ?? 'Primary Business',
        partyType: payload.partyType === 'supplier' ? 'supplier' : 'customer',
        name,
        phone: payload.phone ?? existing?.phone ?? '',
        openingBalance: Number(payload.openingBalance ?? existing?.openingBalance ?? 0),
        balanceAmount: Number(payload.balanceAmount ?? existing?.balanceAmount ?? 0),
        advanceBalance: Number(payload.advanceBalance ?? existing?.advanceBalance ?? 0),
        dueDate: payload.dueDate ?? existing?.dueDate ?? '',
        notes: payload.notes ?? existing?.notes ?? '',
        history: Array.isArray(payload.history) ? payload.history : existing?.history || [],
        updatedAt: ts,
      };
      if (idx >= 0) db.businessParties[idx] = processed;
      else db.businessParties.push(processed);
      auditEntity = 'Business Party';
      auditAction = idx >= 0 ? 'update' : 'create';
      auditDetails = `${idx >= 0 ? 'Updated' : 'Added'} ${processed.partyType}: ${processed.name}`;
      break;
    }

    case 'settle_business_party': {
      db.businessParties = Array.isArray(db.businessParties) ? db.businessParties : [];
      const party = db.businessParties.find((p) => p.id === payload.id);
      if (!party) return { db, applied: false, skippedReason: 'not_found' };
      const amt = Number(payload.amount || 0);
      if (!Number.isFinite(amt) || amt <= 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }
      const txType = payload.settlementType || (party.partyType === 'customer' ? 'payment_received' : 'payment_made');
      if (txType === 'credit_sale' || txType === 'credit_purchase') {
        party.balanceAmount = Number(party.balanceAmount || 0) + amt;
      } else {
        party.balanceAmount = Math.max(0, Number(party.balanceAmount || 0) - amt);
      }
      party.history = [
        {
          id: payload.entryId || `bp-${Date.now()}`,
          date: payload.date || getISTDateString(),
          type: txType,
          amount: amt,
          bankAccountId: payload.bankAccountId,
          notes: payload.notes || 'Ledger entry',
        },
        ...(party.history || []),
      ];
      party.updatedAt = ts;

      if (payload.bankAccountId && (txType === 'payment_received' || txType === 'payment_made')) {
        const bank = db.bankAccounts.find((b) => b.id === payload.bankAccountId);
        if (bank) {
          bank.currentBalance =
            txType === 'payment_received'
              ? Number(bank.currentBalance || 0) + amt
              : Number(bank.currentBalance || 0) - amt;
          bank.updatedAt = ts;
        }
      }
      auditEntity = 'Business Party Ledger';
      auditAction = 'update';
      auditDetails = `${txType} ₹${amt} for ${party.name}`;
      break;
    }

    case 'delete_business_party': {
      db.businessParties = Array.isArray(db.businessParties) ? db.businessParties : [];
      const old = db.businessParties.find((p) => p.id === payload.id);
      db.businessParties = db.businessParties.filter((p) => p.id !== payload.id);
      auditEntity = 'Business Party';
      auditAction = 'delete';
      auditDetails = `Deleted business party: ${old?.name || payload.id}`;
      break;
    }

    case 'upsert_business_inventory': {
      db.businessInventory = Array.isArray(db.businessInventory) ? db.businessInventory : [];
      const idx = db.businessInventory.findIndex((i) => i.id === payload.id);
      const existing = idx >= 0 ? db.businessInventory[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Business Inventory', existing.id, mutation, existing.updatedAt, existing);
      }
      const itemName = String(payload.itemName || existing?.itemName || '').trim();
      if (!itemName) return { db, applied: false, skippedReason: 'invalid_payload' };
      const processed: BusinessInventoryItem = {
        id: payload.id || `binv-${Date.now()}`,
        businessId: payload.businessId ?? existing?.businessId,
        businessName: payload.businessName ?? existing?.businessName ?? 'Primary Business',
        itemName,
        unit: String(payload.unit || existing?.unit || 'pcs').trim(),
        quantityOnHand: Number(payload.quantityOnHand ?? existing?.quantityOnHand ?? 0),
        reorderLevel: Number(payload.reorderLevel ?? existing?.reorderLevel ?? 5),
        unitCost: Number(payload.unitCost ?? existing?.unitCost ?? 0),
        sellingPrice: Number(payload.sellingPrice ?? existing?.sellingPrice ?? 0),
        notes: payload.notes ?? existing?.notes ?? '',
        updatedAt: ts,
      };
      if (idx >= 0) db.businessInventory[idx] = processed;
      else db.businessInventory.push(processed);
      auditEntity = 'Business Inventory';
      auditAction = idx >= 0 ? 'update' : 'create';
      auditDetails = `${idx >= 0 ? 'Updated' : 'Added'} inventory item: ${processed.itemName}`;
      break;
    }

    case 'delete_business_inventory': {
      db.businessInventory = Array.isArray(db.businessInventory) ? db.businessInventory : [];
      const old = db.businessInventory.find((i) => i.id === payload.id);
      db.businessInventory = db.businessInventory.filter((i) => i.id !== payload.id);
      auditEntity = 'Business Inventory';
      auditAction = 'delete';
      auditDetails = `Deleted inventory item: ${old?.itemName || payload.id}`;
      break;
    }

    case 'upsert_credit_card': {
      db.creditCards = Array.isArray(db.creditCards) ? db.creditCards : [];
      const idx = db.creditCards.findIndex((c) => c.id === payload.id);
      const existing = idx >= 0 ? db.creditCards[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Credit Card', existing.id, mutation, existing.updatedAt, existing);
      }
      const rawLast4 = String(payload.last4 ?? existing?.last4 ?? '').replace(/\D/g, '').slice(-4);
      if (!/^\d{4}$/.test(rawLast4)) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }
      const processed: CreditCardRecord = {
        id: payload.id || `cc-${Date.now()}`,
        cardName: String(payload.cardName || existing?.cardName || 'Credit Card').trim(),
        issuerBank: String(payload.issuerBank || existing?.issuerBank || 'Bank').trim(),
        last4: rawLast4,
        creditLimit: Math.max(0, Number(payload.creditLimit ?? existing?.creditLimit ?? 50000)),
        currentOutstanding: Math.max(
          0,
          Number(payload.currentOutstanding ?? existing?.currentOutstanding ?? 0)
        ),
        billingCycleDay: Math.min(31, Math.max(1, Math.round(Number(payload.billingCycleDay ?? existing?.billingCycleDay ?? 15)))),
        paymentDueDay: Math.min(31, Math.max(1, Math.round(Number(payload.paymentDueDay ?? existing?.paymentDueDay ?? 5)))),
        rewardPoints: Number(payload.rewardPoints ?? existing?.rewardPoints ?? 0),
        defaultBankAccountId: payload.defaultBankAccountId ?? existing?.defaultBankAccountId,
        status: payload.status === 'inactive' ? 'inactive' : 'active',
        notes: payload.notes ?? existing?.notes ?? '',
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };
      if (idx >= 0) db.creditCards[idx] = processed;
      else db.creditCards.push(processed);
      auditEntity = 'Credit Card';
      auditAction = idx >= 0 ? 'update' : 'create';
      auditDetails = `${idx >= 0 ? 'Updated' : 'Added'} card ${processed.cardName} (•••• ${processed.last4})`;
      break;
    }

    case 'delete_credit_card': {
      db.creditCards = Array.isArray(db.creditCards) ? db.creditCards : [];
      const old = db.creditCards.find((c) => c.id === payload.id);
      db.creditCards = db.creditCards.filter((c) => c.id !== payload.id);
      db.creditCardTransactions = (db.creditCardTransactions || []).filter((t) => t.cardId !== payload.id);
      auditEntity = 'Credit Card';
      auditAction = 'delete';
      auditDetails = `Deleted credit card ${old?.cardName || payload.id}`;
      break;
    }

    case 'upsert_credit_card_tx': {
      db.creditCards = Array.isArray(db.creditCards) ? db.creditCards : [];
      db.creditCardTransactions = Array.isArray(db.creditCardTransactions) ? db.creditCardTransactions : [];
      const card = db.creditCards.find((c) => c.id === payload.cardId);
      if (!card) return { db, applied: false, skippedReason: 'not_found' };

      const idx = db.creditCardTransactions.findIndex((t) => t.id === payload.id);
      const existing = idx >= 0 ? db.creditCardTransactions[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Credit Card Tx', existing.id, mutation, existing.updatedAt, existing);
      }

      const amount = Number(payload.amount ?? existing?.amount ?? 0);
      if (!Number.isFinite(amount) || amount <= 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const processed: CreditCardTransaction = {
        id: payload.id || `cctx-${Date.now()}`,
        cardId: card.id,
        date: payload.date || existing?.date || getISTDateString(),
        amount,
        categoryId: payload.categoryId ?? existing?.categoryId,
        categoryName: String(payload.categoryName || existing?.categoryName || 'Shopping').trim(),
        merchant: String(payload.merchant || existing?.merchant || 'Merchant').trim(),
        description: payload.description ?? existing?.description ?? '',
        isEmi: Boolean(payload.isEmi ?? existing?.isEmi ?? false),
        emiMonths: payload.emiMonths !== undefined ? Number(payload.emiMonths) : existing?.emiMonths,
        notes: payload.notes ?? existing?.notes ?? '',
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      // NOTE: Card swipe NEVER deducts bank balance (prevents double counting; bank is only debited when bill is paid)
      if (idx >= 0 && existing) {
        card.currentOutstanding = Math.max(
          0,
          Number(card.currentOutstanding || 0) - Number(existing.amount || 0) + processed.amount
        );
        db.creditCardTransactions[idx] = processed;
      } else {
        card.currentOutstanding = Math.max(0, Number(card.currentOutstanding || 0) + processed.amount);
        db.creditCardTransactions.push(processed);
      }
      card.updatedAt = ts;

      auditEntity = 'Credit Card Expense';
      auditAction = idx >= 0 ? 'update' : 'create';
      auditDetails = `${processed.merchant} ₹${processed.amount} on ${card.cardName}`;
      break;
    }

    case 'delete_credit_card_tx': {
      db.creditCards = Array.isArray(db.creditCards) ? db.creditCards : [];
      db.creditCardTransactions = Array.isArray(db.creditCardTransactions) ? db.creditCardTransactions : [];
      const old = db.creditCardTransactions.find((t) => t.id === payload.id);
      if (old) {
        const card = db.creditCards.find((c) => c.id === old.cardId);
        if (card) {
          card.currentOutstanding = Math.max(
            0,
            Number(card.currentOutstanding || 0) - Number(old.amount || 0)
          );
          card.updatedAt = ts;
        }
      }
      db.creditCardTransactions = db.creditCardTransactions.filter((t) => t.id !== payload.id);
      auditEntity = 'Credit Card Expense';
      auditAction = 'delete';
      auditDetails = `Deleted card spend ${old?.merchant || payload.id}`;
      break;
    }

    case 'pay_credit_card_bill': {
      db.creditCards = Array.isArray(db.creditCards) ? db.creditCards : [];
      db.creditCardPayments = Array.isArray(db.creditCardPayments) ? db.creditCardPayments : [];
      const card = db.creditCards.find((c) => c.id === (payload.cardId || payload.id));
      if (!card) return { db, applied: false, skippedReason: 'not_found' };
      const amount = Number(payload.amount || 0);
      const bankAccountId = String(payload.bankAccountId || card.defaultBankAccountId || '').trim();
      if (!Number.isFinite(amount) || amount <= 0 || !bankAccountId) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const payment: CreditCardPayment = {
        id: payload.paymentId || `ccpay-${Date.now()}`,
        cardId: card.id,
        date: payload.date || getISTDateString(),
        amount,
        bankAccountId,
        paymentMethod: payload.paymentMethod || 'Net Banking',
        notes: payload.notes || `Bill payment for ${card.cardName}`,
        updatedAt: ts,
      };
      db.creditCardPayments.push(payment);
      card.currentOutstanding = Math.max(0, Number(card.currentOutstanding || 0) - amount);
      card.updatedAt = ts;

      const bank = db.bankAccounts.find((b) => b.id === bankAccountId);
      if (bank) {
        bank.currentBalance = Number(bank.currentBalance || 0) - amount;
        bank.updatedAt = ts;
      }

      auditEntity = 'Credit Card Bill Payment';
      auditAction = 'update';
      auditDetails = `Paid ₹${amount} towards ${card.cardName} bill`;
      break;
    }

    case 'upsert_budget': {
      db.budgets = Array.isArray(db.budgets) ? db.budgets : [];
      const idx = db.budgets.findIndex((b) => b.id === payload.id);
      const existing = idx >= 0 ? db.budgets[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Budget', existing.id, mutation, existing.updatedAt, existing);
      }
      const limitAmount = Number(payload.limitAmount ?? existing?.limitAmount ?? 0);
      if (!Number.isFinite(limitAmount) || limitAmount <= 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }
      const cat = db.categories.find((c) => c.id === payload.categoryId);
      const processed: BudgetRule = {
        id: payload.id || `bgt-${Date.now()}`,
        monthKey: payload.monthKey || existing?.monthKey || getISTYearMonth(),
        categoryId: payload.categoryId || existing?.categoryId || 'cat-other-expense',
        categoryName: payload.categoryName || cat?.name || existing?.categoryName || 'Other Expenses',
        limitAmount,
        alertThresholdPercent: Math.min(
          100,
          Math.max(10, Number(payload.alertThresholdPercent ?? existing?.alertThresholdPercent ?? 80))
        ),
        notes: payload.notes ?? existing?.notes ?? '',
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };
      if (idx >= 0) db.budgets[idx] = processed;
      else db.budgets.push(processed);
      auditEntity = 'Budget Rule';
      auditAction = idx >= 0 ? 'update' : 'create';
      auditDetails = `Set ${processed.categoryName} budget (${processed.monthKey}): ₹${processed.limitAmount}`;
      break;
    }

    case 'delete_budget': {
      db.budgets = Array.isArray(db.budgets) ? db.budgets : [];
      const old = db.budgets.find((b) => b.id === payload.id);
      db.budgets = db.budgets.filter((b) => b.id !== payload.id);
      auditEntity = 'Budget Rule';
      auditAction = 'delete';
      auditDetails = `Deleted budget for ${old?.categoryName || payload.id}`;
      break;
    }

    // --- VEHICLE MANAGER MUTATIONS & 1-TO-1 EXPENSE LEDGER SYNC ---

    case 'upsert_vehicle': {
      db.vehicles = Array.isArray(db.vehicles) ? db.vehicles : [];
      const idx = db.vehicles.findIndex((v) => v.id === payload.id);
      const existing = idx >= 0 ? db.vehicles[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Vehicle', existing.id, mutation, existing.updatedAt, existing);
      }

      const name = String(payload.name ?? existing?.name ?? '').trim();
      const registrationNumber = String(
        payload.registrationNumber ?? existing?.registrationNumber ?? ''
      )
        .trim()
        .toUpperCase();
      if (!name) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const parsedInitial = Number(payload.initialOdometer ?? existing?.initialOdometer ?? 0);
      const initialOdometer = Number.isFinite(parsedInitial)
        ? Math.max(0, parsedInitial)
        : Math.max(0, Number(existing?.initialOdometer ?? 0));
      const parsedCurrent = Number(
        payload.currentOdometer ?? existing?.currentOdometer ?? initialOdometer
      );
      const candidateOdo = Number.isFinite(parsedCurrent)
        ? Math.max(initialOdometer, parsedCurrent)
        : Math.max(initialOdometer, Number(existing?.currentOdometer ?? initialOdometer));
      if (
        existing &&
        candidateOdo < existing.currentOdometer &&
        !payload.allowOdometerDecrease
      ) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const validTypes = ['motorcycle', 'scooter', 'car', 'other'] as const;
      const validFuels = ['petrol', 'diesel', 'electric', 'cng', 'hybrid'] as const;
      const validStatuses = ['active', 'inactive', 'sold'] as const;
      const vehicleType = validTypes.includes(payload.vehicleType)
        ? payload.vehicleType
        : existing?.vehicleType || 'motorcycle';
      const fuelType = validFuels.includes(payload.fuelType)
        ? payload.fuelType
        : existing?.fuelType || 'petrol';
      const status = validStatuses.includes(payload.status)
        ? payload.status
        : existing?.status || 'active';

      const parsedPurchasePrice = Number(payload.purchasePrice);
      const parsedSalePrice = Number(payload.salePrice);

      const processed: VehicleProfile = {
        id: payload.id || `veh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        vehicleType,
        registrationNumber,
        brand: String(payload.brand ?? existing?.brand ?? '').trim(),
        model: String(payload.model ?? existing?.model ?? '').trim(),
        purchaseDate: payload.purchaseDate ?? existing?.purchaseDate ?? getISTDateString(),
        purchasePrice:
          payload.purchasePrice !== undefined
            ? payload.purchasePrice === '' || payload.purchasePrice === null || !Number.isFinite(parsedPurchasePrice)
              ? undefined
              : Math.max(0, parsedPurchasePrice)
            : existing?.purchasePrice,
        fuelType,
        initialOdometer,
        currentOdometer: candidateOdo,
        photoUrl:
          payload.photoUrl === undefined ? existing?.photoUrl : payload.photoUrl || undefined,
        notes: payload.notes ?? existing?.notes ?? '',
        status,
        saleDate:
          status === 'sold' ? payload.saleDate ?? existing?.saleDate ?? getISTDateString() : undefined,
        salePrice:
          status === 'sold' && payload.salePrice !== undefined && payload.salePrice !== '' && Number.isFinite(parsedSalePrice)
            ? Math.max(0, parsedSalePrice)
            : status === 'sold'
              ? existing?.salePrice
              : undefined,
        buyerName:
          status === 'sold' ? payload.buyerName ?? existing?.buyerName : undefined,
        resaleNotes:
          status === 'sold' ? payload.resaleNotes ?? existing?.resaleNotes : undefined,
        odometerAdjustments: Array.isArray(payload.odometerAdjustments)
          ? payload.odometerAdjustments
          : existing?.odometerAdjustments || [],
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      if (idx >= 0) {
        db.vehicles[idx] = processed;
        auditAction = 'update';
        auditDetails = `Updated vehicle: ${processed.name}${processed.status === 'sold' ? ' [Sold]' : ''}`;
      } else {
        db.vehicles.push(processed);
        auditAction = 'create';
        auditDetails = `Added vehicle: ${processed.name} (${processed.registrationNumber || processed.vehicleType})`;
      }
      auditEntity = 'Vehicle';
      break;
    }

    case 'adjust_vehicle_odometer': {
      db.vehicles = Array.isArray(db.vehicles) ? db.vehicles : [];
      const vehicle = db.vehicles.find((v) => v.id === (payload.vehicleId || payload.id));
      if (!vehicle) return { db, applied: false, skippedReason: 'not_found' };
      const nextOdo = Number(payload.newOdometer);
      const reason = String(payload.reason || '').trim();
      if (!Number.isFinite(nextOdo) || nextOdo < 0 || !reason) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }
      const prevOdo = Number(vehicle.currentOdometer || 0);
      vehicle.odometerAdjustments = [
        {
          id: payload.adjustmentId || `odoadj-${Date.now()}`,
          date: payload.date || getISTDateString(),
          previousOdometer: prevOdo,
          newOdometer: nextOdo,
          reason,
          adjustedAt: ts,
        },
        ...(vehicle.odometerAdjustments || []),
      ].slice(0, 100);
      vehicle.currentOdometer = nextOdo;
      if (nextOdo < vehicle.initialOdometer) {
        vehicle.initialOdometer = nextOdo;
      }
      vehicle.updatedAt = ts;
      auditEntity = 'Vehicle Odometer Adjustment';
      auditAction = 'update';
      auditDetails = `Adjusted ${vehicle.name} odometer ${prevOdo} -> ${nextOdo} km (${reason})`;
      break;
    }

    case 'delete_vehicle': {
      db.vehicles = Array.isArray(db.vehicles) ? db.vehicles : [];
      const old = db.vehicles.find((v) => v.id === payload.id);
      if (!old) return { db, applied: false, skippedReason: 'not_found' };

      // Reverse and delete any expenses linked to this vehicle's fuel, maintenance, or documents
      for (const f of db.vehicleFuelLogs || []) {
        if (f.vehicleId === payload.id) {
          removeLinkedVehicleExpense(db, 'fuel', f.id, f.linkedExpenseId, ts);
        }
      }
      for (const m of db.vehicleMaintenanceLogs || []) {
        if (m.vehicleId === payload.id) {
          removeLinkedVehicleExpense(db, 'maintenance', m.id, m.linkedExpenseId, ts);
        }
      }
      for (const d of db.vehicleDocuments || []) {
        if (d.vehicleId === payload.id) {
          removeLinkedVehicleExpense(db, 'document', d.id, d.linkedExpenseId, ts);
        }
      }

      db.vehicles = db.vehicles.filter((v) => v.id !== payload.id);
      db.vehicleTrips = (db.vehicleTrips || []).filter((t) => t.vehicleId !== payload.id);
      db.vehicleFuelLogs = (db.vehicleFuelLogs || []).filter((f) => f.vehicleId !== payload.id);
      db.vehicleMaintenanceLogs = (db.vehicleMaintenanceLogs || []).filter(
        (m) => m.vehicleId !== payload.id
      );
      db.vehicleServiceSchedules = (db.vehicleServiceSchedules || []).filter(
        (s) => s.vehicleId !== payload.id
      );
      db.vehicleDocuments = (db.vehicleDocuments || []).filter((d) => d.vehicleId !== payload.id);

      auditEntity = 'Vehicle';
      auditAction = 'delete';
      auditDetails = `Permanently deleted vehicle: ${old.name} (${old.registrationNumber || old.id})`;
      break;
    }

    case 'upsert_vehicle_trip': {
      db.vehicles = Array.isArray(db.vehicles) ? db.vehicles : [];
      db.vehicleTrips = Array.isArray(db.vehicleTrips) ? db.vehicleTrips : [];
      const vehicle = db.vehicles.find((v) => v.id === payload.vehicleId);
      if (!vehicle) return { db, applied: false, skippedReason: 'not_found' };

      const idx = db.vehicleTrips.findIndex((t) => t.id === payload.id);
      const existing = idx >= 0 ? db.vehicleTrips[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Vehicle Trip', existing.id, mutation, existing.updatedAt, existing);
      }

      const entryMethod: 'odometer' | 'direct_km' | 'gps' =
        payload.entryMethod === 'direct_km' || payload.entryMethod === 'gps'
          ? payload.entryMethod
          : 'odometer';

      let startOdometer =
        payload.startOdometer !== undefined && payload.startOdometer !== ''
          ? Number(payload.startOdometer)
          : existing?.startOdometer;
      let endOdometer =
        payload.endOdometer !== undefined && payload.endOdometer !== ''
          ? Number(payload.endOdometer)
          : existing?.endOdometer;
      let distanceKm = Number(payload.distanceKm ?? existing?.distanceKm ?? 0);

      if (entryMethod === 'odometer') {
        if (
          !Number.isFinite(startOdometer) ||
          !Number.isFinite(endOdometer) ||
          (endOdometer as number) < (startOdometer as number)
        ) {
          return { db, applied: false, skippedReason: 'invalid_payload' };
        }
        distanceKm = Math.round(((endOdometer as number) - (startOdometer as number)) * 100) / 100;
        if (
          !existing &&
          !payload.allowOdometerDecrease &&
          !payload.allowHistoricalBackfill &&
          (endOdometer as number) < vehicle.currentOdometer
        ) {
          return { db, applied: false, skippedReason: 'invalid_payload' };
        }
      } else {
        if (!Number.isFinite(distanceKm) || distanceKm < 0) {
          return { db, applied: false, skippedReason: 'invalid_payload' };
        }
        distanceKm = Math.round(distanceKm * 100) / 100;
        if (
          endOdometer !== undefined &&
          (!Number.isFinite(endOdometer) ||
            (!existing &&
              !payload.allowOdometerDecrease &&
              !payload.allowHistoricalBackfill &&
              endOdometer < vehicle.currentOdometer))
        ) {
          return { db, applied: false, skippedReason: 'invalid_payload' };
        }
      }

      const validPurposes = ['office', 'personal', 'family', 'business', 'shopping', 'other'] as const;
      const purpose = validPurposes.includes(payload.purpose)
        ? payload.purpose
        : existing?.purpose || 'personal';

      const resolvedTime =
        typeof payload.time === 'string' && /^\d{2}:\d{2}/.test(payload.time.trim())
          ? payload.time.trim().slice(0, 5)
          : existing
            ? extractVehicleTripTime(existing)
            : getISTTimeString();
      const rawSummary = payload.gpsRouteSummary ?? existing?.gpsRouteSummary;
      const encodedSummary =
        entryMethod === 'odometer' &&
        resolvedTime &&
        (!rawSummary || String(rawSummary).startsWith('odo_time:'))
          ? `odo_time:${resolvedTime}`
          : rawSummary;

      const processed: VehicleTripRecord = {
        id: payload.id || `vtrip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        vehicleId: vehicle.id,
        date: payload.date || existing?.date || getISTDateString(),
        time: resolvedTime,
        entryMethod,
        startOdometer,
        endOdometer,
        distanceKm,
        purpose,
        odometerPhotoUrl:
          payload.odometerPhotoUrl === undefined
            ? existing?.odometerPhotoUrl
            : payload.odometerPhotoUrl || undefined,
        gpsDurationMinutes:
          payload.gpsDurationMinutes !== undefined
            ? Number(payload.gpsDurationMinutes)
            : existing?.gpsDurationMinutes,
        gpsStartLat:
          payload.gpsStartLat !== undefined ? Number(payload.gpsStartLat) : existing?.gpsStartLat,
        gpsStartLng:
          payload.gpsStartLng !== undefined ? Number(payload.gpsStartLng) : existing?.gpsStartLng,
        gpsEndLat:
          payload.gpsEndLat !== undefined ? Number(payload.gpsEndLat) : existing?.gpsEndLat,
        gpsEndLng:
          payload.gpsEndLng !== undefined ? Number(payload.gpsEndLng) : existing?.gpsEndLng,
        gpsRouteSummary: encodedSummary,
        notes: payload.notes ?? existing?.notes ?? '',
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      if (idx >= 0) {
        db.vehicleTrips[idx] = processed;
        auditAction = 'update';
      } else {
        db.vehicleTrips.push(processed);
        auditAction = 'create';
      }

      if (typeof endOdometer === 'number' && Number.isFinite(endOdometer)) {
        if (endOdometer > vehicle.currentOdometer) {
          vehicle.currentOdometer = endOdometer;
          vehicle.updatedAt = ts;
        } else if (
          existing &&
          typeof existing.endOdometer === 'number' &&
          endOdometer < existing.endOdometer &&
          existing.endOdometer >= vehicle.currentOdometer
        ) {
          vehicle.currentOdometer = recalculateVehicleMaxOdometerFromLogs(db, vehicle);
          vehicle.updatedAt = ts;
        }
      } else if (payload.addToCurrentOdometer) {
        const delta = existing ? distanceKm - Number(existing.distanceKm || 0) : distanceKm;
        vehicle.currentOdometer = Math.max(vehicle.initialOdometer, vehicle.currentOdometer + delta);
        vehicle.updatedAt = ts;
      }

      auditEntity = 'Vehicle Trip';
      auditDetails = `${idx >= 0 ? 'Updated' : 'Logged'} ${distanceKm} km (${purpose}) for ${vehicle.name}`;
      break;
    }

    case 'delete_vehicle_trip': {
      db.vehicleTrips = Array.isArray(db.vehicleTrips) ? db.vehicleTrips : [];
      const old = db.vehicleTrips.find((t) => t.id === payload.id);
      db.vehicleTrips = db.vehicleTrips.filter((t) => t.id !== payload.id);
      if (old && typeof old.endOdometer === 'number') {
        const vehicle = (db.vehicles || []).find((v) => v.id === old.vehicleId);
        if (vehicle && old.endOdometer >= vehicle.currentOdometer) {
          vehicle.currentOdometer = recalculateVehicleMaxOdometerFromLogs(db, vehicle);
          vehicle.updatedAt = ts;
        }
      }
      auditEntity = 'Vehicle Trip';
      auditAction = 'delete';
      auditDetails = `Deleted trip (${old?.distanceKm || 0} km)`;
      break;
    }

    case 'upsert_vehicle_fuel': {
      db.vehicles = Array.isArray(db.vehicles) ? db.vehicles : [];
      db.vehicleFuelLogs = Array.isArray(db.vehicleFuelLogs) ? db.vehicleFuelLogs : [];
      const vehicle = db.vehicles.find((v) => v.id === payload.vehicleId);
      if (!vehicle) return { db, applied: false, skippedReason: 'not_found' };

      const idx = db.vehicleFuelLogs.findIndex((f) => f.id === payload.id);
      const existing = idx >= 0 ? db.vehicleFuelLogs[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Vehicle Fuel', existing.id, mutation, existing.updatedAt, existing);
      }

      const odometer = Number(payload.odometer ?? existing?.odometer ?? vehicle.currentOdometer);
      const quantity = Number(payload.quantity ?? existing?.quantity ?? 0);
      const pricePerUnit = Number(payload.pricePerUnit ?? existing?.pricePerUnit ?? 0);
      if (
        !Number.isFinite(odometer) ||
        odometer < 0 ||
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        !Number.isFinite(pricePerUnit) ||
        pricePerUnit < 0
      ) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const rawTotal = Number(
        payload.totalAmount ?? Math.round(quantity * pricePerUnit * 100) / 100
      );
      const totalAmount =
        Number.isFinite(rawTotal) && rawTotal >= 0
          ? Math.round(rawTotal * 100) / 100
          : Math.round(quantity * pricePerUnit * 100) / 100;

      const { paymentMethod, bankAccountId } = normalizeVehiclePaymentMethod(
        payload.paymentMethod ?? existing?.paymentMethod,
        db.bankAccounts,
        payload.bankAccountId ?? existing?.bankAccountId
      );

      const fuelId =
        payload.id || existing?.id || `vfuel-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const recordAsExpense =
        payload.recordAsExpense !== undefined
          ? Boolean(payload.recordAsExpense)
          : existing?.recordAsExpense ?? true;

      const resolvedFuelType = payload.fuelType || existing?.fuelType || vehicle.fuelType;
      const isEvLog = resolvedFuelType === 'electric';
      const unitTxt = isEvLog ? 'kWh' : resolvedFuelType === 'cng' ? 'Kg' : 'L';
      const linkedExpenseId = syncLinkedVehicleExpense(
        db,
        {
          vehicle,
          sourceType: 'fuel',
          sourceId: fuelId,
          existingExpenseId: existing?.linkedExpenseId,
          shouldLink: recordAsExpense && totalAmount > 0,
          date: payload.date || existing?.date || getISTDateString(),
          amount: totalAmount,
          paymentMethod,
          bankAccountId,
          payee:
            String(payload.stationName || existing?.stationName || '').trim() ||
            (isEvLog ? 'EV Charging Station' : 'Fuel Station'),
          description: `${vehicle.name} ${isEvLog ? 'EV Charge' : 'Fuel'} (${quantity} ${unitTxt} @ ₹${pricePerUnit}/${unitTxt}) • Odo: ${odometer} km`,
          receiptUrl:
            payload.receiptUrl === undefined
              ? existing?.receiptUrl
              : payload.receiptUrl || undefined,
          notes: payload.notes ?? existing?.notes ?? '',
          visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
          ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        },
        ts
      );

      const processed: VehicleFuelLog = {
        id: fuelId,
        vehicleId: vehicle.id,
        date: payload.date || existing?.date || getISTDateString(),
        time: payload.time ?? existing?.time ?? getISTTimeString(),
        odometer,
        fuelType: resolvedFuelType,
        quantity,
        pricePerUnit,
        totalAmount,
        stationName: payload.stationName ?? existing?.stationName ?? '',
        stationLocation: payload.stationLocation ?? existing?.stationLocation ?? '',
        paymentMethod,
        bankAccountId,
        isFullTank: Boolean(payload.isFullTank ?? existing?.isFullTank ?? false),
        receiptUrl:
          payload.receiptUrl === undefined ? existing?.receiptUrl : payload.receiptUrl || undefined,
        notes: payload.notes ?? existing?.notes ?? '',
        recordAsExpense,
        linkedExpenseId,
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      if (idx >= 0) {
        db.vehicleFuelLogs[idx] = processed;
        auditAction = 'update';
      } else {
        db.vehicleFuelLogs.push(processed);
        auditAction = 'create';
      }

      if (odometer > vehicle.currentOdometer) {
        vehicle.currentOdometer = odometer;
        vehicle.updatedAt = ts;
      } else if (
        existing &&
        odometer < existing.odometer &&
        existing.odometer >= vehicle.currentOdometer
      ) {
        vehicle.currentOdometer = recalculateVehicleMaxOdometerFromLogs(db, vehicle);
        vehicle.updatedAt = ts;
      }

      if (pricePerUnit > 0) {
        const logsForKey = db.vehicleFuelLogs.filter(
          (l) => l.vehicleId === vehicle.id && l.fuelType === resolvedFuelType
        );
        const sortedForKey = [...logsForKey].sort(
          (a, b) =>
            (a.date || '').localeCompare(b.date || '') ||
            (a.time || '').localeCompare(b.time || '') ||
            Number(a.odometer || 0) - Number(b.odometer || 0)
        );
        const latestLogId = sortedForKey[sortedForKey.length - 1]?.id;
        const isCreatingOrLatestOrPriceChanged =
          !existing ||
          latestLogId === processed.id ||
          payload.pricePerUnit !== existing.pricePerUnit;

        if (isCreatingOrLatestOrPriceChanged) {
          const cleanPrice = Math.round(pricePerUnit * 100) / 100;
          const existingVs = db.settings.vehicleSettings || {};
          const existingPrices = existingVs.lastFuelPricesByKey || {};
          db.settings = {
            ...db.settings,
            vehicleSettings: {
              ...existingVs,
              lastFuelPricesByKey: {
                ...existingPrices,
                [`${vehicle.id}:${resolvedFuelType}`]: cleanPrice,
                [`fuel:${resolvedFuelType}`]: cleanPrice,
              },
            },
            updatedAt: ts,
          };
        }
      }

      auditEntity = 'Vehicle Fuel Log';
      auditDetails = `${idx >= 0 ? 'Updated' : 'Recorded'} ${processed.quantity} ${processed.fuelType === 'electric' ? 'kWh' : 'L'} for ${vehicle.name} (₹${processed.totalAmount})`;
      break;
    }

    case 'delete_vehicle_fuel': {
      db.vehicleFuelLogs = Array.isArray(db.vehicleFuelLogs) ? db.vehicleFuelLogs : [];
      const old = db.vehicleFuelLogs.find((f) => f.id === payload.id);
      if (old) {
        removeLinkedVehicleExpense(db, 'fuel', old.id, old.linkedExpenseId, ts);
      }
      db.vehicleFuelLogs = db.vehicleFuelLogs.filter((f) => f.id !== payload.id);
      if (old) {
        const vehicle = (db.vehicles || []).find((v) => v.id === old.vehicleId);
        if (vehicle && old.odometer >= vehicle.currentOdometer) {
          vehicle.currentOdometer = recalculateVehicleMaxOdometerFromLogs(db, vehicle);
          vehicle.updatedAt = ts;
        }
        const existingVs = db.settings.vehicleSettings || {};
        const nextPrices = { ...(existingVs.lastFuelPricesByKey || {}) };
        const remainingVehLogs = db.vehicleFuelLogs
          .filter(
            (l) =>
              l.vehicleId === old.vehicleId &&
              l.fuelType === old.fuelType &&
              Number(l.pricePerUnit || 0) > 0
          )
          .sort(
            (a, b) =>
              (a.date || '').localeCompare(b.date || '') ||
              (a.time || '').localeCompare(b.time || '') ||
              Number(a.odometer || 0) - Number(b.odometer || 0)
          );
        const vehKey = `${old.vehicleId}:${old.fuelType}`;
        if (remainingVehLogs.length > 0) {
          nextPrices[vehKey] =
            Math.round(Number(remainingVehLogs[remainingVehLogs.length - 1].pricePerUnit) * 100) /
            100;
        } else {
          delete nextPrices[vehKey];
        }
        const remainingTypeLogs = db.vehicleFuelLogs
          .filter((l) => l.fuelType === old.fuelType && Number(l.pricePerUnit || 0) > 0)
          .sort(
            (a, b) =>
              (a.date || '').localeCompare(b.date || '') ||
              (a.time || '').localeCompare(b.time || '') ||
              Number(a.odometer || 0) - Number(b.odometer || 0)
          );
        const typeKey = `fuel:${old.fuelType}`;
        if (remainingTypeLogs.length > 0) {
          nextPrices[typeKey] =
            Math.round(Number(remainingTypeLogs[remainingTypeLogs.length - 1].pricePerUnit) * 100) /
            100;
        } else {
          delete nextPrices[typeKey];
        }
        db.settings = {
          ...db.settings,
          vehicleSettings: {
            ...existingVs,
            lastFuelPricesByKey: nextPrices,
          },
          updatedAt: ts,
        };
      }
      auditEntity = 'Vehicle Fuel Log';
      auditAction = 'delete';
      auditDetails = `Deleted fuel log (₹${old?.totalAmount || 0})`;
      break;
    }

    case 'upsert_vehicle_maintenance':
    case 'make_vehicle_service': {
      db.vehicles = Array.isArray(db.vehicles) ? db.vehicles : [];
      db.vehicleMaintenanceLogs = Array.isArray(db.vehicleMaintenanceLogs)
        ? db.vehicleMaintenanceLogs
        : [];
      db.vehicleServiceSchedules = Array.isArray(db.vehicleServiceSchedules)
        ? db.vehicleServiceSchedules
        : [];
      const vehicle = db.vehicles.find((v) => v.id === payload.vehicleId);
      if (!vehicle) return { db, applied: false, skippedReason: 'not_found' };

      const idx = db.vehicleMaintenanceLogs.findIndex((m) => m.id === payload.id);
      const existing = idx >= 0 ? db.vehicleMaintenanceLogs[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Vehicle Maintenance', existing.id, mutation, existing.updatedAt, existing);
      }

      const odometer = Number(payload.odometer ?? existing?.odometer ?? vehicle.currentOdometer);
      if (!Number.isFinite(odometer) || odometer < 0) {
        return { db, applied: false, skippedReason: 'invalid_payload' };
      }

      const jobs: VehicleMaintenanceJob[] = Array.isArray(payload.jobs)
        ? payload.jobs.map((j: any, jIdx: number) => ({
            id: String(j?.id || `job-${Date.now()}-${jIdx}`),
            category: String(j?.category || 'General servicing').trim(),
            description: j?.description ? String(j.description).trim() : undefined,
            cost: Math.max(0, Number(j?.cost || 0)),
          }))
        : existing?.jobs || [];

      const categories: string[] = Array.isArray(payload.categories)
        ? Array.from(
            new Set(payload.categories.map((c: any) => String(c || '').trim()).filter(Boolean))
          )
        : jobs.length > 0
          ? Array.from(new Set(jobs.map((j) => j.category).filter(Boolean)))
          : existing?.categories || ['General servicing'];

      const partsCost = Math.max(0, Number(payload.partsCost ?? existing?.partsCost ?? 0));
      const labourCost = Math.max(0, Number(payload.labourCost ?? existing?.labourCost ?? 0));
      const additionalCharges = Math.max(
        0,
        Number(payload.additionalCharges ?? existing?.additionalCharges ?? 0)
      );
      const jobsSum = jobs.reduce((s, j) => s + Math.max(0, Number(j.cost || 0)), 0);
      const computedSum = jobsSum + partsCost + labourCost + additionalCharges;
      const totalCost =
        payload.totalCost !== undefined && Number.isFinite(Number(payload.totalCost))
          ? Math.max(0, Number(payload.totalCost))
          : computedSum;

      const logKind =
        mutation.type === 'make_vehicle_service'
          ? 'make_service'
          : payload.logKind || existing?.logKind || 'regular';

      const { paymentMethod, bankAccountId } = normalizeVehiclePaymentMethod(
        payload.paymentMethod ?? existing?.paymentMethod,
        db.bankAccounts,
        payload.bankAccountId ?? existing?.bankAccountId
      );

      const maintId =
        payload.id || existing?.id || `vmaint-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const serviceDate = payload.date || existing?.date || getISTDateString();
      const recordAsExpense =
        payload.recordAsExpense !== undefined
          ? Boolean(payload.recordAsExpense)
          : existing?.recordAsExpense ?? true;

      const labelTitle =
        logKind === 'emergency'
          ? payload.emergencyType || categories[0] || 'Emergency Repair'
          : logKind === 'component'
            ? `${payload.componentType || 'Component'}${payload.componentBrand ? ` (${payload.componentBrand})` : ''}`
            : categories.join(', ') || 'Vehicle Service';

      const linkedExpenseId = syncLinkedVehicleExpense(
        db,
        {
          vehicle,
          sourceType: 'maintenance',
          sourceId: maintId,
          existingExpenseId: existing?.linkedExpenseId,
          shouldLink: recordAsExpense && totalCost > 0,
          date: serviceDate,
          amount: totalCost,
          paymentMethod,
          bankAccountId,
          payee:
            String(payload.workshopName || existing?.workshopName || '').trim() ||
            'Service Workshop',
          description: `${vehicle.name}: ${labelTitle} • Odo: ${odometer} km`,
          receiptUrl:
            payload.billUrl === undefined ? existing?.billUrl : payload.billUrl || undefined,
          notes: payload.notes ?? existing?.notes ?? '',
          visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
          ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        },
        ts
      );

      // Update vehicle odometer if reading advances
      if (odometer > vehicle.currentOdometer) {
        vehicle.currentOdometer = odometer;
        vehicle.updatedAt = ts;
      }

      // Complete matching pending service schedules & recalculate next intervals
      const completedScheduleIds: string[] = Array.isArray(payload.completedScheduleIds)
        ? payload.completedScheduleIds.map(String)
        : existing?.completedScheduleIds || [];
      const customNextIntervals: Record<
        string,
        { nextDueOdometer?: number; nextDueDate?: string; intervalKm?: number; intervalDays?: number }
      > = payload.customNextIntervals || {};

      if (mutation.type === 'make_vehicle_service' || completedScheduleIds.length > 0) {
        const catSetLower = new Set(categories.map((c) => c.toLowerCase()));
        for (const sched of db.vehicleServiceSchedules) {
          if (sched.vehicleId !== vehicle.id || !sched.active) continue;
          const isTargeted =
            completedScheduleIds.includes(sched.id) ||
            (mutation.type === 'make_vehicle_service' &&
              catSetLower.has(sched.itemName.trim().toLowerCase()));
          if (!isTargeted) continue;

          if (!completedScheduleIds.includes(sched.id)) {
            completedScheduleIds.push(sched.id);
          }

          const custom = customNextIntervals[sched.id];
          const nextIntKm =
            custom?.intervalKm !== undefined ? Number(custom.intervalKm) : sched.intervalKm;
          const nextIntDays =
            custom?.intervalDays !== undefined ? Number(custom.intervalDays) : sched.intervalDays;

          sched.intervalKm = nextIntKm;
          sched.intervalDays = nextIntDays;
          sched.lastDoneDate = serviceDate;
          sched.lastDoneOdometer = odometer;
          sched.nextDueOdometer =
            custom?.nextDueOdometer !== undefined
              ? Number(custom.nextDueOdometer)
              : typeof nextIntKm === 'number' && nextIntKm > 0
                ? odometer + nextIntKm
                : undefined;
          sched.nextDueDate =
            custom?.nextDueDate ||
            (typeof nextIntDays === 'number' && nextIntDays > 0
              ? addDaysToISTDate(serviceDate, nextIntDays)
              : undefined);
          sched.snoozedUntilDate = undefined;
          sched.snoozedUntilOdometer = undefined;
          sched.completedCount = (sched.completedCount || 0) + 1;
          sched.lastCompletedAt = ts;
          sched.updatedAt = ts;
        }
      }

      const processed: VehicleMaintenanceLog = {
        id: maintId,
        vehicleId: vehicle.id,
        date: serviceDate,
        odometer,
        logKind,
        categories,
        jobs,
        partsCost,
        labourCost,
        additionalCharges,
        totalCost: Math.round(totalCost * 100) / 100,
        workshopName: payload.workshopName ?? existing?.workshopName ?? '',
        mechanicName: payload.mechanicName ?? existing?.mechanicName ?? '',
        emergencyType: payload.emergencyType ?? existing?.emergencyType,
        componentType: payload.componentType ?? existing?.componentType,
        componentBrand: payload.componentBrand ?? existing?.componentBrand,
        componentSpec: payload.componentSpec ?? existing?.componentSpec,
        installDate: payload.installDate ?? existing?.installDate,
        installOdometer:
          payload.installOdometer !== undefined
            ? Number(payload.installOdometer)
            : existing?.installOdometer,
        replaceDate: payload.replaceDate ?? existing?.replaceDate,
        replaceOdometer:
          payload.replaceOdometer !== undefined
            ? Number(payload.replaceOdometer)
            : existing?.replaceOdometer,
        nextServiceDate: payload.nextServiceDate ?? existing?.nextServiceDate,
        nextServiceOdometer:
          payload.nextServiceOdometer !== undefined && payload.nextServiceOdometer !== ''
            ? Number(payload.nextServiceOdometer)
            : existing?.nextServiceOdometer,
        billUrl: payload.billUrl === undefined ? existing?.billUrl : payload.billUrl || undefined,
        paymentMethod,
        bankAccountId,
        recordAsExpense,
        linkedExpenseId,
        completedScheduleIds,
        notes: payload.notes ?? existing?.notes ?? '',
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      if (idx >= 0) {
        db.vehicleMaintenanceLogs[idx] = processed;
        auditAction = 'update';
      } else {
        db.vehicleMaintenanceLogs.push(processed);
        auditAction = 'create';
      }

      auditEntity = mutation.type === 'make_vehicle_service' ? 'Make Service' : 'Vehicle Maintenance';
      auditDetails = `${mutation.type === 'make_vehicle_service' ? 'Completed service' : 'Logged maintenance'} for ${vehicle.name}: ${labelTitle} (₹${processed.totalCost} @ ${odometer} km)`;
      break;
    }

    case 'delete_vehicle_maintenance': {
      db.vehicleMaintenanceLogs = Array.isArray(db.vehicleMaintenanceLogs)
        ? db.vehicleMaintenanceLogs
        : [];
      const old = db.vehicleMaintenanceLogs.find((m) => m.id === payload.id);
      if (old) {
        removeLinkedVehicleExpense(db, 'maintenance', old.id, old.linkedExpenseId, ts);
      }
      db.vehicleMaintenanceLogs = db.vehicleMaintenanceLogs.filter((m) => m.id !== payload.id);
      auditEntity = 'Vehicle Maintenance';
      auditAction = 'delete';
      auditDetails = `Deleted maintenance log (₹${old?.totalCost || 0})`;
      break;
    }

    case 'upsert_vehicle_schedule': {
      db.vehicles = Array.isArray(db.vehicles) ? db.vehicles : [];
      db.vehicleServiceSchedules = Array.isArray(db.vehicleServiceSchedules)
        ? db.vehicleServiceSchedules
        : [];
      const vehicle = db.vehicles.find((v) => v.id === payload.vehicleId);
      if (!vehicle) return { db, applied: false, skippedReason: 'not_found' };

      const idx = db.vehicleServiceSchedules.findIndex((s) => s.id === payload.id);
      const existing = idx >= 0 ? db.vehicleServiceSchedules[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Vehicle Schedule', existing.id, mutation, existing.updatedAt, existing);
      }

      const itemName = String(payload.itemName ?? existing?.itemName ?? '').trim();
      if (!itemName) return { db, applied: false, skippedReason: 'invalid_payload' };

      const triggerMode: 'km' | 'date' | 'whichever_first' =
        payload.triggerMode === 'km' ||
        payload.triggerMode === 'date' ||
        payload.triggerMode === 'whichever_first'
          ? payload.triggerMode
          : existing?.triggerMode || 'whichever_first';

      const intervalKm =
        payload.intervalKm !== undefined && payload.intervalKm !== ''
          ? Math.max(1, Number(payload.intervalKm))
          : existing?.intervalKm;
      const intervalDays =
        payload.intervalDays !== undefined && payload.intervalDays !== ''
          ? Math.max(1, Number(payload.intervalDays))
          : existing?.intervalDays;
      const lastDoneOdometer =
        payload.lastDoneOdometer !== undefined && payload.lastDoneOdometer !== ''
          ? Math.max(0, Number(payload.lastDoneOdometer))
          : existing?.lastDoneOdometer ?? vehicle.currentOdometer;
      const lastDoneDate = payload.lastDoneDate ?? existing?.lastDoneDate ?? getISTDateString();

      const nextDueOdometer =
        payload.nextDueOdometer !== undefined && payload.nextDueOdometer !== ''
          ? Number(payload.nextDueOdometer)
          : triggerMode !== 'date' && typeof intervalKm === 'number' && intervalKm > 0
            ? lastDoneOdometer + intervalKm
            : existing?.nextDueOdometer;
      const nextDueDate =
        payload.nextDueDate !== undefined && payload.nextDueDate !== ''
          ? String(payload.nextDueDate)
          : triggerMode !== 'km' && typeof intervalDays === 'number' && intervalDays > 0
            ? addDaysToISTDate(lastDoneDate, intervalDays)
            : existing?.nextDueDate;

      const processed: VehicleServiceSchedule = {
        id: payload.id || `vsched-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        vehicleId: vehicle.id,
        itemName,
        triggerMode,
        intervalKm,
        intervalDays,
        lastDoneDate,
        lastDoneOdometer,
        nextDueDate,
        nextDueOdometer,
        advanceKmAlerts: Array.isArray(payload.advanceKmAlerts)
          ? payload.advanceKmAlerts.map(Number).filter((n: number) => Number.isFinite(n) && n >= 0)
          : existing?.advanceKmAlerts || [500, 100, 0],
        advanceDayAlerts: Array.isArray(payload.advanceDayAlerts)
          ? payload.advanceDayAlerts.map(Number).filter((n: number) => Number.isFinite(n) && n >= 0)
          : existing?.advanceDayAlerts || [15, 7, 1, 0],
        snoozedUntilDate:
          payload.snoozedUntilDate === null
            ? undefined
            : payload.snoozedUntilDate ?? existing?.snoozedUntilDate,
        snoozedUntilOdometer:
          payload.snoozedUntilOdometer === null
            ? undefined
            : payload.snoozedUntilOdometer !== undefined
              ? Number(payload.snoozedUntilOdometer)
              : existing?.snoozedUntilOdometer,
        completedCount: payload.completedCount ?? existing?.completedCount ?? 0,
        lastCompletedAt: payload.lastCompletedAt ?? existing?.lastCompletedAt,
        active: payload.active !== undefined ? Boolean(payload.active) : existing?.active ?? true,
        notes: payload.notes ?? existing?.notes ?? '',
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      if (idx >= 0) {
        db.vehicleServiceSchedules[idx] = processed;
        auditAction = 'update';
      } else {
        db.vehicleServiceSchedules.push(processed);
        auditAction = 'create';
      }

      auditEntity = 'Vehicle Service Schedule';
      auditDetails = `${idx >= 0 ? 'Updated' : 'Created'} reminder rule "${processed.itemName}" for ${vehicle.name}`;
      break;
    }

    case 'delete_vehicle_schedule': {
      db.vehicleServiceSchedules = Array.isArray(db.vehicleServiceSchedules)
        ? db.vehicleServiceSchedules
        : [];
      const old = db.vehicleServiceSchedules.find((s) => s.id === payload.id);
      db.vehicleServiceSchedules = db.vehicleServiceSchedules.filter((s) => s.id !== payload.id);
      auditEntity = 'Vehicle Service Schedule';
      auditAction = 'delete';
      auditDetails = `Deleted service schedule: ${old?.itemName || payload.id}`;
      break;
    }

    case 'upsert_vehicle_document': {
      db.vehicles = Array.isArray(db.vehicles) ? db.vehicles : [];
      db.vehicleDocuments = Array.isArray(db.vehicleDocuments) ? db.vehicleDocuments : [];
      const vehicle = db.vehicles.find((v) => v.id === payload.vehicleId);
      if (!vehicle) return { db, applied: false, skippedReason: 'not_found' };

      const idx = db.vehicleDocuments.findIndex((d) => d.id === payload.id);
      const existing = idx >= 0 ? db.vehicleDocuments[idx] : null;
      if (existing && !isTimestampNewerOrEqual(ts, existing.updatedAt)) {
        return recordSyncConflict(db, 'Vehicle Document', existing.id, mutation, existing.updatedAt, existing);
      }

      const title = String(payload.title ?? existing?.title ?? '').trim();
      if (!title) return { db, applied: false, skippedReason: 'invalid_payload' };

      const docId =
        payload.id || existing?.id || `vdoc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const feeAmount = Math.max(0, Number(payload.feeAmount ?? existing?.feeAmount ?? 0));
      const recordAsExpense =
        payload.recordAsExpense !== undefined
          ? Boolean(payload.recordAsExpense)
          : existing?.recordAsExpense ?? (feeAmount > 0);

      const { paymentMethod, bankAccountId } = normalizeVehiclePaymentMethod(
        payload.paymentMethod ?? existing?.paymentMethod,
        db.bankAccounts,
        payload.bankAccountId ?? existing?.bankAccountId
      );

      const linkedExpenseId = syncLinkedVehicleExpense(
        db,
        {
          vehicle,
          sourceType: 'document',
          sourceId: docId,
          existingExpenseId: existing?.linkedExpenseId,
          shouldLink: recordAsExpense && feeAmount > 0,
          date: payload.issueDate || existing?.issueDate || getISTDateString(),
          amount: feeAmount,
          paymentMethod,
          bankAccountId,
          payee:
            String(payload.providerName || existing?.providerName || '').trim() ||
            'RTO / Insurance Provider',
          description: `${vehicle.name}: ${title}${payload.documentNumber ? ` (${payload.documentNumber})` : ''}`,
          receiptUrl:
            payload.fileUrl === undefined ? existing?.fileUrl : payload.fileUrl || undefined,
          notes: payload.notes ?? existing?.notes ?? '',
          visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
          ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        },
        ts
      );

      const processed: VehicleDocumentRecord = {
        id: docId,
        vehicleId: vehicle.id,
        documentType: payload.documentType || existing?.documentType || 'other',
        title,
        documentNumber: payload.documentNumber ?? existing?.documentNumber ?? '',
        providerName: payload.providerName ?? existing?.providerName ?? '',
        issueDate: payload.issueDate ?? existing?.issueDate ?? '',
        expiryDate: payload.expiryDate ?? existing?.expiryDate ?? '',
        feeAmount: feeAmount > 0 ? feeAmount : undefined,
        paymentMethod,
        bankAccountId,
        recordAsExpense,
        linkedExpenseId,
        alertDaysBefore: Array.isArray(payload.alertDaysBefore)
          ? payload.alertDaysBefore.map(Number).filter((n: number) => Number.isFinite(n) && n >= 0)
          : existing?.alertDaysBefore || [30, 15, 7, 1],
        fileUrl: payload.fileUrl === undefined ? existing?.fileUrl : payload.fileUrl || undefined,
        fileName: payload.fileName ?? existing?.fileName,
        notes: payload.notes ?? existing?.notes ?? '',
        visibility: (payload.visibility ?? existing?.visibility ?? 'family') as VisibilityScope,
        ownerMemberId: payload.ownerMemberId ?? existing?.ownerMemberId,
        updatedAt: ts,
      };

      if (idx >= 0) {
        db.vehicleDocuments[idx] = processed;
        auditAction = 'update';
      } else {
        db.vehicleDocuments.push(processed);
        auditAction = 'create';
      }

      auditEntity = 'Vehicle Document';
      auditDetails = `${idx >= 0 ? 'Updated' : 'Saved'} ${processed.title} for ${vehicle.name}`;
      break;
    }

    case 'delete_vehicle_document': {
      db.vehicleDocuments = Array.isArray(db.vehicleDocuments) ? db.vehicleDocuments : [];
      const old = db.vehicleDocuments.find((d) => d.id === payload.id);
      if (old) {
        removeLinkedVehicleExpense(db, 'document', old.id, old.linkedExpenseId, ts);
      }
      db.vehicleDocuments = db.vehicleDocuments.filter((d) => d.id !== payload.id);
      auditEntity = 'Vehicle Document';
      auditAction = 'delete';
      auditDetails = `Deleted document: ${old?.title || payload.id}`;
      break;
    }

    case 'update_vehicle_settings': {
      const existingVs = db.settings.vehicleSettings || {};
      const nextVs = {
        ...existingVs,
        ...payload,
        notificationStates: payload.notificationStates
          ? { ...(existingVs.notificationStates || {}), ...payload.notificationStates }
          : existingVs.notificationStates,
      };
      db.settings = {
        ...db.settings,
        vehicleSettings: nextVs,
        updatedAt: ts,
      };
      auditEntity = 'Vehicle Settings';
      auditAction = 'settings';
      auditDetails = 'Updated Vehicle Manager categories, sound alerts & running cost preferences';
      break;
    }

    default:
      return { db, applied: false, skippedReason: 'invalid_payload' };
  }

  db.syncRevision = (db.syncRevision || 0) + 1;
  db.lastUpdatedAt = ts;
  if (mutation.mutationId) {
    recordAppliedId(db, mutation.mutationId);
  }

  return {
    db,
    applied: true,
    auditEntity,
    auditAction,
    auditDetails,
  };
}

function removeLinkedVehicleExpense(
  db: FamilyFinanceDB,
  sourceType: 'fuel' | 'maintenance' | 'document',
  sourceId: string,
  explicitExpenseId: string | undefined,
  ts: string
): void {
  const targetId = explicitExpenseId || buildVehicleLinkedExpenseId(sourceType, sourceId);
  const old = (db.expenses || []).find(
    (e) => e.id === targetId || (e.vehicleSourceId === sourceId && e.vehicleSourceType === sourceType)
  );
  if (!old) return;
  if (old.paymentStatus === 'paid' && old.bankAccountId) {
    const bank = db.bankAccounts.find((b) => b.id === old.bankAccountId);
    if (bank) {
      bank.currentBalance = Number(bank.currentBalance || 0) + Number(old.amount || 0);
      bank.updatedAt = ts;
    }
  }
  db.expenses = db.expenses.filter((e) => e.id !== old.id);
}

function syncLinkedVehicleExpense(
  db: FamilyFinanceDB,
  params: {
    vehicle: VehicleProfile;
    sourceType: 'fuel' | 'maintenance' | 'document';
    sourceId: string;
    existingExpenseId?: string;
    shouldLink: boolean;
    date: string;
    amount: number;
    paymentMethod: string;
    bankAccountId: string;
    payee: string;
    description: string;
    receiptUrl?: string;
    notes?: string;
    visibility: VisibilityScope;
    ownerMemberId?: string;
  },
  ts: string
): string | undefined {
  const defaultId = buildVehicleLinkedExpenseId(params.sourceType, params.sourceId);
  const expIdx = db.expenses.findIndex(
    (e) =>
      (params.existingExpenseId && e.id === params.existingExpenseId) ||
      e.id === defaultId ||
      (e.vehicleSourceId === params.sourceId && e.vehicleSourceType === params.sourceType)
  );
  const existingExp = expIdx >= 0 ? db.expenses[expIdx] : null;

  // Always reverse any previous bank/cash balance deduction cleanly
  if (existingExp && existingExp.paymentStatus === 'paid' && existingExp.bankAccountId) {
    const oldBank = db.bankAccounts.find((b) => b.id === existingExp.bankAccountId);
    if (oldBank) {
      oldBank.currentBalance = Number(oldBank.currentBalance || 0) + Number(existingExp.amount || 0);
      oldBank.updatedAt = ts;
    }
  }

  if (!params.shouldLink || !Number.isFinite(params.amount) || params.amount <= 0) {
    if (existingExp) {
      db.expenses = db.expenses.filter((e) => e.id !== existingExp.id);
    }
    return undefined;
  }

  const resolvedCat = resolveExpenseCategoryForVehicle(
    db.categories || [],
    params.sourceType,
    params.vehicle.vehicleType
  );
  const processedExp: ExpenseRecord = {
    id: existingExp?.id || defaultId,
    date: params.date,
    categoryId: resolvedCat.categoryId,
    categoryName: resolvedCat.categoryName,
    subcategory:
      params.sourceType === 'fuel'
        ? 'Vehicle Fuel'
        : params.sourceType === 'maintenance'
          ? 'Vehicle Service & Repairs'
          : 'Vehicle Documents',
    amount: Math.round(params.amount * 100) / 100,
    bankAccountId: params.bankAccountId,
    paymentMethod: params.paymentMethod,
    expenseScope: 'daily',
    payee: params.payee,
    description: params.description,
    enteredBy: existingExp?.enteredBy ?? db.settings?.activeMemberName,
    paymentStatus: 'paid',
    isRecurring: false,
    isFixed: false,
    receiptUrl: params.receiptUrl,
    notes: params.notes || '',
    vehicleId: params.vehicle.id,
    vehicleSourceType: params.sourceType,
    vehicleSourceId: params.sourceId,
    visibility: params.visibility,
    ownerMemberId: params.ownerMemberId,
    updatedAt: ts,
  };

  if (expIdx >= 0) {
    db.expenses[expIdx] = processedExp;
  } else {
    db.expenses.push(processedExp);
  }

  if (processedExp.bankAccountId) {
    const newBank = db.bankAccounts.find((b) => b.id === processedExp.bankAccountId);
    if (newBank) {
      newBank.currentBalance = Number(newBank.currentBalance || 0) - processedExp.amount;
      newBank.updatedAt = ts;
    }
  }

  return processedExp.id;
}

function recalculateVehicleMaxOdometerFromLogs(
  db: FamilyFinanceDB,
  vehicle: VehicleProfile
): number {
  let highest = Number(vehicle.initialOdometer || 0);
  for (const t of db.vehicleTrips || []) {
    if (t.vehicleId !== vehicle.id) continue;
    if (typeof t.endOdometer === 'number' && Number.isFinite(t.endOdometer)) {
      highest = Math.max(highest, t.endOdometer);
    }
  }
  for (const f of db.vehicleFuelLogs || []) {
    if (f.vehicleId !== vehicle.id) continue;
    if (Number.isFinite(Number(f.odometer))) {
      highest = Math.max(highest, Number(f.odometer));
    }
  }
  for (const m of db.vehicleMaintenanceLogs || []) {
    if (m.vehicleId !== vehicle.id) continue;
    if (Number.isFinite(Number(m.odometer))) {
      highest = Math.max(highest, Number(m.odometer));
    }
  }
  return highest;
}


