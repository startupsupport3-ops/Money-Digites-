import {
  BescomMonthRecord,
  ExpenseRecord,
  FamilyFinanceDB,
  HouseRentMonthRecord,
  HouseholdNotificationSettings,
  RecurringReminder,
} from '../types/finance';
import { getISTDateString, getISTYearMonth, getMonthDaysCount } from './dateIST';
import { isCashPaymentMethod, resolveAccountIdForExpense } from './expenseHelpers';

export const HOUSE_RENT_CONFIG_ID = 'cfg-house-rent';
export const BESCOM_CONFIG_ID = 'cfg-bescom';
export const HOUSEHOLD_NOTIF_CONFIG_ID = 'cfg-household-notifications';

export const HOUSE_RENT_REMINDER_PREFIX = 'hr-m-';
export const BESCOM_REMINDER_PREFIX = 'bescom-m-';

export const HOUSE_RENT_EXPENSE_PREFIX = 'exp-houserent-';
export const BESCOM_EXPENSE_PREFIX = 'exp-bescom-';

export const HOUSE_RENT_CATEGORY_ID = 'cat-house-rent';

export const DEFAULT_NOTIFICATION_SETTINGS: HouseholdNotificationSettings = {
  enabled: true,
  houseRentEnabled: true,
  bescomEnabled: true,
  soundEnabled: true,
  daysBefore: 0,
};

export function buildMonthDueDate(yearMonth: string, day: number): string {
  const safeYm = /^\d{4}-\d{2}$/.test(yearMonth) ? yearMonth : getISTYearMonth();
  const [yStr, mStr] = safeYm.split('-');
  const y = parseInt(yStr, 10) || 2026;
  const m = parseInt(mStr, 10) || 1;
  const maxDays = getMonthDaysCount(y, m);
  const clampedDay = Math.min(Math.max(1, Math.round(day || 5)), maxDays);
  return `${safeYm}-${String(clampedDay).padStart(2, '0')}`;
}

export function extractDayFromDate(dateStr: string | undefined, fallbackDay: number): number {
  if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const d = parseInt(dateStr.slice(8, 10), 10);
    if (Number.isFinite(d) && d >= 1 && d <= 31) return d;
  }
  return fallbackDay;
}

export function safeParseMeta(jsonStr: string | undefined): Record<string, any> {
  if (!jsonStr || !jsonStr.trim().startsWith('{')) return {};
  try {
    const parsed = JSON.parse(jsonStr);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function isSystemTrackerReminder(rem: Partial<RecurringReminder>): boolean {
  const id = String(rem.id || '');
  return (
    id === HOUSE_RENT_CONFIG_ID ||
    id === BESCOM_CONFIG_ID ||
    id === HOUSEHOLD_NOTIF_CONFIG_ID ||
    id.startsWith(HOUSE_RENT_REMINDER_PREFIX) ||
    id.startsWith(BESCOM_REMINDER_PREFIX)
  );
}

export function getCustomUserReminders(reminders: RecurringReminder[] = []): RecurringReminder[] {
  return reminders.filter((r) => !isSystemTrackerReminder(r));
}

export function isHouseRentExpenseRecord(exp: Partial<ExpenseRecord>): boolean {
  const id = String(exp.id || '');
  const catName = String(exp.categoryName || '').toLowerCase();
  return (
    id.startsWith(HOUSE_RENT_EXPENSE_PREFIX) ||
    exp.categoryId === HOUSE_RENT_CATEGORY_ID ||
    catName === 'house rent' ||
    catName.includes('house rent')
  );
}

export function isBescomExpenseRecord(exp: Partial<ExpenseRecord>): boolean {
  const id = String(exp.id || '');
  const catId = String(exp.categoryId || '');
  const catName = String(exp.categoryName || '').toLowerCase();
  return (
    id.startsWith(BESCOM_EXPENSE_PREFIX) ||
    catId === 'cat-bescom' ||
    catId === 'cat-home-electricity' ||
    catName.includes('bescom') ||
    catName.includes('home electricity')
  );
}

export function findBescomCategory(db: FamilyFinanceDB): { id: string; name: string } {
  const matched = (db.categories || []).find(
    (c) =>
      c.id === 'cat-bescom' ||
      c.id === 'cat-home-electricity' ||
      c.name.toLowerCase().includes('bescom') ||
      c.name.toLowerCase().includes('electricity')
  );
  return matched
    ? { id: matched.id, name: matched.name }
    : { id: 'cat-bescom', name: 'Home BESCOM bill' };
}

export function getNotificationSettings(db: FamilyFinanceDB | null | undefined): HouseholdNotificationSettings {
  if (!db) return { ...DEFAULT_NOTIFICATION_SETTINGS };
  const cfg = (db.recurringReminders || []).find((r) => r.id === HOUSEHOLD_NOTIF_CONFIG_ID);
  if (!cfg) return { ...DEFAULT_NOTIFICATION_SETTINGS };
  const meta = safeParseMeta(cfg.reminderMessage);
  return {
    enabled: meta.en !== undefined ? Boolean(meta.en) : DEFAULT_NOTIFICATION_SETTINGS.enabled,
    houseRentEnabled:
      meta.hr !== undefined ? Boolean(meta.hr) : DEFAULT_NOTIFICATION_SETTINGS.houseRentEnabled,
    bescomEnabled:
      meta.bs !== undefined ? Boolean(meta.bs) : DEFAULT_NOTIFICATION_SETTINGS.bescomEnabled,
    soundEnabled:
      meta.snd !== undefined ? Boolean(meta.snd) : DEFAULT_NOTIFICATION_SETTINGS.soundEnabled,
    daysBefore: Number.isFinite(Number(meta.db))
      ? Math.min(15, Math.max(0, Number(meta.db)))
      : Number.isFinite(Number(cfg.reminderDaysBefore))
        ? Math.min(15, Math.max(0, Number(cfg.reminderDaysBefore)))
        : DEFAULT_NOTIFICATION_SETTINGS.daysBefore,
  };
}

export function getHouseRentConfig(db: FamilyFinanceDB): {
  defaultAmount: number;
  dueDay: number;
  defaultPaymentMethod: string;
  defaultBankAccountId: string;
} {
  const cfg = (db.recurringReminders || []).find((r) => r.id === HOUSE_RENT_CONFIG_ID);
  const meta = safeParseMeta(cfg?.reminderMessage);
  const defaultBank = resolveAccountIdForExpense(
    db.bankAccounts,
    meta.pm || 'Bank Account',
    meta.ba
  );
  return {
    defaultAmount: Math.max(0, Number(cfg?.amount || 0)),
    dueDay: Math.min(31, Math.max(1, Number(meta.dd || extractDayFromDate(cfg?.dueDate, 5)))),
    defaultPaymentMethod: typeof meta.pm === 'string' && meta.pm ? meta.pm : 'Bank Account',
    defaultBankAccountId: defaultBank,
  };
}

export function getBescomConfig(db: FamilyFinanceDB): {
  consumerNumber: string;
  dueDay: number;
  defaultPaymentMethod: string;
  defaultBankAccountId: string;
} {
  const cfg = (db.recurringReminders || []).find((r) => r.id === BESCOM_CONFIG_ID);
  const meta = safeParseMeta(cfg?.reminderMessage);
  const defaultBank = resolveAccountIdForExpense(db.bankAccounts, meta.pm || 'UPI', meta.ba);
  return {
    consumerNumber: String(meta.cn || cfg?.relatedId || '').trim(),
    dueDay: Math.min(31, Math.max(1, Number(meta.dd || extractDayFromDate(cfg?.dueDate, 18)))),
    defaultPaymentMethod: typeof meta.pm === 'string' && meta.pm ? meta.pm : 'UPI',
    defaultBankAccountId: defaultBank,
  };
}

/**
 * Pure month-scoped House Rent reader.
 * Never carries forward 'paid' status from any previous month!
 */
export function getHouseRentMonthState(
  db: FamilyFinanceDB,
  yearMonth: string
): HouseRentMonthRecord {
  const safeYm = /^\d{4}-\d{2}$/.test(yearMonth) ? yearMonth : getISTYearMonth();
  const config = getHouseRentConfig(db);
  const remId = `${HOUSE_RENT_REMINDER_PREFIX}${safeYm}`;
  const expId = `${HOUSE_RENT_EXPENSE_PREFIX}${safeYm}`;

  const rem = (db.recurringReminders || []).find((r) => r.id === remId);
  const meta = safeParseMeta(rem?.reminderMessage);

  const linkedExp =
    (db.expenses || []).find((e) => e.id === (meta.eid || expId)) ||
    (db.expenses || []).find(
      (e) =>
        isHouseRentExpenseRecord(e) &&
        ((e.dueDate && e.dueDate.startsWith(safeYm)) || (e.date && e.date.startsWith(safeYm)))
    );

  if (rem) {
    const amount = Math.max(0, Number(rem.amount ?? linkedExp?.amount ?? 0));
    const dueDay = extractDayFromDate(rem.dueDate, config.dueDay);
    const dueDate =
      rem.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(rem.dueDate)
        ? rem.dueDate
        : buildMonthDueDate(safeYm, dueDay);
    const logicalStatus: 'paid' | 'pending' =
      meta.st === 'paid' || (rem.status === 'paid' && amount > 0 && linkedExp?.paymentStatus === 'paid')
        ? 'paid'
        : meta.st === 'pending'
          ? 'pending'
          : rem.status === 'paid' && amount > 0
            ? 'paid'
            : 'pending';
    const paymentMethod =
      meta.pm || linkedExp?.paymentMethod || config.defaultPaymentMethod || 'Bank Account';
    const bankAccountId = resolveAccountIdForExpense(
      db.bankAccounts,
      paymentMethod,
      meta.ba || linkedExp?.bankAccountId || config.defaultBankAccountId
    );
    const paymentDate =
      logicalStatus === 'paid'
        ? meta.pd || linkedExp?.date || getISTDateString()
        : meta.pd || '';

    return {
      monthKey: safeYm,
      amount,
      dueDate,
      dueDay,
      status: logicalStatus,
      paused: Boolean(rem.paused || meta.ps),
      frequency: rem.frequency || 'monthly',
      hasMonthRecord: true,
      paymentDate: paymentDate || undefined,
      paymentMethod,
      bankAccountId,
      notes: String(meta.n ?? linkedExp?.notes ?? ''),
      expenseId: linkedExp?.id,
      updatedAt: rem.updatedAt || linkedExp?.updatedAt,
    };
  }

  if (linkedExp) {
    const dueDate =
      linkedExp.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(linkedExp.dueDate)
        ? linkedExp.dueDate
        : buildMonthDueDate(safeYm, config.dueDay);
    const status: 'paid' | 'pending' = linkedExp.paymentStatus === 'paid' ? 'paid' : 'pending';
    const paymentMethod =
      linkedExp.paymentMethod ||
      (isCashPaymentMethod(linkedExp.bankAccountId === 'acc-cash' ? 'Cash' : '')
        ? 'Cash'
        : config.defaultPaymentMethod);
    return {
      monthKey: safeYm,
      amount: Math.max(0, Number(linkedExp.amount || 0)),
      dueDate,
      dueDay: extractDayFromDate(dueDate, config.dueDay),
      status,
      hasMonthRecord: true,
      paymentDate: status === 'paid' ? linkedExp.date : undefined,
      paymentMethod,
      bankAccountId: resolveAccountIdForExpense(
        db.bankAccounts,
        paymentMethod,
        linkedExp.bankAccountId
      ),
      notes: linkedExp.notes || '',
      expenseId: linkedExp.id,
      updatedAt: linkedExp.updatedAt,
    };
  }

  // Monthly payment record does not exist yet — never trigger reminders or carry forward Paid status
  return {
    monthKey: safeYm,
    amount: 0,
    dueDate: buildMonthDueDate(safeYm, config.dueDay),
    dueDay: config.dueDay,
    status: 'pending',
    hasMonthRecord: false,
    paymentDate: undefined,
    paymentMethod: config.defaultPaymentMethod,
    bankAccountId: config.defaultBankAccountId,
    notes: '',
    expenseId: undefined,
  };
}

export function getHouseRentHistory(db: FamilyFinanceDB): HouseRentMonthRecord[] {
  const monthKeys = new Set<string>();
  for (const r of db.recurringReminders || []) {
    if (r.id.startsWith(HOUSE_RENT_REMINDER_PREFIX)) {
      const m = r.id.slice(HOUSE_RENT_REMINDER_PREFIX.length);
      if (/^\d{4}-\d{2}$/.test(m)) monthKeys.add(m);
    }
  }
  for (const e of db.expenses || []) {
    if (isHouseRentExpenseRecord(e)) {
      const m =
        e.id.startsWith(HOUSE_RENT_EXPENSE_PREFIX)
          ? e.id.slice(HOUSE_RENT_EXPENSE_PREFIX.length)
          : (e.dueDate || e.date || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(m)) monthKeys.add(m);
    }
  }
  return Array.from(monthKeys)
    .sort((a, b) => b.localeCompare(a))
    .map((m) => getHouseRentMonthState(db, m));
}

/**
 * Pure month-scoped BESCOM Electricity Bill reader.
 * Never alters previous months or carries forward Paid status.
 */
export function getBescomMonthState(
  db: FamilyFinanceDB,
  yearMonth: string
): BescomMonthRecord {
  const safeYm = /^\d{4}-\d{2}$/.test(yearMonth) ? yearMonth : getISTYearMonth();
  const config = getBescomConfig(db);
  const remId = `${BESCOM_REMINDER_PREFIX}${safeYm}`;
  const expId = `${BESCOM_EXPENSE_PREFIX}${safeYm}`;

  const rem = (db.recurringReminders || []).find((r) => r.id === remId);
  const meta = safeParseMeta(rem?.reminderMessage);

  const linkedExp =
    (db.expenses || []).find((e) => e.id === (meta.eid || expId)) ||
    (db.expenses || []).find(
      (e) =>
        isBescomExpenseRecord(e) &&
        ((e.dueDate && e.dueDate.startsWith(safeYm)) || (e.date && e.date.startsWith(safeYm)))
    );

  if (rem) {
    const amount = Math.max(0, Number(rem.amount ?? linkedExp?.amount ?? 0));
    const dueDay = extractDayFromDate(rem.dueDate, config.dueDay);
    const dueDate =
      rem.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(rem.dueDate)
        ? rem.dueDate
        : buildMonthDueDate(safeYm, dueDay);
    const logicalStatus: 'paid' | 'pending' =
      meta.st === 'paid' || (rem.status === 'paid' && amount > 0 && linkedExp?.paymentStatus === 'paid')
        ? 'paid'
        : meta.st === 'pending'
          ? 'pending'
          : rem.status === 'paid' && amount > 0
            ? 'paid'
            : 'pending';
    const paymentMethod =
      meta.pm || linkedExp?.paymentMethod || config.defaultPaymentMethod || 'UPI';
    const bankAccountId = resolveAccountIdForExpense(
      db.bankAccounts,
      paymentMethod,
      meta.ba || linkedExp?.bankAccountId || config.defaultBankAccountId
    );
    const paymentDate =
      logicalStatus === 'paid'
        ? meta.pd || linkedExp?.date || getISTDateString()
        : meta.pd || '';

    return {
      monthKey: safeYm,
      consumerNumber: String(meta.cn ?? config.consumerNumber ?? '').trim(),
      amount,
      dueDate,
      dueDay,
      status: logicalStatus,
      paused: Boolean(rem.paused || meta.ps),
      hasMonthRecord: true,
      paymentDate: paymentDate || undefined,
      paymentMethod,
      bankAccountId,
      notes: String(meta.n ?? linkedExp?.notes ?? ''),
      expenseId: linkedExp?.id,
      updatedAt: rem.updatedAt || linkedExp?.updatedAt,
    };
  }

  if (linkedExp) {
    const dueDate =
      linkedExp.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(linkedExp.dueDate)
        ? linkedExp.dueDate
        : buildMonthDueDate(safeYm, config.dueDay);
    const status: 'paid' | 'pending' = linkedExp.paymentStatus === 'paid' ? 'paid' : 'pending';
    const paymentMethod =
      linkedExp.paymentMethod ||
      (linkedExp.bankAccountId === 'acc-cash' ? 'Cash' : config.defaultPaymentMethod || 'UPI');
    return {
      monthKey: safeYm,
      consumerNumber: config.consumerNumber,
      amount: Math.max(0, Number(linkedExp.amount || 0)),
      dueDate,
      dueDay: extractDayFromDate(dueDate, config.dueDay),
      status,
      hasMonthRecord: true,
      paymentDate: status === 'paid' ? linkedExp.date : undefined,
      paymentMethod,
      bankAccountId: resolveAccountIdForExpense(
        db.bankAccounts,
        paymentMethod,
        linkedExp.bankAccountId
      ),
      notes: linkedExp.notes || '',
      expenseId: linkedExp.id,
      updatedAt: linkedExp.updatedAt,
    };
  }

  // Fresh billing month — no monthly record exists yet, starts at ₹0 with remembered consumer number
  return {
    monthKey: safeYm,
    consumerNumber: config.consumerNumber,
    amount: 0,
    dueDate: buildMonthDueDate(safeYm, config.dueDay),
    dueDay: config.dueDay,
    status: 'pending',
    hasMonthRecord: false,
    paymentDate: undefined,
    paymentMethod: config.defaultPaymentMethod,
    bankAccountId: config.defaultBankAccountId,
    notes: '',
    expenseId: undefined,
  };
}

export function getBescomHistory(db: FamilyFinanceDB): BescomMonthRecord[] {
  const monthKeys = new Set<string>();
  for (const r of db.recurringReminders || []) {
    if (r.id.startsWith(BESCOM_REMINDER_PREFIX)) {
      const m = r.id.slice(BESCOM_REMINDER_PREFIX.length);
      if (/^\d{4}-\d{2}$/.test(m)) monthKeys.add(m);
    }
  }
  for (const e of db.expenses || []) {
    if (isBescomExpenseRecord(e)) {
      const m =
        e.id.startsWith(BESCOM_EXPENSE_PREFIX)
          ? e.id.slice(BESCOM_EXPENSE_PREFIX.length)
          : (e.dueDate || e.date || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(m)) monthKeys.add(m);
    }
  }
  return Array.from(monthKeys)
    .sort((a, b) => b.localeCompare(a))
    .map((m) => getBescomMonthState(db, m));
}
