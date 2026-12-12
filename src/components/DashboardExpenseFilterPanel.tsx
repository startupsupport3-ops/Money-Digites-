import React, { useState } from 'react';
import { BankAccount, Category, ExpenseRecord } from '../types/finance';
import { formatINR } from '../utils/finance';
import { formatISTDateLabel } from '../utils/dateIST';
import {
  CategoryExpenseSummaryItem,
  DashboardExpenseSummary,
  DashboardFilterPreset,
  DashboardViewMode,
  ResolvedDashboardRange,
} from '../utils/dashboardFilters';
import { BreakdownData } from './BreakdownModal';
import { CalendarDateModal } from './CalendarDateModal';
import { LanguageCode } from '../types/finance';
import { translate, TranslationKey } from '../utils/i18n';
import {
  ArrowRight,
  Building2,
  Calendar,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Clock,
  Receipt,
  Smartphone,
  Tag,
  Wallet,
} from 'lucide-react';

interface DashboardExpenseFilterPanelProps {
  range: ResolvedDashboardRange;
  summary: DashboardExpenseSummary;
  bankAccounts: BankAccount[];
  categories: Category[];
  language?: LanguageCode;
  specificDateInput: string;
  customFromInput: string;
  customToInput: string;
  onSelectPreset: (preset: DashboardFilterPreset) => void;
  onSwitchViewMode: (mode: DashboardViewMode) => void;
  onSelectSpecificDate: (dateStr: string) => void;
  onChangeCustomRange: (fromDate: string, toDate: string) => void;
  onInspectBreakdown: (data: BreakdownData) => void;
  onNavigateToExpenses: () => void;
  showRentalSummary?: boolean;
}

const PRESET_OPTIONS: { id: DashboardFilterPreset; key: TranslationKey; fallback: string }[] = [
  { id: 'today', key: 'filter.today', fallback: 'Today' },
  { id: 'yesterday', key: 'filter.yesterday', fallback: 'Yesterday' },
  { id: 'last_7_days', key: 'filter.thisWeek', fallback: 'Last 7 Days' },
  { id: 'this_week', key: 'filter.thisWeek', fallback: 'This Week' },
  { id: 'last_week', key: 'filter.thisWeek', fallback: 'Last Week' },
  { id: 'this_month', key: 'filter.thisMonth', fallback: 'This Month' },
  { id: 'previous_month', key: 'filter.previousMonth', fallback: 'Previous Month' },
  { id: 'last_3_months', key: 'filter.last3Months', fallback: 'Last 3 Months' },
  { id: 'last_6_months', key: 'filter.last6Months', fallback: 'Last 6 Months' },
  { id: 'this_year', key: 'filter.thisYear', fallback: 'This Year' },
  { id: 'custom_range', key: 'filter.customRange', fallback: 'Custom Date Range' },
];

export const DashboardExpenseFilterPanel: React.FC<DashboardExpenseFilterPanelProps> =
  React.memo(({
    range,
    summary,
    bankAccounts,
    categories,
    language = 'en',
    specificDateInput,
    customFromInput,
    customToInput,
    onSelectPreset,
    onSwitchViewMode,
    onSelectSpecificDate,
    onChangeCustomRange,
    onInspectBreakdown,
    onNavigateToExpenses,
  }) => {
  const [calendarTarget, setCalendarTarget] = useState<'specific' | 'from' | 'to' | null>(null);
  const bankMap = new Map(bankAccounts.map((b) => [b.id, b]));
  const catMap = new Map(categories.map((c) => [c.id, c]));

  const buildRows = (list: ExpenseRecord[]) =>
    list.map((e) => ({
      id: e.id,
      date: e.date,
      title: e.payee || e.categoryName,
      subtitle: `${catMap.get(e.categoryId)?.name || e.categoryName} • ${e.paymentMethod || 'UPI'}${
        bankMap.get(e.bankAccountId) ? ` (${bankMap.get(e.bankAccountId)!.name})` : ''
      }${e.description ? ` — ${e.description}` : ''}`,
      amount: Number(e.amount || 0),
      badge: e.paymentStatus === 'paid' ? 'Paid' : 'Pending',
      badgeClass:
        e.paymentStatus === 'paid'
          ? 'bg-emerald-100 text-emerald-800'
          : 'bg-amber-100 text-amber-800',
    }));

  const handleInspectCategory = (catItem: CategoryExpenseSummaryItem) => {
    onInspectBreakdown({
      title: `${catItem.categoryName} Expenses`,
      periodLabel: range.label,
      totalAmount: catItem.totalAmount,
      formula: `All ${catItem.categoryName} expenses recorded between ${range.fromDate} and ${range.toDate}`,
      rows: buildRows(catItem.records),
      navigateLabel: 'Manage Expenses',
      onNavigate: onNavigateToExpenses,
    });
  };

  return (
    <section
      aria-label="Dashboard Date-Wise and Monthly Expense Filters"
      className="rounded-2xl border border-emerald-900/12 aurora-glass-card p-4 sm:p-5 space-y-4"
    >
      {/* Top Row: Title + Monthly vs Date-Wise View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#0D9488] shrink-0" />
            <h3 className="text-sm sm:text-base font-extrabold font-display text-[#0F172A]">
              Expense Filters &amp; {range.viewMode === 'monthly' ? 'Monthly Report' : 'Date-Wise Report'}
            </h3>
          </div>
          <p className="text-xs text-slate-600 mt-0.5">
            Showing read-only report for <strong className="text-[#064E3B]">{range.label}</strong>{' '}
            ({range.fromDate === range.toDate ? range.fromDate : `${range.fromDate} to ${range.toDate}`})
          </p>
        </div>

        {/* Monthly View vs Date-Wise View Switch */}
        <div
          role="group"
          aria-label="Report View Mode"
          className="flex bg-white/80 border border-slate-200 p-1 rounded-xl text-xs font-bold shadow-xs"
        >
          <button
            type="button"
            onClick={() => onSwitchViewMode('monthly')}
            className={`px-3 py-1.5 rounded-lg transition ${
              range.viewMode === 'monthly'
                ? 'bg-gradient-to-r from-[#064E3B] to-[#0D9488] text-white shadow-xs border border-[#D4AF37]/40'
                : 'text-slate-600 hover:text-[#064E3B]'
            }`}
          >
            Monthly View
          </button>
          <button
            type="button"
            onClick={() => onSwitchViewMode('date_wise')}
            className={`px-3 py-1.5 rounded-lg transition ${
              range.viewMode === 'date_wise'
                ? 'bg-gradient-to-r from-[#064E3B] to-[#0D9488] text-white shadow-xs border border-[#D4AF37]/40'
                : 'text-slate-600 hover:text-[#064E3B]'
            }`}
          >
            Date-Wise View
          </button>
        </div>
      </div>

      {/* Date Filter Presets + Specific Date Picker */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESET_OPTIONS.map((opt) => {
            const active = range.preset === opt.id;
            const label =
              opt.id === 'last_week' || opt.id === 'last_7_days'
                ? opt.fallback
                : translate(language, opt.key, opt.fallback);
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelectPreset(opt.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border active:scale-95 transition ${
                  active
                    ? 'bg-gradient-to-r from-[#047857] to-[#0D9488] text-white border-[#D4AF37]/50 shadow-sm'
                    : 'bg-white/80 text-slate-700 border-slate-200 hover:bg-emerald-50 hover:border-emerald-300'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Specific Single Date Picker */}
        <div className="w-full sm:w-auto flex items-center justify-between sm:justify-start gap-2 bg-white/85 border border-emerald-900/15 rounded-xl px-2.5 py-1.5 shadow-xs">
          <button
            type="button"
            onClick={() => setCalendarTarget('specific')}
            data-testid="specific-date-calendar-btn"
            aria-label="Open Specific Date calendar"
            title="Open calendar"
            className="inline-flex items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 p-1 text-[#047857] hover:bg-emerald-100 transition shrink-0"
          >
            <Calendar className="w-3.5 h-3.5" />
          </button>
          <label
            htmlFor="dashboard-specific-date"
            className="text-[11px] font-bold text-slate-600 shrink-0"
          >
            Specific Date:
          </label>
          <input
            id="dashboard-specific-date"
            type="date"
            value={specificDateInput}
            onChange={(e) => {
              if (e.target.value) onSelectSpecificDate(e.target.value);
            }}
            className={`bg-transparent text-xs font-bold focus:outline-none border-none shadow-none! [&::-webkit-calendar-picker-indicator]:hidden ${
              range.preset === 'single_date' ? 'text-[#047857]' : 'text-[#0F172A]'
            }`}
          />
        </div>
      </div>

      {/* Custom Date Range Pickers (From Date -> To Date) */}
      {range.preset === 'custom_range' && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#064E3B]">
            <CalendarRange className="w-4 h-4 shrink-0" />
            <span>Custom Date Range:</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <label htmlFor="dashboard-from-date">From Date</label>
              <div className="flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-1 focus-within:border-[#047857]">
                <input
                  id="dashboard-from-date"
                  type="date"
                  aria-label="From Date"
                  value={customFromInput}
                  onChange={(e) => {
                    if (e.target.value) onChangeCustomRange(e.target.value, customToInput);
                  }}
                  className="bg-transparent text-xs font-bold text-[#0F172A] focus:outline-none border-none shadow-none! [&::-webkit-calendar-picker-indicator]:hidden"
                />
                <button
                  type="button"
                  onClick={() => setCalendarTarget('from')}
                  data-testid="from-date-calendar-btn"
                  aria-label="Open From Date calendar"
                  title="Open From Date calendar"
                  className="p-0.5 rounded text-[#047857] hover:bg-emerald-50 transition shrink-0"
                >
                  <Calendar className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <label htmlFor="dashboard-to-date">To Date</label>
              <div className="flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-1 focus-within:border-[#047857]">
                <input
                  id="dashboard-to-date"
                  type="date"
                  aria-label="To Date"
                  value={customToInput}
                  onChange={(e) => {
                    if (e.target.value) onChangeCustomRange(customFromInput, e.target.value);
                  }}
                  className="bg-transparent text-xs font-bold text-[#0F172A] focus:outline-none border-none shadow-none! [&::-webkit-calendar-picker-indicator]:hidden"
                />
                <button
                  type="button"
                  onClick={() => setCalendarTarget('to')}
                  data-testid="to-date-calendar-btn"
                  aria-label="Open To Date calendar"
                  title="Open To Date calendar"
                  className="p-0.5 rounded text-[#047857] hover:bg-emerald-50 transition shrink-0"
                >
                  <Calendar className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4 Expense Summary Cards: Total | Cash | UPI | Bank */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() =>
            onInspectBreakdown({
              title: `Total Expenses (${range.label})`,
              periodLabel: range.label,
              totalAmount: summary.totalAmount,
              formula: `Cash (${formatINR(summary.cashTotal)}) + UPI (${formatINR(summary.upiTotal)}) + Bank (${formatINR(summary.bankTotal)})`,
              rows: buildRows(summary.records),
              navigateLabel: 'Manage Expenses',
              onNavigate: onNavigateToExpenses,
            })
          }
          className="text-left rounded-2xl border border-rose-200 bg-rose-50/75 p-3.5 hover:bg-rose-50 transition aurora-interactive"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
              Total Expenses
            </span>
            <Receipt className="w-4 h-4 text-rose-600 shrink-0" />
          </div>
          <p className="text-lg sm:text-xl font-black text-rose-700 mt-1 tabular-nums aurora-number-animate">
            {formatINR(summary.totalAmount)}
          </p>
          <p className="text-[11px] text-slate-600 mt-1">
            {summary.count} {summary.count === 1 ? 'entry' : 'entries'} • Paid{' '}
            <strong className="text-[#047857]">{formatINR(summary.paidAmount)}</strong>
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            onInspectBreakdown({
              title: `Cash Expenses (${range.label})`,
              periodLabel: range.label,
              totalAmount: summary.cashTotal,
              formula: 'Sum of expenses paid via Cash',
              rows: buildRows(summary.cashRecords),
              navigateLabel: 'Manage Expenses',
              onNavigate: onNavigateToExpenses,
            })
          }
          className="text-left rounded-2xl border border-teal-200 bg-teal-50/75 p-3.5 hover:bg-teal-50 transition aurora-interactive"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#0D9488]">
              Cash Expenses
            </span>
            <Wallet className="w-4 h-4 text-[#0D9488] shrink-0" />
          </div>
          <p className="text-lg sm:text-xl font-black text-[#0F172A] mt-1 tabular-nums aurora-number-animate">
            {formatINR(summary.cashTotal)}
          </p>
          <p className="text-[11px] text-slate-600 mt-1">
            {summary.cashCount} {summary.cashCount === 1 ? 'transaction' : 'transactions'}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            onInspectBreakdown({
              title: `UPI Expenses (${range.label})`,
              periodLabel: range.label,
              totalAmount: summary.upiTotal,
              formula: 'Sum of expenses paid via UPI',
              rows: buildRows(summary.upiRecords),
              navigateLabel: 'Manage Expenses',
              onNavigate: onNavigateToExpenses,
            })
          }
          className="text-left rounded-2xl border border-blue-200 bg-blue-50/75 p-3.5 hover:bg-blue-50 transition aurora-interactive"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#2563EB]">
              UPI Expenses
            </span>
            <Smartphone className="w-4 h-4 text-[#2563EB] shrink-0" />
          </div>
          <p className="text-lg sm:text-xl font-black text-[#0F172A] mt-1 tabular-nums aurora-number-animate">
            {formatINR(summary.upiTotal)}
          </p>
          <p className="text-[11px] text-slate-600 mt-1">
            {summary.upiCount} {summary.upiCount === 1 ? 'transaction' : 'transactions'}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            onInspectBreakdown({
              title: `Bank Expenses (${range.label})`,
              periodLabel: range.label,
              totalAmount: summary.bankTotal,
              formula: 'Sum of expenses paid via Bank Account / Transfer / Card',
              rows: buildRows(summary.bankRecords),
              navigateLabel: 'Manage Expenses',
              onNavigate: onNavigateToExpenses,
            })
          }
          className="text-left rounded-2xl border border-slate-200 bg-white/80 p-3.5 hover:bg-white transition aurora-interactive"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
              Bank Expenses
            </span>
            <Building2 className="w-4 h-4 text-slate-600 shrink-0" />
          </div>
          <p className="text-lg sm:text-xl font-black text-[#0F172A] mt-1 tabular-nums aurora-number-animate">
            {formatINR(summary.bankTotal)}
          </p>
          <p className="text-[11px] text-slate-600 mt-1">
            {summary.bankCount} {summary.bankCount === 1 ? 'transaction' : 'transactions'}
          </p>
        </button>
      </div>

      {/* Remaining Cash & Bank Balances Strip */}
      <div className="rounded-xl border border-emerald-900/12 bg-white/75 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-bold text-[#0D9488]">
            <Wallet className="w-3.5 h-3.5" />
            Remaining Cash: <strong className="text-[#0F172A]">{formatINR(summary.remainingCashBalance)}</strong>
          </span>
          <span className="text-slate-300 hidden sm:inline">|</span>
          <span className="inline-flex items-center gap-1.5 font-bold text-[#2563EB]">
            <Building2 className="w-3.5 h-3.5" />
            Remaining Bank Balance: <strong className="text-[#0F172A]">{formatINR(summary.remainingBankBalance)}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
          {summary.bankOnlyAccounts.map((acc) => (
            <span
              key={acc.id}
              className="rounded-lg bg-emerald-50/70 border border-emerald-200 px-2 py-0.5 font-semibold text-[#064E3B]"
            >
              {acc.name.split(' ')[0]}: {formatINR(acc.currentBalance)}
            </span>
          ))}
        </div>
      </div>

      {/* Date-Wise Multi-Day Strip when viewing This Week / Custom Date Range */}
      {range.viewMode === 'date_wise' && summary.dailyBreakdown.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-500 mr-1">By Day:</span>
          {summary.dailyBreakdown.map((dayItem) => (
            <button
              key={dayItem.date}
              type="button"
              onClick={() => onSelectSpecificDate(dayItem.date)}
              className="rounded-lg border border-slate-200 bg-white/85 hover:bg-emerald-50 hover:border-emerald-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition"
            >
              {formatISTDateLabel(dayItem.date)}: <strong className="text-[#064E3B]">{formatINR(dayItem.totalAmount)}</strong>
            </button>
          ))}
        </div>
      )}

      {/* Category-Wise Expenses + Selected Period Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Category-Wise Expenses */}
        <div className="rounded-2xl border border-emerald-900/12 bg-white/80 overflow-hidden">
          <div className="px-4 py-3 bg-emerald-50/60 border-b border-slate-200/80 flex items-center justify-between">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#064E3B] flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-rose-500" />
              Category-Wise Expenses
            </h4>
            <span className="text-[11px] font-semibold text-slate-500">
              {summary.categoryBreakdown.length} categories
            </span>
          </div>

          {summary.categoryBreakdown.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No expenses recorded for {range.label}.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {summary.categoryBreakdown.map((item) => {
                const sharePct =
                  summary.totalAmount > 0
                    ? Math.round((item.totalAmount / summary.totalAmount) * 100)
                    : 0;
                return (
                  <button
                    key={item.categoryId || item.categoryName}
                    type="button"
                    onClick={() => handleInspectCategory(item)}
                    className="w-full px-4 py-2.5 hover:bg-emerald-50/70 text-left transition space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-2 font-bold text-[#0F172A] min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate">{item.categoryName}</span>
                        <span className="text-[11px] font-medium text-slate-500">
                          ({item.count})
                        </span>
                      </span>
                      <span className="font-black text-[#0F172A] shrink-0 tabular-nums">
                        {formatINR(item.totalAmount)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
                      <div
                        className="h-full rounded-full aurora-bar-animate"
                        style={{
                          width: `${Math.max(4, sharePct)}%`,
                          backgroundColor: item.color,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Date / Period Transactions */}
        <div className="rounded-2xl border border-emerald-900/12 bg-white/80 overflow-hidden">
          <div className="px-4 py-3 bg-emerald-50/60 border-b border-slate-200/80 flex items-center justify-between gap-2">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#064E3B] flex items-center gap-1.5">
              <Receipt className="w-3.5 h-3.5 text-[#047857]" />
              {range.isSingleDay ? `Transactions on ${range.label}` : `Period Transactions`}
            </h4>
            <button
              type="button"
              onClick={onNavigateToExpenses}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#047857] hover:underline"
            >
              <span>Manage All</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          {summary.records.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No expense transactions on {range.label}.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {summary.records.map((exp) => {
                const cat = catMap.get(exp.categoryId);
                const acc = bankMap.get(exp.bankAccountId);
                return (
                  <div
                    key={exp.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-emerald-50/60 transition"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-[#0F172A] truncate">
                          {exp.payee || cat?.name || exp.categoryName}
                        </span>
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                          style={{
                            backgroundColor: cat?.color ? `${cat.color}20` : 'rgba(148,163,184,0.16)',
                            color: '#0F172A',
                          }}
                        >
                          {cat?.name || exp.categoryName}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {exp.date} • {exp.paymentMethod || 'UPI'}
                        {acc ? ` • ${acc.name}` : ''}
                        {exp.description ? ` — ${exp.description}` : ''}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-xs sm:text-sm font-black text-rose-600 tabular-nums">
                        {formatINR(exp.amount)}
                      </p>
                      <span
                        className={`inline-flex items-center gap-0.5 text-[10px] font-bold ${
                          exp.paymentStatus === 'paid' ? 'text-[#047857]' : 'text-amber-700'
                        }`}
                      >
                        {exp.paymentStatus === 'paid' ? (
                          <CheckCircle2 className="w-2.5 h-2.5" />
                        ) : (
                          <Clock className="w-2.5 h-2.5" />
                        )}
                        {exp.paymentStatus === 'paid' ? 'Paid' : 'Pending'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Portaled Calendar Modal for Dashboard Specific / Range Dates */}
      <CalendarDateModal
        isOpen={calendarTarget !== null}
        onClose={() => setCalendarTarget(null)}
        title={
          calendarTarget === 'from'
            ? 'Select From Date (IST)'
            : calendarTarget === 'to'
              ? 'Select To Date (IST)'
              : 'Select Specific Date (IST)'
        }
        selectedDate={
          calendarTarget === 'from'
            ? customFromInput
            : calendarTarget === 'to'
              ? customToInput
              : specificDateInput
        }
        onSelectDate={(dateStr) => {
          if (calendarTarget === 'from') {
            onChangeCustomRange(dateStr, customToInput);
          } else if (calendarTarget === 'to') {
            onChangeCustomRange(customFromInput, dateStr);
          } else {
            onSelectSpecificDate(dateStr);
          }
        }}
      />
    </section>
  );
});

DashboardExpenseFilterPanel.displayName = 'DashboardExpenseFilterPanel';
