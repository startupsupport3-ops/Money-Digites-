import {
  AdminSettings,
  BankAccount,
  Category,
  ClockStyle,
  DashboardCardStyle,
  DashboardCardsVisibility,
  DashboardHomeSectionId,
  FamilyFinanceDB,
  RentalHouse,
  RentalMonthlySnapshot,
  UserHomeCustomization,
} from '../types/finance';
import { getISTTimestamp } from './dateIST';
import { mergeBrandingWithDefaults } from './branding';
import { isChittiBankDebitEntry, normalizeChittiRecord } from './chittiFinance';

export const DEFAULT_BUSINESS_CATEGORIES: string[] = [
  'Personal Business',
];

export const DEFAULT_HOUSEHOLD_CATEGORIES: Category[] = [
  { id: 'cat-tuition', name: 'Tuition fees', color: '#4F46E5', iconName: 'BookOpen', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-school', name: 'School Fees', color: '#0284C7', iconName: 'GraduationCap', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-meal', name: 'Meal fees', color: '#F59E0B', iconName: 'Utensils', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-milk', name: 'Milk', color: '#0EA5E9', iconName: 'Droplet', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-groceries', name: 'Groceries', color: '#16A34A', iconName: 'ShoppingCart', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-vegetables', name: 'Vegetables', color: '#22C55E', iconName: 'Salad', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-lpg', name: 'LPG', color: '#EA580C', iconName: 'Flame', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-bakery', name: 'Bakery bill', color: '#D97706', iconName: 'Coffee', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-water', name: 'Water', color: '#06B6D4', iconName: 'Droplets', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-medical', name: 'Medical', color: '#EC4899', iconName: 'Heart', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-petrol', name: 'Petrol', color: '#F97316', iconName: 'Fuel', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-transport', name: 'Transport', color: '#6366F1', iconName: 'Car', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-mobile-recharge', name: 'Mobile Recharge', color: '#8B5CF6', iconName: 'Smartphone', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-internet', name: 'Internet', color: '#3B82F6', iconName: 'Wifi', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-shopping', name: 'Shopping', color: '#DB2777', iconName: 'ShoppingBag', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-festivals', name: 'Festivals', color: '#A855F7', iconName: 'Sparkles', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-family-expenses', name: 'Family Expenses', color: '#14B8A6', iconName: 'Users', isHouseholdExpense: true, isEnabled: true },
  { id: 'cat-business-expenses', name: 'Business Expenses', color: '#0F766E', iconName: 'Briefcase', isHouseholdExpense: false, isEnabled: true },
  { id: 'cat-other-expense', name: 'Other Expenses', color: '#64748B', iconName: 'Receipt', isHouseholdExpense: true, isEnabled: true },
];

export const SIMPLIFIED_HOME_VERSION = 3;

export const MAIN_DASHBOARD_SECTION_IDS: DashboardHomeSectionId[] = [
  'availableBalance',
  'bankBalances',
  'cashBalance',
  'familyIncome',
  'totalExpenses',
  'chittiSummary',
  'monthlyExpenseLimit',
  'rentalHouses',
  'moneyGivenSummary',
  'moneyTakenSummary',
];

export const OPTIONAL_DASHBOARD_SECTION_IDS: DashboardHomeSectionId[] = [
  'loansSummary',
  'goldSummary',
  'businessFinance',
  'vehicleManager',
  'savingsSummary',
  'monthlyGraph',
  'pendingPayments',
  'upcomingBills',
  'recentTransactions',
];

export const DEFAULT_DASHBOARD_SECTION_ORDER: DashboardHomeSectionId[] = [
  ...MAIN_DASHBOARD_SECTION_IDS,
  ...OPTIONAL_DASHBOARD_SECTION_IDS,
];

export const HOME_CUSTOMIZATION_SECTIONS: {
  id: DashboardHomeSectionId;
  group: 'main' | 'optional';
  label: string;
  description: string;
}[] = [
  {
    id: 'availableBalance',
    group: 'main',
    label: 'Available Balance',
    description: 'Combined live balance across active banks & cash wallet',
  },
  {
    id: 'bankBalances',
    group: 'main',
    label: 'Total Bank Balance',
    description: 'Combined bank balance across linked bank accounts',
  },
  {
    id: 'cashBalance',
    group: 'main',
    label: 'Cash in Hand',
    description: 'Physical cash wallet balance',
  },
  {
    id: 'familyIncome',
    group: 'main',
    label: 'Total Income',
    description: 'Received income inflows for the active month',
  },
  {
    id: 'totalExpenses',
    group: 'main',
    label: 'Total Expenses',
    description: 'Recorded expenses for the active month',
  },
  {
    id: 'chittiSummary',
    group: 'main',
    label: 'Chitty',
    description: 'Active Chitty groups, contributions & remaining summary',
  },
  {
    id: 'monthlyExpenseLimit',
    group: 'main',
    label: 'Monthly Budget',
    description: 'Monthly limit, used amount & remaining amount',
  },
  {
    id: 'rentalHouses',
    group: 'main',
    label: 'House Rent',
    description: 'Rental properties, rent received & pending status',
  },
  {
    id: 'moneyGivenSummary',
    group: 'main',
    label: 'Money Given',
    description: 'Outstanding money lent to collect',
  },
  {
    id: 'moneyTakenSummary',
    group: 'main',
    label: 'Money Taken',
    description: 'Outstanding borrowed money to repay',
  },
  {
    id: 'loansSummary',
    group: 'optional',
    label: 'Loans',
    description: 'Outstanding loans & next EMI due date',
  },
  {
    id: 'goldSummary',
    group: 'optional',
    label: 'Gold',
    description: 'Gold savings goals, total grams held & estimated value',
  },
  {
    id: 'businessFinance',
    group: 'optional',
    label: 'Business Finance',
    description: 'Business gross sales, net profit & settlements',
  },
  {
    id: 'vehicleManager',
    group: 'optional',
    label: 'Vehicle Kilometres',
    description: 'Driven km & latest odometer reading',
  },
  {
    id: 'savingsSummary',
    group: 'optional',
    label: 'Savings Goals',
    description: 'Family savings progress & active goals',
  },
  {
    id: 'monthlyGraph',
    group: 'optional',
    label: 'Monthly Graph',
    description: 'Income vs Expenses charts & category analysis',
  },
  {
    id: 'pendingPayments',
    group: 'optional',
    label: 'Pending Payments',
    description: 'Unpaid expenses & pending payment reminders',
  },
  {
    id: 'upcomingBills',
    group: 'optional',
    label: 'Upcoming Bills',
    description: 'Due soon rent, BESCOM, EMIs & subscriptions',
  },
  {
    id: 'recentTransactions',
    group: 'optional',
    label: 'Recent Transactions',
    description: 'Latest 5 transactions feed',
  },
];

export const DEFAULT_DASHBOARD_CARDS: DashboardCardsVisibility = {
  availableBalance: true,
  totalExpenses: true,
  familyIncome: true,
  bankBalances: true,
  cashBalance: true,
  monthlyExpenseLimit: true,
  chittiSummary: true,
  rentalHouses: true,
  moneyGivenSummary: true,
  moneyTakenSummary: true,
  recentTransactions: true,
  businessFinance: false,
  homeElectricity: false,
  rentalBescom: false,
  tuitionFees: false,
  schoolFees: false,
  mealFees: false,
  milk: false,
  groceries: false,
  bakery: false,
  otherExpenses: false,
  loansSummary: false,
  savingsSummary: false,
  goldSummary: false,
  remindersSummary: false,
  reportsSummary: false,
  vehicleManager: false,
  monthlyGraph: false,
  pendingPayments: false,
  upcomingBills: false,
  simplifiedHomeVersion: SIMPLIFIED_HOME_VERSION,
  sectionOrder: DEFAULT_DASHBOARD_SECTION_ORDER,
  priorityCards: [],
};

export function createDefaultHomePreferencesState(): {
  cards: Partial<Record<DashboardHomeSectionId, boolean>>;
  sectionOrder: DashboardHomeSectionId[];
  priorityCards: DashboardHomeSectionId[];
  simplifiedHomeVersion: number;
} {
  const cards: Partial<Record<DashboardHomeSectionId, boolean>> = {};
  for (const sec of HOME_CUSTOMIZATION_SECTIONS) {
    cards[sec.id] = sec.group === 'main' || sec.id === 'recentTransactions';
  }
  return {
    cards,
    sectionOrder: [...DEFAULT_DASHBOARD_SECTION_ORDER],
    priorityCards: [],
    simplifiedHomeVersion: SIMPLIFIED_HOME_VERSION,
  };
}

export function normalizeDashboardSectionOrder(order?: string[] | null): DashboardHomeSectionId[] {
  const validSet = new Set<DashboardHomeSectionId>(DEFAULT_DASHBOARD_SECTION_ORDER);
  const result: DashboardHomeSectionId[] = [];
  if (Array.isArray(order)) {
    for (const item of order) {
      if (validSet.has(item as DashboardHomeSectionId) && !result.includes(item as DashboardHomeSectionId)) {
        result.push(item as DashboardHomeSectionId);
      }
    }
  }
  for (const fallback of DEFAULT_DASHBOARD_SECTION_ORDER) {
    if (!result.includes(fallback)) result.push(fallback);
  }
  return result;
}

export function normalizePriorityCards(cards?: string[] | null): DashboardHomeSectionId[] {
  const validSet = new Set<DashboardHomeSectionId>(DEFAULT_DASHBOARD_SECTION_ORDER);
  const result: DashboardHomeSectionId[] = [];
  if (Array.isArray(cards)) {
    for (const item of cards) {
      if (validSet.has(item as DashboardHomeSectionId) && !result.includes(item as DashboardHomeSectionId)) {
        result.push(item as DashboardHomeSectionId);
      }
    }
  }
  return result;
}

export function resolveUserHomePreferences(
  settings?: AdminSettings | null,
  userId?: string | null
): {
  cards: DashboardCardsVisibility;
  sectionOrder: DashboardHomeSectionId[];
  priorityCards: DashboardHomeSectionId[];
  cardStyle: DashboardCardStyle;
  clockStyle: ClockStyle;
  showSmartInsights: boolean;
} {
  const rawBase = settings?.dashboardCards;
  const isBaseV2 = Number(rawBase?.simplifiedHomeVersion || 0) >= SIMPLIFIED_HOME_VERSION;

  const baseCards: DashboardCardsVisibility = isBaseV2
    ? {
        ...DEFAULT_DASHBOARD_CARDS,
        ...(rawBase || {}),
      }
    : {
        ...DEFAULT_DASHBOARD_CARDS,
        perUserCustomizations: rawBase?.perUserCustomizations,
      };

  const cleanUid = userId ? String(userId).trim() : '';
  const rawUserCustom: UserHomeCustomization | undefined =
    cleanUid && rawBase?.perUserCustomizations
      ? rawBase.perUserCustomizations[cleanUid]
      : undefined;

  const isUserCustomV2 =
    rawUserCustom &&
    (Number(rawUserCustom.simplifiedHomeVersion || 0) >= SIMPLIFIED_HOME_VERSION || isBaseV2);

  const mergedCards: DashboardCardsVisibility = {
    ...baseCards,
    ...(isUserCustomV2 && rawUserCustom?.cards ? rawUserCustom.cards : {}),
  };
  const sectionOrder = normalizeDashboardSectionOrder(
    (isUserCustomV2 ? rawUserCustom?.sectionOrder : undefined) || baseCards.sectionOrder
  );
  const priorityCards = normalizePriorityCards(
    (isUserCustomV2 && rawUserCustom?.priorityCards ? rawUserCustom.priorityCards : undefined) ||
      baseCards.priorityCards
  );
  const cardStyle: DashboardCardStyle =
    (isUserCustomV2 ? rawUserCustom?.cardStyle : undefined) ||
    baseCards.cardStyle ||
    'aurora_glass';
  const clockStyle: ClockStyle =
    (isUserCustomV2 ? rawUserCustom?.clockStyle : undefined) ||
    baseCards.clockStyle ||
    'emerald_inr';
  const showSmartInsights =
    (isUserCustomV2 && typeof rawUserCustom?.showSmartInsights === 'boolean'
      ? rawUserCustom.showSmartInsights
      : typeof baseCards.showSmartInsights === 'boolean'
        ? baseCards.showSmartInsights
        : true);

  mergedCards.sectionOrder = sectionOrder;
  mergedCards.priorityCards = priorityCards;
  mergedCards.cardStyle = cardStyle;
  mergedCards.clockStyle = clockStyle;
  mergedCards.showSmartInsights = showSmartInsights;
  return { cards: mergedCards, sectionOrder, priorityCards, cardStyle, clockStyle, showSmartInsights };
}

export function mergeUserHomePreferences(
  existingCards: DashboardCardsVisibility | undefined,
  userId: string | null | undefined,
  nextPrefs: {
    cards?: Partial<Record<DashboardHomeSectionId, boolean>>;
    sectionOrder?: DashboardHomeSectionId[];
    priorityCards?: DashboardHomeSectionId[];
    simplifiedHomeVersion?: number;
    cardStyle?: DashboardCardStyle;
    clockStyle?: ClockStyle;
    showSmartInsights?: boolean;
  }
): DashboardCardsVisibility {
  const isExistingV2 =
    Number(existingCards?.simplifiedHomeVersion || 0) >= SIMPLIFIED_HOME_VERSION;
  const base: DashboardCardsVisibility = isExistingV2
    ? {
        ...DEFAULT_DASHBOARD_CARDS,
        ...(existingCards || {}),
      }
    : {
        ...DEFAULT_DASHBOARD_CARDS,
        perUserCustomizations: existingCards?.perUserCustomizations,
        simplifiedHomeVersion: SIMPLIFIED_HOME_VERSION,
      };

  const cleanUid = userId ? String(userId).trim() : '';
  const prevUserEntry = (cleanUid && base.perUserCustomizations?.[cleanUid]) || {};
  const nextOrder = nextPrefs.sectionOrder
    ? normalizeDashboardSectionOrder(nextPrefs.sectionOrder)
    : normalizeDashboardSectionOrder(prevUserEntry.sectionOrder || base.sectionOrder);
  const nextPriority = nextPrefs.priorityCards
    ? normalizePriorityCards(nextPrefs.priorityCards)
    : normalizePriorityCards(prevUserEntry.priorityCards || base.priorityCards);
  const nextCardStyle: DashboardCardStyle =
    nextPrefs.cardStyle || prevUserEntry.cardStyle || base.cardStyle || 'aurora_glass';
  const nextClockStyle: ClockStyle =
    nextPrefs.clockStyle || prevUserEntry.clockStyle || base.clockStyle || 'emerald_inr';
  const nextShowInsights =
    typeof nextPrefs.showSmartInsights === 'boolean'
      ? nextPrefs.showSmartInsights
      : typeof prevUserEntry.showSmartInsights === 'boolean'
        ? prevUserEntry.showSmartInsights
        : typeof base.showSmartInsights === 'boolean'
          ? base.showSmartInsights
          : true;

  if (cleanUid) {
    const existingPerUser = base.perUserCustomizations || {};
    return {
      ...base,
      simplifiedHomeVersion: SIMPLIFIED_HOME_VERSION,
      perUserCustomizations: {
        ...existingPerUser,
        [cleanUid]: {
          cards: {
            ...(prevUserEntry.cards || {}),
            ...(nextPrefs.cards || {}),
          },
          sectionOrder: nextOrder,
          priorityCards: nextPriority,
          cardStyle: nextCardStyle,
          clockStyle: nextClockStyle,
          showSmartInsights: nextShowInsights,
          simplifiedHomeVersion: SIMPLIFIED_HOME_VERSION,
        },
      },
    };
  }

  return {
    ...base,
    ...(nextPrefs.cards || {}),
    simplifiedHomeVersion: SIMPLIFIED_HOME_VERSION,
    sectionOrder: nextOrder,
    priorityCards: nextPriority,
    cardStyle: nextCardStyle,
    clockStyle: nextClockStyle,
    showSmartInsights: nextShowInsights,
  };
}

export function readLocalUserHomePreferences(
  userId?: string | null
): UserHomeCustomization | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const cleanUid = (userId ? String(userId).trim() : '') || 'default';
  try {
    const raw = window.localStorage.getItem(`kutumba_home_prefs_${cleanUid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserHomeCustomization;
    if (!parsed || typeof parsed !== 'object') return null;
    if (Number(parsed.simplifiedHomeVersion || 0) < SIMPLIFIED_HOME_VERSION) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeLocalUserHomePreferences(
  userId: string | null | undefined,
  prefs: UserHomeCustomization
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const cleanUid = (userId ? String(userId).trim() : '') || 'default';
  try {
    const payload: UserHomeCustomization = {
      ...prefs,
      simplifiedHomeVersion: SIMPLIFIED_HOME_VERSION,
    };
    window.localStorage.setItem(`kutumba_home_prefs_${cleanUid}`, JSON.stringify(payload));
    window.dispatchEvent(new CustomEvent('kutumba-home-prefs-updated', { detail: { userId: cleanUid } }));
  } catch {
    // Ignore storage quota / private mode errors cleanly
  }
}

export function resolveEffectiveHomePreferences(
  settings?: AdminSettings | null,
  userId?: string | null
): {
  cards: DashboardCardsVisibility;
  sectionOrder: DashboardHomeSectionId[];
  priorityCards: DashboardHomeSectionId[];
  cardStyle: DashboardCardStyle;
  clockStyle: ClockStyle;
  showSmartInsights: boolean;
} {
  const cloudResolved = resolveUserHomePreferences(settings, userId);
  const local = readLocalUserHomePreferences(userId);
  if (!local) return cloudResolved;
  const sectionOrder = local.sectionOrder
    ? normalizeDashboardSectionOrder(local.sectionOrder)
    : cloudResolved.sectionOrder;
  const priorityCards = Array.isArray(local.priorityCards)
    ? normalizePriorityCards(local.priorityCards)
    : cloudResolved.priorityCards;
  const cardStyle = local.cardStyle || cloudResolved.cardStyle || 'aurora_glass';
  const clockStyle = local.clockStyle || cloudResolved.clockStyle || 'emerald_inr';
  const showSmartInsights =
    typeof local.showSmartInsights === 'boolean'
      ? local.showSmartInsights
      : cloudResolved.showSmartInsights;
  return {
    cards: {
      ...cloudResolved.cards,
      ...(local.cards || {}),
      sectionOrder,
      priorityCards,
      cardStyle,
      clockStyle,
      showSmartInsights,
    },
    sectionOrder,
    priorityCards,
    cardStyle,
    clockStyle,
    showSmartInsights,
  };
}

/**
 * Compute all recorded ledger credits and debits for a given bank or cash account
 * across every module so Opening + Credits - Debits stays mathematically consistent.
 */
export function computeRawAccountFlows(
  db: FamilyFinanceDB,
  accountId: string
): { credits: number; debits: number } {
  let credits = 0;
  let debits = 0;

  for (const inc of db.incomes || []) {
    if (inc.bankAccountId === accountId && inc.incomeStatus !== 'expected') {
      credits += Number(inc.amount || 0);
    }
  }

  for (const exp of db.expenses || []) {
    if (exp.bankAccountId === accountId && exp.paymentStatus === 'paid') {
      debits += Number(exp.amount || 0);
    }
  }

  for (const tr of db.bankTransfers || []) {
    const amt = Number(tr.amount || 0);
    if (amt <= 0) continue;
    if (tr.toAccountId === accountId) credits += amt;
    if (tr.fromAccountId === accountId) debits += amt;
  }

  for (const biz of db.businessRecords || []) {
    if (biz.bankAccountId !== accountId) continue;
    if (biz.entryType === 'expense') {
      if (biz.paymentStatus !== 'pending') {
        const paidOut =
          Number(biz.advertisingExpenses || 0) +
          Number(biz.groceryDeductions || 0) +
          Number(biz.otherExpenses || 0) +
          (biz.customFields || [])
            .filter((cf) => cf.type === 'deduction')
            .reduce((s, cf) => s + Number(cf.amount || 0), 0);
        debits += paidOut;
      }
    } else if (Number(biz.actualBankReceived || 0) > 0) {
      credits += Number(biz.actualBankReceived || 0);
    }
  }

  for (const loan of db.loans || []) {
    for (const lp of loan.paymentHistory || []) {
      if (lp.bankAccountId === accountId) {
        debits += Number(lp.amount || 0);
      }
    }
  }

  for (const mg of db.moneyGiven || []) {
    const isBorrowed = mg.direction === 'borrowed';
    if (mg.affectAccountOnCreate && mg.linkedAccountId === accountId) {
      if (isBorrowed) {
        credits += Number(mg.amountGiven || 0);
      } else {
        debits += Number(mg.amountGiven || 0);
      }
    }
    for (const rh of mg.returnHistory || []) {
      if (rh.bankAccountId === accountId) {
        if (isBorrowed) {
          debits += Number(rh.amount || 0);
        } else {
          credits += Number(rh.amount || 0);
        }
      }
    }
  }

  for (const sav of db.savingsGoals || []) {
    for (const dep of sav.depositHistory || []) {
      if (dep.bankAccountId === accountId && dep.deductFromAccount) {
        if (dep.entryType === 'withdrawal') {
          credits += Number(dep.amount || 0);
        } else {
          debits += Number(dep.amount || 0);
        }
      }
    }
  }

  for (const ccp of db.creditCardPayments || []) {
    if (ccp.bankAccountId === accountId && Number(ccp.amount || 0) > 0) {
      debits += Number(ccp.amount || 0);
    }
  }

  for (const house of db.rentalHouses || []) {
    for (const ph of house.paymentHistory || []) {
      if (ph.bankAccountId === accountId && ph.type === 'bescom' && (ph as any).deductFromAccount) {
        debits += Number(ph.amount || 0);
      }
    }
  }

  for (const chitti of db.chittis || []) {
    for (const cp of chitti.paymentHistory || []) {
      if (isChittiBankDebitEntry(cp) && cp.bankAccountId === accountId) {
        debits += Number(cp.amountPaid || 0);
      }
    }
  }

  for (const rl of db.rentLeaseEntries || []) {
    if (rl.status !== 'pending' && rl.bankAccountId === accountId) {
      const amt = Number(rl.amount || 0);
      if (rl.entryType === 'rent_received' || rl.entryType === 'lease_received') {
        credits += amt;
      } else {
        debits += amt;
      }
    }
  }

  return { credits, debits };
}

/**
 * Safely upgrades any existing FamilyFinanceDB snapshot additively without
 * ever resetting, clearing, or altering user balances or historical records.
 */
export function ensureDbMigrations(rawDb: FamilyFinanceDB): FamilyFinanceDB {
  const nowIST = getISTTimestamp();
  const db: FamilyFinanceDB = JSON.parse(JSON.stringify(rawDb));

  db.version = Math.max(2, Number(db.version || 1));
  db.bankAccounts = Array.isArray(db.bankAccounts) ? db.bankAccounts : [];
  db.bankTransfers = Array.isArray(db.bankTransfers) ? db.bankTransfers : [];
  db.rentalHouses = Array.isArray(db.rentalHouses) ? db.rentalHouses : [];
  db.rentLeaseEntries = Array.isArray(db.rentLeaseEntries) ? db.rentLeaseEntries : [];
  db.incomes = Array.isArray(db.incomes) ? db.incomes : [];
  db.expenses = Array.isArray(db.expenses) ? db.expenses : [];
  db.recurringReminders = Array.isArray(db.recurringReminders) ? db.recurringReminders : [];
  db.businessRecords = Array.isArray(db.businessRecords) ? db.businessRecords : [];
  db.businessProfiles = Array.isArray(db.businessProfiles) ? db.businessProfiles : [];
  db.businessParties = Array.isArray(db.businessParties) ? db.businessParties : [];
  db.businessInventory = Array.isArray(db.businessInventory) ? db.businessInventory : [];
  db.savingsGoals = Array.isArray(db.savingsGoals) ? db.savingsGoals : [];
  db.loans = Array.isArray(db.loans) ? db.loans : [];
  db.moneyGiven = Array.isArray(db.moneyGiven) ? db.moneyGiven : [];
  db.creditCards = Array.isArray(db.creditCards) ? db.creditCards : [];
  db.creditCardTransactions = Array.isArray(db.creditCardTransactions) ? db.creditCardTransactions : [];
  db.creditCardPayments = Array.isArray(db.creditCardPayments) ? db.creditCardPayments : [];
  db.budgets = Array.isArray(db.budgets) ? db.budgets : [];
  db.vehicles = Array.isArray(db.vehicles) ? db.vehicles : [];
  db.vehicleTrips = Array.isArray(db.vehicleTrips)
    ? db.vehicleTrips.map((t) => {
        if (!t.time && typeof t.gpsRouteSummary === 'string' && t.gpsRouteSummary.startsWith('odo_time:')) {
          const extracted = t.gpsRouteSummary.slice(9).trim();
          return extracted ? { ...t, time: extracted } : t;
        }
        return t;
      })
    : [];
  db.vehicleFuelLogs = Array.isArray(db.vehicleFuelLogs) ? db.vehicleFuelLogs : [];
  db.vehicleMaintenanceLogs = Array.isArray(db.vehicleMaintenanceLogs)
    ? db.vehicleMaintenanceLogs
    : [];
  db.vehicleServiceSchedules = Array.isArray(db.vehicleServiceSchedules)
    ? db.vehicleServiceSchedules
    : [];
  db.vehicleDocuments = Array.isArray(db.vehicleDocuments) ? db.vehicleDocuments : [];
  db.chittis = Array.isArray(db.chittis)
    ? db.chittis.map((c) => normalizeChittiRecord(c))
    : [];
  db.categories = Array.isArray(db.categories) ? db.categories : [];
  db.auditLogs = Array.isArray(db.auditLogs) ? db.auditLogs : [];

  // 1. Settings additive defaults
  const mergedBranding = mergeBrandingWithDefaults(db.settings?.branding, db.settings?.appTitle);
  const existingBizCats = Array.isArray(db.settings?.businessCategories)
    ? db.settings.businessCategories.map((c) => String(c).trim()).filter(Boolean)
    : [];
  const discoveredBizCats = db.businessRecords
    .map((b) => b.sourceName)
    .filter((s): s is string => Boolean(s && s.trim()));
  const baseBizSeed =
    existingBizCats.length > 0 || discoveredBizCats.length > 0
      ? []
      : [...DEFAULT_BUSINESS_CATEGORIES];
  const businessCategories = Array.from(
    new Set([...baseBizSeed, ...existingBizCats, ...discoveredBizCats])
  );

  const existingBizNames = Array.isArray(db.settings?.businessNames)
    ? db.settings.businessNames
    : [];
  const discoveredBizNames = [
    ...db.businessRecords.map((b) => b.businessName),
    ...db.businessProfiles.map((p) => p.name),
  ].filter((s): s is string => Boolean(s && s.trim()));
  const businessNames = Array.from(
    new Set(['Primary Business', ...existingBizNames, ...discoveredBizNames])
  );

  // Additive default BusinessProfile if records exist or Primary Business needs one
  if (db.businessProfiles.length === 0 && businessNames.length > 0) {
    const hasDeliveryRecords = db.businessRecords.some((r) =>
      /swiggy|zomato|ownly/i.test(String(r.sourceName || ''))
    );
    db.businessProfiles = businessNames.map((bName, i) => ({
      id: i === 0 ? 'biz-primary' : `biz-${i + 1}`,
      name: bName,
      industryType: hasDeliveryRecords ? 'restaurant_cloud_kitchen' : 'custom',
      usesOnlineDeliveryPlatforms: hasDeliveryRecords,
      active: true,
      updatedAt: nowIST,
    }));
  }

  const rawMembers = Array.isArray(db.settings?.familyMembers) && db.settings.familyMembers.length > 0
    ? db.settings.familyMembers
    : [{ id: 'member-primary', name: 'Family Admin', role: 'Admin', isPrimaryOwner: true }];

  const normalizedMembers = rawMembers.map((m, idx) => ({
    ...m,
    isPrimaryOwner:
      m.isPrimaryOwner ?? (idx === 0 || ['admin', 'owner'].includes(String(m.role || '').toLowerCase())),
  }));

  db.settings = {
    ...db.settings,
    appTitle: mergedBranding.appName,
    branding: mergedBranding,
    modules: {
      credits: db.settings?.modules?.credits ?? true,
      business: db.settings?.modules?.business ?? true,
      savings: db.settings?.modules?.savings ?? true,
      loans: db.settings?.modules?.loans ?? true,
      moneyGiven: db.settings?.modules?.moneyGiven ?? true,
      rentalHouses: db.settings?.modules?.rentalHouses ?? true,
      bankAccounts: db.settings?.modules?.bankAccounts ?? true,
      reports: db.settings?.modules?.reports ?? true,
      creditCards: db.settings?.modules?.creditCards ?? true,
      budgets: db.settings?.modules?.budgets ?? true,
      calendar: db.settings?.modules?.calendar ?? true,
      aiCoach: db.settings?.modules?.aiCoach ?? true,
      vehicles: db.settings?.modules?.vehicles ?? true,
      chitti: db.settings?.modules?.chitti ?? true,
    },
    dashboardCards: {
      ...DEFAULT_DASHBOARD_CARDS,
      ...(db.settings?.dashboardCards || {}),
    },
    businessCategories,
    businessNames,
    deletedCategoryIds: Array.isArray(db.settings?.deletedCategoryIds)
      ? db.settings.deletedCategoryIds.map((id) => String(id))
      : [],
    workspaceMode: db.settings?.workspaceMode === 'family' ? 'family' : 'personal',
    themeAccent: db.settings?.themeAccent || 'emerald',
    language: db.settings?.language || 'en',
    familyMembers: normalizedMembers,
    activeMemberName: db.settings?.activeMemberName || normalizedMembers[0]?.name || 'Family Admin',
    aiCoachFeedback: Array.isArray(db.settings?.aiCoachFeedback) ? db.settings.aiCoachFeedback : [],
    vehicleSettings: db.settings?.vehicleSettings ? { ...db.settings.vehicleSettings } : undefined,
  };

  // 2. Ensure Cash account exists additively (preserving all existing bank accounts)
  if (!db.bankAccounts.some((a) => a.id === 'acc-cash' || a.accountType === 'cash')) {
    const cashAcc: BankAccount = {
      id: 'acc-cash',
      name: 'Cash in Hand',
      accountType: 'cash',
      accountSubtype: 'Cash',
      accountStatus: 'Active',
      accountNumberMask: 'CASH WALLET',
      openingBalance: 0,
      currentBalance: 0,
      allowOverdraft: false,
      notes: 'Physical family cash wallet',
      reconciliationHistory: [],
      updatedAt: nowIST,
    };
    db.bankAccounts.push(cashAcc);
  }

  // 3. Ensure each account has accountType, openingBalance (preserving currentBalance), and reconciliationHistory
  db.bankAccounts = db.bankAccounts.map((acc) => {
    const isCash = acc.id === 'acc-cash' || acc.accountType === 'cash';
    const nextAcc: BankAccount = {
      ...acc,
      accountType: acc.accountType || (isCash ? 'cash' : 'bank'),
      accountSubtype: acc.accountSubtype || (isCash ? 'Cash' : 'Savings'),
      accountStatus: acc.accountStatus || 'Active',
      allowOverdraft: Boolean(acc.allowOverdraft ?? false),
      reconciliationHistory: Array.isArray(acc.reconciliationHistory)
        ? acc.reconciliationHistory
        : [],
    };
    if (typeof nextAcc.openingBalance !== 'number' || Number.isNaN(nextAcc.openingBalance)) {
      const { credits, debits } = computeRawAccountFlows(db, nextAcc.id);
      nextAcc.openingBalance = Number(nextAcc.currentBalance || 0) - credits + debits;
    }
    return nextAcc;
  });

  // 4. Additively ensure household expense categories exist without touching deleted or existing categories
  const deletedCatSet = new Set(
    (db.settings?.deletedCategoryIds || []).map((id) => String(id).toLowerCase())
  );
  const existingCatIds = new Set(db.categories.map((c) => c.id.toLowerCase()));
  const existingCatNames = new Set(db.categories.map((c) => c.name.trim().toLowerCase()));
  const semanticCategoryMatch = (defCat: Category): boolean => {
    if (deletedCatSet.has(defCat.id.toLowerCase())) return true;
    if (existingCatIds.has(defCat.id.toLowerCase())) return true;
    const defLower = defCat.name.trim().toLowerCase();
    if (existingCatNames.has(defLower)) return true;
    for (const existingName of existingCatNames) {
      if (defLower === 'medical' && existingName.includes('medical')) return true;
      if (defLower === 'transport' && existingName.includes('transport')) return true;
      if (defLower === 'other expenses' && existingName.includes('other')) return true;
      if (defLower === 'meal fees' && existingName.includes('meal')) return true;
    }
    return false;
  };

  for (const defCat of DEFAULT_HOUSEHOLD_CATEGORIES) {
    if (!semanticCategoryMatch(defCat)) {
      db.categories.push({ ...defCat });
      existingCatIds.add(defCat.id.toLowerCase());
      existingCatNames.add(defCat.name.trim().toLowerCase());
    }
  }

  // 5. Ensure per-month rental snapshots exist for any months already referenced in paymentHistory or current state
  db.rentalHouses = db.rentalHouses.map((house: RentalHouse) => {
    const monthlyRecords: Record<string, RentalMonthlySnapshot> = {
      ...(house.monthlyRecords || {}),
    };

    for (const ph of house.paymentHistory || []) {
      const mKey = ph.monthKey || (ph.date ? ph.date.slice(0, 7) : '');
      if (!mKey || !/^\d{4}-\d{2}$/.test(mKey)) continue;
      if (!monthlyRecords[mKey]) {
        monthlyRecords[mKey] = {
          monthKey: mKey,
          monthlyRent: Number(house.monthlyRent || 0),
          rentReceivedAmount: ph.type === 'rent' ? Number(ph.amount || 0) : 0,
          rentStatus: ph.type === 'rent' ? 'received' : 'pending',
          rentPaymentDate: ph.type === 'rent' ? ph.date : undefined,
          bescomAmount: ph.type === 'bescom' ? Number(ph.amount || 0) : Number(house.bescomAmount || 0),
          bescomStatus: ph.type === 'bescom' ? 'paid' : 'unpaid',
          bescomPaymentDate: ph.type === 'bescom' ? ph.date : undefined,
          bescomBankAccountId: ph.type === 'bescom' ? ph.bankAccountId : undefined,
          otherCharges: Number(house.otherCharges || 0),
          otherChargesNotes: house.otherChargesNotes || '',
          updatedAt: house.updatedAt,
        };
      }
    }

    const legacyMonth =
      house.rentPaymentDate?.slice(0, 7) ||
      house.bescomDueDate?.slice(0, 7) ||
      '2026-11';
    if (/^\d{4}-\d{2}$/.test(legacyMonth) && !house.monthlyRecords?.[legacyMonth]) {
      const existingSnap = monthlyRecords[legacyMonth];
      monthlyRecords[legacyMonth] = {
        monthKey: legacyMonth,
        monthlyRent: Number(house.monthlyRent || 0),
        rentReceivedAmount:
          house.rentStatus === 'received'
            ? Number(house.monthlyRent || 0)
            : existingSnap?.rentReceivedAmount || 0,
        rentStatus: house.rentStatus || existingSnap?.rentStatus || 'pending',
        rentPaymentDate: house.rentPaymentDate || existingSnap?.rentPaymentDate,
        bescomAmount: Number(house.bescomAmount || 0),
        bescomStatus: house.bescomStatus || existingSnap?.bescomStatus || 'unpaid',
        bescomPaymentDate: house.bescomPaymentDate || existingSnap?.bescomPaymentDate,
        bescomBankAccountId: existingSnap?.bescomBankAccountId,
        otherCharges: Number(house.otherCharges ?? existingSnap?.otherCharges ?? 0),
        otherChargesNotes: house.otherChargesNotes ?? existingSnap?.otherChargesNotes ?? '',
        updatedAt: house.updatedAt,
      };
    }

    return {
      ...house,
      otherCharges: Number(house.otherCharges || 0),
      monthlyRecords,
    };
  });

  // 6. Normalize SavingsGoal depositHistory
  db.savingsGoals = db.savingsGoals.map((goal) => ({
    ...goal,
    depositHistory: Array.isArray(goal.depositHistory) ? goal.depositHistory : [],
  }));

  return db;
}
