import React, { useEffect, useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import {
  formatINR,
  computeReportSummary,
  calculateAccountLedgerSummary,
  calculateBusinessMetrics,
  computeCashWalletSummary,
  getHouseForMonth,
  calculateOutstandingMoney,
  calculateSavingsProgress,
  calculateLoanProgress,
} from '../utils/finance';
import { computeChittiSummary } from '../utils/chittiFinance';
import { computeVehicleRunningCost } from '../utils/vehicleFinance';
import {
  formatISTDateTimeDisplay,
  getISTDateString,
  getISTTimestamp,
  getMonthDaysCount,
} from '../utils/dateIST';
import { resolveDashboardDateRange } from '../utils/dashboardFilters';
import {
  buildExcelWorkbookXml,
  buildSafeCsvContent,
  triggerTextFileDownload,
  ExcelWorksheetSpec,
} from '../utils/exportHelpers';
import {
  Download,
  Printer,
  Calendar,
  TrendingUp,
  TrendingDown,
  Building2,
  Receipt,
  Wallet,
  Briefcase,
  PiggyBank,
  Landmark,
  Home,
  FileSpreadsheet,
  Car,
  Filter,
  Lock,
  X,
} from 'lucide-react';

type ReportKind =
  | 'daily_expenses'
  | 'monthly_expenses'
  | 'family_income'
  | 'bank_cash'
  | 'business'
  | 'rental_income'
  | 'bescom'
  | 'loans'
  | 'savings'
  | 'money_given'
  | 'combined'
  | 'tax_audit';

const REPORT_TYPES: Array<{ id: ReportKind; label: string; shortLabel: string }> = [
  { id: 'combined', label: 'Combined Family + Business Summary', shortLabel: 'Combined' },
  { id: 'daily_expenses', label: 'Daily Expenses Report', shortLabel: 'Daily Expenses' },
  { id: 'monthly_expenses', label: 'Monthly Expenses Report', shortLabel: 'Monthly Expenses' },
  { id: 'family_income', label: 'Family Income & Credits Report', shortLabel: 'Family Income' },
  { id: 'bank_cash', label: 'Bank & Cash Balances Report', shortLabel: 'Bank & Cash' },
  { id: 'business', label: 'Business Finance Report', shortLabel: 'Business' },
  { id: 'rental_income', label: 'Rent & Lease / Rental Income Report', shortLabel: 'Rent & Lease' },
  { id: 'bescom', label: 'BESCOM Electricity Report (Home vs Rental)', shortLabel: 'BESCOM' },
  { id: 'loans', label: 'Loans & EMI Report', shortLabel: 'Loans & EMI' },
  { id: 'savings', label: 'Savings Goals & Deposits Report', shortLabel: 'Savings' },
  { id: 'money_given', label: 'Money Receivable Report', shortLabel: 'Receivable' },
  { id: 'tax_audit', label: 'Annual / Tax / Audit Exportable Ledger', shortLabel: 'Annual / Audit' },
];

export const ReportsView: React.FC = () => {
  const { db, branding, selectedMonth, selectedDate, canSection } = useFinance();

  const canViewReports = canSection('reports', 'view');
  const canExportReports = canSection('reports', 'manageSettings');
  const rentalEnabled = db?.settings?.modules?.rentalHouses !== false;

  const [reportType, setReportType] = useState<ReportKind>('combined');
  const [fromDate, setFromDate] = useState<string>(() =>
    selectedDate ? selectedDate : `${selectedMonth}-01`
  );
  const [toDate, setToDate] = useState<string>(() => {
    if (selectedDate) return selectedDate;
    const [y, m] = selectedMonth.split('-').map(Number);
    const lastDay = y && m ? getMonthDaysCount(y, m) : 30;
    return `${selectedMonth}-${String(lastDay).padStart(2, '0')}`;
  });
  const [selectedYear, setSelectedYear] = useState<string>(
    selectedMonth.split('-')[0] || '2026'
  );
  const [auditDateFilter, setAuditDateFilter] = useState<string>('');
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');

  // Keep date range synced cleanly when top calendar changes
  useEffect(() => {
    const [y, m] = selectedMonth.split('-').map(Number);
    if (y) setSelectedYear(String(y));
    setAuditDateFilter('');
    if (selectedDate) {
      setFromDate(selectedDate);
      setToDate(selectedDate);
    } else {
      const lastDay = y && m ? getMonthDaysCount(y, m) : 30;
      setFromDate(`${selectedMonth}-01`);
      setToDate(`${selectedMonth}-${String(lastDay).padStart(2, '0')}`);
    }
  }, [selectedMonth, selectedDate]);

  useEffect(() => {
    if (reportType === 'bescom' || (!rentalEnabled && reportType === 'rental_income')) {
      setReportType('combined');
    }
    setAuditDateFilter('');
  }, [rentalEnabled, reportType]);

  // All hooks strictly above any conditional early return
  const accountNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const acc of db?.bankAccounts || []) {
      map[acc.id] = acc.name;
    }
    return map;
  }, [db?.bankAccounts]);

  const inRange = (d?: string) => {
    if (!d) return false;
    if (reportType === 'tax_audit') {
      return d.startsWith(selectedYear);
    }
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  };

  // Filtered datasets
  const filteredExpenses = (db?.expenses || []).filter((e) => {
    if (!inRange(e.date)) return false;
    if (accountFilter !== 'all' && e.bankAccountId !== accountFilter) return false;
    if (categoryFilter !== 'all' && e.categoryName !== categoryFilter) return false;
    return true;
  });

  const filteredIncomes = (db?.incomes || []).filter((i) => {
    if (!inRange(i.date)) return false;
    if (accountFilter !== 'all' && i.bankAccountId !== accountFilter) return false;
    return true;
  });

  const filteredTransfers = (db?.bankTransfers || []).filter((t) => {
    if (!inRange(t.date)) return false;
    if (
      accountFilter !== 'all' &&
      t.fromAccountId !== accountFilter &&
      t.toAccountId !== accountFilter
    ) {
      return false;
    }
    return true;
  });

  const filteredBusiness = (db?.businessRecords || []).filter((b) => {
    if (!inRange(b.date)) return false;
    if (accountFilter !== 'all' && b.bankAccountId !== accountFilter) return false;
    if (categoryFilter !== 'all' && b.sourceName !== categoryFilter) return false;
    return true;
  });

  const rentalMonthKey = fromDate ? fromDate.slice(0, 7) : selectedMonth;
  const rentalSnapshots = (db?.rentalHouses || []).map((house) => ({
    house,
    snap: getHouseForMonth(house, rentalMonthKey),
  }));

  // Account Summaries (Bank vs Cash + Cash vs UPI separation)
  const accountLedgers = (db?.bankAccounts || []).map((acc) => ({
    acc,
    ledger: calculateAccountLedgerSummary(db!, acc.id),
  }));
  const bankLedgers = accountLedgers.filter((l) => l.acc.accountType !== 'cash');
  const cashLedgers = accountLedgers.filter((l) => l.acc.accountType === 'cash');
  const totalBankOnlyBalance = bankLedgers.reduce((s, l) => s + l.ledger.currentBalance, 0);
  const totalCashBalance = cashLedgers.reduce((s, l) => s + l.ledger.currentBalance, 0);

  const cashWalletSummary = useMemo(() => {
    if (!db) return null;
    const rangeStart = reportType === 'tax_audit' ? `${selectedYear}-01-01` : fromDate;
    const rangeEnd = reportType === 'tax_audit' ? `${selectedYear}-12-31` : toDate;
    return computeCashWalletSummary(db, rangeStart, rangeEnd);
  }, [db, reportType, selectedYear, fromDate, toDate]);

  const filteredRentLease = (db?.rentLeaseEntries || []).filter((rl) => {
    if (!rentalEnabled) return false;
    if (!inRange(rl.date)) return false;
    if (accountFilter !== 'all' && rl.bankAccountId !== accountFilter) return false;
    return true;
  });

  const rentLeaseSummary = useMemo(() => {
    const out = { rentPaid: 0, rentReceived: 0, leasePaid: 0, leaseReceived: 0 };
    for (const rl of filteredRentLease) {
      const amt = Number(rl.amount || 0);
      if (rl.entryType === 'rent_paid') out.rentPaid += amt;
      else if (rl.entryType === 'rent_received') out.rentReceived += amt;
      else if (rl.entryType === 'lease_paid') out.leasePaid += amt;
      else if (rl.entryType === 'lease_received') out.leaseReceived += amt;
    }
    return out;
  }, [filteredRentLease]);

  const chittyReportSummary = useMemo(() => {
    const list = db?.chittis || [];
    let totalPot = 0;
    let totalPaid = 0;
    let remainingPay = 0;
    let activeCount = 0;
    let doubleCount = 0;
    for (const ch of list) {
      const s = computeChittiSummary(ch);
      totalPot += s.totalChittyAmount;
      totalPaid += s.overallAmountPaid;
      remainingPay += s.remainingAmountToPay;
      doubleCount += s.doubleChittyCount;
      if (s.status === 'active') activeCount += 1;
    }
    return {
      count: list.length,
      activeCount,
      totalPot,
      totalPaid,
      remainingPay,
      doubleCount,
    };
  }, [db?.chittis]);

  const vehicleReportSummary = useMemo(() => {
    const list = db?.vehicles || [];
    let distanceKm = 0;
    let fuelCost = 0;
    let serviceCost = 0;
    const rStart = reportType === 'tax_audit' ? `${selectedYear}-01-01` : fromDate;
    const rEnd = reportType === 'tax_audit' ? `${selectedYear}-12-31` : toDate;
    for (const v of list) {
      const rc = computeVehicleRunningCost(v, db!, { fromDate: rStart, toDate: rEnd });
      distanceKm += rc.distanceKm;
      fuelCost += rc.fuelCost;
      serviceCost += rc.maintenanceCost + rc.emergencyCost + rc.componentCost + rc.documentCost;
    }
    return {
      count: list.length,
      distanceKm: Math.round(distanceKm * 100) / 100,
      fuelCost: Math.round(fuelCost * 100) / 100,
      serviceCost: Math.round(serviceCost * 100) / 100,
      totalCost: Math.round((fuelCost + serviceCost) * 100) / 100,
    };
  }, [db, reportType, selectedYear, fromDate, toDate]);

  // Month summary for Combined
  const summary = db ? computeReportSummary(db, selectedMonth) : null;

  // Net Worth Statement (Assets vs Liabilities across Family + Business + Cards)
  const netWorth = useMemo(() => {
    const banksAndCash = totalBankOnlyBalance + totalCashBalance;
    const savingsTotal = summary?.totalSavings || 0;
    const moneyToCollect = summary?.totalMoneyToCollect || 0;
    const customerReceivables = (db?.businessParties || [])
      .filter((p) => p.partyType === 'customer')
      .reduce((s, p) => s + Number(p.balanceAmount || 0), 0);
    const totalAssets = banksAndCash + savingsTotal + moneyToCollect + customerReceivables;

    const loansRemaining = summary?.totalLoanBalance || 0;
    const creditCardDue = (db?.creditCards || []).reduce(
      (s, c) => s + Number(c.currentOutstanding || 0),
      0
    );
    const moneyBorrowedRemaining = summary?.totalMoneyBorrowedRemaining || 0;
    const supplierPayables = (db?.businessParties || [])
      .filter((p) => p.partyType === 'supplier')
      .reduce((s, p) => s + Number(p.balanceAmount || 0), 0);
    const totalLiabilities = loansRemaining + creditCardDue + moneyBorrowedRemaining + supplierPayables;

    return {
      banksAndCash,
      savingsTotal,
      moneyToCollect,
      customerReceivables,
      totalAssets,
      loansRemaining,
      creditCardDue,
      moneyBorrowedRemaining,
      supplierPayables,
      totalLiabilities,
      netWorth: totalAssets - totalLiabilities,
      activeCardsCount: (db?.creditCards || []).filter((c) => c.status !== 'inactive').length,
    };
  }, [db, summary, totalBankOnlyBalance, totalCashBalance]);

  // Business snapshot for filtered records
  const bizSlice = calculateBusinessMetrics(filteredBusiness, '', null).monthly;

  // Daily grouped expenses
  const dailyGrouped = useMemo(() => {
    const groups: Record<string, { items: typeof filteredExpenses; total: number }> = {};
    for (const e of filteredExpenses) {
      const d = e.date || 'Unknown';
      if (!groups[d]) groups[d] = { items: [], total: 0 };
      groups[d].items.push(e);
      groups[d].total += Number(e.amount || 0);
    }
    return Object.entries(groups).sort((a, b) => b[0].localeCompare(a[0]));
  }, [filteredExpenses]);

  // Monthly expense scopes & categories
  const expenseDailyVarTotal = filteredExpenses
    .filter((e) => !e.isFixed && e.expenseScope !== 'monthly')
    .reduce((s, e) => s + Number(e.amount || 0), 0);
  const expenseMonthlyFixedTotal = filteredExpenses
    .filter((e) => e.isFixed || e.expenseScope === 'monthly')
    .reduce((s, e) => s + Number(e.amount || 0), 0);
  const expensePaidTotal = filteredExpenses
    .filter((e) => e.paymentStatus === 'paid')
    .reduce((s, e) => s + Number(e.amount || 0), 0);
  const expensePendingTotal = filteredExpenses
    .filter((e) => e.paymentStatus !== 'paid')
    .reduce((s, e) => s + Number(e.amount || 0), 0);
  const expenseCashTotal = filteredExpenses
    .filter((e) => e.bankAccountId === 'acc-cash' || e.paymentMethod === 'Cash')
    .reduce((s, e) => s + Number(e.amount || 0), 0);
  const expenseBankTotal = filteredExpenses
    .filter((e) => e.bankAccountId !== 'acc-cash' && e.paymentMethod !== 'Cash')
    .reduce((s, e) => s + Number(e.amount || 0), 0);

  const categoryTotals: Record<string, { total: number; paid: number; pending: number; count: number }> = {};
  for (const exp of filteredExpenses) {
    const name = exp.categoryName || 'Other';
    if (!categoryTotals[name]) categoryTotals[name] = { total: 0, paid: 0, pending: 0, count: 0 };
    categoryTotals[name].total += Number(exp.amount || 0);
    categoryTotals[name].count += 1;
    if (exp.paymentStatus === 'paid') categoryTotals[name].paid += Number(exp.amount || 0);
    else categoryTotals[name].pending += Number(exp.amount || 0);
  }
  const sortedCategories = Object.entries(categoryTotals).sort((a, b) => b[1].total - a[1].total);

  // Annual/Audit Cashflow Ledger rows
  const auditRows = useMemo(() => {
    const rows: Array<{
      date: string;
      module: string;
      type: 'Credit' | 'Debit';
      category: string;
      party: string;
      account: string;
      method: string;
      status: string;
      amount: number;
    }> = [];

    for (const i of filteredIncomes) {
      rows.push({
        date: i.date,
        module: 'Family Income',
        type: 'Credit',
        category: i.source || i.category,
        party: i.description || i.source,
        account: accountNameMap[i.bankAccountId] || i.bankAccountId,
        method: i.paymentMethod || 'Bank Transfer',
        status: 'Received',
        amount: Number(i.amount || 0),
      });
    }
    for (const e of filteredExpenses) {
      rows.push({
        date: e.date,
        module: e.isFixed || e.expenseScope === 'monthly' ? 'Monthly Fixed Expense' : 'Daily Expense',
        type: 'Debit',
        category: e.categoryName,
        party: e.payee || e.description || e.categoryName,
        account: accountNameMap[e.bankAccountId] || e.bankAccountId,
        method: e.paymentMethod || (e.bankAccountId === 'acc-cash' ? 'Cash' : 'UPI / Bank'),
        status: e.paymentStatus,
        amount: Number(e.amount || 0),
      });
    }
    for (const b of filteredBusiness) {
      if (b.entryType === 'expense') {
        const expOut =
          Number(b.advertisingExpenses || 0) +
          Number(b.groceryDeductions || 0) +
          Number(b.otherExpenses || 0);
        rows.push({
          date: b.date,
          module: 'Business Expense',
          type: 'Debit',
          category: b.sourceName,
          party: b.notes || b.category || b.sourceName,
          account: accountNameMap[b.bankAccountId] || b.bankAccountId,
          method: b.paymentMethod || 'Bank / Cash',
          status: b.paymentStatus || 'paid',
          amount: expOut,
        });
      } else {
        rows.push({
          date: b.date,
          module: 'Business Settlement',
          type: 'Credit',
          category: b.sourceName,
          party: b.notes || b.sourceName,
          account: accountNameMap[b.bankAccountId] || b.bankAccountId,
          method: b.paymentMethod || 'Settlement',
          status: b.paymentStatus || 'paid',
          amount: Number(b.actualBankReceived || 0),
        });
      }
    }

    return rows.sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredIncomes, filteredExpenses, filteredBusiness, accountNameMap]);

  const visibleAuditRows = useMemo(
    () => (auditDateFilter ? auditRows.filter((r) => r.date === auditDateFilter) : auditRows),
    [auditRows, auditDateFilter]
  );

  const quickSelectableDates = useMemo(() => {
    const dateSet = new Set<string>();
    if (reportType === 'combined') {
      for (const e of db?.expenses || []) {
        if (e.date && e.date.startsWith(selectedMonth)) dateSet.add(e.date);
      }
      for (const i of db?.incomes || []) {
        if (i.date && i.date.startsWith(selectedMonth)) dateSet.add(i.date);
      }
    } else if (reportType === 'daily_expenses' || reportType === 'monthly_expenses') {
      for (const e of db?.expenses || []) {
        if (e.date && e.date.startsWith(selectedMonth)) dateSet.add(e.date);
      }
    } else if (reportType === 'family_income') {
      for (const i of db?.incomes || []) {
        if (i.date && i.date.startsWith(selectedMonth)) dateSet.add(i.date);
      }
    } else if (reportType === 'business') {
      for (const b of db?.businessRecords || []) {
        if (b.date && b.date.startsWith(selectedMonth)) dateSet.add(b.date);
      }
    } else if (reportType === 'tax_audit') {
      for (const r of auditRows) {
        if (r.date) dateSet.add(r.date);
      }
    }
    return Array.from(dateSet).sort((a, b) => b.localeCompare(a)).slice(0, 14);
  }, [reportType, db?.expenses, db?.incomes, db?.businessRecords, selectedMonth, auditRows]);

  if (!db || !summary) return null;

  if (!canViewReports) {
    return (
      <div className="rounded-2xl border border-[#E5E7EB] bg-white p-8 text-center space-y-2">
        <Lock className="w-8 h-8 text-[#047857] mx-auto" />
        <h3 className="text-base font-extrabold text-[#064E3B] font-display">
          Reports Access Restricted
        </h3>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          You do not currently have permission to view financial reports in this family workspace. Ask your Family Owner to enable Reports viewing in Family &amp; Access settings.
        </p>
      </div>
    );
  }

  const availableReportTypes = REPORT_TYPES.filter(
    (rt) => rt.id !== 'bescom' && (rentalEnabled || rt.id !== 'rental_income')
  );

  const isSingleDateFiltered =
    reportType === 'tax_audit'
      ? Boolean(auditDateFilter)
      : Boolean(fromDate && toDate && fromDate === toDate);

  const handleClearSingleDateFilter = () => {
    if (reportType === 'tax_audit') {
      setAuditDateFilter('');
      return;
    }
    const [y, m] = selectedMonth.split('-').map(Number);
    const lastDay = y && m ? getMonthDaysCount(y, m) : 30;
    setFromDate(`${selectedMonth}-01`);
    setToDate(`${selectedMonth}-${String(lastDay).padStart(2, '0')}`);
  };

  const handleDateClick = (dateStr: string) => {
    if (!dateStr || dateStr === 'Unknown') return;
    if (reportType === 'tax_audit') {
      setAuditDateFilter((prev) => (prev === dateStr ? '' : dateStr));
      return;
    }
    if (fromDate === dateStr && toDate === dateStr) {
      handleClearSingleDateFilter();
    } else {
      setFromDate(dateStr);
      setToDate(dateStr);
    }
  };

  const activeReportMeta =
    availableReportTypes.find((r) => r.id === reportType) || availableReportTypes[0];
  const periodLabel =
    reportType === 'tax_audit'
      ? auditDateFilter
        ? `Annual Year ${selectedYear} • Date: ${auditDateFilter}`
        : `Annual Year ${selectedYear}`
      : fromDate === toDate
        ? `Date: ${fromDate}`
        : `${fromDate} to ${toDate}`;

  const buildActiveExportTable = (): {
    headers: string[];
    rows: Array<Array<string | number>>;
  } => {
    switch (reportType) {
      case 'daily_expenses':
      case 'monthly_expenses': {
        return {
          headers: ['Date', 'Category', 'Subcategory', 'Scope', 'Payee', 'Account', 'Method', 'Status', 'Member', 'Amount (INR)', 'Notes'],
          rows: filteredExpenses.map((e) => [
            e.date,
            e.categoryName,
            e.subcategory || '',
            e.isFixed || e.expenseScope === 'monthly' ? 'Monthly Fixed' : 'Daily Variable',
            e.payee || '',
            accountNameMap[e.bankAccountId] || e.bankAccountId,
            e.paymentMethod || '',
            e.paymentStatus,
            e.enteredBy || '',
            e.amount,
            e.description || e.notes || '',
          ]),
        };
      }
      case 'family_income': {
        return {
          headers: ['Date', 'Source', 'Category', 'Status', 'Member', 'Account', 'Method', 'Amount (INR)', 'Description'],
          rows: filteredIncomes.map((i) => [
            i.date,
            i.source,
            i.category,
            i.incomeStatus === 'expected' ? 'Expected' : 'Received',
            i.receivedBy || '',
            accountNameMap[i.bankAccountId] || i.bankAccountId,
            i.paymentMethod || '',
            i.amount,
            i.description || '',
          ]),
        };
      }
      case 'bank_cash': {
        return {
          headers: ['Account', 'Type', 'Opening Balance', 'Total Credits', 'Total Debits', 'Calculated Balance', 'Ledger Current Balance', 'Last Reconciled At'],
          rows: accountLedgers.map(({ acc, ledger }) => [
            acc.name,
            acc.accountType === 'cash' ? 'Cash' : 'Bank',
            ledger.openingBalance,
            ledger.totalCredits,
            ledger.totalDebits,
            ledger.calculatedBalance,
            ledger.currentBalance,
            acc.lastReconciledAt || 'Never',
          ]),
        };
      }
      case 'business': {
        return {
          headers: ['Date', 'Business Profile', 'Channel/Category', 'Type', 'Gross Sales', 'Other Income', 'Commission', 'Advertising', 'Grocery', 'Other Deductions', 'Actual Bank Received', 'Pending Payout', 'Account'],
          rows: filteredBusiness.map((b) => [
            b.date,
            b.businessName || 'Primary Business',
            b.sourceName,
            b.entryType || 'settlement',
            b.grossSales,
            b.otherIncome || 0,
            b.platformCommission,
            b.advertisingExpenses || 0,
            b.groceryDeductions || 0,
            b.otherExpenses,
            b.actualBankReceived,
            b.pendingPayout,
            accountNameMap[b.bankAccountId] || b.bankAccountId,
          ]),
        };
      }
      case 'rental_income': {
        return {
          headers: ['Property', 'Tenant', 'Month', 'Monthly Rent', 'Rent Received', 'Rent Pending', 'Status', 'Payment Date'],
          rows: rentalSnapshots.map(({ house, snap }) => [
            house.name,
            house.tenantName,
            rentalMonthKey,
            snap.monthlyRent,
            snap.rentReceivedAmount,
            snap.rentPendingAmount,
            snap.rentStatus,
            snap.rentPaymentDate || '',
          ]),
        };
      }
      case 'loans': {
        return {
          headers: ['Loan Name', 'Lender', 'Original Amount', 'Interest %', 'EMI', 'Paid', 'Remaining'],
          rows: (db.loans || []).map((l) => [
            l.name,
            l.lender,
            l.originalAmount,
            l.interestRate,
            l.emiAmount,
            l.amountPaid,
            l.remainingBalance,
          ]),
        };
      }
      case 'savings': {
        return {
          headers: ['Goal Name', 'Investment Type', 'Gold (g)', 'Target Amount', 'Saved Amount', 'Remaining', 'Target Date', 'Deposits Count'],
          rows: (db.savingsGoals || []).map((s) => {
            const { remaining } = calculateSavingsProgress(s.currentAmount, s.targetAmount);
            return [
              s.name,
              s.investmentType || 'Goal',
              s.goldGrams || 0,
              s.targetAmount,
              s.currentAmount,
              remaining,
              s.targetDate,
              (s.depositHistory || []).length,
            ];
          }),
        };
      }
      case 'money_given': {
        return {
          headers: ['Person', 'Direction', 'Principal Amount', 'Repaid/Returned', 'Remaining', 'Status', 'Date', 'Expected/Due Date'],
          rows: (db.moneyGiven || []).map((m) => {
            const { remaining, status } = calculateOutstandingMoney(m.amountGiven, m.amountReturned);
            return [
              m.personName,
              m.direction === 'borrowed' ? 'Borrowed (Payable)' : 'Given (Receivable)',
              m.amountGiven,
              m.amountReturned,
              remaining,
              status,
              m.dateGiven,
              m.expectedReturnDate,
            ];
          }),
        };
      }
      case 'tax_audit': {
        return {
          headers: ['Date', 'Module', 'Type', 'Category/Source', 'Party/Details', 'Account', 'Method', 'Status', 'Amount (INR)'],
          rows: visibleAuditRows.map((r) => [
            r.date,
            r.module,
            r.type,
            r.category,
            r.party,
            r.account,
            r.method,
            r.status,
            r.amount,
          ]),
        };
      }
      case 'combined':
      default: {
        return {
          headers: ['Metric', 'Amount / Details'],
          rows: [
            ['Family Income (Received)', summary.familyIncomeTotal],
            ['Family Income (Expected)', summary.expectedIncomeTotal],
            ['Household Expenses (Total)', summary.householdExpenseTotal],
            ['Household Expenses (Paid)', summary.householdPaid],
            ['Household Expenses (Pending)', summary.householdPending],
            ['Bank Balances (Excluding Cash)', totalBankOnlyBalance],
            ['Cash in Hand Balance', totalCashBalance],
            ['Cash Expenses (Filtered Range)', cashWalletSummary?.cashExpenses ?? 0],
            ['UPI Expenses (Filtered Range)', cashWalletSummary?.upiExpenses ?? 0],
            ['Internal Bank Transfers Volume', summary.bankTransfersVolume],
            ['Business Gross Sales + Other Income', summary.businessGrossRevenue],
            ['Business Net Profit', summary.businessNetProfit],
            ...(rentalEnabled
              ? [
                  ['Rental Rent Received / Expected', `${summary.rentReceived} / ${summary.totalRentExpected}`],
                  ['Rent Paid (Ledger)', rentLeaseSummary.rentPaid],
                  ['Rent Received (Ledger)', rentLeaseSummary.rentReceived],
                  ['Lease Paid (Ledger)', rentLeaseSummary.leasePaid],
                  ['Lease Received (Ledger)', rentLeaseSummary.leaseReceived],
                ]
              : []),
            ['Chitty Paid / Remaining', `${chittyReportSummary.totalPaid} / ${chittyReportSummary.remainingPay}`],
            ['Vehicle Fuel + Service Spend', vehicleReportSummary.totalCost],
            ['Total Savings Accumulated', summary.totalSavings],
            ['Total Loan Remaining', summary.totalLoanBalance],
            ['Credit Cards Total Outstanding', netWorth.creditCardDue],
            ['Business Customer Receivables', netWorth.customerReceivables],
            ['Business Supplier Payables', netWorth.supplierPayables],
            ['Money Given To Collect Remaining', summary.totalMoneyToCollect],
            ['Money Borrowed To Repay Remaining', summary.totalMoneyBorrowedRemaining],
            ['Total Assets (Bank+Cash+Savings+Receivables)', netWorth.totalAssets],
            ['Total Liabilities (Loans+Cards+Borrowed+Payables)', netWorth.totalLiabilities],
            ['Net Worth (Assets - Liabilities)', netWorth.netWorth],
          ],
        };
      }
    }
  };

  const handleExportCSV = () => {
    const table = buildActiveExportTable();
    const metaRows: Array<Array<string | number>> = [
      ['Report', `${branding.appName} — ${activeReportMeta.label}`],
      ['Period', periodLabel],
      ['Generated On (IST)', formatISTDateTimeDisplay(getISTTimestamp())],
      [],
      table.headers,
      ...table.rows,
    ];
    const csvContent = buildSafeCsvContent([`${branding.appName || 'TM Cashbook'} Export`, 'Details'], metaRows);
    const slug = (branding.shortName || 'tm_cashbook').toLowerCase().replace(/[^a-z0-9]+/g, '_');
    triggerTextFileDownload(
      csvContent,
      `${slug}_${reportType}_${selectedMonth}.csv`,
      'text/csv;charset=utf-8;'
    );
  };

  const handleExportExcel = () => {
    const table = buildActiveExportTable();
    const sheets: ExcelWorksheetSpec[] = [
      {
        name: activeReportMeta.shortLabel || 'Report',
        headers: table.headers,
        rows: table.rows,
      },
    ];
    if (filteredTransfers.length > 0 && reportType === 'combined') {
      sheets.push({
        name: 'Bank Transfers',
        headers: ['Date', 'From Account', 'To Account', 'Amount (INR)', 'Method', 'Notes'],
        rows: filteredTransfers.map((t) => [
          t.date,
          accountNameMap[t.fromAccountId] || t.fromAccountId,
          accountNameMap[t.toAccountId] || t.toAccountId,
          t.amount,
          t.paymentMethod || 'Transfer',
          t.notes || '',
        ]),
      });
    }
    const xml = buildExcelWorkbookXml(sheets);
    const slug = (branding.shortName || 'tm_cashbook').toLowerCase().replace(/[^a-z0-9]+/g, '_');
    triggerTextFileDownload(
      xml,
      `${slug}_${reportType}_${selectedMonth}.xls`,
      'application/vnd.ms-excel;charset=utf-8;'
    );
  };

  const applyPeriodQuickSelect = (
    preset: 'daily' | 'weekly' | 'last_week' | 'monthly' | 'yearly'
  ) => {
    const today = getISTDateString();
    if (preset === 'daily') {
      if (reportType === 'tax_audit') setReportType('daily_expenses');
      const resolved = resolveDashboardDateRange('today', { referenceDateStr: today });
      setFromDate(resolved.fromDate);
      setToDate(resolved.toDate);
    } else if (preset === 'weekly') {
      if (reportType === 'tax_audit') setReportType('combined');
      const resolved = resolveDashboardDateRange('this_week', { referenceDateStr: today });
      setFromDate(resolved.fromDate);
      setToDate(resolved.toDate);
    } else if (preset === 'last_week') {
      if (reportType === 'tax_audit') setReportType('combined');
      const resolved = resolveDashboardDateRange('last_week', { referenceDateStr: today });
      setFromDate(resolved.fromDate);
      setToDate(resolved.toDate);
    } else if (preset === 'monthly') {
      if (reportType === 'tax_audit') setReportType('combined');
      const resolved = resolveDashboardDateRange('this_month', {
        referenceDateStr: today,
        selectedMonth,
      });
      setFromDate(resolved.fromDate);
      setToDate(resolved.toDate);
    } else {
      setSelectedYear(today.slice(0, 4));
      setFromDate(`${today.slice(0, 4)}-01-01`);
      setToDate(`${today.slice(0, 4)}-12-31`);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-5">
      {/* Top Interactive Controls Bar (Hidden in @media print) */}
      <div className="no-print space-y-4">
        <div className="rounded-3xl aurora-hero-gradient p-5 sm:p-6 text-white shadow-lg border border-[#D4AF37]/35">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="text-xs font-bold text-[#FDE68A] uppercase tracking-wider">
                Comprehensive Financial Reports
              </span>
              <h2 className="text-xl sm:text-2xl font-black font-display mt-1">
                {availableReportTypes.length}-Module Ledger, Audit &amp; Print Reports
              </h2>
              <p className="text-xs sm:text-sm text-white/85 mt-1">
                Daily, weekly, monthly, annual, cash vs UPI &amp; net worth reports — tap any date to drill down
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canExportReports && (
                <>
                  <button
                    type="button"
                    data-testid="reports-export-csv-btn"
                    onClick={handleExportCSV}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-gradient-to-r from-[#047857] to-[#0D9488] hover:brightness-110 border border-white/20 text-white font-bold rounded-xl text-xs sm:text-sm shadow active:scale-95 transition whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>Export CSV</span>
                  </button>
                  <button
                    type="button"
                    data-testid="reports-export-excel-btn"
                    onClick={handleExportExcel}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-gradient-to-r from-[#D4AF37] to-[#F59E0B] hover:brightness-105 text-[#064E3B] font-bold rounded-xl text-xs sm:text-sm shadow active:scale-95 transition whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    <span>Export Excel</span>
                  </button>
                </>
              )}
              <button
                type="button"
                data-testid="reports-print-btn"
                onClick={handlePrint}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white/85 text-[#064E3B] border border-emerald-900/15 hover:bg-emerald-50 font-bold rounded-xl text-xs sm:text-sm shadow-xs active:scale-95 transition whitespace-nowrap"
              >
                <Printer className="w-4 h-4 text-[#047857]" />
                <span>Print / PDF</span>
              </button>
            </div>
          </div>
        </div>

        {/* Report Type Pills */}
        <div className="rounded-2xl aurora-glass-card p-3.5 sm:p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#047857] uppercase tracking-wider">
            <FileSpreadsheet className="w-4 h-4 text-[#047857]" />
            <span>Select Report Type ({availableReportTypes.length} Available)</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {availableReportTypes.map((rt) => (
              <button
                key={rt.id}
                type="button"
                data-testid={`report-tab-${rt.id}`}
                onClick={() => setReportType(rt.id)}
                className={`text-left px-3 py-2 rounded-xl text-xs font-bold transition border active:scale-[0.98] ${
                  reportType === rt.id
                    ? 'aurora-hero-gradient text-white border-[#D4AF37]/50 shadow-sm'
                    : 'bg-white/80 text-[#0F172A] border-emerald-900/12 hover:bg-emerald-50/80 hover:border-[#0D9488]/40'
                }`}
              >
                {rt.label}
              </button>
            ))}
          </div>

          {/* Date Range + Quick Period Presets + Account + Category Filters */}
          <div className="pt-3 border-t border-emerald-900/10 flex flex-wrap items-end gap-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 pb-2">
              <Filter className="w-3.5 h-3.5 text-[#047857]" />
              <span>Period:</span>
            </div>

            <div className="flex flex-wrap items-center gap-1 pb-1">
              {[
                { id: 'daily' as const, label: 'Daily' },
                { id: 'weekly' as const, label: 'This Week' },
                { id: 'last_week' as const, label: 'Last Week' },
                { id: 'monthly' as const, label: 'Monthly' },
                { id: 'yearly' as const, label: 'Yearly' },
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`report-preset-${p.id}`}
                  onClick={() => applyPeriodQuickSelect(p.id)}
                  className="px-2.5 py-1.5 rounded-lg border border-emerald-900/12 bg-white/85 text-[11px] font-bold text-[#064E3B] hover:bg-emerald-50 hover:border-[#0D9488]/40 active:scale-95 transition whitespace-nowrap"
                >
                  {p.label}
                </button>
              ))}
            </div>

            {reportType === 'tax_audit' ? (
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                  Financial Year
                </label>
                <input
                  type="number"
                  min={2000}
                  max={2100}
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold bg-white w-28"
                />
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    From Date
                  </label>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                    To Date
                  </label>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold bg-white"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Account / Cash
              </label>
              <select
                value={accountFilter}
                onChange={(e) => setAccountFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold bg-white"
              >
                <option value="all">All Accounts + Cash</option>
                {(db.bankAccounts || []).map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Category / Channel
              </label>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold bg-white"
              >
                <option value="all">All Categories</option>
                {(db.categories || []).map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
                {(db.settings.businessCategories || []).map((bc) => (
                  <option key={`biz-${bc}`} value={bc}>
                    [Business] {bc}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Clickable Quick Date Strip for Date-Driven Reports */}
          {(quickSelectableDates.length > 0 || isSingleDateFiltered) && (
            <div
              data-testid="reports-clickable-dates-bar"
              className="pt-2.5 border-t border-emerald-900/10 flex flex-wrap items-center gap-1.5"
            >
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#047857] mr-1">
                <Calendar className="w-3.5 h-3.5" />
                Click Date:
              </span>
              {quickSelectableDates.map((d) => {
                const isSelectedDate =
                  reportType === 'tax_audit'
                    ? auditDateFilter === d
                    : fromDate === d && toDate === d;
                return (
                  <button
                    key={d}
                    type="button"
                    data-testid={`report-date-btn-${d}`}
                    onClick={() => handleDateClick(d)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition tabular-nums ${
                      isSelectedDate
                        ? 'bg-[#047857] text-white border-[#047857] shadow-2xs'
                        : 'bg-white/85 text-[#064E3B] border-emerald-900/15 hover:bg-emerald-50 hover:border-[#047857]/40'
                    }`}
                  >
                    {d}
                  </button>
                );
              })}
              {isSingleDateFiltered && (
                <button
                  type="button"
                  data-testid="clear-report-date-filter-btn"
                  onClick={handleClearSingleDateFilter}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold hover:bg-amber-100 transition"
                >
                  <X className="w-3 h-3" />
                  <span>Show Full Period</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* PRINTABLE REPORT SHEET */}
      <div
        id="printable-report"
        className="rounded-2xl p-5 sm:p-7 space-y-6 print:bg-white print:border-slate-200 aurora-glass-card"
      >
        {/* Print Header Block */}
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
              {branding.appName} — Official Statement
            </p>
            <h3 className="text-xl font-black text-slate-900 mt-0.5">
              {activeReportMeta.label}
            </h3>
            <p className="text-xs text-slate-500 mt-1 flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5" />
              <span>Period: {periodLabel}</span>
              {accountFilter !== 'all' && (
                <span>• Account: {accountNameMap[accountFilter] || accountFilter}</span>
              )}
              {categoryFilter !== 'all' && <span>• Filter: {categoryFilter}</span>}
            </p>
          </div>
          <div className="text-right text-xs text-slate-500">
            <p className="font-bold text-slate-700">Generated (IST)</p>
            <p>{formatISTDateTimeDisplay(getISTTimestamp())}</p>
          </div>
        </div>

        {/* 1. DAILY EXPENSES REPORT */}
        {reportType === 'daily_expenses' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[11px] font-bold text-slate-500 uppercase">Range Total</p>
                <p className="text-lg font-black text-slate-900 mt-1">
                  {formatINR(filteredExpenses.reduce((s, e) => s + e.amount, 0))}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-[11px] font-bold text-emerald-700 uppercase">Cash Spent</p>
                <p className="text-lg font-black text-emerald-800 mt-1">
                  {formatINR(expenseCashTotal)}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200">
                <p className="text-[11px] font-bold text-blue-700 uppercase">Bank / UPI Spent</p>
                <p className="text-lg font-black text-blue-800 mt-1">
                  {formatINR(expenseBankTotal)}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-[11px] font-bold text-amber-700 uppercase">Active Days</p>
                <p className="text-lg font-black text-amber-800 mt-1">
                  {dailyGrouped.length} days
                </p>
              </div>
            </div>

            {dailyGrouped.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                No daily expenses found in {periodLabel} (Day totals start at ₹0).
              </p>
            ) : (
              <div className="space-y-4">
                {dailyGrouped.map(([dateStr, group]) => (
                  <div key={dateStr} className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="bg-slate-50 px-4 py-2.5 flex items-center justify-between border-b border-slate-200">
                      <button
                        type="button"
                        onClick={() => handleDateClick(dateStr)}
                        title={
                          fromDate === dateStr && toDate === dateStr
                            ? 'Click to show full month'
                            : `Click to filter report to ${dateStr}`
                        }
                        className="font-extrabold text-sm text-[#047857] hover:underline flex items-center gap-1.5 tabular-nums cursor-pointer"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>{dateStr}</span>
                      </button>
                      <span className="font-black text-sm text-red-700">
                        Day Total: {formatINR(group.total)}
                      </span>
                    </div>
                    <table className="w-full text-xs text-left">
                      <thead className="bg-white text-slate-500 border-b border-slate-100">
                        <tr>
                          <th className="py-2 px-3">Category</th>
                          <th className="py-2 px-3">Payee / Description</th>
                          <th className="py-2 px-3">Scope</th>
                          <th className="py-2 px-3">Account / Method</th>
                          <th className="py-2 px-3 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {group.items.map((item) => (
                          <tr key={item.id}>
                            <td className="py-2 px-3 font-bold text-slate-800">{item.categoryName}</td>
                            <td className="py-2 px-3 text-slate-600">{item.payee || item.description || '—'}</td>
                            <td className="py-2 px-3 text-slate-500">
                              {item.isFixed || item.expenseScope === 'monthly' ? 'Monthly Fixed' : 'Daily'}
                            </td>
                            <td className="py-2 px-3 text-slate-600">
                              {accountNameMap[item.bankAccountId] || item.bankAccountId} ({item.paymentMethod || 'Paid'})
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-slate-900">
                              {formatINR(item.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 2. MONTHLY EXPENSES REPORT */}
        {reportType === 'monthly_expenses' && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[11px] font-bold text-slate-500 uppercase">Total Expenses</p>
                <p className="text-lg font-black text-slate-900 mt-1">
                  {formatINR(expensePaidTotal + expensePendingTotal)}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200">
                <p className="text-[11px] font-bold text-indigo-700 uppercase">Daily Variable</p>
                <p className="text-lg font-black text-indigo-800 mt-1">
                  {formatINR(expenseDailyVarTotal)}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-[11px] font-bold text-amber-700 uppercase">Monthly Fixed / Bills</p>
                <p className="text-lg font-black text-amber-800 mt-1">
                  {formatINR(expenseMonthlyFixedTotal)}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200">
                <p className="text-[11px] font-bold text-red-700 uppercase">Pending Unpaid</p>
                <p className="text-lg font-black text-red-800 mt-1">
                  {formatINR(expensePendingTotal)}
                </p>
              </div>
            </div>

            {sortedCategories.length > 0 && (() => {
              const totalCatSpend = sortedCategories.reduce((s, [, st]) => s + st.total, 0);
              const topCat = sortedCategories.slice(0, 8);
              const barColors = [
                'from-[#047857] to-[#0D9488]',
                'from-[#2563EB] to-[#06B6D4]',
                'from-[#7C3AED] to-[#A855F7]',
                'from-[#D4AF37] to-[#F59E0B]',
                'from-rose-600 to-orange-500',
                'from-teal-600 to-emerald-500',
                'from-indigo-600 to-blue-500',
                'from-amber-600 to-yellow-500',
              ];
              return (
                <div
                  data-testid="reports-category-bars"
                  className="rounded-xl border border-emerald-900/12 bg-[#FAF8F3] p-4 space-y-3 print:bg-slate-50 print:border-slate-200"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#064E3B] print:text-[#064E3B]">
                      Category-Wise Expense Visual Breakdown
                    </h4>
                    <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                      Top {topCat.length} categories
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {topCat.map(([cat, stats], idx) => {
                      const pct = totalCatSpend > 0 ? Math.round((stats.total / totalCatSpend) * 100) : 0;
                      const barGrad = barColors[idx % barColors.length];
                      return (
                        <div key={cat} className="space-y-1">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <span className="font-bold text-[#0F172A] print:text-slate-900 truncate">{cat}</span>
                            <span className="font-extrabold text-[#047857] print:text-[#064E3B] tabular-nums shrink-0">
                              {formatINR(stats.total)} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2.5 w-full rounded-full bg-slate-200/80 print:bg-slate-200 overflow-hidden">
                            <div
                              className={`h-full rounded-full bg-gradient-to-r ${barGrad} aurora-bar-animate`}
                              style={{ width: `${Math.max(pct, 3)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3 text-right">Entries</th>
                    <th className="py-2.5 px-3 text-right">Paid</th>
                    <th className="py-2.5 px-3 text-right">Pending</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedCategories.map(([cat, stats]) => (
                    <tr key={cat}>
                      <td className="py-2.5 px-3 font-bold text-slate-800">{cat}</td>
                      <td className="py-2.5 px-3 text-right text-slate-600">{stats.count}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">{formatINR(stats.paid)}</td>
                      <td className="py-2.5 px-3 text-right text-amber-700 font-semibold">{formatINR(stats.pending)}</td>
                      <td className="py-2.5 px-3 text-right font-black text-slate-900">{formatINR(stats.total)}</td>
                    </tr>
                  ))}
                  {sortedCategories.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400">
                        No expenses in selected range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3. FAMILY INCOME & CREDITS REPORT */}
        {reportType === 'family_income' && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
              <div>
                <p className="text-xs font-bold uppercase text-emerald-700">Total Family Income & Credits</p>
                <p className="text-2xl font-black text-emerald-800">
                  {formatINR(filteredIncomes.reduce((s, i) => s + Number(i.amount || 0), 0))}
                </p>
              </div>
              <Wallet className="w-8 h-8 text-emerald-600" />
            </div>

            <div className="rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Source</th>
                    <th className="py-2.5 px-3">Description</th>
                    <th className="py-2.5 px-3">Credited Account</th>
                    <th className="py-2.5 px-3">Method</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredIncomes.map((inc) => (
                    <tr key={inc.id}>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => handleDateClick(inc.date)}
                          className="font-bold text-[#047857] hover:underline tabular-nums cursor-pointer"
                          title={`Click to filter to ${inc.date}`}
                        >
                          {inc.date}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-800">{inc.source}</td>
                      <td className="py-2.5 px-3 text-slate-600">{inc.description || '—'}</td>
                      <td className="py-2.5 px-3 text-slate-700">{accountNameMap[inc.bankAccountId] || inc.bankAccountId}</td>
                      <td className="py-2.5 px-3 text-slate-500">{inc.paymentMethod || 'Bank Transfer'}</td>
                      <td className="py-2.5 px-3 text-right font-black text-emerald-700">{formatINR(inc.amount)}</td>
                    </tr>
                  ))}
                  {filteredIncomes.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400">
                        No income records found in selected range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 4. BANK & CASH BALANCES REPORT */}
        {reportType === 'bank_cash' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-4 rounded-xl bg-teal-50 border border-teal-200">
                <p className="text-xs font-bold uppercase text-teal-700">Bank Accounts Total (Excl. Cash)</p>
                <p className="text-xl font-black text-teal-900 mt-1 tabular-nums">{formatINR(totalBankOnlyBalance)}</p>
              </div>
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-xs font-bold uppercase text-amber-700">Cash in Hand</p>
                <p className="text-xl font-black text-amber-900 mt-1 tabular-nums">{formatINR(totalCashBalance)}</p>
              </div>
              <div className="p-4 rounded-xl bg-[#F4FBF7] border border-[#D1FAE5]">
                <p className="text-xs font-bold uppercase text-[#047857]">Cash vs UPI Spend (Period)</p>
                <p className="text-sm font-black text-[#064E3B] mt-1 tabular-nums">
                  Cash {formatINR(cashWalletSummary?.cashExpenses ?? 0)} · UPI {formatINR(cashWalletSummary?.upiExpenses ?? 0)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">Separated · zero double count</p>
              </div>
              <div className="p-4 rounded-xl luxury-hero-emerald text-white">
                <p className="text-xs font-bold uppercase text-[#D4AF37]">Combined Liquid Funds</p>
                <p className="text-xl font-black mt-1 tabular-nums">{formatINR(totalBankOnlyBalance + totalCashBalance)}</p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Account Name</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3 text-right">Opening Balance</th>
                    <th className="py-2.5 px-3 text-right">Total Credits</th>
                    <th className="py-2.5 px-3 text-right">Total Expenses / Debits</th>
                    <th className="py-2.5 px-3 text-right">Calculated</th>
                    <th className="py-2.5 px-3 text-right">Ledger Balance</th>
                    <th className="py-2.5 px-3">Last Reconciled</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {accountLedgers.map(({ acc, ledger }) => (
                    <tr key={acc.id}>
                      <td className="py-2.5 px-3 font-bold text-slate-800">{acc.name}</td>
                      <td className="py-2.5 px-3 uppercase text-[10px] font-bold text-slate-500">
                        {acc.accountType === 'cash' ? 'Cash Wallet' : 'Bank'}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-700">{formatINR(ledger.openingBalance)}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">+{formatINR(ledger.totalCredits)}</td>
                      <td className="py-2.5 px-3 text-right text-red-700 font-semibold">-{formatINR(ledger.totalDebits)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-800">{formatINR(ledger.calculatedBalance)}</td>
                      <td className="py-2.5 px-3 text-right font-black text-slate-900">{formatINR(ledger.currentBalance)}</td>
                      <td className="py-2.5 px-3 text-slate-500">
                        {acc.lastReconciledAt ? formatISTDateTimeDisplay(acc.lastReconciledAt) : 'Not reconciled yet'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 5. BUSINESS FINANCE REPORT */}
        {reportType === 'business' && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                { label: 'Gross Sales', value: bizSlice.grossSales },
                { label: 'Other Business Income', value: bizSlice.otherIncome },
                { label: 'Platform Commission', value: bizSlice.commission },
                { label: 'Advertising / Promotions', value: bizSlice.advertisingExpenses },
                { label: 'Grocery Purchases', value: bizSlice.groceryDeductions },
                { label: 'Other Expenses', value: bizSlice.otherDeductions },
                { label: 'Revenue Received', value: bizSlice.revenueReceived },
                { label: 'Actual Bank Credited', value: bizSlice.actualBankReceived },
                { label: 'Pending Settlement', value: bizSlice.pendingSettlement },
                { label: 'Net Business Profit', value: bizSlice.netProfit },
              ].map((m) => (
                <div key={m.label} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[10px] font-bold uppercase text-slate-500">{m.label}</p>
                  <p className="text-sm font-black text-slate-900 mt-1">{formatINR(m.value)}</p>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">Date</th>
                    <th className="py-2.5 px-3">Channel / Category</th>
                    <th className="py-2.5 px-3">Type</th>
                    <th className="py-2.5 px-3 text-right">Gross</th>
                    <th className="py-2.5 px-3 text-right">Commission</th>
                    <th className="py-2.5 px-3 text-right">Ads / Grocery / Other</th>
                    <th className="py-2.5 px-3 text-right">Bank Received</th>
                    <th className="py-2.5 px-3 text-right">Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBusiness.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => handleDateClick(b.date)}
                          className="font-bold text-[#047857] hover:underline tabular-nums cursor-pointer"
                          title={`Click to filter to ${b.date}`}
                        >
                          {b.date}
                        </button>
                      </td>
                      <td className="py-2.5 px-3 font-bold text-slate-800">{b.sourceName}</td>
                      <td className="py-2.5 px-3 text-slate-500 capitalize">{b.entryType || 'settlement'}</td>
                      <td className="py-2.5 px-3 text-right">{formatINR(b.grossSales + (b.otherIncome || 0))}</td>
                      <td className="py-2.5 px-3 text-right text-red-700">{formatINR(b.platformCommission)}</td>
                      <td className="py-2.5 px-3 text-right text-amber-700">
                        {formatINR((b.advertisingExpenses || 0) + (b.groceryDeductions || 0) + b.otherExpenses)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-emerald-700">{formatINR(b.actualBankReceived)}</td>
                      <td className="py-2.5 px-3 text-right font-semibold text-slate-700">{formatINR(b.pendingPayout)}</td>
                    </tr>
                  ))}
                  {filteredBusiness.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-slate-400">
                        No business records found in selected range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 6. RENTAL INCOME & RENT/LEASE LEDGER REPORT */}
        {reportType === 'rental_income' && rentalEnabled && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-xs font-bold uppercase text-emerald-700">Rent Received</p>
                <p className="text-xl font-black text-emerald-900 mt-1 tabular-nums">
                  {formatINR(rentLeaseSummary.rentReceived + rentalSnapshots.reduce((s, r) => s + r.snap.rentReceivedAmount, 0))}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200">
                <p className="text-xs font-bold uppercase text-rose-700">Rent Paid</p>
                <p className="text-xl font-black text-rose-900 mt-1 tabular-nums">
                  {formatINR(rentLeaseSummary.rentPaid)}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-xs font-bold uppercase text-amber-700">Lease Paid</p>
                <p className="text-xl font-black text-amber-900 mt-1 tabular-nums">
                  {formatINR(rentLeaseSummary.leasePaid)}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-blue-50 border border-blue-200">
                <p className="text-xs font-bold uppercase text-blue-700">Lease Received</p>
                <p className="text-xl font-black text-blue-900 mt-1 tabular-nums">
                  {formatINR(rentLeaseSummary.leaseReceived)}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-[#E5E7EB] overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#FBF9F5] text-slate-600 border-b border-[#E5E7EB]">
                  <tr>
                    <th className="py-2.5 px-3">Property</th>
                    <th className="py-2.5 px-3">Tenant</th>
                    <th className="py-2.5 px-3 text-right">Monthly Rent</th>
                    <th className="py-2.5 px-3 text-right">Other Charges</th>
                    <th className="py-2.5 px-3 text-right">Received</th>
                    <th className="py-2.5 px-3 text-right">Pending</th>
                    <th className="py-2.5 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rentalSnapshots.map(({ house, snap }) => (
                    <tr key={house.id}>
                      <td className="py-2.5 px-3 font-bold text-slate-800">{house.name}</td>
                      <td className="py-2.5 px-3 text-slate-600">{house.tenantName}</td>
                      <td className="py-2.5 px-3 text-right font-semibold tabular-nums">{formatINR(snap.monthlyRent)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-600 tabular-nums">{formatINR(snap.otherCharges)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-emerald-700 tabular-nums">{formatINR(snap.rentReceivedAmount)}</td>
                      <td className="py-2.5 px-3 text-right font-bold text-amber-700 tabular-nums">{formatINR(snap.rentPendingAmount)}</td>
                      <td className="py-2.5 px-3 uppercase font-bold text-[10px]">{snap.rentStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 8. LOANS & EMI REPORT */}
        {reportType === 'loans' && (
          <div className="rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Loan Name</th>
                  <th className="py-2.5 px-3">Lender</th>
                  <th className="py-2.5 px-3 text-right">Principal</th>
                  <th className="py-2.5 px-3 text-right">Monthly EMI</th>
                  <th className="py-2.5 px-3 text-right">Total Paid</th>
                  <th className="py-2.5 px-3 text-right">Remaining</th>
                  <th className="py-2.5 px-3 text-right">Progress</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(db.loans || []).map((l) => {
                  const prog = calculateLoanProgress(l.originalAmount, l.amountPaid);
                  return (
                    <tr key={l.id}>
                      <td className="py-2.5 px-3 font-bold text-slate-800">{l.name}</td>
                      <td className="py-2.5 px-3 text-slate-600">{l.lender}</td>
                      <td className="py-2.5 px-3 text-right">{formatINR(l.originalAmount)}</td>
                      <td className="py-2.5 px-3 text-right font-semibold">{formatINR(l.emiAmount)}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">{formatINR(l.amountPaid)}</td>
                      <td className="py-2.5 px-3 text-right text-rose-700 font-black">{formatINR(prog.remainingBalance)}</td>
                      <td className="py-2.5 px-3 text-right font-bold">{prog.percentagePaid}%</td>
                    </tr>
                  );
                })}
                {(db.loans || []).length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-slate-400">
                      No loans recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* 9. SAVINGS REPORT */}
        {reportType === 'savings' && (
          <div className="rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Goal Name</th>
                  <th className="py-2.5 px-3">Start Date</th>
                  <th className="py-2.5 px-3">Target Date</th>
                  <th className="py-2.5 px-3 text-right">Target</th>
                  <th className="py-2.5 px-3 text-right">Saved</th>
                  <th className="py-2.5 px-3 text-right">Remaining</th>
                  <th className="py-2.5 px-3 text-right">Achieved</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(db.savingsGoals || []).map((s) => {
                  const prog = calculateSavingsProgress(s.currentAmount, s.targetAmount);
                  return (
                    <tr key={s.id}>
                      <td className="py-2.5 px-3 font-bold text-slate-800">{s.name}</td>
                      <td className="py-2.5 px-3 text-slate-600">{s.startDate}</td>
                      <td className="py-2.5 px-3 text-slate-600">{s.targetDate}</td>
                      <td className="py-2.5 px-3 text-right">{formatINR(s.targetAmount)}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-700 font-black">{formatINR(s.currentAmount)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700">{formatINR(prog.remaining)}</td>
                      <td className="py-2.5 px-3 text-right font-bold">{prog.percentage}%</td>
                    </tr>
                  );
                })}
                {(db.savingsGoals || []).length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-slate-400">
                      No savings goals recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* 10. MONEY RECEIVABLE REPORT */}
        {reportType === 'money_given' && (
          <div className="rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Person</th>
                  <th className="py-2.5 px-3">Date Given</th>
                  <th className="py-2.5 px-3">Expected Return</th>
                  <th className="py-2.5 px-3 text-right">Amount Given</th>
                  <th className="py-2.5 px-3 text-right">Returned</th>
                  <th className="py-2.5 px-3 text-right">Outstanding</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(db.moneyGiven || []).map((m) => {
                  const calc = calculateOutstandingMoney(m.amountGiven, m.amountReturned);
                  return (
                    <tr key={m.id}>
                      <td className="py-2.5 px-3 font-bold text-slate-800">{m.personName}</td>
                      <td className="py-2.5 px-3 text-slate-600">{m.dateGiven}</td>
                      <td className="py-2.5 px-3 text-slate-600">{m.expectedReturnDate}</td>
                      <td className="py-2.5 px-3 text-right">{formatINR(m.amountGiven)}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-700 font-semibold">{formatINR(m.amountReturned)}</td>
                      <td className="py-2.5 px-3 text-right text-amber-700 font-black">{formatINR(calc.remaining)}</td>
                      <td className="py-2.5 px-3 uppercase font-bold text-[10px]">{calc.status}</td>
                    </tr>
                  );
                })}
                {(db.moneyGiven || []).length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-slate-400">
                      No money receivable entries recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* 11. COMBINED FAMILY + BUSINESS FINANCIAL SUMMARY */}
        {reportType === 'combined' && (
          <div className="space-y-6">
            <div className="rounded-2xl aurora-hero-gradient text-white p-5 flex flex-wrap items-center justify-between gap-4 border border-[#D4AF37]/35 shadow-md">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[#FDE68A]">
                  Monthly Net Cashflow (Family Income + Business Bank Received - Paid Household Expenses)
                </p>
                <p
                  className={`text-2xl sm:text-3xl font-black mt-1 tabular-nums ${
                    summary.netMonthlyCashflow >= 0 ? 'text-white' : 'text-rose-200'
                  }`}
                >
                  {formatINR(summary.netMonthlyCashflow)}
                </p>
              </div>
              <div className="flex items-center gap-2 bg-white/15 px-4 py-2 rounded-xl text-xs font-bold border border-white/15">
                {summary.netMonthlyCashflow >= 0 ? (
                  <TrendingUp className="w-4 h-4 text-[#FDE68A]" />
                ) : (
                  <TrendingDown className="w-4 h-4 text-rose-200" />
                )}
                <span>{summary.netMonthlyCashflow >= 0 ? 'Net Monthly Surplus' : 'Net Monthly Deficit'}</span>
              </div>
            </div>

            {/* Clean Aurora Visual Comparison Bars (Income vs Expenses & Assets vs Liabilities) */}
            {(() => {
              const totalInflow = summary.familyIncomeTotal + summary.businessBankReceived;
              const maxCashflowBar = Math.max(totalInflow, summary.householdExpenseTotal, 1);
              const maxNetWorthBar = Math.max(netWorth.totalAssets, netWorth.totalLiabilities, 1);
              return (
                <div
                  data-testid="reports-visual-comparison"
                  className="grid grid-cols-1 md:grid-cols-2 gap-4"
                >
                  <div className="rounded-2xl border border-emerald-900/12 bg-[#FAF8F3] p-4 space-y-3 print:bg-slate-50 print:border-slate-200">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#064E3B] print:text-[#064E3B]">
                        Income vs Expenses Comparison
                      </h4>
                      <span className="text-[11px] font-bold text-[#0D9488] print:text-[#0D9488]">{selectedMonth}</span>
                    </div>
                    <div className="space-y-2.5 text-xs">
                      <div>
                        <div className="flex justify-between font-bold text-[#047857] print:text-[#047857] mb-1">
                          <span>Total Inflow (Family + Biz Bank)</span>
                          <span className="tabular-nums">{formatINR(totalInflow)}</span>
                        </div>
                        <div className="h-2.5 rounded-full bg-emerald-100 print:bg-emerald-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#10B981] via-[#14B8A6] to-[#06B6D4] aurora-bar-animate"
                            style={{ width: `${Math.round((totalInflow / maxCashflowBar) * 100)}%` }}
                          />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between font-bold text-rose-700 print:text-rose-700 mb-1">
                          <span>Household Expenses</span>
                          <span className="tabular-nums">{formatINR(summary.householdExpenseTotal)}</span>
                        </div>
                        <div className="h-2.5 rounded-full bg-rose-100 print:bg-rose-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-rose-500 to-orange-400 aurora-bar-animate"
                            style={{ width: `${Math.round((summary.householdExpenseTotal / maxCashflowBar) * 100)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-emerald-900/12 bg-[#FAF8F3] p-4 space-y-3 print:bg-slate-50 print:border-slate-200">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#064E3B] print:text-[#064E3B]">
                        Assets vs Liabilities Comparison
                      </h4>
                      <span className="text-[11px] font-bold text-[#7C3AED] print:text-[#7C3AED]">Live Balance Sheet</span>
                    </div>
                    <div className="space-y-2.5 text-xs">
                      <div>
                        <div className="flex justify-between font-bold text-[#2563EB] print:text-[#2563EB] mb-1">
                          <span>Total Assets</span>
                          <span className="tabular-nums">{formatINR(netWorth.totalAssets)}</span>
                        </div>
                        <div className="h-2.5 rounded-full bg-blue-100 print:bg-blue-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#3B82F6] to-[#06B6D4] aurora-bar-animate"
                            style={{ width: `${Math.round((netWorth.totalAssets / maxNetWorthBar) * 100)}%` }}
                          />
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between font-bold text-[#7C3AED] print:text-[#7C3AED] mb-1">
                          <span>Total Liabilities</span>
                          <span className="tabular-nums">{formatINR(netWorth.totalLiabilities)}</span>
                        </div>
                        <div className="h-2.5 rounded-full bg-purple-100 print:bg-purple-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-rose-500 aurora-bar-animate"
                            style={{ width: `${Math.round((netWorth.totalLiabilities / maxNetWorthBar) * 100)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="p-4 rounded-xl border border-[#E5E7EB] bg-[#FBF9F5]">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-500 uppercase">
                  <Wallet className="w-4 h-4 text-[#047857]" /> Family Income
                </div>
                <p className="text-xl font-black text-[#047857] mt-1.5 tabular-nums">
                  {formatINR(summary.familyIncomeTotal)}
                </p>
              </div>
              <div className="p-4 rounded-xl border border-[#E5E7EB] bg-[#FBF9F5]">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-500 uppercase">
                  <Receipt className="w-4 h-4 text-red-600" /> Household Expenses
                </div>
                <p className="text-xl font-black text-red-700 mt-1.5 tabular-nums">
                  {formatINR(summary.householdExpenseTotal)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Paid {formatINR(summary.householdPaid)} · Pending {formatINR(summary.householdPending)}
                </p>
              </div>
              <div className="p-4 rounded-xl border border-[#E5E7EB] bg-[#FBF9F5]">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-500 uppercase">
                  <Building2 className="w-4 h-4 text-[#047857]" /> Bank + Cash Funds
                </div>
                <p className="text-xl font-black text-[#064E3B] mt-1.5 tabular-nums">
                  {formatINR(totalBankOnlyBalance + totalCashBalance)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Banks {formatINR(totalBankOnlyBalance)} · Cash {formatINR(totalCashBalance)}
                </p>
                <p className="text-[11px] text-[#047857] font-semibold mt-0.5 tabular-nums">
                  Cash Spend {formatINR(cashWalletSummary?.cashExpenses ?? 0)} · UPI {formatINR(cashWalletSummary?.upiExpenses ?? 0)}
                </p>
              </div>
              <div className="p-4 rounded-xl border border-[#E5E7EB] bg-[#FBF9F5]">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-500 uppercase">
                  <Briefcase className="w-4 h-4 text-purple-600" /> Business Net Profit
                </div>
                <p className="text-xl font-black text-purple-700 mt-1.5 tabular-nums">
                  {formatINR(summary.businessNetProfit)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Gross {formatINR(summary.businessGrossRevenue)} · Received {formatINR(summary.businessBankReceived)}
                </p>
              </div>
              {rentalEnabled && (
                <div className="p-4 rounded-xl border border-[#E5E7EB] bg-[#FBF9F5]">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-500 uppercase">
                    <Home className="w-4 h-4 text-blue-600" /> Rent &amp; Lease ({selectedMonth})
                  </div>
                  <p className="text-xl font-black text-blue-700 mt-1.5 tabular-nums">
                    {formatINR(summary.rentReceived)} / {formatINR(summary.totalRentExpected)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    Paid {formatINR(rentLeaseSummary.rentPaid + rentLeaseSummary.leasePaid)} · Recv {formatINR(rentLeaseSummary.rentReceived + rentLeaseSummary.leaseReceived)}
                  </p>
                </div>
              )}
              <div className="p-4 rounded-xl border border-[#E5E7EB] bg-[#FBF9F5]">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-500 uppercase">
                  <PiggyBank className="w-4 h-4 text-[#047857]" /> Savings &amp; Chitty
                </div>
                <p className="text-xl font-black text-[#047857] mt-1.5 tabular-nums">
                  {formatINR(summary.totalSavings)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Chitty ({chittyReportSummary.activeCount} active): Paid {formatINR(chittyReportSummary.totalPaid)} · Due {formatINR(chittyReportSummary.remainingPay)}
                </p>
              </div>
              <div className="p-4 rounded-xl border border-[#E5E7EB] bg-[#FBF9F5]">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-500 uppercase">
                  <Car className="w-4 h-4 text-[#047857]" /> Vehicles &amp; Fleet ({vehicleReportSummary.count})
                </div>
                <p className="text-xl font-black text-[#064E3B] mt-1.5 tabular-nums">
                  {formatINR(vehicleReportSummary.totalCost)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Fuel {formatINR(vehicleReportSummary.fuelCost)} · Service {formatINR(vehicleReportSummary.serviceCost)} · {vehicleReportSummary.distanceKm.toLocaleString('en-IN')} km
                </p>
              </div>
              <div className="p-4 rounded-xl border border-[#E5E7EB] bg-[#FBF9F5]">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-500 uppercase">
                  <Landmark className="w-4 h-4 text-rose-600" /> Loans &amp; Receivable
                </div>
                <p className="text-sm font-black text-slate-900 mt-1.5 tabular-nums">
                  Loans: {formatINR(summary.totalLoanBalance)} | Collect: {formatINR(summary.totalMoneyToCollect)}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Borrowed Due: {formatINR(summary.totalMoneyBorrowedRemaining)} · Transfers: {formatINR(summary.bankTransfersVolume)}
                </p>
              </div>
            </div>

            {/* Family + Business Net Worth Statement */}
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-extrabold text-slate-800">
                    Net Worth Statement (Assets vs Liabilities)
                  </h4>
                  <p className="text-xs text-slate-500">
                    Live snapshot combining Bank &amp; Cash, Savings, Loans, Credit Cards ({netWorth.activeCardsCount}) &amp; Business Parties
                  </p>
                </div>
                <div
                  className={`px-3.5 py-1.5 rounded-xl text-sm font-black tabular-nums ${
                    netWorth.netWorth >= 0
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-red-50 text-red-700 border border-red-200'
                  }`}
                >
                  Net Worth: {formatINR(netWorth.netWorth)}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 text-xs">
                <div className="p-4 space-y-2">
                  <div className="flex items-center justify-between font-bold text-emerald-700 pb-1 border-b border-slate-100">
                    <span className="uppercase tracking-wider">Assets</span>
                    <span className="tabular-nums">{formatINR(netWorth.totalAssets)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Bank &amp; Cash Balances</span>
                    <strong className="tabular-nums text-slate-900">{formatINR(netWorth.banksAndCash)}</strong>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Savings &amp; Investments</span>
                    <strong className="tabular-nums text-slate-900">{formatINR(netWorth.savingsTotal)}</strong>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Money Given (To Collect)</span>
                    <strong className="tabular-nums text-slate-900">{formatINR(netWorth.moneyToCollect)}</strong>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Business Customer Receivables</span>
                    <strong className="tabular-nums text-slate-900">{formatINR(netWorth.customerReceivables)}</strong>
                  </div>
                </div>

                <div className="p-4 space-y-2">
                  <div className="flex items-center justify-between font-bold text-rose-700 pb-1 border-b border-slate-100">
                    <span className="uppercase tracking-wider">Liabilities</span>
                    <span className="tabular-nums">{formatINR(netWorth.totalLiabilities)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Loans Remaining Balance</span>
                    <strong className="tabular-nums text-slate-900">{formatINR(netWorth.loansRemaining)}</strong>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Credit Card Outstanding</span>
                    <strong className="tabular-nums text-slate-900">{formatINR(netWorth.creditCardDue)}</strong>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Money Borrowed (To Repay)</span>
                    <strong className="tabular-nums text-slate-900">{formatINR(netWorth.moneyBorrowedRemaining)}</strong>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Business Supplier Payables</span>
                    <strong className="tabular-nums text-slate-900">{formatINR(netWorth.supplierPayables)}</strong>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 12. ANNUAL / TAX / AUDIT EXPORTABLE LEDGER */}
        {reportType === 'tax_audit' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-xs font-bold uppercase text-emerald-700">
                  {auditDateFilter ? `Credits (${auditDateFilter})` : `Annual Credits (${selectedYear})`}
                </p>
                <p className="text-xl font-black text-emerald-900 mt-1">
                  {formatINR(visibleAuditRows.filter((r) => r.type === 'Credit').reduce((s, r) => s + r.amount, 0))}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-red-50 border border-red-200">
                <p className="text-xs font-bold uppercase text-red-700">
                  {auditDateFilter ? `Debits (${auditDateFilter})` : `Annual Debits (${selectedYear})`}
                </p>
                <p className="text-xl font-black text-red-900 mt-1">
                  {formatINR(visibleAuditRows.filter((r) => r.type === 'Debit').reduce((s, r) => s + r.amount, 0))}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-xs font-bold uppercase text-slate-600">Total Ledger Entries</p>
                <p className="text-xl font-black text-slate-900 mt-1">{visibleAuditRows.length} rows</p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3">Date</th>
                    <th className="py-2 px-3">Module</th>
                    <th className="py-2 px-3">Category / Source</th>
                    <th className="py-2 px-3">Party / Notes</th>
                    <th className="py-2 px-3">Account</th>
                    <th className="py-2 px-3">Type</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleAuditRows.map((row, idx) => (
                    <tr key={`${row.date}-${idx}`}>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleDateClick(row.date)}
                          className="font-bold text-[#047857] hover:underline tabular-nums cursor-pointer"
                          title={`Click to filter to ${row.date}`}
                        >
                          {row.date}
                        </button>
                      </td>
                      <td className="py-2 px-3 text-slate-700 font-semibold">{row.module}</td>
                      <td className="py-2 px-3 font-bold text-slate-800">{row.category}</td>
                      <td className="py-2 px-3 text-slate-600">{row.party}</td>
                      <td className="py-2 px-3 text-slate-600">{row.account}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                            row.type === 'Credit'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {row.type}
                        </span>
                      </td>
                      <td
                        className={`py-2 px-3 text-right font-black ${
                          row.type === 'Credit' ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {row.type === 'Credit' ? '+' : '-'}
                        {formatINR(row.amount)}
                      </td>
                    </tr>
                  ))}
                  {visibleAuditRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-400">
                        No transactions recorded for {auditDateFilter || selectedYear}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
