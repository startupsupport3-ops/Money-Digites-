import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import {
  formatINR,
  calculateBusinessMetrics,
  computeAvailableBalanceBreakdown,
  computeCashWalletSummary,
  getHouseForMonth,
} from '../utils/finance';
import {
  formatISTDateLabel,
  formatISTMonthLabel,
  getISTDateString,
  getISTYearMonth,
  shiftYearMonth,
} from '../utils/dateIST';
import {
  OVERALL_MONTHLY_LIMIT_CATEGORY_ID,
  OVERALL_MONTHLY_LIMIT_CATEGORY_NAME,
  applyFamilyBusinessSeparation,
  buildLatestTransactionsFeed,
  computeAllDashboardDonuts,
  computeGoldDashboardSummary,
  computeLoansDashboardSummary,
  computeMonthlyExpenseBudgetStatus,
  computeTenCategoryExpenseAnalysis,
  resolveDashboardDateRange,
  summarizeDashboardFinancialOverview,
  summarizeExpensesForRange,
} from '../utils/dashboardFilters';
import { translate } from '../utils/i18n';
import {
  DEFAULT_DASHBOARD_CARDS,
  HOME_CUSTOMIZATION_SECTIONS,
  MAIN_DASHBOARD_SECTION_IDS,
  OPTIONAL_DASHBOARD_SECTION_IDS,
  createDefaultHomePreferencesState,
  mergeUserHomePreferences,
  normalizeDashboardSectionOrder,
  resolveEffectiveHomePreferences,
  writeLocalUserHomePreferences,
} from '../utils/migrations';
import { DashboardCardStyle, DashboardCardsVisibility, DashboardHomeSectionId } from '../types/finance';
import { BreakdownData, BreakdownModal } from '../components/BreakdownModal';
import { generateProactiveAiInsights, getLocalizedInsightText } from '../utils/aiCoachEngine';
import { BankingSummaryCard } from '../components/BankingSummaryCard';
import { DashboardChartsPanel } from '../components/DashboardChartsPanel';
import { DashboardExpenseAnalysisPanel } from '../components/DashboardExpenseAnalysisPanel';
import { BankTransferModal } from '../components/BankTransferModal';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { AmountCalculator } from '../components/AmountCalculator';
import { ReferFriendModal } from '../components/ReferFriendModal';
import { BrandLogo } from '../components/BrandLogo';
import {
  Home,
  Clock,
  Plus,
  Receipt,
  Wallet,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowLeftRight,
  Briefcase,
  PiggyBank,
  CreditCard,
  Bell,
  Target,
  Car,
  Coins,
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Gauge,
  Gem,
  Star,
  Share2,
  CheckCircle2,
  Sparkles,
  Landmark,
  HandCoins,
  X,
} from 'lucide-react';
import { computeChittiSummary } from '../utils/chittiFinance';
import {
  collectVehicleAlerts,
  computeVehicleOdometerTimeline,
  computeVehicleRunningCost,
} from '../utils/vehicleFinance';

const COMPACT_OPTIONAL_GRID_SECTIONS = new Set<DashboardHomeSectionId>([
  'loansSummary',
  'goldSummary',
  'businessFinance',
  'vehicleManager',
  'savingsSummary',
  'pendingPayments',
  'upcomingBills',
]);

const BALANCE_SECTION_IDS = new Set<DashboardHomeSectionId>([
  'availableBalance',
  'bankBalances',
  'cashBalance',
]);

const MAIN_SECTION_SET = new Set<DashboardHomeSectionId>(MAIN_DASHBOARD_SECTION_IDS);
const OPTIONAL_SECTION_SET = new Set<DashboardHomeSectionId>(OPTIONAL_DASHBOARD_SECTION_IDS);

interface DashboardViewProps {
  onOpenQuickAdd: (tab?: 'expense' | 'income' | 'rent' | 'business') => void;
  onNavigateTo: (tab: any, subTab?: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onOpenQuickAdd,
  onNavigateTo,
}) => {
  const {
    db,
    branding,
    cachedLogoDataUrl,
    accountMode,
    firebaseUser,
    isAdmin,
    selectedMonth,
    selectedDate,
    setSelectedDate,
    language,
    saveBudget,
    updateSettings,
    pendingRemindersCount,
    isRecordVisible,
    canSection,
    actionError,
  } = useFinance();

  const [breakdown, setBreakdown] = useState<BreakdownData | null>(null);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [customizeCardsOpen, setCustomizeCardsOpen] = useState(false);
  const [referModalOpen, setReferModalOpen] = useState(false);
  const [performanceModalOpen, setPerformanceModalOpen] = useState(false);
  const [savingCards, setSavingCards] = useState(false);
  const [homePrefsTick, setHomePrefsTick] = useState(0);

  // Monthly Expense Budget quick editor modal (used when limit isn't configured yet)
  const [limitModalOpen, setLimitModalOpen] = useState(false);
  const [limitAmountInput, setLimitAmountInput] = useState('');
  const [limitThresholdInput, setLimitThresholdInput] = useState('80');
  const [limitScopeInput, setLimitScopeInput] = useState<'recurring' | string>('recurring');
  const [limitNotesInput, setLimitNotesInput] = useState('');
  const [limitError, setLimitError] = useState<string | null>(null);
  const [savingLimit, setSavingLimit] = useState(false);

  const todayIST = getISTDateString();

  useEffect(() => {
    const onHomePrefsUpdated = () => setHomePrefsTick((t) => t + 1);
    if (typeof window !== 'undefined') {
      window.addEventListener('kutumba-home-prefs-updated', onHomePrefsUpdated);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('kutumba-home-prefs-updated', onHomePrefsUpdated);
      }
    };
  }, []);

  const homeUserIdentity =
    firebaseUser?.uid || db?.settings?.activeMemberName || accountMode;

  const homePreferences = useMemo(
    () => resolveEffectiveHomePreferences(db?.settings, homeUserIdentity),
    [db?.settings, homeUserIdentity, homePrefsTick]
  );

  const activeRange = useMemo(() => {
    if (selectedDate) {
      return resolveDashboardDateRange('single_date', {
        referenceDateStr: todayIST,
        selectedMonth,
        customSingleDate: selectedDate,
      });
    }
    const currentYm = getISTYearMonth();
    const prevYm = shiftYearMonth(currentYm, -1);
    const preset = selectedMonth === prevYm ? 'previous_month' : 'this_month';
    return resolveDashboardDateRange(preset, {
      referenceDateStr: todayIST,
      selectedMonth: preset === 'previous_month' ? undefined : selectedMonth,
    });
  }, [todayIST, selectedMonth, selectedDate]);

  const separateBusinessFromFamily = useMemo(() => {
    if (typeof db?.settings?.onboarding?.separateBusinessFromFamily === 'boolean') {
      return db.settings.onboarding.separateBusinessFromFamily;
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('kutumba_separate_business') === 'true';
    }
    return false;
  }, [db?.settings?.onboarding?.separateBusinessFromFamily]);

  const visibleDb = useMemo(() => {
    if (!db) return null;
    const roleFiltered = {
      ...db,
      incomes: (db.incomes || []).filter(isRecordVisible),
      expenses: (db.expenses || []).filter(isRecordVisible),
      businessRecords: (db.businessRecords || []).filter(isRecordVisible),
      loans: (db.loans || []).filter(isRecordVisible),
      chittis: (db.chittis || []).filter(isRecordVisible),
      savingsGoals: (db.savingsGoals || []).filter(isRecordVisible),
      moneyGiven: (db.moneyGiven || []).filter(isRecordVisible),
      bankTransfers: (db.bankTransfers || []).filter(isRecordVisible),
      rentLeaseEntries: (db.rentLeaseEntries || []).filter(isRecordVisible),
    };
    return applyFamilyBusinessSeparation(roleFiltered, separateBusinessFromFamily);
  }, [db, isRecordVisible, separateBusinessFromFamily]);

  const activeExpenseSummary = useMemo(
    () =>
      summarizeExpensesForRange(
        visibleDb?.expenses || [],
        visibleDb?.categories || [],
        visibleDb?.bankAccounts || [],
        activeRange.fromDate,
        activeRange.toDate
      ),
    [visibleDb?.expenses, visibleDb?.categories, visibleDb?.bankAccounts, activeRange.fromDate, activeRange.toDate]
  );

  const bizMetrics = useMemo(
    () =>
      calculateBusinessMetrics(
        visibleDb?.businessRecords || [],
        activeRange.yearMonth,
        selectedDate || (activeRange.isSingleDay ? activeRange.fromDate : null)
      ),
    [visibleDb?.businessRecords, activeRange.yearMonth, activeRange.isSingleDay, activeRange.fromDate, selectedDate]
  );

  const financialOverview = useMemo(
    () =>
      visibleDb
        ? summarizeDashboardFinancialOverview(
            visibleDb,
            activeRange.fromDate,
            activeRange.toDate,
            todayIST
          )
        : null,
    [visibleDb, activeRange.fromDate, activeRange.toDate, todayIST]
  );

  const overallBudgetStatus = useMemo(
    () => (visibleDb ? computeMonthlyExpenseBudgetStatus(visibleDb, activeRange.yearMonth, 6) : null),
    [visibleDb, activeRange.yearMonth]
  );

  const loansDashboardSummary = useMemo(
    () => (visibleDb ? computeLoansDashboardSummary(visibleDb, todayIST) : null),
    [visibleDb, todayIST]
  );

  const goldDashboardSummary = useMemo(
    () => (visibleDb ? computeGoldDashboardSummary(visibleDb) : null),
    [visibleDb]
  );

  const donuts = useMemo(
    () =>
      visibleDb
        ? computeAllDashboardDonuts(visibleDb, activeRange.fromDate, activeRange.toDate)
        : null,
    [visibleDb, activeRange.fromDate, activeRange.toDate]
  );

  const tenCategoryAnalysis = useMemo(
    () =>
      visibleDb
        ? computeTenCategoryExpenseAnalysis(
            visibleDb,
            activeRange.fromDate,
            activeRange.toDate
          )
        : null,
    [visibleDb, activeRange.fromDate, activeRange.toDate]
  );

  const latestTransactions = useMemo(
    () => (visibleDb ? buildLatestTransactionsFeed(visibleDb, 10) : []),
    [visibleDb]
  );

  const smartInsights = useMemo(
    () => (visibleDb ? generateProactiveAiInsights(visibleDb).slice(0, 3) : []),
    [visibleDb]
  );

  const vehicleDashboardSummary = useMemo(() => {
    if (!visibleDb || visibleDb.settings?.modules?.vehicles === false) return null;
    const vehicles = visibleDb.vehicles || [];
    if (vehicles.length === 0) return null;

    const activeVehicles = vehicles.filter((v) => v.status === 'active');
    const monthFuel = (visibleDb.vehicleFuelLogs || []).filter((f) =>
      f.date.startsWith(activeRange.yearMonth)
    );
    const monthMaint = (visibleDb.vehicleMaintenanceLogs || []).filter((m) =>
      m.date.startsWith(activeRange.yearMonth)
    );
    const monthTrips = (visibleDb.vehicleTrips || []).filter((t) =>
      t.date.startsWith(activeRange.yearMonth)
    );
    const monthFuelSpend = monthFuel.reduce((s, f) => s + Number(f.totalAmount || 0), 0);
    const monthMaintSpend = monthMaint.reduce((s, m) => s + Number(m.totalCost || 0), 0);
    const monthDistanceKm = monthTrips.reduce((s, t) => s + Number(t.distanceKm || 0), 0);
    let totalOperatingCost = 0;
    let totalRangeKm = 0;
    const vehicleRows = vehicles.map((v) => {
      const timeline = computeVehicleOdometerTimeline(
        v,
        visibleDb.vehicleTrips || [],
        visibleDb.vehicleFuelLogs || [],
        todayIST
      );
      const rc = computeVehicleRunningCost(v, visibleDb, {
        fromDate: activeRange.fromDate,
        toDate: activeRange.toDate,
      });
      totalOperatingCost += rc.totalOperatingCost;
      totalRangeKm += rc.distanceKm;
      return {
        id: v.id,
        name: v.name,
        type: v.vehicleType,
        drivenKm: timeline.totalDistanceKm,
        latestOdometer: timeline.latestCheckpoint?.odometer ?? Number(v.currentOdometer || 0),
      };
    });
    const runningCostPerKm =
      totalRangeKm > 0 ? Math.round((totalOperatingCost / totalRangeKm) * 100) / 100 : null;
    const alerts = collectVehicleAlerts(visibleDb).filter((a) => !a.dismissed && !a.snoozed);
    return {
      totalVehicles: vehicles.length,
      activeCount: activeVehicles.length,
      vehicleRows,
      monthSpend: monthFuelSpend + monthMaintSpend,
      monthFuelSpend,
      monthMaintSpend,
      monthDistanceKm,
      costPerKm: runningCostPerKm,
      alertCount: alerts.length,
    };
  }, [visibleDb, activeRange.yearMonth, activeRange.fromDate, activeRange.toDate, todayIST]);

  const availableBreakdown = useMemo(
    () => (visibleDb ? computeAvailableBalanceBreakdown(visibleDb) : null),
    [visibleDb]
  );

  const cashWalletSummary = useMemo(
    () => (visibleDb ? computeCashWalletSummary(visibleDb, activeRange.fromDate, activeRange.toDate) : null),
    [visibleDb, activeRange.fromDate, activeRange.toDate]
  );

  const rentLeaseEnabled = visibleDb?.settings?.modules?.rentalHouses !== false;
  const rentLeaseRows = useMemo(() => {
    if (!visibleDb || !rentLeaseEnabled) return [];
    return (visibleDb.rentLeaseEntries || []).filter(
      (r) => r.date >= activeRange.fromDate && r.date <= activeRange.toDate
    );
  }, [visibleDb, rentLeaseEnabled, activeRange.fromDate, activeRange.toDate]);

  const handleNavigateToExpenses = useCallback(() => onNavigateTo('expenses'), [onNavigateTo]);
  const handleInspectBreakdown = useCallback((data: BreakdownData) => setBreakdown(data), []);
  const handleInspectCategory = useCallback(
    (_catId: string, catName: string, records: any[]) => {
      setBreakdown({
        title: `${catName} Expenses`,
        periodLabel: activeRange.label,
        totalAmount: records.reduce((s, r) => s + Number(r.amount || 0), 0),
        formula: `Expenses recorded under ${catName} from ${activeRange.fromDate} to ${activeRange.toDate}`,
        rows: records.map((e) => ({
          id: e.id,
          date: e.date,
          title: e.payee || e.categoryName,
          subtitle: `${e.categoryName}${e.description ? ` — ${e.description}` : ''}`,
          amount: Number(e.amount || 0),
          badge: e.paymentStatus === 'paid' ? 'Paid' : 'Pending',
          badgeClass:
            e.paymentStatus === 'paid'
              ? 'bg-emerald-100 text-[#064E3B]'
              : 'bg-amber-100 text-amber-800',
        })),
        navigateLabel: 'Manage Expenses',
        onNavigate: () => onNavigateTo('expenses'),
      });
    },
    [activeRange.fromDate, activeRange.toDate, activeRange.label, onNavigateTo]
  );

  if (
    !visibleDb ||
    !financialOverview ||
    !tenCategoryAnalysis ||
    !donuts ||
    !overallBudgetStatus ||
    !loansDashboardSummary ||
    !availableBreakdown ||
    !cashWalletSummary
  ) {
    return null;
  }

  const cardsVisibility: DashboardCardsVisibility = {
    ...DEFAULT_DASHBOARD_CARDS,
    ...homePreferences.cards,
  };

  const monthName = formatISTMonthLabel(activeRange.yearMonth, 'long');
  const activePeriodLabel = activeRange.label;

  const monthExpenses = activeExpenseSummary.records;
  const summary = {
    totalAmount: activeExpenseSummary.totalAmount,
    paidAmount: activeExpenseSummary.paidAmount,
    pendingAmount: activeExpenseSummary.pendingAmount,
  };

  const houseMonthRows = (visibleDb.rentalHouses || []).map((h) => ({
    house: h,
    snap: getHouseForMonth(h, activeRange.yearMonth),
  }));
  const totalRentalExpected = houseMonthRows.reduce((s, r) => s + r.snap.monthlyRent, 0);
  const totalRentReceived = houseMonthRows.reduce((s, r) => s + r.snap.rentReceivedAmount, 0);
  const pendingRentCount = houseMonthRows.filter((r) => r.snap.rentStatus !== 'received').length;

  const totalSavingsAmount = (visibleDb.savingsGoals || []).reduce(
    (s, sg) => s + Number(sg.currentAmount || 0),
    0
  );

  const rentLeasePaidTotal = rentLeaseRows
    .filter((r) => r.entryType === 'rent_paid' || r.entryType === 'lease_paid')
    .reduce((s, r) => s + Number(r.amount || 0), 0);
  const rentLeaseReceivedTotal = rentLeaseRows
    .filter((r) => r.entryType === 'rent_received' || r.entryType === 'lease_received')
    .reduce((s, r) => s + Number(r.amount || 0), 0);

  const pendingExpenseRows = monthExpenses.filter((e) => e.paymentStatus !== 'paid');
  const activeRemindersList = (visibleDb.recurringReminders || []).filter(
    (r) => isRecordVisible(r) && !r.paused && !r.id.startsWith('cfg-') && r.status !== 'paid'
  );
  const upcomingRemindersList = activeRemindersList
    .filter((r) => !r.dueDate || r.dueDate >= todayIST)
    .slice(0, 4);

  const prioritySet = new Set<DashboardHomeSectionId>(homePreferences.priorityCards || []);

  const netPeriodSavings = financialOverview.totalIncome - financialOverview.totalExpenses;
  const savingsRatePercent =
    financialOverview.totalIncome > 0
      ? Math.round((netPeriodSavings / financialOverview.totalIncome) * 100)
      : 0;
  const pendingActionCount = pendingExpenseRows.length + pendingRemindersCount;
  const senderDisplayName =
    firebaseUser?.displayName ||
    (firebaseUser?.email ? firebaseUser.email.split('@')[0] : '') ||
    'TM Cashbook Member';

  const visibleChittis = visibleDb.chittis || [];
  const chittiSummaries = visibleChittis.map((c) => computeChittiSummary(c));
  const chittiPaidTotal = chittiSummaries.reduce((s, m) => s + m.totalAmountPaid, 0);
  const chittiRemainingTotal = chittiSummaries.reduce((s, m) => s + m.remainingAmountToPay, 0);

  const persistUserHomeSections = async (nextCustom: {
    cards: Partial<Record<DashboardHomeSectionId, boolean>>;
    sectionOrder: DashboardHomeSectionId[];
    priorityCards?: DashboardHomeSectionId[];
    cardStyle?: DashboardCardStyle;
    showSmartInsights?: boolean;
  }) => {
    setSavingCards(true);
    try {
      const payload = {
        cards: nextCustom.cards,
        sectionOrder: nextCustom.sectionOrder,
        priorityCards: nextCustom.priorityCards ?? homePreferences.priorityCards,
        cardStyle: nextCustom.cardStyle ?? homePreferences.cardStyle,
        showSmartInsights:
          typeof nextCustom.showSmartInsights === 'boolean'
            ? nextCustom.showSmartInsights
            : homePreferences.showSmartInsights,
      };
      writeLocalUserHomePreferences(homeUserIdentity, payload);
      setHomePrefsTick((t) => t + 1);
      if (accountMode === 'firebase_user' || isAdmin) {
        const merged = mergeUserHomePreferences(
          visibleDb.settings.dashboardCards,
          homeUserIdentity,
          payload
        );
        await updateSettings({ dashboardCards: merged });
      }
    } finally {
      setSavingCards(false);
    }
  };

  const handleChangeCardStyle = async (style: DashboardCardStyle) => {
    const currentCards: Partial<Record<DashboardHomeSectionId, boolean>> = {};
    for (const sec of HOME_CUSTOMIZATION_SECTIONS) {
      currentCards[sec.id] = cardsVisibility[sec.id] !== false;
    }
    await persistUserHomeSections({
      cards: currentCards,
      sectionOrder: homePreferences.sectionOrder,
      cardStyle: style,
    });
  };

  const handleToggleSmartInsights = async () => {
    const currentCards: Partial<Record<DashboardHomeSectionId, boolean>> = {};
    for (const sec of HOME_CUSTOMIZATION_SECTIONS) {
      currentCards[sec.id] = cardsVisibility[sec.id] !== false;
    }
    await persistUserHomeSections({
      cards: currentCards,
      sectionOrder: homePreferences.sectionOrder,
      showSmartInsights: !homePreferences.showSmartInsights,
    });
  };

  const handleToggleHomeSection = async (sectionId: DashboardHomeSectionId) => {
    const nextCards: Partial<Record<DashboardHomeSectionId, boolean>> = {};
    for (const sec of HOME_CUSTOMIZATION_SECTIONS) {
      nextCards[sec.id] = cardsVisibility[sec.id] !== false;
    }
    nextCards[sectionId] = !(cardsVisibility[sectionId] !== false);
    await persistUserHomeSections({
      cards: nextCards,
      sectionOrder: homePreferences.sectionOrder,
    });
  };

  const handleTogglePriorityCard = async (sectionId: DashboardHomeSectionId) => {
    const currentPriority = homePreferences.priorityCards || [];
    const nextPriority = currentPriority.includes(sectionId)
      ? currentPriority.filter((id) => id !== sectionId)
      : [...currentPriority, sectionId];
    const currentCards: Partial<Record<DashboardHomeSectionId, boolean>> = {};
    for (const sec of HOME_CUSTOMIZATION_SECTIONS) {
      currentCards[sec.id] = cardsVisibility[sec.id] !== false;
    }
    await persistUserHomeSections({
      cards: currentCards,
      sectionOrder: homePreferences.sectionOrder,
      priorityCards: nextPriority,
    });
  };

  const handleMoveHomeSectionWithinGroup = async (
    sectionId: DashboardHomeSectionId,
    direction: 'up' | 'down',
    group: 'main' | 'optional'
  ) => {
    const order = normalizeDashboardSectionOrder(homePreferences.sectionOrder);
    const groupSet = group === 'main' ? MAIN_SECTION_SET : OPTIONAL_SECTION_SET;
    const groupIndices: number[] = [];
    order.forEach((id, i) => {
      if (groupSet.has(id)) groupIndices.push(i);
    });
    const posInGroup = groupIndices.findIndex((i) => order[i] === sectionId);
    if (posInGroup < 0) return;
    const targetPos = direction === 'up' ? posInGroup - 1 : posInGroup + 1;
    if (targetPos < 0 || targetPos >= groupIndices.length) return;

    const nextOrder = [...order];
    const fromIdx = groupIndices[posInGroup];
    const toIdx = groupIndices[targetPos];
    const tmp = nextOrder[fromIdx];
    nextOrder[fromIdx] = nextOrder[toIdx];
    nextOrder[toIdx] = tmp;

    const currentCards: Partial<Record<DashboardHomeSectionId, boolean>> = {};
    for (const sec of HOME_CUSTOMIZATION_SECTIONS) {
      currentCards[sec.id] = cardsVisibility[sec.id] !== false;
    }
    await persistUserHomeSections({
      cards: currentCards,
      sectionOrder: nextOrder,
    });
  };

  const handleResetHomeLayout = async () => {
    const defaults = createDefaultHomePreferencesState();
    await persistUserHomeSections({
      cards: defaults.cards,
      sectionOrder: defaults.sectionOrder,
      priorityCards: defaults.priorityCards,
    });
  };

  const openMonthlyLimitModal = () => {
    setLimitError(null);
    const existingRule = overallBudgetStatus.ruleId
      ? (visibleDb.budgets || []).find((b) => b.id === overallBudgetStatus.ruleId)
      : undefined;
    setLimitAmountInput(
      overallBudgetStatus.limitAmount > 0 ? String(overallBudgetStatus.limitAmount) : ''
    );
    setLimitThresholdInput(String(overallBudgetStatus.alertThresholdPercent || 80));
    setLimitScopeInput(existingRule?.monthKey || 'recurring');
    setLimitNotesInput(existingRule?.notes || '');
    setLimitModalOpen(true);
  };

  const handleSaveMonthlyLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLimitError(null);
    const numericLimit = Number(limitAmountInput || 0);
    if (!Number.isFinite(numericLimit) || numericLimit <= 0) {
      setLimitError('Please enter a valid monthly expense limit greater than ₹0.');
      return;
    }
    setSavingLimit(true);
    try {
      const existingForScope = (visibleDb.budgets || []).find(
        (b) =>
          b.categoryId === OVERALL_MONTHLY_LIMIT_CATEGORY_ID &&
          b.monthKey === limitScopeInput
      );
      const ok = await saveBudget({
        ...(existingForScope ? { id: existingForScope.id } : {}),
        categoryId: OVERALL_MONTHLY_LIMIT_CATEGORY_ID,
        categoryName: OVERALL_MONTHLY_LIMIT_CATEGORY_NAME,
        monthKey: limitScopeInput,
        limitAmount: numericLimit,
        alertThresholdPercent: Math.min(100, Math.max(10, Number(limitThresholdInput || 80))),
        notes: limitNotesInput.trim() || 'Overall household monthly spending cap',
      });
      if (!ok) {
        setLimitError(actionError || 'Unable to save monthly expense limit.');
        return;
      }
      setLimitModalOpen(false);
    } finally {
      setSavingLimit(false);
    }
  };

  const openExpenseBreakdown = (
    title: string,
    list: typeof monthExpenses,
    total: number,
    formula: string
  ) => {
    setBreakdown({
      title,
      periodLabel: activeRange.label,
      totalAmount: total,
      formula,
      rows: list.map((e) => ({
        id: e.id,
        date: e.date,
        title: e.payee || e.categoryName,
        subtitle: `${e.categoryName}${e.description ? ` — ${e.description}` : ''}`,
        amount: Number(e.amount || 0),
        badge: e.paymentStatus === 'paid' ? 'Paid' : 'Pending',
        badgeClass:
          e.paymentStatus === 'paid'
            ? 'bg-emerald-100 text-emerald-800'
            : 'bg-amber-100 text-amber-800',
      })),
      navigateLabel: canSection('expenses', 'view') ? 'Manage Expenses' : undefined,
      onNavigate: canSection('expenses', 'view') ? () => onNavigateTo('expenses') : undefined,
    });
  };

  const openAvailableBalanceModal = () => {
    const allRows = [
      ...availableBreakdown.bankAccounts.map((a) => ({
        id: a.id,
        title: a.nickname || a.name,
        subtitle: `${a.accountSubtype || 'Bank'} · ${a.accountNumberMask}${a.accountHolder ? ` · ${a.accountHolder}` : ''}`,
        amount: Number(a.currentBalance || 0),
        badge: 'Bank',
      })),
      ...availableBreakdown.cashAccounts.map((a) => ({
        id: a.id,
        title: a.nickname || a.name,
        subtitle: `Physical Cash Wallet · Opening ${formatINR(a.openingBalance ?? 0)}`,
        amount: Number(a.currentBalance || 0),
        badge: 'Cash',
      })),
    ];
    setBreakdown({
      title: 'Total Available Balance',
      periodLabel: 'Live Accounts Overview',
      totalAmount: availableBreakdown.totalAvailableBalance,
      formula: `All Banks (${formatINR(availableBreakdown.totalBankBalance)}) + Cash in Hand (${formatINR(availableBreakdown.totalCashBalance)})`,
      rows: allRows,
      navigateLabel: canSection('bankAccounts', 'view') ? 'Manage Banks & Cash' : undefined,
      onNavigate: canSection('bankAccounts', 'view') ? () => onNavigateTo('bankAccounts') : undefined,
    });
  };

  const renderBalanceCard = (sectionId: DashboardHomeSectionId): React.ReactNode => {
    if (cardsVisibility[sectionId] === false) return null;

    switch (sectionId) {
      case 'availableBalance':
        return (
          <BankingSummaryCard
            key="availableBalance"
            id="available_balance"
            testId="banking-card-availableBalance"
            amountTestId="hero-available-balance"
            variant="balance-hero"
            cardStyle={homePreferences.cardStyle}
            title={translate(language, 'kpi.availableBalance', 'Available Balance')}
            amount={financialOverview.availableBalance}
            subtitle={`Bank ${formatINR(financialOverview.totalBankBalance)} + Cash ${formatINR(financialOverview.cashInHand)}`}
            icon={<Wallet className="w-5 h-5" />}
            iconAnimClass="banking-wallet-float"
            onClick={openAvailableBalanceModal}
          />
        );

      case 'bankBalances':
        return (
          <BankingSummaryCard
            key="bankBalances"
            id="bank_balance"
            testId="banking-card-bankBalances"
            variant="balance-card"
            cardStyle={homePreferences.cardStyle}
            title={translate(language, 'kpi.totalBankBalance', 'Total Bank Balance')}
            amount={financialOverview.totalBankBalance}
            subtitle={`${financialOverview.activeBankCount} active account(s)`}
            secondaryMeta="Manage bank accounts"
            icon={<Landmark className="w-4 h-4 sm:w-5 sm:h-5" />}
            iconBoxClass="bg-blue-50 text-[#2563EB] border border-blue-200/80 dark:bg-blue-950/65 dark:border-blue-800/60 dark:text-blue-300"
            iconAnimClass="banking-bank-pulse"
            amountClass="text-[#064E3B] dark:text-emerald-100"
            onClick={() => onNavigateTo('bankAccounts', 'banks')}
          />
        );

      case 'cashBalance':
        return (
          <BankingSummaryCard
            key="cashBalance"
            id="cash_in_hand"
            testId="banking-card-cashBalance"
            variant="balance-card"
            cardStyle={homePreferences.cardStyle}
            title={translate(language, 'kpi.cashInHand', 'Cash in Hand')}
            amount={financialOverview.cashInHand}
            subtitle={`${financialOverview.activeCashCount} physical cash wallet`}
            secondaryMeta="Manage cash wallet"
            icon={<Wallet className="w-4 h-4 sm:w-5 sm:h-5" />}
            iconBoxClass="bg-amber-50 text-[#926F1B] border border-[#D4AF37]/45 dark:bg-amber-950/65 dark:border-amber-700/50 dark:text-amber-300"
            iconAnimClass="banking-wallet-float"
            amountClass="text-[#064E3B] dark:text-amber-200"
            onClick={() => onNavigateTo('bankAccounts', 'cash')}
          />
        );

      default:
        return null;
    }
  };

  const renderSummaryGridCard = (sectionId: DashboardHomeSectionId): React.ReactNode => {
    if (cardsVisibility[sectionId] === false) return null;

    switch (sectionId) {
      case 'familyIncome':
        return (
          <BankingSummaryCard
            key="familyIncome"
            id="total_income"
            testId="banking-card-familyIncome"
            cardStyle={homePreferences.cardStyle}
            title={translate(language, 'kpi.totalIncome', 'Total Income')}
            amount={financialOverview.totalIncome}
            subtitle={
              financialOverview.incomeCount > 0
                ? `${financialOverview.incomeCount} entry/entries · ${activePeriodLabel}`
                : 'No income recorded yet'
            }
            icon={<ArrowDownLeft className="w-4 h-4" />}
            iconBoxClass="bg-emerald-50 text-[#047857] border border-emerald-200/80 dark:bg-emerald-950/65 dark:border-emerald-800/50 dark:text-emerald-300"
            amountClass="text-[#047857] dark:text-emerald-300"
            onClick={() => onNavigateTo('credits')}
          />
        );

      case 'totalExpenses':
        return (
          <BankingSummaryCard
            key="totalExpenses"
            id="total_expenses"
            testId="banking-card-totalExpenses"
            cardStyle={homePreferences.cardStyle}
            title={translate(language, 'kpi.totalExpenses', 'Total Expenses')}
            amount={financialOverview.totalExpenses}
            subtitle={
              financialOverview.expenseCount > 0
                ? `${financialOverview.expenseCount} entry · Paid ${formatINR(summary.paidAmount)}`
                : 'No expenses recorded yet'
            }
            icon={<ArrowUpRight className="w-4 h-4" />}
            iconBoxClass="bg-rose-50 text-rose-600 border border-rose-200/80 dark:bg-rose-950/65 dark:border-rose-800/50 dark:text-rose-300"
            amountClass="text-rose-700 dark:text-rose-300"
            onClick={() => onNavigateTo('expenses')}
          />
        );

      case 'chittiSummary': {
        const hasChittis = visibleChittis.length > 0;
        return (
          <BankingSummaryCard
            key="chittiSummary"
            id="chitti"
            testId="dashboard-chitti-card"
            cardStyle={homePreferences.cardStyle}
            title="Chitty"
            amount={hasChittis ? chittiRemainingTotal : 0}
            isEmpty={!hasChittis}
            emptyLabel="No Chitty yet"
            subtitle={
              hasChittis
                ? `${visibleChittis.length} group(s) · Remaining`
                : 'Add your active Chitty group'
            }
            secondaryMeta={hasChittis ? `Paid: ${formatINR(chittiPaidTotal)}` : undefined}
            icon={<Coins className="w-4 h-4" />}
            iconBoxClass="bg-[#FDF8EC] text-[#8C6D23] border border-[#D4AF37]/45 dark:bg-amber-950/60 dark:border-amber-700/50 dark:text-amber-300"
            amountClass="text-[#064E3B] dark:text-emerald-200"
            onClick={() => onNavigateTo('chitti')}
          />
        );
      }

      case 'monthlyExpenseLimit': {
        const hasLimit = overallBudgetStatus.limitAmount > 0;
        const barColor =
          overallBudgetStatus.status === 'exceeded'
            ? 'bg-rose-600'
            : overallBudgetStatus.status === 'warning'
              ? 'bg-amber-500'
              : 'bg-[#047857]';
        return (
          <BankingSummaryCard
            key="monthlyExpenseLimit"
            id="monthly_budget"
            testId="banking-card-monthlyBudget"
            cardStyle={homePreferences.cardStyle}
            title="Monthly Budget"
            amount={hasLimit ? overallBudgetStatus.limitAmount : 0}
            isEmpty={!hasLimit}
            emptyLabel="Set Budget"
            subtitle={
              hasLimit
                ? overallBudgetStatus.overBudgetAmount > 0
                  ? `Used ${formatINR(overallBudgetStatus.spentAmount)} · Over ${formatINR(overallBudgetStatus.overBudgetAmount)}`
                  : `Used ${formatINR(overallBudgetStatus.spentAmount)} · Left ${formatINR(overallBudgetStatus.remainingAmount)}`
                : 'No monthly budget configured'
            }
            progressPercent={hasLimit ? overallBudgetStatus.ringPercentage : undefined}
            progressBarClass={barColor}
            icon={<Target className="w-4 h-4" />}
            iconBoxClass={
              overallBudgetStatus.status === 'exceeded'
                ? 'bg-rose-50 text-rose-700 border border-rose-200/80 dark:bg-rose-950/65 dark:border-rose-800/50 dark:text-rose-300'
                : 'bg-violet-50 text-[#7C3AED] border border-violet-200/80 dark:bg-violet-950/65 dark:border-violet-800/50 dark:text-violet-300'
            }
            amountClass="text-[#064E3B] dark:text-emerald-100"
            onClick={() => onNavigateTo('budgets')}
          />
        );
      }

      case 'rentalHouses': {
        const hasProperties = houseMonthRows.length > 0 && (totalRentalExpected > 0 || totalRentReceived > 0);
        const hasLedger = rentLeaseRows.length > 0;
        const hasAnyRent = hasProperties || hasLedger;
        return (
          <BankingSummaryCard
            key="rentalHouses"
            id="house_rent"
            testId="banking-card-houseRent"
            cardStyle={homePreferences.cardStyle}
            title="House Rent"
            amount={
              hasProperties
                ? totalRentReceived
                : hasLedger
                  ? rentLeaseReceivedTotal > 0
                    ? rentLeaseReceivedTotal
                    : rentLeasePaidTotal
                  : 0
            }
            isEmpty={!hasAnyRent}
            emptyLabel="No Rent Records"
            subtitle={
              hasProperties
                ? `${houseMonthRows.length} house(s) · Pending ${pendingRentCount}`
                : hasLedger
                  ? `Received ${formatINR(rentLeaseReceivedTotal)} · Paid ${formatINR(rentLeasePaidTotal)}`
                  : 'Track property rent & lease'
            }
            icon={<Home className="w-4 h-4" />}
            iconBoxClass="bg-teal-50 text-[#0D9488] border border-teal-200/80 dark:bg-teal-950/65 dark:border-teal-800/50 dark:text-teal-300"
            amountClass="text-[#064E3B] dark:text-emerald-200"
            onClick={() => onNavigateTo('rentalHouses')}
          />
        );
      }

      case 'moneyGivenSummary': {
        const count = financialOverview.moneyGivenCount;
        return (
          <BankingSummaryCard
            key="moneyGivenSummary"
            id="money_given"
            testId="banking-card-moneyGiven"
            cardStyle={homePreferences.cardStyle}
            title="Money Given"
            amount={financialOverview.moneyGivenToOthers}
            isEmpty={count === 0}
            emptyLabel="₹0"
            subtitle={
              count > 0
                ? `${count} active record(s) to collect`
                : 'No money lent yet'
            }
            icon={<HandCoins className="w-4 h-4" />}
            iconBoxClass="bg-emerald-50 text-[#047857] border border-emerald-200/80 dark:bg-emerald-950/65 dark:border-emerald-800/50 dark:text-emerald-300"
            amountClass="text-[#047857] dark:text-emerald-300"
            onClick={() => onNavigateTo('moneyGiven', 'given')}
          />
        );
      }

      case 'moneyTakenSummary': {
        const count = financialOverview.moneyBorrowedCount;
        return (
          <BankingSummaryCard
            key="moneyTakenSummary"
            id="money_taken"
            testId="banking-card-moneyTaken"
            cardStyle={homePreferences.cardStyle}
            title="Money Taken"
            amount={financialOverview.moneyBorrowed}
            isEmpty={count === 0}
            emptyLabel="₹0"
            subtitle={
              count > 0
                ? `${count} borrowed record(s) to repay`
                : 'No borrowed money'
            }
            icon={<ArrowLeftRight className="w-4 h-4" />}
            iconBoxClass="bg-amber-50 text-amber-700 border border-amber-200/80 dark:bg-amber-950/65 dark:border-amber-800/50 dark:text-amber-300"
            amountClass="text-amber-700 dark:text-amber-300"
            onClick={() => onNavigateTo('moneyGiven', 'borrowed')}
          />
        );
      }

      default:
        return null;
    }
  };

  const renderOptionalSectionContent = (sectionId: DashboardHomeSectionId): React.ReactNode => {
    if (cardsVisibility[sectionId] === false) return null;

    switch (sectionId) {
      case 'loansSummary':
        if ((visibleDb.loans || []).length === 0) return null;
        return (
          <div
            data-testid="dashboard-loans-summary-card"
            onClick={() =>
              setBreakdown({
                title: 'Active Loans Outstanding',
                periodLabel: 'All Loans',
                totalAmount: loansDashboardSummary.totalRemaining,
                formula: 'Sum of remaining loan principal across all loans',
                rows: (visibleDb.loans || []).map((l) => ({
                  id: l.id,
                  title: `${l.name} (${l.lender})`,
                  subtitle: `EMI: ${formatINR(l.emiAmount)}/mo · Due Day: ${l.paymentDueDate || 5} · Paid: ${formatINR(l.amountPaid)}`,
                  amount: l.remainingBalance,
                  badge: `${l.interestRate}%`,
                })),
                navigateLabel: 'Manage Loans',
                onNavigate: () => onNavigateTo('loans'),
              })
            }
            className="rounded-2xl aurora-glass-card aurora-interactive p-5 hover:border-rose-300 cursor-pointer flex flex-col justify-between"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/50 text-rose-600 dark:text-rose-300">
                    <CreditCard className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#0F172A] dark:text-emerald-100 text-sm">
                      {translate(language, 'nav.loans', 'Loans')}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-emerald-300/75">
                      {loansDashboardSummary.activeLoansCount} active · EMI {formatINR(loansDashboardSummary.totalMonthlyEmi)}/mo
                    </p>
                  </div>
                </div>
                <span className="text-lg font-black text-rose-700 dark:text-rose-300 tabular-nums aurora-number-animate">
                  {formatINR(loansDashboardSummary.totalRemaining)}
                </span>
              </div>

              {loansDashboardSummary.nextDueDate && (
                <div className="rounded-xl bg-[#FAF8F3] dark:bg-[#10261F] border border-emerald-900/10 dark:border-emerald-800/45 px-3 py-2 text-xs flex items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-emerald-200/80 truncate">
                    Next EMI: <strong className="text-[#0F172A] dark:text-emerald-100">{loansDashboardSummary.nextDueLoanName}</strong>
                  </span>
                  <span className="font-bold text-rose-700 dark:text-rose-300 shrink-0 tabular-nums">
                    {formatISTDateLabel(loansDashboardSummary.nextDueDate)}
                    {loansDashboardSummary.nextDueDaysAway !== null
                      ? ` (${loansDashboardSummary.nextDueDaysAway === 0 ? 'Today' : `${loansDashboardSummary.nextDueDaysAway}d`})`
                      : ''}
                  </span>
                </div>
              )}
            </div>
            <div className="mt-4 pt-3 border-t border-emerald-900/10 dark:border-emerald-800/45 flex items-center justify-between text-xs text-[#047857] dark:text-emerald-300 font-semibold">
              <span>Inspect loan EMIs &amp; schedule</span>
              <span>→</span>
            </div>
          </div>
        );

      case 'vehicleManager':
        if (!vehicleDashboardSummary || !(vehicleDashboardSummary.totalVehicles > 0)) return null;
        return (
          <div
            onClick={() => onNavigateTo('vehicles')}
            data-testid="dashboard-vehicle-manager-card"
            className="rounded-2xl aurora-glass-card aurora-interactive p-5 hover:border-teal-500/45 cursor-pointer flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2.5 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800/50 text-[#0D9488] dark:text-teal-300">
                    <Car className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#0F172A] dark:text-emerald-100 text-sm">Vehicle Kilometres</h3>
                    <p className="text-xs text-slate-500 dark:text-emerald-300/75">
                      {vehicleDashboardSummary.activeCount} active ·{' '}
                      {vehicleDashboardSummary.monthDistanceKm.toFixed(0)} km ({monthName})
                    </p>
                  </div>
                </div>
                <span className="text-lg font-black text-[#047857] dark:text-emerald-300 tabular-nums">
                  {formatINR(vehicleDashboardSummary.monthSpend)}
                </span>
              </div>

              <div className="mt-3 space-y-1.5">
                {vehicleDashboardSummary.vehicleRows.map((vRow) => (
                  <div
                    key={vRow.id}
                    data-testid={`dashboard-vehicle-row-${vRow.id}`}
                    className="flex items-center justify-between rounded-xl bg-[#FAF8F3] dark:bg-[#10261F] border border-emerald-900/12 dark:border-emerald-800/45 px-3 py-1.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-[#0F172A] dark:text-emerald-100 truncate block">{vRow.name}</span>
                      <span className="text-[10px] text-slate-500 dark:text-emerald-300/75 inline-flex items-center gap-1 tabular-nums">
                        <Gauge className="w-3 h-3 text-[#0D9488] dark:text-teal-300" />
                        Odo {vRow.latestOdometer.toLocaleString('en-IN')} km
                      </span>
                    </div>
                    <span className="font-extrabold text-[#047857] dark:text-emerald-300 tabular-nums shrink-0 ml-2">
                      {vRow.drivenKm.toLocaleString('en-IN')} km driven
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-3.5 pt-3 border-t border-emerald-900/10 dark:border-emerald-800/45 flex items-center justify-between text-xs">
              <span className="text-slate-600 dark:text-emerald-200/80 tabular-nums">
                Fuel {formatINR(vehicleDashboardSummary.monthFuelSpend)} · Maint{' '}
                {formatINR(vehicleDashboardSummary.monthMaintSpend)}
              </span>
              {vehicleDashboardSummary.alertCount > 0 ? (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 font-bold">
                  {vehicleDashboardSummary.alertCount} alert
                  {vehicleDashboardSummary.alertCount > 1 ? 's' : ''}
                </span>
              ) : (
                <span className="text-[#047857] dark:text-emerald-300 font-semibold">Open →</span>
              )}
            </div>
          </div>
        );

      case 'goldSummary': {
        if (
          !goldDashboardSummary ||
          (goldDashboardSummary.goalCount === 0 &&
            goldDashboardSummary.totalGrams <= 0 &&
            goldDashboardSummary.totalCurrentValue <= 0)
        ) {
          return null;
        }
        return (
          <div
            onClick={() => onNavigateTo('savings')}
            data-testid="dashboard-gold-summary-card"
            className="rounded-2xl aurora-glass-card aurora-interactive border-[#D4AF37]/50 p-4 hover:border-[#C59B27] cursor-pointer flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-[#D4AF37]/40 text-[#926F1B] dark:text-amber-300">
                  <Gem className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-bold text-[#0F172A] dark:text-emerald-100 text-sm">Gold</h3>
                  <p className="text-xs text-slate-500 dark:text-emerald-300/75 tabular-nums">
                    {goldDashboardSummary.totalGrams > 0
                      ? `${goldDashboardSummary.totalGrams} g · `
                      : ''}
                    {goldDashboardSummary.goalCount} goal(s)
                  </p>
                </div>
              </div>
              <span className="text-base sm:text-lg font-black text-[#8C6D23] dark:text-amber-300 tabular-nums">
                {formatINR(goldDashboardSummary.totalCurrentValue)}
              </span>
            </div>
            <div className="mt-3 pt-2.5 border-t border-emerald-900/10 dark:border-emerald-800/45 flex items-center justify-between text-xs text-[#047857] dark:text-emerald-300 font-semibold">
              <span>Inspect gold savings</span>
              <span>→</span>
            </div>
          </div>
        );
      }

      case 'businessFinance':
        if (
          visibleDb.settings.modules.business === false ||
          (bizMetrics.monthly.records.length === 0 &&
            bizMetrics.monthly.grossSales <= 0 &&
            bizMetrics.monthly.netProfit === 0)
        ) {
          return null;
        }
        return (
          <div
            onClick={() =>
              setBreakdown({
                title: 'Business Finance Net Profit',
                periodLabel: monthName,
                totalAmount: bizMetrics.monthly.netProfit,
                formula:
                  'Gross Sales + Other Income - (Commission + Advertising + Grocery + Other Deductions)',
                rows: bizMetrics.monthly.records.map((b) => ({
                  id: b.id,
                  date: b.date,
                  title: b.sourceName,
                  subtitle: `Gross: ${formatINR(b.grossSales)} • Bank Recv: ${formatINR(b.actualBankReceived)}`,
                  amount:
                    b.entryType === 'expense'
                      ? -(b.otherExpenses + (b.advertisingExpenses || 0) + (b.groceryDeductions || 0))
                      : b.netSettlement,
                  badge: b.entryType || 'settlement',
                  badgeClass: 'bg-purple-100 text-purple-800',
                })),
                navigateLabel: 'Open Business Finance',
                onNavigate: () => onNavigateTo('business'),
              })
            }
            className="rounded-2xl aurora-glass-card aurora-interactive border-purple-200/80 dark:border-purple-800/50 p-5 cursor-pointer flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 rounded-xl bg-violet-50 border border-violet-200 text-[#7C3AED] dark:bg-violet-950/60 dark:border-violet-800/50 dark:text-violet-300">
                  <Briefcase className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-[#0F172A] dark:text-emerald-100 text-sm">Business Finance</h3>
                  <p className="text-xs text-slate-500 dark:text-emerald-300/75">
                    Gross: {formatINR(bizMetrics.monthly.grossSales)}
                  </p>
                </div>
              </div>
              <span className="text-lg font-black text-[#7C3AED] dark:text-violet-300 tabular-nums">
                {formatINR(bizMetrics.monthly.netProfit)}
              </span>
            </div>
            <div className="mt-4 pt-3 border-t border-emerald-900/10 dark:border-emerald-800/45 flex items-center justify-between text-xs tabular-nums">
              <span className="text-[#047857] dark:text-emerald-300 font-semibold">
                Bank: {formatINR(bizMetrics.monthly.actualBankReceived)}
              </span>
              <span className="text-amber-700 dark:text-amber-300 font-semibold">
                Pending: {formatINR(bizMetrics.monthly.pendingSettlement)}
              </span>
            </div>
          </div>
        );

      case 'savingsSummary':
        if (
          visibleDb.settings.modules.savings === false ||
          ((visibleDb.savingsGoals || []).length === 0 && totalSavingsAmount <= 0)
        ) {
          return null;
        }
        return (
          <div
            onClick={() =>
              setBreakdown({
                title: 'Savings Goals Summary',
                periodLabel: 'All Goals',
                totalAmount: totalSavingsAmount,
                formula: 'Sum of current saved amounts across all family savings goals',
                rows: (visibleDb.savingsGoals || []).map((s) => ({
                  id: s.id,
                  title: s.name,
                  subtitle: `Target: ${formatINR(s.targetAmount)} · Target Date: ${s.targetDate}`,
                  amount: s.currentAmount,
                })),
                navigateLabel: 'Manage Savings',
                onNavigate: () => onNavigateTo('savings'),
              })
            }
            className="rounded-2xl aurora-glass-card aurora-interactive p-5 hover:border-teal-400/60 cursor-pointer flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 rounded-xl bg-teal-50 border border-teal-200 text-[#0D9488] dark:bg-teal-950/60 dark:border-teal-800/50 dark:text-teal-300">
                  <PiggyBank className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-[#0F172A] dark:text-emerald-100 text-sm">Savings Goals</h3>
                  <p className="text-xs text-slate-500 dark:text-emerald-300/75">{(visibleDb.savingsGoals || []).length} goals</p>
                </div>
              </div>
              <span className="text-lg font-black text-[#0D9488] dark:text-teal-300 tabular-nums">
                {formatINR(totalSavingsAmount)}
              </span>
            </div>
            <div className="mt-4 pt-3 border-t border-emerald-900/10 dark:border-emerald-800/45 flex items-center justify-between text-xs text-[#047857] dark:text-emerald-300 font-semibold">
              <span>Inspect savings deposits</span>
              <span>→</span>
            </div>
          </div>
        );

      case 'pendingPayments':
        if (
          pendingExpenseRows.length === 0 &&
          pendingRemindersCount === 0 &&
          summary.pendingAmount <= 0
        ) {
          return null;
        }
        return (
          <div
            data-testid="dashboard-pending-payments-card"
            onClick={() =>
              openExpenseBreakdown(
                'Pending Payments',
                pendingExpenseRows,
                summary.pendingAmount,
                `Unpaid expenses in ${activePeriodLabel} (${pendingExpenseRows.length} items)`
              )
            }
            className="rounded-2xl aurora-glass-card aurora-interactive p-5 hover:border-amber-400/60 cursor-pointer flex flex-col justify-between"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 dark:bg-amber-950/60 dark:border-amber-800/50 dark:text-amber-300">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#0F172A] dark:text-emerald-100 text-sm">Pending Payments</h3>
                    <p className="text-xs text-slate-500 dark:text-emerald-300/75">
                      {pendingExpenseRows.length} unpaid expense(s) · {pendingRemindersCount} reminder(s)
                    </p>
                  </div>
                </div>
                <span className="text-lg font-black text-amber-700 dark:text-amber-300 tabular-nums">
                  {formatINR(summary.pendingAmount)}
                </span>
              </div>
              {pendingExpenseRows.length > 0 && (
                <div className="space-y-1">
                  {pendingExpenseRows.slice(0, 2).map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between text-xs rounded-lg bg-[#FAF8F3] dark:bg-[#10261F] border border-emerald-900/10 dark:border-emerald-800/45 px-2.5 py-1.5"
                    >
                      <span className="font-semibold text-slate-700 dark:text-emerald-100 truncate">
                        {p.payee || p.categoryName}
                      </span>
                      <span className="font-bold text-amber-700 dark:text-amber-300 tabular-nums shrink-0">
                        {formatINR(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="mt-4 pt-3 border-t border-emerald-900/10 dark:border-emerald-800/45 flex items-center justify-between text-xs text-[#047857] dark:text-emerald-300 font-semibold">
              <span>Inspect unpaid bills</span>
              <span>→</span>
            </div>
          </div>
        );

      case 'upcomingBills':
        if (financialOverview.upcomingBillsCount <= 0 && financialOverview.upcomingBillsTotal <= 0) {
          return null;
        }
        return (
          <div
            data-testid="dashboard-upcoming-bills-card"
            onClick={() => onNavigateTo('reminders')}
            className="rounded-2xl aurora-glass-card aurora-interactive p-5 hover:border-blue-400/50 cursor-pointer flex flex-col justify-between"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-[#2563EB] dark:bg-blue-950/60 dark:border-blue-800/50 dark:text-blue-300">
                    <Bell className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-[#0F172A] dark:text-emerald-100 text-sm">Upcoming Bills</h3>
                    <p className="text-xs text-slate-500 dark:text-emerald-300/75">
                      {financialOverview.upcomingBillsCount} scheduled bill(s) &amp; dues
                    </p>
                  </div>
                </div>
                <span className="text-lg font-black text-[#2563EB] dark:text-blue-300 tabular-nums">
                  {formatINR(financialOverview.upcomingBillsTotal)}
                </span>
              </div>
              {(upcomingRemindersList.length > 0 || loansDashboardSummary.nextDueDate) && (
                <div className="space-y-1">
                  {loansDashboardSummary.nextDueDate && (
                    <div className="flex items-center justify-between text-xs rounded-lg bg-[#FAF8F3] dark:bg-[#10261F] border border-emerald-900/10 dark:border-emerald-800/45 px-2.5 py-1.5">
                      <span className="font-semibold text-slate-700 dark:text-emerald-100 truncate">
                        EMI: {loansDashboardSummary.nextDueLoanName}
                      </span>
                      <span className="font-bold text-[#2563EB] dark:text-blue-300 tabular-nums shrink-0">
                        {formatISTDateLabel(loansDashboardSummary.nextDueDate)}
                      </span>
                    </div>
                  )}
                  {upcomingRemindersList.slice(0, 2).map((rem) => (
                    <div
                      key={rem.id}
                      className="flex items-center justify-between text-xs rounded-lg bg-[#FAF8F3] dark:bg-[#10261F] border border-emerald-900/10 dark:border-emerald-800/45 px-2.5 py-1.5"
                    >
                      <span className="font-semibold text-slate-700 dark:text-emerald-100 truncate">{rem.title}</span>
                      <span className="font-bold text-slate-600 dark:text-emerald-200 tabular-nums shrink-0">
                        {rem.dueDate ? formatISTDateLabel(rem.dueDate) : 'Due soon'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="mt-4 pt-3 border-t border-emerald-900/10 dark:border-emerald-800/45 flex items-center justify-between text-xs text-[#2563EB] dark:text-blue-300 font-semibold">
              <span>Open Bills &amp; Reminders</span>
              <span>→</span>
            </div>
          </div>
        );

      case 'monthlyGraph':
        return (
          <div className="space-y-5">
            <DashboardChartsPanel
              db={visibleDb}
              anchorMonth={activeRange.yearMonth}
              fromDate={activeRange.fromDate}
              toDate={activeRange.toDate}
              periodLabel={activePeriodLabel}
              language={language}
              onInspectBreakdown={handleInspectBreakdown}
              onNavigateTo={onNavigateTo}
              onInspectCategory={handleInspectCategory}
            />
            <DashboardExpenseAnalysisPanel
              analysis={tenCategoryAnalysis}
              periodLabel={activePeriodLabel}
              language={language}
              onInspectBreakdown={handleInspectBreakdown}
              onNavigateToExpenses={handleNavigateToExpenses}
            />
          </div>
        );

      case 'recentTransactions':
        return (
          <section
            aria-label="Recent Transactions"
            data-testid="dashboard-recent-transactions"
            className="rounded-2xl aurora-glass-card overflow-hidden"
          >
            <div className="px-4 sm:px-5 py-3 bg-[#FAF8F3] dark:bg-[#0D201A] border-b border-emerald-900/10 dark:border-emerald-800/45 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800/50 text-[#047857] dark:text-emerald-300">
                  <Receipt className="w-4 h-4 shrink-0" />
                </span>
                <h3 className="text-xs sm:text-sm font-extrabold font-display text-[#064E3B] dark:text-emerald-100">
                  {translate(language, 'section.latestTransactions', 'Recent Transactions')}
                </h3>
              </div>
              <button
                type="button"
                onClick={handleNavigateToExpenses}
                className="text-xs font-bold text-[#047857] dark:text-emerald-300 hover:underline whitespace-nowrap"
              >
                {translate(language, 'action.viewAll', 'View All →')}
              </button>
            </div>

            {latestTransactions.length === 0 ? (
              <div className="p-5 text-center space-y-2">
                <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-emerald-200/80">
                  {translate(language, 'empty.noFinancialActivity', 'No financial activity recorded yet.')}
                </p>
                <button
                  type="button"
                  onClick={() => onOpenQuickAdd('expense')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] px-3.5 py-2 text-xs font-bold text-white hover:brightness-110 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{translate(language, 'action.addTransaction', 'Add Transaction')}</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-emerald-900/10 dark:divide-emerald-800/40">
                {latestTransactions.slice(0, 5).map((tx) => {
                  const isCredit =
                    tx.kind === 'income' || (tx.kind === 'business' && tx.subtitle !== 'Business Expense');
                  const isTransfer = tx.kind === 'transfer';
                  const handleRowClick = () => {
                    if (tx.kind === 'income') onNavigateTo('credits');
                    else if (tx.kind === 'transfer') onNavigateTo('bankAccounts');
                    else if (tx.kind === 'business') onNavigateTo('business');
                    else if (tx.kind === 'loan') onNavigateTo('loans');
                    else if (tx.kind === 'chitti') onNavigateTo('chitti');
                    else onNavigateTo('expenses');
                  };
                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={handleRowClick}
                      className="w-full text-left px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/40 transition cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`p-2 rounded-xl shrink-0 border ${
                            isTransfer
                              ? 'bg-blue-50 border-blue-200 text-[#2563EB] dark:bg-blue-950/60 dark:border-blue-800/50 dark:text-blue-300'
                              : isCredit
                                ? 'bg-emerald-50 border-emerald-200 text-[#047857] dark:bg-emerald-950/60 dark:border-emerald-800/50 dark:text-emerald-300'
                                : 'bg-rose-50 border-rose-200 text-rose-600 dark:bg-rose-950/60 dark:border-rose-800/50 dark:text-rose-300'
                          }`}
                        >
                          {isTransfer ? (
                            <ArrowLeftRight className="w-4 h-4" />
                          ) : isCredit ? (
                            <ArrowDownLeft className="w-4 h-4" />
                          ) : (
                            <ArrowUpRight className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-emerald-100 truncate">
                            {tx.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-emerald-300/75 truncate">
                            {formatISTDateLabel(tx.date)} · {tx.subtitle} · {tx.accountName}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`text-xs sm:text-sm font-extrabold font-display tabular-nums ${
                            isTransfer
                              ? 'text-[#2563EB] dark:text-blue-300'
                              : isCredit
                                ? 'text-[#047857] dark:text-emerald-300'
                                : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {isTransfer ? '' : isCredit ? '+' : '-'}
                          {formatINR(tx.amount)}
                        </p>
                        {tx.status && (
                          <span className="text-[10px] font-semibold text-slate-500 dark:text-emerald-300/75 capitalize">
                            {tx.status}
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        );

      default:
        return null;
    }
  };

  // Priority cards bubble to the front within each group while preserving custom order
  const sortWithPriority = (ids: DashboardHomeSectionId[]): DashboardHomeSectionId[] => {
    const pinned = ids.filter((id) => prioritySet.has(id));
    const regular = ids.filter((id) => !prioritySet.has(id));
    return [...pinned, ...regular];
  };

  // Ordered enabled Main Balance Cards (3 top cards: Available, Bank, Cash)
  const orderedBalanceNodes: React.ReactNode[] = [];
  for (const sectionId of sortWithPriority(
    homePreferences.sectionOrder.filter((id) => BALANCE_SECTION_IDS.has(id))
  )) {
    const card = renderBalanceCard(sectionId);
    if (card) orderedBalanceNodes.push(card);
  }

  // Ordered enabled Summary Cards (Income, Expenses, Chitty, Monthly Budget, House Rent, Money Given, Money Taken)
  const orderedSummaryNodes: React.ReactNode[] = [];
  for (const sectionId of sortWithPriority(
    homePreferences.sectionOrder.filter(
      (id) => MAIN_SECTION_SET.has(id) && !BALANCE_SECTION_IDS.has(id)
    )
  )) {
    const card = renderSummaryGridCard(sectionId);
    if (card) orderedSummaryNodes.push(card);
  }

  // Ordered enabled Optional Sections
  const orderedOptionalNodes: React.ReactNode[] = [];
  let compactBuffer: { id: DashboardHomeSectionId; node: React.ReactNode }[] = [];

  const flushCompactBuffer = (suffix: string) => {
    if (compactBuffer.length === 0) return;
    orderedOptionalNodes.push(
      <div
        key={`optional-grid-${suffix}`}
        className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4"
      >
        {compactBuffer.map((item) => (
          <React.Fragment key={item.id}>{item.node}</React.Fragment>
        ))}
      </div>
    );
    compactBuffer = [];
  };

  for (const sectionId of sortWithPriority(
    homePreferences.sectionOrder.filter((id) => OPTIONAL_SECTION_SET.has(id))
  )) {
    const rendered = renderOptionalSectionContent(sectionId);
    if (!rendered) continue;
    if (COMPACT_OPTIONAL_GRID_SECTIONS.has(sectionId)) {
      compactBuffer.push({ id: sectionId, node: rendered });
    } else {
      flushCompactBuffer(sectionId);
      orderedOptionalNodes.push(<React.Fragment key={sectionId}>{rendered}</React.Fragment>);
    }
  }
  flushCompactBuffer('end');

  const orderedMainCustomizeList = homePreferences.sectionOrder
    .filter((id) => MAIN_SECTION_SET.has(id))
    .map((id) => HOME_CUSTOMIZATION_SECTIONS.find((s) => s.id === id))
    .filter((s): s is (typeof HOME_CUSTOMIZATION_SECTIONS)[number] => Boolean(s));

  const orderedOptionalCustomizeList = homePreferences.sectionOrder
    .filter((id) => OPTIONAL_SECTION_SET.has(id))
    .map((id) => HOME_CUSTOMIZATION_SECTIONS.find((s) => s.id === id))
    .filter((s): s is (typeof HOME_CUSTOMIZATION_SECTIONS)[number] => Boolean(s));

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Banking Action Header */}
      <div
        aria-label="Home Banking Actions"
        className="flex items-center justify-between gap-2 px-1"
      >
        <div className="flex items-center gap-2 min-w-0">
          <BrandLogo
            logoUrl={branding.logoUrl}
            cachedLogoDataUrl={cachedLogoDataUrl}
            appName={branding.appName}
            sizeClassName="w-7 h-7 sm:w-8 sm:h-8"
          />
          <span className="text-xs sm:text-sm font-extrabold font-display text-[#064E3B] dark:text-emerald-100 truncate">
            {selectedDate ? formatISTDateLabel(selectedDate) : monthName}
          </span>
          {selectedDate && (
            <button
              type="button"
              onClick={() => setSelectedDate(null)}
              data-testid="home-clear-date-filter-btn"
              title="Clear selected date filter"
              aria-label="Clear selected date filter"
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300/70 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800 hover:bg-amber-100 dark:border-amber-600/50 dark:bg-amber-950/60 dark:text-amber-200 transition shrink-0"
            >
              <X className="w-3 h-3" />
              <span>Month</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setCustomizeCardsOpen(true)}
            data-testid="dashboard-customize-cards-btn"
            aria-label="Customize Home"
            title="Customize Home"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-[#D4AF37]/45 bg-[#FDF8EC] text-[#926F1B] hover:bg-[#FAF0D7] dark:bg-amber-950/45 dark:text-amber-300 dark:border-amber-500/40 active:scale-95 transition shrink-0 shadow-xs"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setPerformanceModalOpen(true)}
            data-testid="quick-action-performance-btn"
            aria-label="Workspace Performance"
            title="Workspace Performance"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-teal-200 bg-teal-50 text-[#0D9488] hover:bg-teal-100 dark:border-teal-700/55 dark:bg-teal-950/60 dark:text-teal-300 dark:hover:bg-teal-900/60 active:scale-95 transition shrink-0 shadow-xs"
          >
            <Gauge className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setReferModalOpen(true)}
            data-testid="quick-action-refer-btn"
            aria-label="Refer a Friend"
            title="Refer a Friend"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-violet-200 bg-violet-50 text-[#7C3AED] hover:bg-violet-100 dark:border-violet-700/55 dark:bg-violet-950/60 dark:text-violet-300 dark:hover:bg-violet-900/60 active:scale-95 transition shrink-0 shadow-xs"
          >
            <Share2 className="w-4 h-4" />
          </button>

          {canSection('bankAccounts', 'edit') && (
            <button
              type="button"
              onClick={() => setTransferModalOpen(true)}
              data-testid="quick-action-transfer-btn"
              aria-label={translate(language, 'action.transferMoney', 'Transfer Money')}
              title={translate(language, 'action.transferMoney', 'Transfer Money')}
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-blue-200 bg-blue-50 text-[#2563EB] hover:bg-blue-100 dark:border-blue-800/55 dark:bg-blue-950/55 dark:text-blue-300 dark:hover:bg-blue-900/60 active:scale-95 transition shrink-0 shadow-xs"
            >
              <ArrowLeftRight className="w-4 h-4" />
            </button>
          )}
          {canSection('expenses', 'add') && (
            <button
              type="button"
              onClick={() => onOpenQuickAdd('expense')}
              data-testid="quick-action-add-btn"
              aria-label={translate(language, 'action.addTransaction', 'Add Transaction')}
              title={translate(language, 'action.addTransaction', 'Add Transaction')}
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl aurora-hero-gradient text-[#FDE68A] border border-[#D4AF37]/45 shadow-sm hover:brightness-105 active:scale-95 transition shrink-0"
            >
              <Plus className="w-4 h-4 stroke-[2.75]" />
            </button>
          )}
        </div>
      </div>

      {/* Main Balance Cards: Available Balance, Total Bank Balance & Cash in Hand */}
      {orderedBalanceNodes.length > 0 && (
        <section
          aria-label="Primary Balances"
          data-testid="primary-balance-cards"
          className="space-y-3"
        >
          {cardsVisibility.availableBalance !== false && renderBalanceCard('availableBalance')}
          {(cardsVisibility.bankBalances !== false || cardsVisibility.cashBalance !== false) && (
            <div className="grid grid-cols-2 gap-3">
              {orderedBalanceNodes.filter((_, idx) => {
                // Render non-hero balance cards in 2-col row
                return true;
              }).length > 0 &&
                homePreferences.sectionOrder
                  .filter(
                    (id) =>
                      (id === 'bankBalances' || id === 'cashBalance') &&
                      cardsVisibility[id] !== false
                  )
                  .map((id) => renderBalanceCard(id))}
            </div>
          )}
        </section>
      )}

      {/* Compact Financial Summary Cards Grid (2-col mobile, 3/4-col desktop) */}
      {orderedSummaryNodes.length > 0 ? (
        <section
          aria-label="Financial Summary Cards"
          data-testid="summary-banking-grid"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3"
        >
          {orderedSummaryNodes}
        </section>
      ) : orderedBalanceNodes.length === 0 ? (
        <div className="rounded-3xl aurora-glass-card p-6 text-center space-y-3">
          <p className="text-sm font-bold text-[#064E3B] dark:text-emerald-100">
            All Home financial cards are currently hidden.
          </p>
          <button
            type="button"
            onClick={() => setCustomizeCardsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#047857] text-white px-4 py-2 text-xs font-bold hover:bg-[#064E3B] transition"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Open Customize Home</span>
          </button>
        </div>
      ) : null}

      {/* Monthly Financial Summary: Income vs Expenses & Net Difference */}
      <section
        data-testid="dashboard-income-expense-comparison"
        className="rounded-2xl aurora-glass-card border border-emerald-900/12 dark:border-emerald-800/45 p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs sm:text-sm font-extrabold font-display text-[#064E3B] dark:text-emerald-100">
              Monthly Financial Summary · {activePeriodLabel}
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-emerald-200/75 mt-0.5">
              {netPeriodSavings >= 0 ? 'Remaining / Net Surplus' : 'Net Deficit'}:{' '}
              <strong
                className={`tabular-nums ${
                  netPeriodSavings >= 0
                    ? 'text-[#047857] dark:text-emerald-300'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {netPeriodSavings >= 0 ? '+' : ''}
                {formatINR(netPeriodSavings)}
              </strong>
              {financialOverview.totalIncome > 0 && ` · Savings ${savingsRatePercent}%`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTo('reports')}
            className="text-xs font-bold text-[#047857] dark:text-emerald-300 hover:underline whitespace-nowrap"
          >
            {translate(language, 'nav.reports', 'Reports')} →
          </button>
        </div>
        {(() => {
          const barMax = Math.max(financialOverview.totalIncome, financialOverview.totalExpenses, 1);
          const incWidth = Math.round((financialOverview.totalIncome / barMax) * 100);
          const expWidth = Math.round((financialOverview.totalExpenses / barMax) * 100);
          return (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-bold">
                  <span className="text-[#064E3B] dark:text-emerald-200">
                    {translate(language, 'kpi.totalIncome', 'Total Income')}
                  </span>
                  <span className="tabular-nums text-[#047857] dark:text-emerald-300">
                    {formatINR(financialOverview.totalIncome)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-[#0D201A] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#047857] to-[#10B981] aurora-bar-animate"
                    style={{ width: `${incWidth}%` }}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-bold">
                  <span className="text-rose-700 dark:text-rose-300">
                    {translate(language, 'kpi.totalExpenses', 'Total Expenses')}
                  </span>
                  <span className="tabular-nums text-rose-600 dark:text-rose-300">
                    {formatINR(financialOverview.totalExpenses)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-[#0D201A] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-rose-600 to-amber-500 aurora-bar-animate"
                    style={{ width: `${expWidth}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })()}
      </section>

      {homePreferences.showSmartInsights !== false && smartInsights.length > 0 && (
        <section
          data-testid="dashboard-smart-insights"
          className="rounded-2xl aurora-glass-card border border-[#D4AF37]/35 dark:border-emerald-800/50 p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-[#FDF8EC] dark:bg-amber-950/60 border border-[#D4AF37]/40 text-[#926F1B] dark:text-amber-300">
                <Sparkles className="w-4 h-4" />
              </span>
              <div>
                <h3 className="text-xs sm:text-sm font-extrabold font-display text-[#064E3B] dark:text-emerald-100">
                  {translate(language, 'coach.title', 'Smart Financial Insights')}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-emerald-300/75">
                  {translate(language, 'coach.truthfulSubtitle', 'Calculated live from your actual ledger balances & dues')}
                </p>
              </div>
            </div>
            {canSection('dashboard', 'view') && visibleDb.settings.modules.aiCoach !== false && (
              <button
                type="button"
                onClick={() => onNavigateTo('aiCoach')}
                className="text-xs font-bold text-[#047857] dark:text-emerald-300 hover:underline whitespace-nowrap"
              >
                Open Insights →
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {smartInsights.map((ins) => {
              const loc = getLocalizedInsightText(ins, language);
              const toneClass =
                ins.severity === 'critical'
                  ? 'border-rose-200 bg-rose-50/70 dark:border-rose-800/55 dark:bg-rose-950/45'
                  : ins.severity === 'warning'
                    ? 'border-amber-200 bg-amber-50/70 dark:border-amber-800/55 dark:bg-amber-950/45'
                    : ins.severity === 'positive'
                      ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-800/55 dark:bg-emerald-950/45'
                      : 'border-slate-200 bg-white/80 dark:border-emerald-800/45 dark:bg-[#10261F]';
              return (
                <div key={ins.id} className={`rounded-xl border p-3 text-xs space-y-1 ${toneClass}`}>
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-extrabold text-[#064E3B] dark:text-emerald-100 leading-snug">
                      {loc.title}
                    </p>
                    {ins.metricValue && (
                      <span className="font-extrabold tabular-nums text-[#047857] dark:text-emerald-300 shrink-0">
                        {ins.metricValue}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-emerald-200/80 leading-relaxed line-clamp-2">
                    {loc.body}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Optional Sections (Only rendered when enabled by the user in Customize Home) */}
      {orderedOptionalNodes}

      {/* Set / Edit Monthly Expense Budget Modal */}
      <ResponsiveModal
        isOpen={limitModalOpen}
        onClose={() => setLimitModalOpen(false)}
        maxWidthClass="max-w-md"
        title={overallBudgetStatus.limitAmount > 0 ? 'Edit Monthly Expense Budget' : 'Set Monthly Expense Budget'}
        subtitle={`Overall household spending target for ${overallBudgetStatus.monthLabel}`}
      >
        <form onSubmit={handleSaveMonthlyLimit} className="space-y-3 text-xs">
          {limitError && <p className="font-bold text-rose-600">{limitError}</p>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Monthly Limit (₹)</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  required
                  min="1"
                  value={limitAmountInput}
                  onChange={(e) => setLimitAmountInput(e.target.value)}
                  placeholder="e.g. 50000"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-[#0F172A] bg-white"
                />
                <AmountCalculator currentAmount={limitAmountInput} onApply={setLimitAmountInput} />
              </div>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Alert Threshold (%)</label>
              <input
                type="number"
                min="10"
                max="100"
                value={limitThresholdInput}
                onChange={(e) => setLimitThresholdInput(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0F172A] bg-white"
              />
            </div>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Apply To</label>
            <select
              value={limitScopeInput}
              onChange={(e) => setLimitScopeInput(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0F172A] bg-white"
            >
              <option value="recurring">Every Month (Recurring Default)</option>
              <option value={activeRange.yearMonth}>{overallBudgetStatus.monthLabel} Only</option>
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Notes</label>
            <input
              value={limitNotesInput}
              onChange={(e) => setLimitNotesInput(e.target.value)}
              placeholder="Optional spending goal notes"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-[#0F172A] bg-white"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setLimitModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 font-bold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingLimit}
              className="rounded-xl bg-[#047857] px-4 py-2 font-bold text-white hover:bg-[#064E3B] disabled:opacity-50"
            >
              {savingLimit ? 'Saving...' : 'Save Limit'}
            </button>
          </div>
        </form>
      </ResponsiveModal>

      {/* Customize Home Modal: Grouped into MAIN FINANCIAL CARDS & OPTIONAL SECTIONS */}
      <ResponsiveModal
        isOpen={customizeCardsOpen}
        onClose={() => setCustomizeCardsOpen(false)}
        maxWidthClass="max-w-xl"
        title="Customize Home"
        subtitle="Turn sections ON/OFF and reorder them for your personal Home screen"
        footer={
          <div className="flex items-center justify-between gap-2 w-full">
            <button
              type="button"
              disabled={savingCards}
              onClick={() => void handleResetHomeLayout()}
              data-testid="customize-home-restore-default-btn"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-900/15 dark:border-emerald-700/50 bg-white dark:bg-[#10261F] px-3 py-2 text-xs font-bold text-[#064E3B] dark:text-emerald-100 hover:bg-emerald-50 dark:hover:bg-emerald-900/40"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#047857] dark:text-emerald-300" />
              <span>Restore Default</span>
            </button>
            <button
              type="button"
              onClick={() => setCustomizeCardsOpen(false)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] text-xs font-bold text-white hover:brightness-105 transition"
            >
              Done
            </button>
          </div>
        }
      >
        <div className="space-y-5">
          {/* Group 0: Card Style & Smart Insights Widget */}
          <div className="rounded-xl border border-emerald-900/12 dark:border-emerald-800/45 bg-[#FAF8F3] dark:bg-[#10261F] p-3.5 space-y-3">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#047857] dark:text-emerald-300">
                CARD STYLE &amp; SMART INSIGHTS
              </p>
              <div className="grid grid-cols-3 gap-2 mt-2">
                {(
                  [
                    { id: 'aurora_glass', label: 'Aurora Glass' },
                    { id: 'minimal_emerald', label: 'Minimal Emerald' },
                    { id: 'royal_gold', label: 'Royal Gold' },
                  ] as const
                ).map((st) => {
                  const active = (homePreferences.cardStyle || 'aurora_glass') === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      disabled={savingCards}
                      data-testid={`customize-card-style-${st.id}`}
                      onClick={() => void handleChangeCardStyle(st.id)}
                      className={`rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                        active
                          ? 'border-[#047857] bg-[#047857] text-white shadow-xs'
                          : 'border-emerald-900/15 dark:border-emerald-700/50 bg-white dark:bg-[#0D201A] text-slate-700 dark:text-emerald-100 hover:bg-emerald-50 dark:hover:bg-emerald-900/40'
                      }`}
                    >
                      {st.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-emerald-900/10 dark:border-emerald-800/45 text-xs">
              <div>
                <p className="font-bold text-[#0F172A] dark:text-emerald-100">Smart Financial Insights Widget</p>
                <p className="text-[11px] text-slate-500 dark:text-emerald-300/75">
                  Show live safe-to-spend, budget &amp; receivable highlights on Home
                </p>
              </div>
              <button
                type="button"
                disabled={savingCards}
                data-testid="customize-smart-insights-toggle"
                onClick={() => void handleToggleSmartInsights()}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                  homePreferences.showSmartInsights !== false
                    ? 'bg-[#047857] text-white'
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-200'
                }`}
              >
                {homePreferences.showSmartInsights !== false ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {/* Group 1: MAIN FINANCIAL CARDS */}
          <div className="space-y-2">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#047857] dark:text-emerald-300">
              MAIN FINANCIAL CARDS
            </p>
            <div className="space-y-1.5">
              {orderedMainCustomizeList.map((sec, idx) => {
                const isShown = cardsVisibility[sec.id] !== false;
                const isPriority = prioritySet.has(sec.id);
                return (
                  <div
                    key={sec.id}
                    data-testid={`customize-modal-row-${sec.id}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-900/12 bg-[#FAF8F3] dark:bg-[#10261F] dark:border-emerald-800/45 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-[#0F172A] dark:text-emerald-100 truncate block">
                        {idx + 1}. {sec.label}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-emerald-300/75 truncate block">{sec.description}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={savingCards}
                        onClick={() => void handleTogglePriorityCard(sec.id)}
                        data-testid={`customize-priority-star-${sec.id}`}
                        aria-label={`Pin ${sec.label} as priority`}
                        title={isPriority ? 'Pinned as priority' : 'Pin as priority'}
                        className={`p-1.5 rounded-lg border transition ${
                          isPriority
                            ? 'bg-amber-50 border-amber-400 text-amber-600 dark:bg-amber-950/60 dark:border-amber-500 dark:text-amber-300'
                            : 'border-emerald-900/12 bg-white text-slate-400 hover:text-amber-600 dark:bg-[#0D201A] dark:border-emerald-800/45'
                        }`}
                      >
                        <Star className={`w-3.5 h-3.5 ${isPriority ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        disabled={savingCards || idx === 0}
                        onClick={() => void handleMoveHomeSectionWithinGroup(sec.id, 'up', 'main')}
                        aria-label={`Move ${sec.label} up`}
                        className="p-1.5 rounded-lg border border-emerald-900/12 bg-white text-slate-600 hover:bg-emerald-50 disabled:opacity-35 dark:bg-[#0D201A] dark:text-emerald-200 dark:border-emerald-800/45"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={savingCards || idx === orderedMainCustomizeList.length - 1}
                        onClick={() => void handleMoveHomeSectionWithinGroup(sec.id, 'down', 'main')}
                        aria-label={`Move ${sec.label} down`}
                        className="p-1.5 rounded-lg border border-emerald-900/12 bg-white text-slate-600 hover:bg-emerald-50 disabled:opacity-35 dark:bg-[#0D201A] dark:text-emerald-200 dark:border-emerald-800/45"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={savingCards}
                        onClick={() => void handleToggleHomeSection(sec.id)}
                        className={`ml-1 px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                          isShown ? 'bg-[#047857] text-white' : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {isShown ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Group 2: OPTIONAL SECTIONS */}
          <div className="space-y-2 pt-3 border-t border-emerald-900/10">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#926F1B] dark:text-amber-300">
              OPTIONAL SECTIONS
            </p>
            <div className="space-y-1.5">
              {orderedOptionalCustomizeList.map((sec, idx) => {
                const isShown = cardsVisibility[sec.id] !== false;
                const isPriority = prioritySet.has(sec.id);
                return (
                  <div
                    key={sec.id}
                    data-testid={`customize-modal-row-${sec.id}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-900/12 bg-[#FAF8F3] dark:bg-[#10261F] dark:border-emerald-800/45 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-[#0F172A] dark:text-emerald-100 truncate block">
                        {idx + 1}. {sec.label}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-emerald-300/75 truncate block">{sec.description}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={savingCards}
                        onClick={() => void handleTogglePriorityCard(sec.id)}
                        data-testid={`customize-priority-star-${sec.id}`}
                        aria-label={`Pin ${sec.label} as priority`}
                        title={isPriority ? 'Pinned as priority' : 'Pin as priority'}
                        className={`p-1.5 rounded-lg border transition ${
                          isPriority
                            ? 'bg-amber-50 border-amber-400 text-amber-600 dark:bg-amber-950/60 dark:border-amber-500 dark:text-amber-300'
                            : 'border-emerald-900/12 bg-white text-slate-400 hover:text-amber-600 dark:bg-[#0D201A] dark:border-emerald-800/45'
                        }`}
                      >
                        <Star className={`w-3.5 h-3.5 ${isPriority ? 'fill-current' : ''}`} />
                      </button>
                      <button
                        type="button"
                        disabled={savingCards || idx === 0}
                        onClick={() => void handleMoveHomeSectionWithinGroup(sec.id, 'up', 'optional')}
                        aria-label={`Move ${sec.label} up`}
                        className="p-1.5 rounded-lg border border-emerald-900/12 bg-white text-slate-600 hover:bg-emerald-50 disabled:opacity-35 dark:bg-[#0D201A] dark:text-emerald-200 dark:border-emerald-800/45"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={savingCards || idx === orderedOptionalCustomizeList.length - 1}
                        onClick={() => void handleMoveHomeSectionWithinGroup(sec.id, 'down', 'optional')}
                        aria-label={`Move ${sec.label} down`}
                        className="p-1.5 rounded-lg border border-emerald-900/12 bg-white text-slate-600 hover:bg-emerald-50 disabled:opacity-35 dark:bg-[#0D201A] dark:text-emerald-200 dark:border-emerald-800/45"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={savingCards}
                        onClick={() => void handleToggleHomeSection(sec.id)}
                        className={`ml-1 px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                          isShown ? 'bg-[#047857] text-white' : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {isShown ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </ResponsiveModal>

      <BreakdownModal data={breakdown} onClose={() => setBreakdown(null)} />
      <BankTransferModal
        isOpen={transferModalOpen}
        onClose={() => setTransferModalOpen(false)}
      />
      <ReferFriendModal
        isOpen={referModalOpen}
        onClose={() => setReferModalOpen(false)}
        appName={branding.appName}
        senderName={senderDisplayName}
      />

      {/* Quick Workspace Performance Modal */}
      <ResponsiveModal
        isOpen={performanceModalOpen}
        onClose={() => setPerformanceModalOpen(false)}
        maxWidthClass="max-w-lg"
        title="Quick Workspace Performance"
        subtitle={`Live financial health snapshot · ${activePeriodLabel}`}
        footer={
          <div className="flex items-center justify-between gap-2 w-full">
            {canSection('reports', 'view') ? (
              <button
                type="button"
                onClick={() => {
                  setPerformanceModalOpen(false);
                  onNavigateTo('reports');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-700/30 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-[#047857] hover:bg-emerald-100 dark:border-emerald-700/50 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/50 transition"
              >
                <span>Open Detailed Reports</span>
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => setPerformanceModalOpen(false)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] text-xs font-bold text-white hover:brightness-105 transition"
            >
              Done
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs" data-testid="workspace-performance-modal-body">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-emerald-900/12 bg-[#FAF8F3] p-3.5 dark:border-emerald-800/50 dark:bg-[#10261F]">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/75">
                Available Liquidity
              </p>
              <p className="mt-1 text-base font-extrabold text-[#064E3B] dark:text-emerald-200 tabular-nums">
                {formatINR(financialOverview.availableBalance)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-emerald-200/70">
                {financialOverview.activeBankCount} bank(s) · {financialOverview.activeCashCount} cash
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-900/12 bg-[#FAF8F3] p-3.5 dark:border-emerald-800/50 dark:bg-[#10261F]">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/75">
                Net Period Cash Flow
              </p>
              <p
                className={`mt-1 text-base font-extrabold tabular-nums ${
                  netPeriodSavings >= 0
                    ? 'text-[#047857] dark:text-emerald-300'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {netPeriodSavings >= 0 ? '+' : ''}
                {formatINR(netPeriodSavings)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-emerald-200/70">
                Savings Rate: {savingsRatePercent}%
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-900/12 bg-[#FAF8F3] p-3.5 dark:border-emerald-800/50 dark:bg-[#10261F]">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/75">
                Total Income ({activePeriodLabel})
              </p>
              <p className="mt-1 text-base font-extrabold text-[#0D9488] dark:text-teal-300 tabular-nums">
                {formatINR(financialOverview.totalIncome)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-emerald-200/70">
                {financialOverview.incomeCount} credited item(s)
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-900/12 bg-[#FAF8F3] p-3.5 dark:border-emerald-800/50 dark:bg-[#10261F]">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/75">
                Total Expenses ({activePeriodLabel})
              </p>
              <p className="mt-1 text-base font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                {formatINR(financialOverview.totalExpenses)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-emerald-200/70">
                {financialOverview.expenseCount} entry/entries
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-emerald-900/12 bg-white p-3.5 space-y-2 dark:border-emerald-800/50 dark:bg-[#0D201A]">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#0F172A] dark:text-emerald-100">
                Monthly Expense Budget
              </span>
              <span className="font-extrabold text-[#047857] dark:text-emerald-300 tabular-nums">
                {overallBudgetStatus.limitAmount > 0
                  ? `${Math.round(overallBudgetStatus.percentUsed)}% of ${formatINR(overallBudgetStatus.limitAmount)}`
                  : 'No Limit Configured'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#0F172A] dark:text-emerald-100">
                Pending Bills &amp; Reminders
              </span>
              <span className="inline-flex items-center gap-1 font-bold text-slate-600 dark:text-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#047857] dark:text-emerald-400" />
                <span>
                  {pendingActionCount === 0
                    ? 'All caught up'
                    : `${pendingActionCount} pending item(s)`}
                </span>
              </span>
            </div>
          </div>
        </div>
      </ResponsiveModal>
    </div>
  );
};
