import React, { useMemo, useRef, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import {
  calculateDateAndMonthExpenseTotals,
  formatINR,
} from '../utils/finance';
import {
  formatISTDateLabel,
  getISTDateString,
} from '../utils/dateIST';
import {
  DashboardFilterPreset,
  getISTWeekRange,
  resolveDashboardDateRange,
} from '../utils/dashboardFilters';
import {
  EXPENSE_PAYMENT_METHODS,
  isCashPaymentMethod,
} from '../utils/expenseHelpers';
import { ExpenseRecord } from '../types/finance';
import { PhotoViewerModal } from '../components/PhotoViewerModal';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../components/AdminDeleteModal';
import { ExpenseFormModal, SavedExpenseOutcome } from '../components/ExpenseFormModal';
import {
  CategoryManagerModal,
  resolveCategoryIcon,
} from '../components/ExpenseCategorySelector';
import { NotificationSettingsModal } from '../components/NotificationSettingsModal';
import {
  Receipt,
  Plus,
  CheckCircle2,
  Clock,
  Camera,
  Trash2,
  Edit2,
  Calendar,
  Building2,
  Tag,
  Search,
  X,
  Eye,
  Wallet,
  Smartphone,
  FolderCog,
  Bell,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

export type ExpensesSectionTab = 'all' | 'house_rent' | 'bescom';

interface ExpensesViewProps {
  onOpenQuickAdd?: (tab?: 'expense') => void;
  initialSection?: ExpensesSectionTab;
}

interface BalanceNotice {
  title: string;
  accountName: string;
  accountId: string;
  tone: 'success' | 'info';
}

const EXPENSE_PRESETS: { id: DashboardFilterPreset; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'this_week', label: 'This Week' },
  { id: 'last_week', label: 'Last Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'previous_month', label: 'Last Month' },
  { id: 'single_date', label: 'Specific Date' },
  { id: 'custom_range', label: 'Custom Range' },
];

export const ExpensesView: React.FC<ExpensesViewProps> = () => {
  const {
    db,
    selectedMonth,
    selectedDate,
    setSelectedDate,
    activeFamilyMember,
    saveExpense,
    deleteExpense,
    saveCategory,
    actionError,
    isRecordVisible,
    canSection,
  } = useFinance();

  const todayIST = getISTDateString();
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'pending'>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | 'daily' | 'monthly'>('all');
  const [methodFilter, setMethodFilter] = useState<string>('all');
  const [preset, setPreset] = useState<DashboardFilterPreset>(
    selectedDate ? 'single_date' : 'this_month'
  );
  const [customFrom, setCustomFrom] = useState<string>(() => getISTWeekRange(todayIST).fromDate);
  const [customTo, setCustomTo] = useState<string>(() => todayIST);
  const [showHistory, setShowHistory] = useState<boolean>(false);
  const [visibleCount, setVisibleCount] = useState<number>(25);

  const [searchQuery, setSearchQuery] = useState('');
  const [notifSettingsOpen, setNotifSettingsOpen] = useState(false);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [viewingExpense, setViewingExpense] = useState<ExpenseRecord | null>(null);
  const [isCategoryManagerOpen, setIsCategoryManagerOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);
  const [deletingExpenseMeta, setDeletingExpenseMeta] = useState<{
    accountId: string;
    accountName: string;
    amount: number;
    wasPaid: boolean;
  } | null>(null);
  const [balanceNotice, setBalanceNotice] = useState<BalanceNotice | null>(null);
  const [receiptModal, setReceiptModal] = useState<{
    isOpen: boolean;
    expense: ExpenseRecord | null;
  }>({ isOpen: false, expense: null });

  const togglingIdsRef = useRef<Set<string>>(new Set());

  const expenses = useMemo(
    () => (db?.expenses || []).filter(isRecordVisible),
    [db?.expenses, isRecordVisible]
  );
  const categories = db?.categories || [];
  const bankAccounts = db?.bankAccounts || [];
  const activeDailyDate = selectedDate || todayIST;

  const resolvedRange = useMemo(
    () =>
      resolveDashboardDateRange(preset, {
        referenceDateStr: todayIST,
        selectedMonth: preset === 'this_month' ? selectedMonth : undefined,
        customSingleDate: activeDailyDate,
        customFromDate: customFrom,
        customToDate: customTo,
      }),
    [preset, todayIST, selectedMonth, activeDailyDate, customFrom, customTo]
  );

  const expTotals = useMemo(
    () =>
      calculateDateAndMonthExpenseTotals(
        expenses,
        selectedMonth,
        preset === 'single_date' || preset === 'today' ? resolvedRange.fromDate : selectedDate
      ),
    [expenses, selectedMonth, selectedDate, preset, resolvedRange.fromDate]
  );

  // Filter by resolved period range, category, status, scope, payment method, and search query
  const filteredExpenses = useMemo(() => {
    return expenses
      .filter((e) => {
        const d = String(e.date || '').slice(0, 10);
        const matchesPeriod = d >= resolvedRange.fromDate && d <= resolvedRange.toDate;
        const matchesCategory = categoryFilter === 'all' || e.categoryId === categoryFilter;
        const matchesStatus = statusFilter === 'all' || e.paymentStatus === statusFilter;
        const isFixedItem = e.isFixed || e.expenseScope === 'monthly';
        const matchesScope =
          scopeFilter === 'all' ||
          (scopeFilter === 'monthly' ? isFixedItem : !isFixedItem);
        const matchesMethod =
          methodFilter === 'all' ||
          String(e.paymentMethod || '').toLowerCase() === methodFilter.toLowerCase();
        const matchesSearch =
          !searchQuery ||
          e.payee?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          e.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          e.categoryName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          e.notes?.toLowerCase().includes(searchQuery.toLowerCase());
        return (
          matchesPeriod &&
          matchesCategory &&
          matchesStatus &&
          matchesScope &&
          matchesMethod &&
          matchesSearch
        );
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [
    expenses,
    resolvedRange.fromDate,
    resolvedRange.toDate,
    categoryFilter,
    statusFilter,
    scopeFilter,
    methodFilter,
    searchQuery,
  ]);

  const totalFiltered = filteredExpenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const totalPaid = filteredExpenses
    .filter((e) => e.paymentStatus === 'paid')
    .reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const totalPending = totalFiltered - totalPaid;

  const canAdd = canSection('expenses', 'add');
  const canEdit = canSection('expenses', 'edit');
  const canDelete = canSection('expenses', 'delete');
  const paginatedExpenses = filteredExpenses.slice(0, visibleCount);

  const selectedCategoryBudgetInfo = useMemo(() => {
    if (categoryFilter === 'all') return null;
    const cat = categories.find((c) => c.id === categoryFilter);
    const budget = Number(cat?.monthlyBudget || 0);
    if (!cat || budget <= 0) return null;
    const spentThisMonth = expenses
      .filter((e) => e.categoryId === cat.id && (!selectedMonth || e.date?.startsWith(selectedMonth)))
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    const pct = Math.min(100, Math.round((spentThisMonth / budget) * 100));
    return {
      name: cat.name,
      budget,
      spentThisMonth,
      pct,
      over: spentThisMonth > budget,
    };
  }, [categoryFilter, categories, expenses, selectedMonth]);

  const liveNoticeAccount = balanceNotice
    ? bankAccounts.find((b) => b.id === balanceNotice.accountId)
    : undefined;

  const handleToggleStatus = async (expense: ExpenseRecord) => {
    if (togglingIdsRef.current.has(expense.id)) return;
    togglingIdsRef.current.add(expense.id);
    try {
      const nextStatus = expense.paymentStatus === 'paid' ? 'pending' : 'paid';
      const ok = await saveExpense({
        ...expense,
        paymentStatus: nextStatus,
      });
      if (ok && expense.bankAccountId) {
        const acc = bankAccounts.find((b) => b.id === expense.bankAccountId);
        if (acc) {
          setBalanceNotice({
            title:
              nextStatus === 'paid'
                ? `Marked as Paid — ${formatINR(expense.amount)} deducted`
                : `Marked as Pending — ${formatINR(expense.amount)} restored`,
            accountName: acc.name,
            accountId: acc.id,
            tone: 'info',
          });
        }
      }
    } finally {
      togglingIdsRef.current.delete(expense.id);
    }
  };

  const handleExpenseSaved = (outcome: SavedExpenseOutcome) => {
    const matched = bankAccounts.find((b) => b.name === outcome.accountName);
    if (matched) {
      setBalanceNotice({
        title:
          outcome.paymentStatus === 'paid'
            ? outcome.mode === 'add'
              ? `Expense saved (${outcome.paymentMethod}) — ${formatINR(outcome.amount)} deducted`
              : `Expense updated (${outcome.paymentMethod}) — balance recalculated`
            : outcome.mode === 'add'
              ? `Pending expense saved (${formatINR(outcome.amount)})`
              : `Expense updated (${formatINR(outcome.amount)})`,
        accountName: matched.name,
        accountId: matched.id,
        tone: 'success',
      });
    }
  };

  const renderMethodIcon = (method?: string) => {
    if (isCashPaymentMethod(method)) {
      return <Wallet className="w-3.5 h-3.5 text-emerald-600" />;
    }
    if (String(method || '').toLowerCase() === 'upi') {
      return <Smartphone className="w-3.5 h-3.5 text-indigo-600" />;
    }
    return <Building2 className="w-3.5 h-3.5 text-slate-500" />;
  };

  const viewingBank = viewingExpense
    ? bankAccounts.find((b) => b.id === viewingExpense.bankAccountId)
    : undefined;
  const viewingCategory = viewingExpense
    ? categories.find((c) => c.id === viewingExpense.categoryId)
    : undefined;

  return (
    <div className="space-y-4">
      {/* Compact Header Banner */}
      <div className="luxury-hero-emerald rounded-2xl p-4 sm:p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-[#F5E1A4] uppercase tracking-wider">
              {resolvedRange.label} · {resolvedRange.fromDate === resolvedRange.toDate ? formatISTDateLabel(resolvedRange.fromDate) : `${resolvedRange.fromDate} → ${resolvedRange.toDate}`}
            </span>
            <h2 className="text-lg sm:text-xl font-black font-display mt-0.5">
              Expenses &amp; Daily Spending
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setNotifSettingsOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-white/10 text-white border border-white/20 font-bold rounded-xl hover:bg-white/20 active:scale-95 transition text-xs"
              title="Configure Reminder Sounds"
            >
              <Bell className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Reminders</span>
            </button>

            {canEdit && (
              <button
                type="button"
                onClick={() => setIsCategoryManagerOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 bg-white/10 text-white border border-white/20 font-bold rounded-xl hover:bg-white/20 active:scale-95 transition text-xs"
              >
                <FolderCog className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Categories</span>
              </button>
            )}

            {canAdd && (
              <button
                type="button"
                onClick={() => setIsAddModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] text-[#064E3B] font-extrabold rounded-xl shadow hover:bg-[#e0be53] active:scale-95 transition text-xs"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>Add Expense</span>
              </button>
            )}
          </div>
        </div>

        {/* Separate Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5 mt-4 pt-3 border-t border-white/15">
          <div>
            <p className="text-[11px] sm:text-xs text-emerald-200 uppercase tracking-wider font-bold">
              Period Total
            </p>
            <p className="text-base sm:text-2xl font-extrabold font-display tabular-nums mt-0.5">
              {formatINR(totalFiltered)}
            </p>
          </div>
          <div>
            <p className="text-[11px] sm:text-xs text-emerald-200 uppercase tracking-wider font-bold">
              Paid
            </p>
            <p className="text-base sm:text-2xl font-extrabold font-display text-emerald-200 tabular-nums mt-0.5">
              {formatINR(totalPaid)}
            </p>
          </div>
          <div>
            <p className="text-[11px] sm:text-xs text-emerald-200 uppercase tracking-wider font-bold">
              Pending / Due
            </p>
            <p className="text-base sm:text-2xl font-extrabold font-display text-[#F5E1A4] tabular-nums mt-0.5">
              {formatINR(totalPending)}
            </p>
          </div>
          <div>
            <p className="text-[11px] sm:text-xs text-emerald-200 uppercase tracking-wider font-bold">
              Month Total Expenses
            </p>
            <p className="text-base sm:text-2xl font-extrabold font-display text-white tabular-nums mt-0.5">
              {formatINR(expTotals.monthTotal)}
            </p>
          </div>
        </div>
      </div>

      {/* Live Updated Account Balance Confirmation Banner */}
      {balanceNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-[#047857]/30 bg-[#EBF5F0] px-4 py-3 text-[#064E3B] shadow-2xs"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-5 h-5 text-[#047857] shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">{balanceNotice.title}</p>
              <p className="text-xs text-[#047857] tabular-nums">
                Updated balance in <strong>{liveNoticeAccount?.name || balanceNotice.accountName}</strong>:{' '}
                <span className="font-black text-[#064E3B]">
                  {formatINR(liveNoticeAccount?.currentBalance ?? 0)}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setBalanceNotice(null)}
            aria-label="Dismiss balance update notice"
            className="rounded-lg p-1 text-[#047857] hover:bg-emerald-100 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="rounded-2xl aurora-glass-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Date Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            {EXPENSE_PRESETS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPreset(opt.id);
                  setVisibleCount(25);
                  if (opt.id === 'single_date' && !selectedDate) {
                    setSelectedDate(todayIST);
                  }
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  preset === opt.id
                    ? 'bg-[#047857] text-white border-[#047857]'
                    : 'bg-[#FBF9F5] dark:bg-[#10261F] text-[#111827] dark:text-emerald-100 border-[#E5E7EB] dark:border-emerald-800/50 hover:bg-[#EBF5F0] dark:hover:bg-emerald-900/40'
                }`}
              >
                {opt.label}
              </button>
            ))}

            {preset === 'single_date' && (
              <input
                type="date"
                value={activeDailyDate}
                onChange={(e) => setSelectedDate(e.target.value || null)}
                className="rounded-xl border border-[#E5E7EB] dark:border-emerald-800/60 bg-white dark:bg-[#10261F] text-slate-800 dark:text-emerald-100 px-3 py-1.5 text-xs font-semibold focus:outline-none"
              />
            )}
            {preset === 'custom_range' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => e.target.value && setCustomFrom(e.target.value)}
                  className="rounded-xl border border-[#E5E7EB] dark:border-emerald-800/60 bg-white dark:bg-[#10261F] text-slate-800 dark:text-emerald-100 px-2.5 py-1.5 text-xs font-semibold"
                />
                <span className="text-xs text-slate-400">to</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => e.target.value && setCustomTo(e.target.value)}
                  className="rounded-xl border border-[#E5E7EB] dark:border-emerald-800/60 bg-white dark:bg-[#10261F] text-slate-800 dark:text-emerald-100 px-2.5 py-1.5 text-xs font-semibold"
                />
              </div>
            )}
          </div>

          {/* Daily Variable vs Monthly Fixed Scope */}
          <div className="flex bg-[#EBF5F0] dark:bg-[#0D201A] p-1 rounded-xl text-xs font-bold">
            {[
              { id: 'all' as const, label: 'All Types' },
              { id: 'daily' as const, label: 'Daily Variable' },
              { id: 'monthly' as const, label: 'Monthly Fixed' },
            ].map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setScopeFilter(sc.id)}
                className={`px-3 py-1.5 rounded-lg transition ${
                  scopeFilter === sc.id
                    ? 'bg-white dark:bg-emerald-800 text-[#064E3B] dark:text-white shadow-xs'
                    : 'text-[#064E3B]/70 dark:text-emerald-300/75'
                }`}
              >
                {sc.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 justify-between">
          {/* Search Box */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by shop name, category, description..."
              className="w-full pl-9 pr-8 py-2 rounded-xl border border-[#E5E7EB] dark:border-emerald-800/60 bg-white dark:bg-[#10261F] text-slate-800 dark:text-emerald-100 text-xs sm:text-sm focus:border-[#047857] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Category Filter Dropdown */}
          <div className="flex items-center gap-1.5">
            <Tag className="w-4 h-4 text-slate-400 dark:text-emerald-300" />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="rounded-xl border border-[#E5E7EB] dark:border-emerald-800/60 px-3 py-2 text-xs sm:text-sm font-medium focus:border-[#047857] focus:outline-none bg-[#FBF9F5] dark:bg-[#10261F] text-slate-800 dark:text-emerald-100"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Payment Method Filter */}
          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            aria-label="Filter by payment method"
            className="rounded-xl border border-[#E5E7EB] dark:border-emerald-800/60 px-3 py-2 text-xs sm:text-sm font-medium focus:border-[#047857] focus:outline-none bg-[#FBF9F5] dark:bg-[#10261F] text-slate-800 dark:text-emerald-100"
          >
            <option value="all">All Methods</option>
            {EXPENSE_PAYMENT_METHODS.map((pm) => (
              <option key={pm} value={pm}>
                {pm}
              </option>
            ))}
          </select>

          {/* Status Tabs */}
          <div className="flex bg-[#EBF5F0] dark:bg-[#0D201A] p-1 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1.5 rounded-lg transition ${
                statusFilter === 'all'
                  ? 'bg-white dark:bg-emerald-800 text-[#111827] dark:text-white shadow-xs'
                  : 'text-[#064E3B]/70 dark:text-emerald-300/75'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('paid')}
              className={`px-3 py-1.5 rounded-lg transition ${
                statusFilter === 'paid'
                  ? 'bg-white dark:bg-emerald-800 text-[#047857] dark:text-emerald-200 shadow-xs'
                  : 'text-[#064E3B]/70 dark:text-emerald-300/75'
              }`}
            >
              Paid
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('pending')}
              className={`px-3 py-1.5 rounded-lg transition ${
                statusFilter === 'pending'
                  ? 'bg-white dark:bg-emerald-800 text-amber-700 dark:text-amber-300 shadow-xs'
                  : 'text-[#064E3B]/70 dark:text-emerald-300/75'
              }`}
            >
              Pending
            </button>
          </div>
        </div>
      </div>

      {/* Optional Monthly Category Budget Tracker when filtering by a budgeted category */}
      {selectedCategoryBudgetInfo && (
        <div className="rounded-2xl aurora-glass-card p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <span className="font-bold text-slate-800">
              {selectedCategoryBudgetInfo.name} Monthly Budget ({selectedMonth})
            </span>
            <span
              className={`font-black tabular-nums ${
                selectedCategoryBudgetInfo.over ? 'text-red-600' : 'text-emerald-700'
              }`}
            >
              {formatINR(selectedCategoryBudgetInfo.spentThisMonth)} /{' '}
              {formatINR(selectedCategoryBudgetInfo.budget)}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all aurora-bar-animate ${
                selectedCategoryBudgetInfo.over
                  ? 'bg-red-500'
                  : selectedCategoryBudgetInfo.pct > 80
                    ? 'bg-amber-500'
                    : 'bg-gradient-to-r from-[#047857] to-[#0D9488]'
              }`}
              style={{ width: `${selectedCategoryBudgetInfo.pct}%` }}
            />
          </div>
        </div>
      )}

      {/* Collapsible Expense History Section (Collapsed by Default) */}
      <div className="rounded-2xl aurora-glass-card overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 bg-gradient-to-r from-[#ECFDF5]/75 via-[#FBF9F5] to-[#ECFEFF]/70 dark:from-[#0C211A] dark:via-[#0D201A] dark:to-[#10261F] border-b border-[#E5E7EB] dark:border-emerald-800/50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#047857] dark:text-emerald-400" />
            <h3 className="text-sm font-extrabold font-display text-[#064E3B] dark:text-emerald-100">
              Expense History ({filteredExpenses.length})
            </h3>
            <span className="text-xs text-slate-500 dark:text-emerald-300/80 tabular-nums">
              · {formatINR(totalFiltered)} total
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            data-testid="toggle-expense-history-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] dark:border-emerald-700/50 bg-white dark:bg-[#10261F] px-3.5 py-1.5 text-xs font-bold text-[#064E3B] dark:text-emerald-100 hover:border-[#D4AF37] transition"
          >
            {showHistory ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Hide History</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>View History ({filteredExpenses.length})</span>
              </>
            )}
          </button>
        </div>

        {!showHistory ? (
          <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-emerald-200/75">
            Expense history is collapsed to keep your view fast &amp; clean.{' '}
            <button
              type="button"
              onClick={() => setShowHistory(true)}
              className="font-bold text-[#047857] dark:text-emerald-300 hover:underline"
            >
              View {filteredExpenses.length} matching entries →
            </button>
          </div>
        ) : filteredExpenses.length === 0 ? (
          <div className="p-12 text-center text-slate-400 dark:text-emerald-300/70">
            <Receipt className="w-12 h-12 mx-auto mb-2 opacity-30 text-slate-400" />
            <p className="font-semibold text-slate-700 dark:text-emerald-100 text-sm">
              No expenses found for {resolvedRange.label}
            </p>
            <p className="text-xs text-slate-400 dark:text-emerald-300/70 mt-1">
              Click Add Expense to record an entry for this period.
            </p>
          </div>
        ) : (
          <>
            <div className="divide-y divide-[#E5E7EB] dark:divide-emerald-800/45">
              {paginatedExpenses.map((expense) => {
                const cat = categories.find((c) => c.id === expense.categoryId);
                const bank = bankAccounts.find((b) => b.id === expense.bankAccountId);
                const isMonthlyFixed = expense.isFixed || expense.expenseScope === 'monthly';
                const displayCategoryName = cat?.name || expense.categoryName;
                const displayPaymentMethod =
                  expense.paymentMethod || (isCashPaymentMethod(bank?.accountType) ? 'Cash' : 'UPI');
                const CatIcon = resolveCategoryIcon(cat?.iconName, displayCategoryName);

                return (
                  <div
                    key={expense.id}
                    className="p-4 hover:bg-[#FBF9F5] dark:hover:bg-emerald-950/35 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                        style={{
                          backgroundColor: cat?.color ? `${cat.color}20` : '#EBF5F0',
                          color: cat?.color || '#047857',
                        }}
                      >
                        <CatIcon className="w-5 h-5" />
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h4 className="font-bold text-[#111827] dark:text-emerald-50 text-sm sm:text-base">
                            {expense.payee || displayCategoryName}
                          </h4>
                          <span className="text-xs font-medium text-slate-500 dark:text-emerald-300/80">
                            · {displayCategoryName}
                            {isMonthlyFixed ? ' · Monthly Fixed' : ''}
                            {expense.visibility === 'personal' ? ' · Private' : ''}
                            {expense.subcategory ? ` · ${expense.subcategory}` : ''}
                          </span>
                        </div>

                        {expense.description && (
                          <p className="text-xs text-slate-600 dark:text-emerald-200/80 mt-0.5 break-words">
                            {expense.description}
                          </p>
                        )}
                        {expense.notes && (
                          <p className="text-[11px] text-slate-500 dark:text-emerald-300/70 italic mt-0.5 break-words">
                            Note: {expense.notes}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[11px] text-slate-500 dark:text-emerald-300/75">
                          <span className="flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            {expense.date}
                          </span>
                          <span className="flex items-center gap-1 font-semibold text-slate-700 dark:text-emerald-100">
                            {renderMethodIcon(displayPaymentMethod)}
                            {displayPaymentMethod}
                          </span>
                          {bank && (
                            <span className="flex items-center gap-1 text-slate-600 dark:text-emerald-200/85">
                              <Building2 className="w-3.5 h-3.5 text-slate-400" />
                              <span>
                                {bank.nickname || bank.name}
                                {bank.accountNumberMask && bank.accountType !== 'cash'
                                  ? ` (${bank.accountNumberMask})`
                                  : ''}
                              </span>
                            </span>
                          )}
                          {expense.enteredBy && (
                            <span className="text-slate-500 dark:text-emerald-300/75">· By {expense.enteredBy}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right side: Amount, Status toggle, and Actions */}
                    <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#E5E7EB] shrink-0">
                      <div className="text-left sm:text-right">
                        <p className="text-base sm:text-lg font-black text-rose-700 tabular-nums">
                          {formatINR(expense.amount)}
                        </p>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => canEdit && void handleToggleStatus(expense)}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold transition ${
                            expense.paymentStatus === 'paid'
                              ? 'bg-[#EBF5F0] text-[#047857]'
                              : 'bg-amber-100 text-amber-800'
                          } ${canEdit ? 'cursor-pointer hover:opacity-85' : 'cursor-default'}`}
                        >
                          {expense.paymentStatus === 'paid' ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" /> Paid
                            </>
                          ) : (
                            <>
                              <Clock className="w-3 h-3" /> Pending
                            </>
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setViewingExpense(expense)}
                          className="p-2 rounded-xl text-slate-400 hover:text-[#047857] hover:bg-[#EBF5F0] transition"
                          title={`View details for ${expense.payee || displayCategoryName}`}
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setReceiptModal({ isOpen: true, expense })}
                            className={`p-2 rounded-xl transition ${
                              expense.receiptUrl
                                ? 'bg-[#EBF5F0] text-[#047857]'
                                : 'text-slate-400 hover:bg-slate-100'
                            }`}
                            title="Attach receipt photo"
                          >
                            <Camera className="w-4 h-4" />
                          </button>
                        )}

                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => setEditingExpense(expense)}
                            className="p-2 rounded-xl text-slate-400 hover:text-[#111827] hover:bg-slate-100 transition"
                            title={`Edit expense ${expense.payee || displayCategoryName}`}
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                        )}

                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => {
                              setDeletingExpenseMeta(
                                bank
                                  ? {
                                      accountId: bank.id,
                                      accountName: bank.name,
                                      amount: expense.amount,
                                      wasPaid: expense.paymentStatus === 'paid',
                                    }
                                  : null
                              );
                              setDeleteTarget({
                                id: expense.id,
                                entityType: 'Expense',
                                recordName: `${displayCategoryName}: ${expense.payee || expense.description || expense.date}`,
                                amount: expense.amount,
                                balanceImpactNote:
                                  expense.paymentStatus === 'paid' && bank
                                    ? `Paid via ${displayPaymentMethod} (${bank.name}). Deleting will automatically restore ${formatINR(expense.amount)} to ${bank.name}.`
                                    : undefined,
                              });
                            }}
                            className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                            title={`Delete expense ${expense.payee || displayCategoryName}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {filteredExpenses.length > paginatedExpenses.length && (
              <div className="px-4 py-3 bg-[#FBF9F5] border-t border-[#E5E7EB] text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((n) => n + 25)}
                  className="px-4 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs font-bold text-[#064E3B] hover:border-[#D4AF37] transition"
                >
                  Show More ({filteredExpenses.length - paginatedExpenses.length} remaining)
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* ADD / EDIT EXPENSE MODAL */}
      <ExpenseFormModal
        isOpen={isAddModalOpen || Boolean(editingExpense)}
        initialExpense={editingExpense}
        defaultDate={preset === 'single_date' ? activeDailyDate : todayIST}
        categories={categories}
        bankAccounts={bankAccounts}
        familyMembers={db?.settings.familyMembers || []}
        activeFamilyMember={activeFamilyMember}
        existingDb={db}
        onClose={() => {
          setIsAddModalOpen(false);
          setEditingExpense(null);
        }}
        onSaveExpense={saveExpense}
        onSaveCategory={saveCategory}
        onOpenManageCategories={() => setIsCategoryManagerOpen(true)}
        onSaved={handleExpenseSaved}
        actionError={actionError}
      />

      {/* VIEW EXPENSE DETAILS MODAL */}
      {viewingExpense && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => setViewingExpense(null)}
          maxWidthClass="max-w-md"
          headerBgClass="bg-slate-50"
          title={viewingExpense.payee || viewingCategory?.name || viewingExpense.categoryName}
          subtitle={`Recorded on ${formatISTDateLabel(viewingExpense.date)}`}
          footer={
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const targetExp = viewingExpense;
                  setViewingExpense(null);
                  setDeletingExpenseMeta(
                    viewingBank
                      ? {
                          accountId: viewingBank.id,
                          accountName: viewingBank.name,
                          amount: targetExp.amount,
                          wasPaid: targetExp.paymentStatus === 'paid',
                        }
                      : null
                  );
                  setDeleteTarget({
                    id: targetExp.id,
                    entityType: 'Expense',
                    recordName: `${viewingCategory?.name || targetExp.categoryName}: ${targetExp.payee || targetExp.description || targetExp.date}`,
                    amount: targetExp.amount,
                    balanceImpactNote:
                      targetExp.paymentStatus === 'paid' && viewingBank
                        ? `Paid via ${targetExp.paymentMethod || 'Account'} (${viewingBank.name}). Deleting will restore ${formatINR(targetExp.amount)} to ${viewingBank.name}.`
                        : undefined,
                  });
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 text-xs font-bold text-red-700 hover:bg-red-100 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewingExpense(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetExp = viewingExpense;
                    setViewingExpense(null);
                    setEditingExpense(targetExp);
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#047857] text-xs font-bold text-white hover:bg-[#064E3B] transition"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                  <span>Edit Expense</span>
                </button>
              </div>
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <div className="rounded-2xl bg-red-50/70 border border-red-100 p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase text-red-500">Expense Amount</p>
                <p className="text-2xl font-black text-red-700 mt-0.5">
                  {formatINR(viewingExpense.amount)}
                </p>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold ${
                  viewingExpense.paymentStatus === 'paid'
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {viewingExpense.paymentStatus === 'paid' ? 'Paid' : 'Pending'}
              </span>
            </div>

            <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 bg-white">
              <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-500">Date</span>
                <span className="text-xs sm:text-sm font-bold text-slate-800">
                  {viewingExpense.date}
                </span>
              </div>
              <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-500">Category</span>
                <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-slate-800">
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: viewingCategory?.color || '#64748B' }}
                  />
                  {viewingCategory?.name || viewingExpense.categoryName}
                  {viewingExpense.subcategory ? ` › ${viewingExpense.subcategory}` : ''}
                </span>
              </div>
              {viewingExpense.enteredBy && (
                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-500">Entered By</span>
                  <span className="text-xs sm:text-sm font-bold text-slate-800">
                    {viewingExpense.enteredBy}
                  </span>
                </div>
              )}
              <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-500">Shop / Vendor</span>
                <span className="text-xs sm:text-sm font-bold text-slate-800 text-right">
                  {viewingExpense.payee || '—'}
                </span>
              </div>
              <div className="px-4 py-2.5 flex items-start justify-between gap-3">
                <span className="text-xs font-semibold text-slate-500 shrink-0">Description</span>
                <span className="text-xs sm:text-sm font-medium text-slate-700 text-right break-words">
                  {viewingExpense.description || 'No description recorded'}
                </span>
              </div>
              {viewingExpense.notes && (
                <div className="px-4 py-2.5 flex items-start justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-500 shrink-0">Notes</span>
                  <span className="text-xs sm:text-sm font-medium text-slate-600 italic text-right break-words">
                    {viewingExpense.notes}
                  </span>
                </div>
              )}
              <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-500">Payment Method</span>
                <span className="text-xs sm:text-sm font-bold text-slate-800">
                  {viewingExpense.paymentMethod || 'UPI'}
                </span>
              </div>
              {viewingBank && (
                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-slate-500">Account Used</span>
                  <div className="text-right">
                    <p className="text-xs sm:text-sm font-bold text-slate-800">
                      {viewingBank.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Current balance: {formatINR(viewingBank.currentBalance)}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </ResponsiveModal>
      )}

      {/* MANAGE CATEGORIES MODAL */}
      <CategoryManagerModal
        isOpen={isCategoryManagerOpen}
        onClose={() => setIsCategoryManagerOpen(false)}
      />

      {/* RECEIPT VIEWER / UPLOAD MODAL */}
      {receiptModal.isOpen && receiptModal.expense && (
        <PhotoViewerModal
          isOpen={true}
          title={`Receipt for: ${receiptModal.expense.payee || receiptModal.expense.categoryName}`}
          photos={
            receiptModal.expense.receiptUrl
              ? [
                  {
                    id: 'r1',
                    type: 'expense_receipt',
                    name: 'Receipt',
                    url: receiptModal.expense.receiptUrl,
                    uploadedAt: receiptModal.expense.date,
                  },
                ]
              : []
          }
          documentType="expense_receipt"
          onClose={() => setReceiptModal({ isOpen: false, expense: null })}
          onSavePhotos={async (updated) => {
            const newUrl = updated.length > 0 ? updated[0].url : undefined;
            const ok = await saveExpense({
              ...receiptModal.expense!,
              receiptUrl: newUrl,
            });
            if (ok) {
              setReceiptModal((prev) =>
                prev.expense ? { ...prev, expense: { ...prev.expense, receiptUrl: newUrl } } : prev
              );
            }
            return ok;
          }}
        />
      )}

      {/* Password / Owner Verified Delete Modal */}
      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => {
          setDeleteTarget(null);
          setDeletingExpenseMeta(null);
        }}
        onConfirmDelete={async (id, pw) => {
          const res = await deleteExpense(id, pw);
          if (res.success && deletingExpenseMeta) {
            setBalanceNotice({
              title: deletingExpenseMeta.wasPaid
                ? `Expense deleted — ${formatINR(deletingExpenseMeta.amount)} restored`
                : 'Expense deleted',
              accountName: deletingExpenseMeta.accountName,
              accountId: deletingExpenseMeta.accountId,
              tone: 'info',
            });
          }
          return res;
        }}
      />
      <NotificationSettingsModal
        isOpen={notifSettingsOpen}
        onClose={() => setNotifSettingsOpen(false)}
      />
    </div>
  );
};
