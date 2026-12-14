import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { BankTransferRecord, VisibilityScope } from '../types/finance';
import { formatINR } from '../utils/finance';
import { findDuplicateTransactionMatch } from '../utils/dashboardFilters';
import { getISTDateString } from '../utils/dateIST';
import { AmountCalculator } from './AmountCalculator';
import { ArrowLeftRight, AlertTriangle, Check, Loader2, Lock, Users, X } from 'lucide-react';

interface BankTransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultFromAccountId?: string;
}

export const BankTransferModal: React.FC<BankTransferModalProps> = ({
  isOpen,
  onClose,
  defaultFromAccountId,
}) => {
  const {
    db,
    isAdmin,
    saveBankTransfer,
    activeFamilyMember,
    actionError,
  } = useFinance();

  useBackOverlay(isOpen, onClose);

  const accounts = (db?.bankAccounts || []).filter((a) => a.accountStatus !== 'Inactive');
  const familyMembers = db?.settings.familyMembers || [];

  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(getISTDateString());
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
  const [enteredBy, setEnteredBy] = useState(activeFamilyMember || '');
  const [visibility, setVisibility] = useState<VisibilityScope>('family');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const firstId = defaultFromAccountId || accounts[0]?.id || '';
    const secondId = accounts.find((a) => a.id !== firstId)?.id || '';
    setFromAccountId(firstId);
    setToAccountId(secondId);
    setAmount('');
    setDate(getISTDateString());
    setPaymentMethod('Bank Transfer');
    setEnteredBy(activeFamilyMember || familyMembers[0]?.name || '');
    setVisibility('family');
    setNotes('');
    setErrorMsg('');
    setDuplicateWarning(null);
    setConfirmDuplicate(false);
  }, [isOpen, defaultFromAccountId, activeFamilyMember]);

  if (!isOpen || !db) return null;

  const fromAcc = accounts.find((a) => a.id === fromAccountId);
  const toAcc = accounts.find((a) => a.id === toAccountId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      setErrorMsg('Please sign in or unlock Admin mode to record a transfer.');
      return;
    }
    const parsedAmount = Number(amount);
    if (!fromAccountId || !toAccountId) {
      setErrorMsg('Please select both From Account and To Account.');
      return;
    }
    if (fromAccountId === toAccountId) {
      setErrorMsg('From Account and To Account must be different.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg('Enter a transfer amount greater than ₹0.');
      return;
    }

    if (!confirmDuplicate) {
      const dup = findDuplicateTransactionMatch(db, {
        kind: 'transfer',
        date,
        amount: parsedAmount,
        fromAccountId,
        toAccountId,
      });
      if (dup.hasDuplicate) {
        setDuplicateWarning(
          `A similar transfer (${dup.matchedSummary}) is already recorded today. Click "Confirm & Transfer" to proceed anyway.`
        );
        setConfirmDuplicate(true);
        return;
      }
    }

    setSubmitting(true);
    setErrorMsg('');
    const record: Partial<BankTransferRecord> = {
      date,
      fromAccountId,
      toAccountId,
      amount: parsedAmount,
      paymentMethod,
      enteredBy: enteredBy.trim() || undefined,
      visibility,
      ownerMemberId:
        visibility === 'personal'
          ? enteredBy.trim() || activeFamilyMember || familyMembers[0]?.name || 'Admin'
          : undefined,
      notes: notes.trim(),
    };
    const ok = await saveBankTransfer(record);
    setSubmitting(false);
    if (!ok) {
      setErrorMsg(actionError || 'Unable to save transfer.');
      return;
    }
    onClose();
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center bg-slate-950/60 p-3 pt-4 sm:p-5 sm:pt-10 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bank-transfer-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0D201A] shadow-2xl border border-[#E5E7EB] dark:border-emerald-800/60 overflow-hidden animate-modal-enter max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E5E7EB] dark:border-emerald-800/50 bg-[#FBF9F5] dark:bg-[#091813]">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-[#ECFDF5] dark:bg-emerald-950/70 text-[#047857] dark:text-emerald-300 border border-[#D1FAE5] dark:border-emerald-800/60">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
            <div>
              <h3 id="bank-transfer-modal-title" className="text-sm sm:text-base font-extrabold font-display text-[#064E3B] dark:text-emerald-100">
                Internal Bank / Cash Transfer
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-emerald-300/75">
                Moves money between your own accounts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 dark:text-emerald-300 hover:bg-[#ECFDF5] dark:hover:bg-emerald-900/50 hover:text-[#064E3B] dark:hover:text-white transition"
            aria-label="Close transfer modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs font-medium text-indigo-900">
            Self-transfer only — balances update automatically and this transfer is never counted as Income or Expense.
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
              {errorMsg}
            </div>
          )}

          {duplicateWarning && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{duplicateWarning}</span>
            </div>
          )}

          {accounts.length < 2 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
              Add at least two active bank or cash accounts under Banks &amp; Cash before recording a transfer.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">From Account</label>
                  <select
                    value={fromAccountId}
                    onChange={(e) => {
                      const nextFrom = e.target.value;
                      setFromAccountId(nextFrom);
                      if (nextFrom === toAccountId) {
                        const alt = accounts.find((a) => a.id !== nextFrom)?.id || '';
                        setToAccountId(alt);
                      }
                      setConfirmDuplicate(false);
                      setDuplicateWarning(null);
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm font-semibold focus:border-indigo-500 focus:outline-none"
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.nickname || acc.name} ({formatINR(acc.currentBalance)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">To Account</label>
                  <select
                    value={toAccountId}
                    onChange={(e) => {
                      setToAccountId(e.target.value);
                      setConfirmDuplicate(false);
                      setDuplicateWarning(null);
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm font-semibold focus:border-indigo-500 focus:outline-none"
                  >
                    {accounts
                      .filter((acc) => acc.id !== fromAccountId)
                      .map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.nickname || acc.name} ({formatINR(acc.currentBalance)})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {fromAcc && toAcc && (
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                  <span className="truncate">{fromAcc.nickname || fromAcc.name} (-)</span>
                  <ArrowLeftRight className="w-3.5 h-3.5 text-indigo-600 shrink-0 mx-2" />
                  <span className="truncate">{toAcc.nickname || toAcc.name} (+)</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Amount (₹)</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        setConfirmDuplicate(false);
                        setDuplicateWarning(null);
                      }}
                      placeholder="e.g. 5000"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold focus:border-indigo-500 focus:outline-none"
                    />
                    <AmountCalculator
                      currentAmount={amount}
                      onApply={(val) => {
                        setAmount(val);
                        setConfirmDuplicate(false);
                        setDuplicateWarning(null);
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => {
                      setDate(e.target.value);
                      setConfirmDuplicate(false);
                      setDuplicateWarning(null);
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm font-semibold focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="Bank Transfer">Bank Transfer / NEFT / IMPS</option>
                    <option value="UPI">UPI Self Transfer</option>
                    <option value="Cash Withdrawal">ATM Cash Withdrawal</option>
                    <option value="Cash Deposit">Cash Deposit to Bank</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Entered By</label>
                  <select
                    value={enteredBy}
                    onChange={(e) => setEnteredBy(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm font-semibold focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">Family Member (Optional)</option>
                    {familyMembers.map((m) => (
                      <option key={m.id} value={m.name}>
                        {m.name} ({m.role})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional reference or reason"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <span className="font-bold text-slate-700">Visibility</span>
                <div className="inline-flex rounded-lg bg-white border border-slate-200 p-0.5">
                  <button
                    type="button"
                    onClick={() => setVisibility('family')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                      visibility === 'family' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Users className="w-3 h-3" />
                    <span>Family</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibility('personal')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                      visibility === 'personal' ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Lock className="w-3 h-3" />
                    <span>Personal Only</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>{confirmDuplicate ? 'Confirm & Transfer' : 'Transfer Money'}</span>
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
