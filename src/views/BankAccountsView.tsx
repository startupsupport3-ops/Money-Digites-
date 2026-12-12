import React, { useEffect, useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import {
  calculateAccountLedgerSummary,
  computeCashWalletSummary,
  evaluateBankReconciliation,
  formatINR,
} from '../utils/finance';
import { getISTDateString } from '../utils/dateIST';
import { BankAccount } from '../types/finance';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../components/AdminDeleteModal';
import { BankTransferModal } from '../components/BankTransferModal';
import {
  Building2,
  Plus,
  ArrowDownRight,
  ArrowUpRight,
  ArrowLeftRight,
  Edit2,
  Trash2,
  ShieldCheck,
  CreditCard,
  Wallet,
  Calculator,
  AlertTriangle,
  CheckCircle2,
  History,
} from 'lucide-react';

interface BankAccountsViewProps {
  initialFocus?: 'banks' | 'cash' | 'all';
}

export const BankAccountsView: React.FC<BankAccountsViewProps> = ({ initialFocus = 'all' }) => {
  const {
    db,
    selectedMonth,
    selectedDate,
    saveBankAccount,
    saveReconciliation,
    deleteBankAccount,
    deleteBankTransfer,
    canSection,
  } = useFinance();

  const canAddBank = canSection('bankAccounts', 'add');
  const canEditBank = canSection('bankAccounts', 'edit');
  const canDeleteBank = canSection('bankAccounts', 'delete');
  const canAddTransfer = canSection('cashManagement', 'add');
  const canDeleteTransfer = canSection('cashManagement', 'delete');

  const accounts = db?.bankAccounts || [];
  const bankTransfers = db?.bankTransfers || [];
  const [selectedAccountId, setSelectedAccountId] = useState<string>(() => {
    if (initialFocus === 'cash') {
      return accounts.find((a) => a.accountType === 'cash' || a.id === 'acc-cash')?.id || accounts[0]?.id || 'acc-cash';
    }
    if (initialFocus === 'banks') {
      return (
        accounts.find((a) => a.accountType !== 'cash' && a.accountStatus !== 'Inactive')?.id ||
        accounts.find((a) => a.accountType !== 'cash')?.id ||
        accounts[0]?.id ||
        'acc-sbi'
      );
    }
    return accounts[0]?.id || 'acc-sbi';
  });

  useEffect(() => {
    if (initialFocus === 'cash') {
      const cashAcc = accounts.find((a) => a.accountType === 'cash' || a.id === 'acc-cash');
      if (cashAcc) setSelectedAccountId(cashAcc.id);
    } else if (initialFocus === 'banks') {
      const bankAcc =
        accounts.find((a) => a.accountType !== 'cash' && a.accountStatus !== 'Inactive') ||
        accounts.find((a) => a.accountType !== 'cash');
      if (bankAcc) setSelectedAccountId(bankAcc.id);
    }
  }, [initialFocus, accounts]);
  const [editingAccount, setEditingAccount] = useState<BankAccount | null>(null);
  const [isNewAccountModal, setIsNewAccountModal] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);
  const [ledgerFilterMode, setLedgerFilterMode] = useState<'all' | 'month' | 'date'>('month');

  // Interactive Bank Reconciliation Calculator states
  const [actualInput, setActualInput] = useState('');
  const [recDate, setRecDate] = useState(() => getISTDateString());
  const [recNotes, setRecNotes] = useState('');
  const [recMessage, setRecMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [showReconcileAudit, setShowReconcileAudit] = useState(false);

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId) || accounts[0];
  const totalBankOnly = accounts
    .filter((a) => a.accountType !== 'cash')
    .reduce((sum, a) => sum + Number(a.currentBalance || 0), 0);
  const totalCashOnly = accounts
    .filter((a) => a.accountType === 'cash')
    .reduce((sum, a) => sum + Number(a.currentBalance || 0), 0);
  const totalAllBalances = totalBankOnly + totalCashOnly;

  const ledgerSummary = useMemo(() => {
    if (!db || !selectedAccount) return null;
    return calculateAccountLedgerSummary(db, selectedAccount.id);
  }, [db, selectedAccount]);

  const cashWalletSummary = useMemo(
    () => (db ? computeCashWalletSummary(db) : null),
    [db]
  );

  const displayedTransactions = useMemo(() => {
    if (!ledgerSummary) return [];
    return ledgerSummary.transactions.filter((tx) => {
      if (ledgerFilterMode === 'date' && selectedDate) return tx.date === selectedDate;
      if (ledgerFilterMode === 'month' && selectedMonth)
        return tx.date?.startsWith(selectedMonth);
      return true;
    });
  }, [ledgerSummary, ledgerFilterMode, selectedMonth, selectedDate]);

  const monthCredits = useMemo(
    () =>
      (ledgerSummary?.transactions || [])
        .filter((t) => t.type === 'credit' && (!selectedMonth || t.date?.startsWith(selectedMonth)))
        .reduce((s, t) => s + t.amount, 0),
    [ledgerSummary, selectedMonth]
  );

  const monthDebits = useMemo(
    () =>
      (ledgerSummary?.transactions || [])
        .filter((t) => t.type === 'debit' && (!selectedMonth || t.date?.startsWith(selectedMonth)))
        .reduce((s, t) => s + t.amount, 0),
    [ledgerSummary, selectedMonth]
  );

  const parsedActual = actualInput.trim() === '' ? null : parseFloat(actualInput);
  const recEvaluation = useMemo(() => {
    if (!ledgerSummary || parsedActual === null || Number.isNaN(parsedActual)) return null;
    return evaluateBankReconciliation(ledgerSummary.calculatedBalance, parsedActual);
  }, [ledgerSummary, parsedActual]);

  const handleSaveReconciliation = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecMessage(null);
    if (!selectedAccount || parsedActual === null || Number.isNaN(parsedActual)) {
      setRecMessage({ type: 'error', text: 'Enter the actual bank or cash balance first.' });
      return;
    }
    if (recEvaluation && !recEvaluation.matched) {
      setRecMessage({
        type: 'error',
        text: `Balance mismatch (${formatINR(recEvaluation.difference)}). Fix missing/extra transactions or verify opening balance before saving reconciliation.`,
      });
      return;
    }

    const res = await saveReconciliation(
      selectedAccount.id,
      parsedActual,
      recDate,
      recNotes || 'Verified against bank statement'
    );
    if (res.success) {
      setRecMessage({
        type: 'success',
        text: `${selectedAccount.name} marked reconciled at ${formatINR(parsedActual)}.`,
      });
      setRecNotes('');
    } else {
      setRecMessage({ type: 'error', text: res.error || 'Unable to save reconciliation.' });
    }
  };

  const orderedAccounts = useMemo(() => {
    if (initialFocus === 'cash') {
      const cash = accounts.filter((a) => a.accountType === 'cash');
      const rest = accounts.filter((a) => a.accountType !== 'cash');
      return [...cash, ...rest];
    }
    if (initialFocus === 'banks') {
      const banks = accounts.filter((a) => a.accountType !== 'cash');
      const rest = accounts.filter((a) => a.accountType === 'cash');
      return [...banks, ...rest];
    }
    return accounts;
  }, [accounts, initialFocus]);

  return (
    <div className="space-y-4">
      {/* Compact Banking Header Banner */}
      <div className="luxury-hero-emerald rounded-2xl p-4 sm:p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-[#F5E1A4] uppercase tracking-wider">
              {initialFocus === 'cash'
                ? 'Physical Cash Wallet & Transfers'
                : initialFocus === 'banks'
                  ? 'Bank Accounts & Statement Ledger'
                  : 'Family Treasury & Reconciliation'}
            </span>
            <h2 className="text-lg sm:text-xl font-black font-display mt-0.5">
              {initialFocus === 'cash'
                ? 'Cash in Hand Management'
                : initialFocus === 'banks'
                  ? 'Manage Bank Accounts'
                  : 'Bank Accounts & Cash in Hand'}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEditBank && (
              <button
                type="button"
                onClick={() => setTransferModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white/10 border border-white/20 text-white font-bold rounded-xl shadow hover:bg-white/20 active:scale-95 transition text-xs"
              >
                <ArrowLeftRight className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Transfer Money</span>
              </button>
            )}
            {canAddBank && (
              <button
                type="button"
                onClick={() => setIsNewAccountModal(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] text-[#064E3B] font-extrabold rounded-xl shadow hover:bg-[#e0be53] active:scale-95 transition text-xs"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>Add Account</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 mt-4 pt-3 border-t border-white/15">
          <div>
            <p className="text-[10px] sm:text-xs text-emerald-200 uppercase tracking-wider font-bold">
              Combined Balance
            </p>
            <p className="text-lg sm:text-2xl font-extrabold font-display text-[#F5E1A4] tabular-nums mt-0.5">
              {formatINR(totalAllBalances)}
            </p>
          </div>
          <div>
            <p className="text-[10px] sm:text-xs text-emerald-200 uppercase tracking-wider font-bold">
              Bank Accounts
            </p>
            <p className="text-base sm:text-xl font-bold font-display text-white tabular-nums mt-0.5">
              {formatINR(totalBankOnly)}
            </p>
          </div>
          <div>
            <p className="text-[10px] sm:text-xs text-emerald-200 uppercase tracking-wider font-bold">
              Cash in Hand
            </p>
            <p className="text-base sm:text-xl font-bold font-display text-emerald-200 tabular-nums mt-0.5">
              {formatINR(totalCashOnly)}
            </p>
          </div>
        </div>
      </div>

      {/* Cash Management Panel (Shown immediately at top when opened from Cash in Hand card) */}
      {cashWalletSummary && initialFocus === 'cash' && (
        <div
          data-testid="cash-management-focus-panel"
          className="rounded-2xl aurora-glass-card border-[#D4AF37]/45 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#FDF8EC] dark:bg-amber-950/60 text-[#926F1B] dark:text-amber-300">
              <Wallet className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                Cash Wallet Balance: {formatINR(cashWalletSummary.currentCashBalance)}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-emerald-300/75">
                Cash inflows &amp; spends tracked separately from UPI/Bank accounts
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums dark:text-emerald-200">
            <span>
              Cash Inflow: <strong className="text-[#047857] dark:text-emerald-300">{formatINR(cashWalletSummary.cashIncome)}</strong>
            </span>
            <span>
              Cash Paid: <strong className="text-rose-700 dark:text-rose-400">{formatINR(cashWalletSummary.cashExpenses)}</strong>
            </span>
            <span>
              UPI (Bank): <strong className="text-[#064E3B] dark:text-emerald-100">{formatINR(cashWalletSummary.upiExpenses)}</strong>
            </span>
          </div>
        </div>
      )}

      {/* Account Selector Cards (Shown immediately above the fold without scrolling) */}
      <div
        data-testid="manage-bank-accounts-section"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5"
      >
        {orderedAccounts.map((acc) => {
          const isSelected = selectedAccount?.id === acc.id;
          const isCash = acc.accountType === 'cash';
          return (
            <div
              key={acc.id}
              onClick={() => {
                setSelectedAccountId(acc.id);
                setRecMessage(null);
                setActualInput('');
              }}
              className={`p-4 sm:p-5 rounded-2xl border-2 aurora-interactive cursor-pointer relative ${
                isSelected
                  ? 'border-[#0D9488] aurora-glass-card shadow-md ring-2 ring-[#0D9488]/20'
                  : 'border-[#E5E7EB] dark:border-emerald-800/45 aurora-glass-card-subtle hover:border-[#D4AF37]'
              }`}
            >
              <div className="flex items-start justify-between">
                <div
                  className={`p-2 rounded-xl ${
                    isCash
                      ? 'bg-[#FDF8EC] text-[#926F1B] dark:bg-amber-950/60 dark:text-amber-300'
                      : 'bg-[#EBF5F0] text-[#064E3B] dark:bg-emerald-950/60 dark:text-emerald-300'
                  }`}
                >
                  {isCash ? <Wallet className="w-5 h-5" /> : <CreditCard className="w-5 h-5" />}
                </div>
                <div className="flex items-center gap-1">
                  {canEditBank && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingAccount(acc);
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-[#064E3B] hover:bg-[#EBF5F0] dark:hover:text-emerald-200 dark:hover:bg-emerald-900/50"
                      title="Edit account / opening balance"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {canDeleteBank && accounts.length > 1 && acc.id !== 'acc-cash' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTarget({
                          id: acc.id,
                          entityType: 'Bank Account',
                          recordName: acc.name,
                          amount: acc.currentBalance,
                        });
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-rose-950/50"
                      title="Delete account"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-extrabold text-[#111827] dark:text-emerald-100 text-sm sm:text-base truncate">
                    {acc.nickname || acc.name}
                  </h3>
                  {acc.accountStatus === 'Inactive' && (
                    <span className="text-[10px] font-bold text-slate-500 bg-slate-100 dark:bg-slate-800 dark:text-slate-300 px-1.5 py-0.5 rounded">
                      Inactive
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 dark:text-emerald-300/70 font-mono mt-0.5">
                  {acc.accountSubtype ? `${acc.accountSubtype} · ` : ''}
                  {acc.accountNumberMask}
                  {acc.accountHolder ? ` · ${acc.accountHolder}` : ''}
                </p>
                <p className="text-lg font-black text-[#064E3B] dark:text-emerald-200 mt-2 tabular-nums">
                  {formatINR(acc.currentBalance)}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-emerald-300/75 mt-1 tabular-nums">
                  Opening: <strong>{formatINR(acc.openingBalance ?? 0)}</strong>
                </p>
                <div className="mt-2 flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-slate-500 dark:text-emerald-300/70">
                    {acc.allowOverdraft ? 'Overdraft Allowed' : 'Protected'}
                  </span>
                  {isSelected && (
                    <span className="text-[#047857] dark:text-emerald-300 font-bold uppercase tracking-wider">
                      Selected
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Account Summary + Breakdown + Reconciliation Calculator */}
      {selectedAccount && ledgerSummary && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left 7 cols: Opening / Credits / Expenses / Ledger */}
          <div className="lg:col-span-7 rounded-2xl aurora-glass-card p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-emerald-800/45">
              <div>
                <h3 className="text-base font-bold text-slate-800 dark:text-emerald-100 flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  {selectedAccount.name} Ledger
                </h3>
                <p className="text-xs text-slate-500 dark:text-emerald-300/75 mt-0.5">
                  {selectedAccount.notes || 'Tracked automatically from credits & paid expenses'}
                </p>
              </div>

              {canEditBank && (
                <button
                  type="button"
                  onClick={() => setEditingAccount(selectedAccount)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E5E7EB] dark:border-emerald-800/50 bg-[#FBF9F5] dark:bg-[#10261F] hover:bg-[#EBF5F0] dark:hover:bg-emerald-900/50 text-xs font-bold text-[#111827] dark:text-emerald-100 transition"
                >
                  <Edit2 className="w-3.5 h-3.5 text-[#047857] dark:text-emerald-300" />
                  <span>Edit Opening Balance</span>
                </button>
              )}
            </div>

            {/* Separate 4 Ledger Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 dark:bg-[#10261F] dark:border-emerald-800/50">
                <span className="text-[11px] font-bold text-slate-500 dark:text-emerald-300/75 uppercase">Opening</span>
                <p className="text-sm sm:text-base font-black text-slate-800 dark:text-emerald-100 mt-1 tabular-nums">
                  {formatINR(ledgerSummary.openingBalance)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 dark:bg-emerald-950/60 dark:border-emerald-800/50">
                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 uppercase">
                  All Credits
                </span>
                <p className="text-sm sm:text-base font-black text-emerald-700 dark:text-emerald-200 mt-1 tabular-nums">
                  +{formatINR(ledgerSummary.totalCredits)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-red-50/70 border border-red-200 dark:bg-rose-950/55 dark:border-rose-800/50">
                <span className="text-[11px] font-bold text-red-700 dark:text-rose-300 uppercase">
                  All Expenses
                </span>
                <p className="text-sm sm:text-base font-black text-red-700 dark:text-rose-200 mt-1 tabular-nums">
                  -{formatINR(ledgerSummary.totalDebits)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-indigo-50/80 border border-indigo-200 dark:bg-indigo-950/55 dark:border-indigo-800/50">
                <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 uppercase">
                  Current Bal
                </span>
                <p className="text-sm sm:text-base font-black text-indigo-900 dark:text-indigo-200 mt-1 tabular-nums">
                  {formatINR(selectedAccount.currentBalance)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-emerald-300/80 bg-slate-50 dark:bg-[#10261F] px-3 py-2 rounded-xl border border-slate-100 dark:border-emerald-800/45">
              <span>
                In {selectedMonth}:{' '}
                <strong className="text-emerald-700 dark:text-emerald-300">+{formatINR(monthCredits)}</strong> in ·{' '}
                <strong className="text-red-600 dark:text-rose-400">-{formatINR(monthDebits)}</strong> out
              </span>
              <div className="flex bg-white dark:bg-[#091813] border border-slate-200 dark:border-emerald-800/50 rounded-lg p-0.5 font-bold">
                <button
                  type="button"
                  onClick={() => setLedgerFilterMode('month')}
                  className={`px-2.5 py-1 rounded-md text-[11px] ${
                    ledgerFilterMode === 'month' ? 'bg-[#047857] text-white' : 'text-slate-600 dark:text-emerald-200'
                  }`}
                >
                  {selectedMonth}
                </button>
                {selectedDate && (
                  <button
                    type="button"
                    onClick={() => setLedgerFilterMode('date')}
                    className={`px-2.5 py-1 rounded-md text-[11px] ${
                      ledgerFilterMode === 'date' ? 'bg-emerald-600 text-white' : 'text-slate-600 dark:text-emerald-200'
                    }`}
                  >
                    {selectedDate}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLedgerFilterMode('all')}
                  className={`px-2.5 py-1 rounded-md text-[11px] ${
                    ledgerFilterMode === 'all' ? 'bg-[#047857] text-white' : 'text-slate-600 dark:text-emerald-200'
                  }`}
                >
                  All Time
                </button>
              </div>
            </div>

            {/* Transaction Ledger */}
            <div>
              {displayedTransactions.length === 0 ? (
                <p className="text-xs text-slate-400 italic py-6 text-center border border-dashed border-slate-200 rounded-xl">
                  No ledger entries recorded for this period.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden max-h-[420px] overflow-y-auto">
                  {displayedTransactions.map((tx) => (
                    <div
                      key={`${tx.module}-${tx.id}`}
                      className="p-3 hover:bg-slate-50 flex items-center justify-between gap-2 text-xs transition"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`p-1 rounded-md shrink-0 ${
                              tx.type === 'credit'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-red-100 text-red-600'
                            }`}
                          >
                            {tx.type === 'credit' ? (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowDownRight className="w-3.5 h-3.5" />
                            )}
                          </span>
                          <strong className="text-slate-800 truncate">{tx.title}</strong>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 ml-7 truncate">
                          {tx.module} • {tx.date}
                          {tx.paymentMethod ? ` • ${tx.paymentMethod}` : ''}
                        </p>
                      </div>

                      <span
                        className={`font-black text-sm shrink-0 ${
                          tx.type === 'credit' ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {tx.type === 'credit' ? '+' : '-'}
                        {formatINR(tx.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right 5 cols: Bank Reconciliation Calculator (Strict Mismatch Blocking) */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl aurora-glass-card p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-indigo-100 text-indigo-700">
                    <Calculator className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-800 text-sm">
                      Bank Reconciliation Calculator
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Never auto-adjusts balances to force a match
                    </p>
                  </div>
                </div>
              </div>

              {/* Formula breakdown */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Opening Balance</span>
                  <span className="font-bold text-slate-800">
                    {formatINR(ledgerSummary.openingBalance)}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>+ Recorded Credits</span>
                  <span className="font-bold">+{formatINR(ledgerSummary.totalCredits)}</span>
                </div>
                <div className="flex justify-between text-red-600">
                  <span>- Recorded Expenses & Outflows</span>
                  <span className="font-bold">-{formatINR(ledgerSummary.totalDebits)}</span>
                </div>
                <div className="pt-2 mt-1 border-t border-slate-200 flex justify-between text-sm font-black text-slate-900">
                  <span>Calculated App Balance</span>
                  <span data-testid="reconciliation-calculated">
                    {formatINR(ledgerSummary.calculatedBalance)}
                  </span>
                </div>
              </div>

              <form onSubmit={handleSaveReconciliation} className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Actual Bank / Cash Statement Balance (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={actualInput}
                    onChange={(e) => {
                      setActualInput(e.target.value);
                      setRecMessage(null);
                    }}
                    placeholder={`Enter passbook / app balance`}
                    data-testid="reconciliation-actual-input"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-slate-900 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                {recEvaluation && (
                  <div
                    data-testid="reconciliation-status-banner"
                    className={`rounded-xl p-3.5 border text-xs space-y-1.5 ${
                      recEvaluation.matched
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-red-50 border-red-200 text-red-900'
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold">
                      <span className="flex items-center gap-1.5">
                        {recEvaluation.matched ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                            <span>Matched Perfectly!</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="w-4 h-4 text-red-600" />
                            <span>Mismatch Detected</span>
                          </>
                        )}
                      </span>
                      <span className="text-sm font-black">
                        Diff: {formatINR(recEvaluation.difference)}
                      </span>
                    </div>

                    {!recEvaluation.matched && (
                      <div className="space-y-2 pt-1">
                        <p>
                          Actual ({formatINR(recEvaluation.actualBalance)}) does not equal
                          Calculated ({formatINR(recEvaluation.calculatedBalance)}). Saving
                          reconciled status is blocked until entries match.
                        </p>
                        <button
                          type="button"
                          onClick={() => setShowReconcileAudit((v) => !v)}
                          className="font-bold underline text-red-800"
                        >
                          {showReconcileAudit
                            ? 'Hide Underlying Transactions'
                            : `Inspect All ${ledgerSummary.transactions.length} Ledger Entries`}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {showReconcileAudit && (
                  <div className="max-h-40 overflow-y-auto rounded-xl border border-red-200 bg-white divide-y divide-slate-100 text-[11px]">
                    {ledgerSummary.transactions.map((t) => (
                      <div key={`${t.module}-${t.id}`} className="px-3 py-1.5 flex justify-between">
                        <span className="truncate pr-2">
                          {t.date} • {t.title}
                        </span>
                        <span
                          className={`font-bold shrink-0 ${
                            t.type === 'credit' ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {t.type === 'credit' ? '+' : '-'}
                          {formatINR(t.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Check Date
                    </label>
                    <input
                      type="date"
                      value={recDate}
                      onChange={(e) => setRecDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Notes</label>
                    <input
                      type="text"
                      value={recNotes}
                      onChange={(e) => setRecNotes(e.target.value)}
                      placeholder="Statement verified"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none"
                    />
                  </div>
                </div>

                {recMessage && (
                  <div
                    role="alert"
                    className={`rounded-xl p-2.5 text-xs font-semibold border ${
                      recMessage.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    {recMessage.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={!canEditBank || !recEvaluation || !recEvaluation.matched}
                  data-testid="save-reconciliation-btn"
                  className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-[#047857] py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#064E3B] disabled:opacity-40 disabled:cursor-not-allowed transition"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Mark & Save Reconciled</span>
                </button>
              </form>

              {/* Recent Reconciliation Log */}
              {(selectedAccount.reconciliationHistory || []).length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                    <History className="w-3.5 h-3.5" /> Reconciliation History
                  </p>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {(selectedAccount.reconciliationHistory || []).map((rec) => (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between text-xs bg-emerald-50/50 border border-emerald-100 rounded-lg px-2.5 py-1.5"
                      >
                        <span className="text-slate-600 truncate">
                          {rec.date} • {rec.notes || 'Balanced'}
                        </span>
                        <strong className="text-emerald-700 shrink-0">
                          {formatINR(rec.actualBalance)}
                        </strong>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Internal Bank / Cash Transfers History */}
      {bankTransfers.length > 0 && (
        <div className="rounded-2xl aurora-glass-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-800 flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-indigo-600" />
                <span>Internal Bank &amp; Cash Transfers</span>
              </h3>
              <p className="text-[11px] text-slate-500">
                Self-transfers only — reflected in both account ledgers without counting as Income or Expense
              </p>
            </div>
            {canAddTransfer && (
              <button
                type="button"
                onClick={() => setTransferModalOpen(true)}
                className="text-xs font-bold text-[#047857] bg-[#EBF5F0] hover:bg-[#d8ebe1] px-3 py-1.5 rounded-xl transition"
              >
                + New Transfer
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100">
            {[...bankTransfers]
              .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
              .map((tr) => {
                const fromAcc = accounts.find((a) => a.id === tr.fromAccountId);
                const toAcc = accounts.find((a) => a.id === tr.toAccountId);
                const fromLabel = fromAcc?.nickname || fromAcc?.name || tr.fromAccountId;
                const toLabel = toAcc?.nickname || toAcc?.name || tr.toAccountId;
                return (
                  <div
                    key={tr.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800 truncate">
                        {fromLabel} → {toLabel}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {tr.date}
                        {tr.paymentMethod ? ` · ${tr.paymentMethod}` : ''}
                        {tr.enteredBy ? ` · By ${tr.enteredBy}` : ''}
                        {tr.notes ? ` · ${tr.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-black text-sm text-[#064E3B] tabular-nums">
                        {formatINR(tr.amount)}
                      </span>
                      {canDeleteTransfer && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              id: tr.id,
                              entityType: 'Bank Transfer',
                              recordName: `${fromLabel} → ${toLabel} (${tr.date})`,
                              amount: tr.amount,
                              balanceImpactNote: `Deleting this transfer reverses +${formatINR(tr.amount)} back to ${fromLabel} and -${formatINR(tr.amount)} from ${toLabel}.`,
                            })
                          }
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                          title="Delete transfer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Add / Edit Bank Account Modal (ResponsiveModal with sticky footer) */}
      {(isNewAccountModal || editingAccount) && (
        <AccountFormModal
          account={editingAccount}
          onClose={() => {
            setIsNewAccountModal(false);
            setEditingAccount(null);
          }}
          onSave={async (payload) => {
            const ok = await saveBankAccount(payload);
            if (ok) {
              setIsNewAccountModal(false);
              setEditingAccount(null);
            }
          }}
        />
      )}

      {/* Internal Transfer Modal */}
      <BankTransferModal
        isOpen={transferModalOpen}
        onClose={() => setTransferModalOpen(false)}
        defaultFromAccountId={selectedAccount?.id}
      />

      {/* Password-Verified Delete Modal */}
      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={async (id, pw) => {
          if (deleteTarget?.entityType === 'Bank Transfer') {
            return deleteBankTransfer(id, pw);
          }
          const res = await deleteBankAccount(id, pw);
          if (res.success && selectedAccountId === id) {
            const remaining = accounts.filter((a) => a.id !== id);
            if (remaining.length > 0) setSelectedAccountId(remaining[0].id);
          }
          return res;
        }}
      />
    </div>
  );
};

interface AccountFormModalProps {
  account: BankAccount | null;
  onClose: () => void;
  onSave: (payload: Partial<BankAccount> & { recalculateFromOpening?: boolean }) => Promise<void>;
}

const AccountFormModal: React.FC<AccountFormModalProps> = ({ account, onClose, onSave }) => {
  const [name, setName] = useState(account?.name || '');
  const [nickname, setNickname] = useState(account?.nickname || '');
  const [accountHolder, setAccountHolder] = useState(account?.accountHolder || '');
  const [accountType, setAccountType] = useState<'bank' | 'cash'>(
    account?.accountType || 'bank'
  );
  const [accountSubtype, setAccountSubtype] = useState<'Savings' | 'Current' | 'Joint' | 'Cash' | 'UPI'>(
    account?.accountSubtype || (account?.accountType === 'cash' ? 'Cash' : 'Savings')
  );
  const [accountStatus, setAccountStatus] = useState<'Active' | 'Inactive'>(
    account?.accountStatus || 'Active'
  );
  const [mask, setMask] = useState(account?.accountNumberMask || '•••• 0000');
  const [openingBalance, setOpeningBalance] = useState(
    account?.openingBalance !== undefined ? String(account.openingBalance) : '0'
  );
  const [allowOverdraft, setAllowOverdraft] = useState(Boolean(account?.allowOverdraft));
  const [notes, setNotes] = useState(account?.notes || '');
  const [saving, setSaving] = useState(false);

  return (
    <ResponsiveModal
      isOpen={true}
      onClose={onClose}
      maxWidthClass="max-w-md"
      headerBgClass="bg-slate-50"
      title={account ? `Edit ${account.name}` : 'Add Bank / Cash Account'}
      subtitle="Opening Balance + Recorded Credits - Paid Expenses = Current Balance"
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="bank-account-form"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Account'}
          </button>
        </div>
      }
    >
      <form
        id="bank-account-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          await onSave({
            id: account?.id,
            name,
            nickname: nickname.trim() || undefined,
            accountHolder: accountHolder.trim() || undefined,
            accountType,
            accountSubtype,
            accountStatus,
            accountNumberMask: mask,
            openingBalance: parseFloat(openingBalance) || 0,
            allowOverdraft,
            recalculateFromOpening: true,
            notes,
          });
          setSaving(false);
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Bank / Account Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Kotak Mahindra Bank"
              required
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Nickname (Optional)</label>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="e.g. Household UPI"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Account Category</label>
            <select
              value={accountType}
              onChange={(e) => {
                const nextType = e.target.value as 'bank' | 'cash';
                setAccountType(nextType);
                if (nextType === 'cash') setAccountSubtype('Cash');
                else if (accountSubtype === 'Cash') setAccountSubtype('Savings');
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-emerald-500"
            >
              <option value="bank">Bank Account</option>
              <option value="cash">Cash Wallet</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Account Type</label>
            <select
              value={accountSubtype}
              onChange={(e) =>
                setAccountSubtype(e.target.value as 'Savings' | 'Current' | 'Joint' | 'Cash' | 'UPI')
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-emerald-500"
            >
              <option value="Savings">Savings</option>
              <option value="Current">Current</option>
              <option value="Joint">Joint</option>
              <option value="UPI">UPI</option>
              <option value="Cash">Cash</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Account Holder</label>
            <input
              type="text"
              value={accountHolder}
              onChange={(e) => setAccountHolder(e.target.value)}
              placeholder="e.g. Family Joint"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Label / Last 4 Digits</label>
            <input
              type="text"
              value={mask}
              onChange={(e) => setMask(e.target.value)}
              placeholder="•••• 5678"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Opening Balance (₹)
            </label>
            <input
              type="number"
              step="0.01"
              value={openingBalance}
              onChange={(e) => setOpeningBalance(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold text-slate-800 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Status</label>
            <select
              value={accountStatus}
              onChange={(e) => setAccountStatus(e.target.value as 'Active' | 'Inactive')}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:border-emerald-500"
            >
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>
        </div>
        <p className="text-[11px] text-slate-400 -mt-2">
          Saving recalculates Current Balance from Opening Balance + Credits - Expenses + Transfers.
        </p>

        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Household savings account"
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:border-emerald-500"
          />
        </div>

        <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={allowOverdraft}
            onChange={(e) => setAllowOverdraft(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded text-emerald-600"
          />
          <span className="text-xs text-slate-700">
            <strong className="block font-bold">Allow Overdraft (OD / Credit Line)</strong>
            <span className="text-[11px] text-slate-500">
              When unchecked, the app warns you before spending or transferring more than the available balance.
            </span>
          </span>
        </label>
      </form>
    </ResponsiveModal>
  );
};
