import React, { useMemo, useState } from 'react';
import {
  BankAccount,
  ExpenseRecord,
  FamilyFinanceDB,
  LanguageCode,
} from '../types/finance';
import { formatINR } from '../utils/finance';
import {
  DonutSliceItem,
  computeAllDashboardDonuts,
  computeMonthlyIncomeExpenseSeries,
  computeMonthlyTrendSeries,
  getBusinessRecordExpenseAmount,
  getBusinessRecordIncomeAmount,
  isBusinessTaggedExpense,
} from '../utils/dashboardFilters';
import { isCashAccount } from '../utils/expenseHelpers';
import { translate } from '../utils/i18n';
import { BreakdownData } from './BreakdownModal';
import { InteractiveDonutChart } from './InteractiveDonutChart';
import { BarChart3, PieChart, TrendingUp } from 'lucide-react';

interface DashboardChartsPanelProps {
  db: FamilyFinanceDB;
  anchorMonth: string;
  fromDate: string;
  toDate: string;
  periodLabel?: string;
  language?: LanguageCode;
  onInspectCategory?: (categoryId: string, categoryName: string, records: ExpenseRecord[]) => void;
  onInspectBreakdown?: (data: BreakdownData) => void;
  onNavigateTo?: (tab: string) => void;
}

export const DashboardChartsPanel: React.FC<DashboardChartsPanelProps> = React.memo(({
  db,
  anchorMonth,
  fromDate,
  toDate,
  periodLabel,
  language = 'en',
  onInspectCategory,
  onInspectBreakdown,
  onNavigateTo,
}) => {
  const [trendMonths, setTrendMonths] = useState<3 | 6 | 12>(6);

  const monthlyComparison = useMemo(
    () => computeMonthlyIncomeExpenseSeries(db, anchorMonth),
    [db, anchorMonth]
  );

  const donuts = useMemo(
    () => computeAllDashboardDonuts(db, fromDate, toDate),
    [db, fromDate, toDate]
  );

  const trendSeries = useMemo(
    () => computeMonthlyTrendSeries(db, anchorMonth, trendMonths),
    [db, anchorMonth, trendMonths]
  );

  const rangeDisplay = periodLabel || `${fromDate} → ${toDate}`;

  const compMax = Math.max(
    monthlyComparison.income,
    monthlyComparison.expenses,
    Math.abs(monthlyComparison.savings),
    1
  );

  const trendMax = useMemo(
    () =>
      Math.max(
        1,
        ...trendSeries.map((pt) => Math.max(pt.income, pt.expenses, Math.abs(pt.savings)))
      ),
    [trendSeries]
  );

  const hasAnyTrendData = trendSeries.some((pt) => pt.income > 0 || pt.expenses > 0);
  const hasComparisonData = monthlyComparison.income > 0 || monthlyComparison.expenses > 0;

  const inspectIncomeSlice = (slice?: DonutSliceItem) => {
    const received = (db.incomes || []).filter(
      (i) => i.date >= fromDate && i.date <= toDate && i.incomeStatus !== 'expected'
    );
    const matching = slice
      ? received.filter(
          (i) => String(i.source || i.category || 'Income').trim().toLowerCase() === slice.label.toLowerCase()
        )
      : received;
    onInspectBreakdown?.({
      title: slice ? `${slice.label} Income` : translate(language, 'chart.incomeDistribution'),
      periodLabel: rangeDisplay,
      totalAmount: matching.reduce((s, r) => s + Number(r.amount || 0), 0),
      formula: `Received incomes between ${fromDate} and ${toDate} (excludes bank transfers & expected credits)`,
      rows: matching.map((i) => ({
        id: i.id,
        date: i.date,
        title: i.source || i.category,
        subtitle: i.description || i.category || 'Credit',
        amount: Number(i.amount || 0),
        badge: i.paymentMethod || 'Credit',
        badgeClass: 'bg-emerald-100 text-emerald-800',
      })),
      navigateLabel: 'Manage Income',
      onNavigate: onNavigateTo ? () => onNavigateTo('credits') : undefined,
    });
  };

  const inspectExpenseSlice = (slice?: DonutSliceItem) => {
    const inPeriod = (db.expenses || []).filter((e) => e.date >= fromDate && e.date <= toDate);
    const matching = slice
      ? inPeriod.filter(
          (e) =>
            e.categoryId === slice.id ||
            (!e.categoryId && (e.categoryName || 'Other Expenses') === slice.label)
        )
      : inPeriod;
    if (slice && onInspectCategory && !onInspectBreakdown) {
      onInspectCategory(slice.id, slice.label, matching);
      return;
    }
    onInspectBreakdown?.({
      title: slice ? `${slice.label} Expenses` : translate(language, 'chart.expenseDistribution'),
      periodLabel: rangeDisplay,
      totalAmount: matching.reduce((s, r) => s + Number(r.amount || 0), 0),
      formula: `Expenses between ${fromDate} and ${toDate}`,
      rows: matching.map((e) => ({
        id: e.id,
        date: e.date,
        title: e.payee || e.categoryName,
        subtitle: `${e.categoryName}${e.paymentMethod ? ` · ${e.paymentMethod}` : ''}`,
        amount: Number(e.amount || 0),
        badge: e.paymentStatus === 'paid' ? 'Paid' : 'Pending',
        badgeClass:
          e.paymentStatus === 'paid'
            ? 'bg-emerald-100 text-emerald-800'
            : 'bg-amber-100 text-amber-800',
      })),
      navigateLabel: 'Manage Expenses',
      onNavigate: onNavigateTo ? () => onNavigateTo('expenses') : undefined,
    });
  };

  const inspectBankSlice = (slice?: DonutSliceItem) => {
    const activeBanks = (db.bankAccounts || []).filter(
      (a: BankAccount) => a.accountStatus !== 'Inactive' && !isCashAccount(a)
    );
    const list = slice ? activeBanks.filter((a) => a.id === slice.id) : activeBanks;
    onInspectBreakdown?.({
      title: slice ? slice.label : translate(language, 'chart.bankAccountBalances'),
      periodLabel: 'Live Ledger',
      totalAmount: list.reduce((s, a) => s + Number(a.currentBalance || 0), 0),
      formula: 'Active non-cash bank account balances',
      rows: list.map((a) => ({
        id: a.id,
        title: a.nickname || a.name,
        subtitle: `${a.accountNumberMask}${a.accountHolder ? ` · ${a.accountHolder}` : ''}`,
        amount: Number(a.currentBalance || 0),
        badge: a.accountSubtype || 'Bank',
        badgeClass: 'bg-indigo-100 text-indigo-800',
      })),
      navigateLabel: 'Manage Bank Accounts',
      onNavigate: onNavigateTo ? () => onNavigateTo('bankAccounts') : undefined,
    });
  };

  const inspectCashVsBankSlice = (slice?: DonutSliceItem) => {
    const activeAccounts = (db.bankAccounts || []).filter((a) => a.accountStatus !== 'Inactive');
    const filtered =
      slice?.id === 'slice-cash-total'
        ? activeAccounts.filter((a) => isCashAccount(a))
        : slice?.id === 'slice-bank-total'
          ? activeAccounts.filter((a) => !isCashAccount(a))
          : activeAccounts;
    onInspectBreakdown?.({
      title: slice ? slice.label : translate(language, 'chart.cashVsBank'),
      periodLabel: 'Live Balances',
      totalAmount: filtered.reduce((s, a) => s + Number(a.currentBalance || 0), 0),
      formula: 'Bank Balance + Cash in Hand across active accounts',
      rows: filtered.map((a) => ({
        id: a.id,
        title: a.nickname || a.name,
        subtitle: `${isCashAccount(a) ? 'Cash Wallet' : 'Bank Account'} · ${a.accountNumberMask}`,
        amount: Number(a.currentBalance || 0),
        badge: isCashAccount(a) ? 'Cash' : 'Bank',
        badgeClass: isCashAccount(a)
          ? 'bg-teal-100 text-teal-800'
          : 'bg-blue-100 text-blue-800',
      })),
      navigateLabel: 'Manage Banks & Cash',
      onNavigate: onNavigateTo ? () => onNavigateTo('bankAccounts') : undefined,
    });
  };

  const inspectSavingsPercentage = () => {
    const goals = db.savingsGoals || [];
    onInspectBreakdown?.({
      title: translate(language, 'chart.savingsPercentage'),
      periodLabel: rangeDisplay,
      totalAmount:
        donuts.savingsPercentage.mode === 'income_savings_rate'
          ? donuts.savingsPercentage.netSavingsAmount
          : donuts.savingsPercentage.goalsSavedTotal,
      formula:
        donuts.savingsPercentage.mode === 'income_savings_rate'
          ? `Savings Rate ${donuts.savingsPercentage.savingsRatePercent}% = (Income ${formatINR(donuts.savingsPercentage.totalIncome)} − Expenses ${formatINR(donuts.savingsPercentage.totalExpenses)}) / Income`
          : `Savings Goal Progress ${donuts.savingsPercentage.savingsRatePercent}% across ${goals.length} goals`,
      rows: goals.map((g) => ({
        id: g.id,
        date: g.targetDate,
        title: g.name,
        subtitle: `Target: ${formatINR(g.targetAmount)}`,
        amount: Number(g.currentAmount || 0),
        badge: g.investmentType || 'Savings',
        badgeClass: 'bg-emerald-100 text-emerald-800',
      })),
      navigateLabel: 'Open Savings & Gold',
      onNavigate: onNavigateTo ? () => onNavigateTo('savings') : undefined,
    });
  };

  const inspectPersonalVsBusiness = (slice?: DonutSliceItem) => {
    const showBusiness = !slice || slice.id === 'slice-business-expenses';
    const showPersonal = !slice || slice.id === 'slice-personal-expenses';
    const rows: BreakdownData['rows'] = [];

    if (showPersonal) {
      for (const exp of db.expenses || []) {
        if (exp.date < fromDate || exp.date > toDate) continue;
        if (isBusinessTaggedExpense(exp)) continue;
        rows.push({
          id: exp.id,
          date: exp.date,
          title: exp.payee || exp.categoryName,
          subtitle: `Personal · ${exp.categoryName}`,
          amount: Number(exp.amount || 0),
          badge: 'Personal',
          badgeClass: 'bg-blue-100 text-blue-800',
        });
      }
    }
    if (showBusiness) {
      for (const exp of db.expenses || []) {
        if (exp.date < fromDate || exp.date > toDate) continue;
        if (!isBusinessTaggedExpense(exp)) continue;
        rows.push({
          id: exp.id,
          date: exp.date,
          title: exp.payee || exp.categoryName,
          subtitle: `Business · ${exp.categoryName}`,
          amount: Number(exp.amount || 0),
          badge: 'Business',
          badgeClass: 'bg-purple-100 text-purple-800',
        });
      }
      for (const biz of db.businessRecords || []) {
        if (biz.date < fromDate || biz.date > toDate) continue;
        const bExp = getBusinessRecordExpenseAmount(biz);
        if (bExp <= 0) continue;
        rows.push({
          id: `biz-${biz.id}`,
          date: biz.date,
          title: biz.businessName ? `${biz.businessName} · ${biz.sourceName}` : biz.sourceName,
          subtitle: 'Business Ledger Expense / Deduction',
          amount: bExp,
          badge: 'Business',
          badgeClass: 'bg-purple-100 text-purple-800',
        });
      }
    }

    onInspectBreakdown?.({
      title: slice ? slice.label : translate(language, 'chart.personalVsBusiness'),
      periodLabel: rangeDisplay,
      totalAmount: rows.reduce((s, r) => s + r.amount, 0),
      formula: `Personal Expenses (${formatINR(donuts.personalVsBusiness.personalTotal)}) vs Business Expenses (${formatINR(donuts.personalVsBusiness.businessTotal)})`,
      rows: rows.sort((a, b) => (b.date || '').localeCompare(a.date || '')),
      navigateLabel: showBusiness && !showPersonal ? 'Open Business Finance' : 'Manage Expenses',
      onNavigate: onNavigateTo
        ? () => onNavigateTo(showBusiness && !showPersonal ? 'business' : 'expenses')
        : undefined,
    });
  };

  const inspectBusinessWise = (slice?: DonutSliceItem) => {
    const records = (db.businessRecords || []).filter(
      (b) => b.date >= fromDate && b.date <= toDate
    );
    const filtered = slice
      ? records.filter((b) => {
          const name = String(b.businessName || b.sourceName || 'General Business').trim();
          return slice.label.startsWith(name);
        })
      : records;
    const isExpSlice = Boolean(slice && slice.label.includes('(Expense)'));

    onInspectBreakdown?.({
      title: slice ? slice.label : translate(language, 'chart.businessWiseIncomeExpense'),
      periodLabel: rangeDisplay,
      totalAmount: isExpSlice
        ? filtered.reduce((s, b) => s + getBusinessRecordExpenseAmount(b), 0)
        : slice
          ? filtered.reduce((s, b) => s + getBusinessRecordIncomeAmount(b), 0)
          : donuts.businessWiseIncomeExpense.totalBusinessNet,
      formula: `Business Income (${formatINR(donuts.businessWiseIncomeExpense.totalBusinessIncome)}) − Business Expenditure (${formatINR(donuts.businessWiseIncomeExpense.totalBusinessExpense)})`,
      rows: filtered.map((b) => {
        const inc = getBusinessRecordIncomeAmount(b);
        const exp = getBusinessRecordExpenseAmount(b);
        return {
          id: b.id,
          date: b.date,
          title: b.businessName ? `${b.businessName} · ${b.sourceName}` : b.sourceName,
          subtitle: `Income: ${formatINR(inc)} · Expense: ${formatINR(exp)}`,
          amount: isExpSlice ? exp : b.entryType === 'expense' ? exp : inc,
          badge: b.entryType || 'settlement',
          badgeClass:
            b.entryType === 'expense'
              ? 'bg-rose-100 text-rose-800'
              : 'bg-emerald-100 text-emerald-800',
        };
      }),
      navigateLabel: 'Open Business Finance',
      onNavigate: onNavigateTo ? () => onNavigateTo('business') : undefined,
    });
  };

  return (
    <section
      aria-label="Financial Visualizations"
      className="space-y-5"
      data-testid="dashboard-charts-panel"
    >
      {/* 7 Interactive Circular Donut Charts Section */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <PieChart className="w-4 h-4 text-[#047857] shrink-0" />
            <h3 className="text-sm sm:text-base font-extrabold font-display text-[#0F172A]">
              {translate(language, 'section.donutChartsTitle', 'Circular Financial Breakdowns')}
            </h3>
          </div>
          <span className="text-[11px] font-semibold text-slate-500">
            {rangeDisplay} · Real saved ledger data
          </span>
        </div>

        <div
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
          data-testid="donut-charts-grid"
        >
          {/* 1. Income Distribution Donut */}
          <InteractiveDonutChart
            testId="donut-income-distribution"
            title={translate(language, 'chart.incomeDistribution', 'Income Distribution')}
            subtitle={rangeDisplay}
            slices={donuts.incomeDistribution}
            totalAmount={donuts.incomeTotal}
            centerLabel="Income"
            emptyMessage="No received income in selected period."
            footerNote="Received credits only (excludes self-transfers & expected income)"
            onSelectSlice={(slice) => inspectIncomeSlice(slice)}
            onInspectAll={() => inspectIncomeSlice()}
          />

          {/* 2. Expense Distribution Donut */}
          <InteractiveDonutChart
            testId="donut-expense-distribution"
            title={translate(language, 'chart.expenseDistribution', 'Expense Distribution')}
            subtitle={rangeDisplay}
            slices={donuts.expenseDistribution}
            totalAmount={donuts.expenseTotal}
            centerLabel="Expenses"
            emptyMessage="No expenses recorded in selected period."
            footerNote="Hover or click any category slice for exact entries"
            onSelectSlice={(slice) => inspectExpenseSlice(slice)}
            onInspectAll={() => inspectExpenseSlice()}
          />

          {/* 3. Bank Account Balances Donut */}
          <InteractiveDonutChart
            testId="donut-bank-balances"
            title={translate(language, 'chart.bankAccountBalances', 'Bank Account Balances')}
            subtitle="Live active bank accounts"
            slices={donuts.bankBalances}
            totalAmount={donuts.bankBalancesTotal}
            centerLabel="Bank Total"
            emptyMessage="No positive bank balances recorded yet."
            footerNote="Excludes physical cash wallet & inactive accounts"
            onSelectSlice={(slice) => inspectBankSlice(slice)}
            onInspectAll={() => inspectBankSlice()}
          />

          {/* 4. Cash vs Bank Balance Donut */}
          <InteractiveDonutChart
            testId="donut-cash-vs-bank"
            title={translate(language, 'chart.cashVsBank', 'Cash vs Bank Balance')}
            subtitle="Live liquidity split"
            slices={donuts.cashVsBank}
            totalAmount={donuts.cashVsBankTotal}
            centerLabel="Available"
            emptyMessage="Available cash and bank balances are ₹0."
            footerNote="Bank accounts vs physical Cash in Hand"
            onSelectSlice={(slice) => inspectCashVsBankSlice(slice)}
            onInspectAll={() => inspectCashVsBankSlice()}
          />

          {/* 5. Savings Percentage Donut */}
          <InteractiveDonutChart
            testId="donut-savings-percentage"
            title={translate(language, 'chart.savingsPercentage', 'Savings Percentage')}
            subtitle={
              donuts.savingsPercentage.mode === 'income_savings_rate'
                ? `Income saved in ${rangeDisplay}`
                : donuts.savingsPercentage.mode === 'goal_progress'
                  ? 'Savings goals completion'
                  : rangeDisplay
            }
            slices={donuts.savingsPercentage.slices}
            totalAmount={
              donuts.savingsPercentage.mode === 'income_savings_rate'
                ? donuts.savingsPercentage.netSavingsAmount
                : donuts.savingsPercentage.goalsSavedTotal
            }
            centerLabel="Saved %"
            centerValueOverride={`${donuts.savingsPercentage.savingsRatePercent}%`}
            emptyMessage="Add income or savings goals to view savings percentage."
            footerNote={
              donuts.savingsPercentage.mode === 'income_savings_rate'
                ? `Net saved: ${formatINR(donuts.savingsPercentage.netSavingsAmount)}`
                : `Goal reserves: ${formatINR(donuts.savingsPercentage.goalsSavedTotal)}`
            }
            onSelectSlice={() => inspectSavingsPercentage()}
            onInspectAll={() => inspectSavingsPercentage()}
          />

          {/* 6. Personal vs Business Expenses Donut */}
          <InteractiveDonutChart
            testId="donut-personal-vs-business"
            title={translate(language, 'chart.personalVsBusiness', 'Personal vs Business Expenses')}
            subtitle={rangeDisplay}
            slices={donuts.personalVsBusiness.slices}
            totalAmount={donuts.personalVsBusiness.grandTotal}
            centerLabel="Combined"
            emptyMessage="No personal or business expenses in this period."
            footerNote="Household expenses kept distinct from business deductions"
            onSelectSlice={(slice) => inspectPersonalVsBusiness(slice)}
            onInspectAll={() => inspectPersonalVsBusiness()}
          />

          {/* 7. Business-Wise Income & Expenditure Donut (Spans cleanly on wide layout) */}
          <div className="md:col-span-2 xl:col-span-3">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5">
                <InteractiveDonutChart
                  testId="donut-business-wise"
                  title={translate(
                    language,
                    'chart.businessWiseIncomeExpense',
                    'Business-Wise Income & Expenditure'
                  )}
                  subtitle={rangeDisplay}
                  slices={donuts.businessWiseIncomeExpense.slices}
                  totalAmount={
                    donuts.businessWiseIncomeExpense.totalBusinessIncome +
                    donuts.businessWiseIncomeExpense.totalBusinessExpense
                  }
                  centerLabel="Net Profit"
                  centerValueOverride={formatINR(donuts.businessWiseIncomeExpense.totalBusinessNet)}
                  emptyMessage="No business records found in selected period."
                  footerNote={`Income: ${formatINR(donuts.businessWiseIncomeExpense.totalBusinessIncome)} · Expense: ${formatINR(donuts.businessWiseIncomeExpense.totalBusinessExpense)}`}
                  onSelectSlice={(slice) => inspectBusinessWise(slice)}
                  onInspectAll={() => inspectBusinessWise()}
                />
              </div>

              {/* Monthly Trend & Income vs Expense Summary beside Business Donut */}
              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Income vs Expenses Bar Comparison */}
                <div className="rounded-2xl border border-emerald-900/12 aurora-glass-card aurora-interactive p-4 sm:p-5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div>
                        <h4 className="text-xs font-extrabold font-display uppercase tracking-wider text-[#064E3B] flex items-center gap-1.5">
                          <BarChart3 className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
                          <span>Income vs Expenses</span>
                        </h4>
                        <p className="text-[11px] text-slate-500 mt-0.5">{monthlyComparison.label}</p>
                      </div>
                      <span
                        className={`text-xs font-black tabular-nums ${
                          monthlyComparison.savings >= 0 ? 'text-[#047857]' : 'text-rose-600'
                        }`}
                      >
                        {monthlyComparison.savings >= 0 ? '+' : ''}
                        {formatINR(monthlyComparison.savings)}
                      </span>
                    </div>

                    {!hasComparisonData ? (
                      <div className="py-8 text-center text-xs text-slate-500">
                        No income or expenses recorded for {monthlyComparison.label}.
                      </div>
                    ) : (
                      <div className="space-y-3.5 mt-3">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-700">Received Income</span>
                            <span className="font-black text-[#047857] tabular-nums">
                              {formatINR(monthlyComparison.income)}
                            </span>
                          </div>
                          <div className="h-2.5 w-full rounded-full bg-slate-200/80 border border-slate-200 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#047857] via-[#0D9488] to-teal-400 aurora-bar-animate transition-all duration-300"
                              style={{
                                width: `${
                                  monthlyComparison.income > 0
                                    ? Math.max(4, Math.round((monthlyComparison.income / compMax) * 100))
                                    : 0
                                }%`,
                              }}
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-700">Total Expenses</span>
                            <span className="font-black text-rose-600 tabular-nums">
                              {formatINR(monthlyComparison.expenses)}
                            </span>
                          </div>
                          <div className="h-2.5 w-full rounded-full bg-slate-200/80 border border-slate-200 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-rose-500 via-pink-500 to-orange-400 aurora-bar-animate transition-all duration-300"
                              style={{
                                width: `${
                                  monthlyComparison.expenses > 0
                                    ? Math.max(4, Math.round((monthlyComparison.expenses / compMax) * 100))
                                    : 0
                                }%`,
                              }}
                            />
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-700">
                              {monthlyComparison.savings >= 0 ? 'Net Savings' : 'Monthly Deficit'}
                            </span>
                            <span
                              className={`font-black tabular-nums ${
                                monthlyComparison.savings >= 0 ? 'text-amber-700' : 'text-amber-700'
                              }`}
                            >
                              {formatINR(Math.abs(monthlyComparison.savings))}
                            </span>
                          </div>
                          <div className="h-2.5 w-full rounded-full bg-slate-200/80 border border-slate-200 overflow-hidden">
                            <div
                              className={`h-full rounded-full aurora-bar-animate transition-all duration-300 ${
                                monthlyComparison.savings >= 0
                                  ? 'bg-gradient-to-r from-[#D4AF37] to-amber-400'
                                  : 'bg-amber-500'
                              }`}
                              style={{
                                width: `${
                                  Math.abs(monthlyComparison.savings) > 0
                                    ? Math.max(
                                        4,
                                        Math.round((Math.abs(monthlyComparison.savings) / compMax) * 100)
                                      )
                                    : 0
                                }%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 mt-4 pt-2.5 border-t border-slate-200/80">
                    Excludes bank self-transfers &amp; expected credits.
                  </p>
                </div>

                {/* Monthly Financial Trend (3M / 6M / 12M) */}
                <div className="rounded-2xl border border-emerald-900/12 aurora-glass-card aurora-interactive p-4 sm:p-5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-1.5">
                        <TrendingUp className="w-3.5 h-3.5 text-[#7C3AED] shrink-0" />
                        <h4 className="text-xs font-extrabold font-display uppercase tracking-wider text-[#064E3B]">
                          Monthly Trend
                        </h4>
                      </div>

                      <div
                        role="group"
                        aria-label="Trend Horizon"
                        className="flex items-center gap-0.5 rounded-lg bg-white/80 border border-slate-200 p-0.5 text-[11px] font-bold"
                      >
                        {([3, 6, 12] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setTrendMonths(m)}
                            className={`px-2 py-0.5 rounded-md transition whitespace-nowrap ${
                              trendMonths === m
                                ? 'bg-emerald-100 text-[#064E3B] border border-emerald-300 shadow-xs'
                                : 'text-slate-600 hover:text-[#0F172A]'
                            }`}
                          >
                            {m}M
                          </button>
                        ))}
                      </div>
                    </div>

                    {!hasAnyTrendData ? (
                      <div className="py-8 text-center text-xs text-slate-500">
                        No historical trend data in the last {trendMonths} months.
                      </div>
                    ) : (
                      <div className="pt-1">
                        <div className="flex items-end justify-between gap-1.5 h-32 border-b border-slate-200 pb-1.5">
                          {trendSeries.map((pt) => {
                            const incH =
                              pt.income > 0 ? Math.max(8, Math.round((pt.income / trendMax) * 100)) : 2;
                            const expH =
                              pt.expenses > 0 ? Math.max(8, Math.round((pt.expenses / trendMax) * 100)) : 2;
                            return (
                              <div
                                key={pt.monthKey}
                                className="flex-1 flex flex-col items-center justify-end h-full min-w-0 group"
                                title={`${pt.label} — Income: ${formatINR(pt.income)}, Expenses: ${formatINR(pt.expenses)}, Savings: ${formatINR(pt.savings)}`}
                              >
                                <div className="w-full flex items-end justify-center gap-0.5 h-full">
                                  <div
                                    className="w-2.5 rounded-t bg-gradient-to-t from-[#047857] via-[#0D9488] to-teal-400 transition-all duration-300"
                                    style={{ height: `${incH}%` }}
                                  />
                                  <div
                                    className="w-2.5 rounded-t bg-gradient-to-t from-rose-500 to-pink-400 transition-all duration-300"
                                    style={{ height: `${expH}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <div className="flex items-center justify-between gap-1.5 mt-1.5">
                          {trendSeries.map((pt) => (
                            <span
                              key={pt.monthKey}
                              className="flex-1 text-center text-[10px] font-semibold text-slate-500 truncate"
                            >
                              {pt.label.split(' ')[0]}
                            </span>
                          ))}
                        </div>
                        <div className="flex items-center justify-center gap-4 mt-2.5 text-[11px] font-semibold text-slate-700">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-xs bg-[#0D9488]" />
                            Income
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" />
                            Expenses
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500 mt-3 pt-2.5 border-t border-slate-200/80">
                    Last {trendMonths} months ending {monthlyComparison.label}.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
});

DashboardChartsPanel.displayName = 'DashboardChartsPanel';
