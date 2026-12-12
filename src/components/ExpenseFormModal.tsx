import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BankAccount, Category, ExpenseRecord, FamilyFinanceDB, FamilyMemberProfile, VisibilityScope } from '../types/finance';
import { formatINR } from '../utils/finance';
import { getISTDateString } from '../utils/dateIST';
import { findDuplicateTransactionMatch } from '../utils/dashboardFilters';
import {
  EXPENSE_PAYMENT_METHODS,
  getCashAccount,
  getEnabledCategories,
  getRegisteredBankAccounts,
  isCashPaymentMethod,
  isStandardExpensePaymentMethod,
  resolveAccountForExpense,
} from '../utils/expenseHelpers';
import { ResponsiveModal } from './ResponsiveModal';
import { ExpenseCategorySelector } from './ExpenseCategorySelector';
import { AmountCalculator } from './AmountCalculator';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  CreditCard,
  Lock,
  Smartphone,
  Users,
  Wallet,
} from 'lucide-react';

export interface SavedExpenseOutcome {
  mode: 'add' | 'edit';
  amount: number;
  paymentMethod: string;
  paymentStatus: 'paid' | 'pending';
  accountName: string;
  updatedBalance?: number;
}

interface ExpenseFormModalProps {
  isOpen: boolean;
  initialExpense?: ExpenseRecord | null;
  defaultDate?: string;
  categories: Category[];
  bankAccounts: BankAccount[];
  familyMembers?: FamilyMemberProfile[];
  activeFamilyMember?: string;
  existingDb?: FamilyFinanceDB | null;
  onClose: () => void;
  onSaveExpense: (expense: Partial<ExpenseRecord>) => Promise<boolean>;
  onSaveCategory: (cat: Partial<Category>) => Promise<boolean>;
  onOpenManageCategories?: () => void;
  onSaved?: (outcome: SavedExpenseOutcome) => void;
  actionError?: string | null;
}

export const ExpenseFormModal: React.FC<ExpenseFormModalProps> = ({
  isOpen,
  initialExpense,
  defaultDate,
  categories,
  bankAccounts,
  familyMembers = [],
  activeFamilyMember = '',
  existingDb = null,
  onClose,
  onSaveExpense,
  onSaveCategory,
  onOpenManageCategories,
  onSaved,
  actionError,
}) => {
  const isEditing = Boolean(initialExpense);
  const enabledCategories = useMemo(() => getEnabledCategories(categories), [categories]);
  const cashAccount = useMemo(() => getCashAccount(bankAccounts), [bankAccounts]);
  const registeredBankAccounts = useMemo(
    () => getRegisteredBankAccounts(bankAccounts),
    [bankAccounts]
  );

  const [categoryId, setCategoryId] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [payee, setPayee] = useState('');
  const [description, setDescription] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [date, setDate] = useState(() => defaultDate || getISTDateString());
  const [paymentMethod, setPaymentMethod] = useState<string>('UPI');
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [enteredBy, setEnteredBy] = useState<string>(activeFamilyMember || '');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'pending'>('paid');
  const [expenseScope, setExpenseScope] = useState<'daily' | 'monthly'>('daily');
  const [visibility, setVisibility] = useState<VisibilityScope>('family');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const submittingRef = useRef(false);

  const clearDupWarning = () => {
    setDuplicateWarning(null);
    setConfirmDuplicate(false);
  };

  // Initialize form whenever modal opens or target expense changes
  useEffect(() => {
    if (!isOpen) {
      submittingRef.current = false;
      setSubmitting(false);
      setError(null);
      clearDupWarning();
      return;
    }

    if (initialExpense) {
      const cat = categories.find((c) => c.id === initialExpense.categoryId);
      setCategoryId(initialExpense.categoryId || enabledCategories[0]?.id || 'cat-groceries');
      setCategoryName(cat?.name || initialExpense.categoryName || 'Household Expense');
      setSubcategory(initialExpense.subcategory || '');
      setPayee(initialExpense.payee || '');
      setDescription(initialExpense.description || '');
      setAmountInput(
        Number.isFinite(initialExpense.amount) && initialExpense.amount > 0
          ? String(initialExpense.amount)
          : ''
      );
      setDate(initialExpense.date || defaultDate || getISTDateString());
      const method =
        initialExpense.paymentMethod ||
        (initialExpense.bankAccountId === cashAccount?.id ? 'Cash' : 'UPI');
      setPaymentMethod(method);
      const fallbackBankId =
        registeredBankAccounts.find((b) => b.id === initialExpense.bankAccountId)?.id ||
        registeredBankAccounts[0]?.id ||
        '';
      setSelectedBankId(fallbackBankId);
      setEnteredBy(initialExpense.enteredBy || activeFamilyMember || familyMembers[0]?.name || '');
      setPaymentStatus(initialExpense.paymentStatus === 'pending' ? 'pending' : 'paid');
      setExpenseScope(
        initialExpense.expenseScope === 'monthly' || initialExpense.isFixed ? 'monthly' : 'daily'
      );
      setVisibility(initialExpense.visibility === 'personal' ? 'personal' : 'family');
      setNotes(initialExpense.notes || '');
    } else {
      const firstCat = enabledCategories[0] || categories[0];
      setCategoryId(firstCat?.id || 'cat-groceries');
      setCategoryName(firstCat?.name || 'Groceries');
      setSubcategory('');
      setPayee('');
      setDescription('');
      setAmountInput('');
      setDate(defaultDate || getISTDateString());
      setPaymentMethod(registeredBankAccounts.length > 0 ? 'UPI' : 'Cash');
      setSelectedBankId(registeredBankAccounts[0]?.id || '');
      setEnteredBy(activeFamilyMember || familyMembers[0]?.name || '');
      setPaymentStatus('paid');
      setExpenseScope('daily');
      setVisibility('family');
      setNotes('');
    }
    setError(null);
    clearDupWarning();
    submittingRef.current = false;
    setSubmitting(false);
  }, [isOpen, initialExpense, defaultDate]);

  const isCashSelected = isCashPaymentMethod(paymentMethod);
  const activeAccount = useMemo(
    () =>
      resolveAccountForExpense(
        bankAccounts,
        paymentMethod,
        isCashSelected ? cashAccount?.id : selectedBankId
      ),
    [bankAccounts, paymentMethod, isCashSelected, cashAccount?.id, selectedBankId]
  );

  const parsedAmount = Number(amountInput);
  const hasValidAmount = Number.isFinite(parsedAmount) && parsedAmount > 0;

  // Projected balance accounting for editing reversal when staying on the same paid account
  const projectedBalance = useMemo(() => {
    if (!activeAccount) return null;
    const baseBalance = Number(activeAccount.currentBalance || 0);
    let restoredFromOld = 0;
    if (
      initialExpense &&
      initialExpense.paymentStatus === 'paid' &&
      initialExpense.bankAccountId === activeAccount.id
    ) {
      restoredFromOld = Number(initialExpense.amount || 0);
    }
    const effectiveAfterEdit = baseBalance + restoredFromOld;
    if (paymentStatus !== 'paid') return effectiveAfterEdit;
    return hasValidAmount ? effectiveAfterEdit - parsedAmount : effectiveAfterEdit;
  }, [activeAccount, initialExpense, paymentStatus, hasValidAmount, parsedAmount]);

  const isInsufficientBalance =
    paymentStatus === 'paid' && projectedBalance !== null && projectedBalance < 0;

  const handlePaymentMethodChange = (nextMethod: string) => {
    setPaymentMethod(nextMethod);
    setError(null);
    if (!isCashPaymentMethod(nextMethod) && !selectedBankId && registeredBankAccounts[0]) {
      setSelectedBankId(registeredBankAccounts[0].id);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    if (!categoryId) {
      setError('Please select an expense category.');
      return;
    }
    const trimmedPayee = payee.trim();
    if (!trimmedPayee) {
      setError('Please enter Shop / Vendor name.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Please enter a valid expense amount greater than ₹0.');
      return;
    }
    if (!date) {
      setError('Please select the expense date.');
      return;
    }
    if (!isCashSelected && registeredBankAccounts.length === 0) {
      setError('No registered bank account found. Please select Cash or add a bank account first.');
      return;
    }

    const resolvedAcc = resolveAccountForExpense(
      bankAccounts,
      paymentMethod,
      isCashSelected ? cashAccount?.id : selectedBankId
    );
    if (!resolvedAcc) {
      setError('No valid payment account selected.');
      return;
    }

    if (existingDb && !confirmDuplicate) {
      const dup = findDuplicateTransactionMatch(existingDb, {
        kind: 'expense',
        id: initialExpense?.id,
        date,
        amount: parsedAmount,
        categoryId,
        payeeOrSource: trimmedPayee,
      });
      if (dup.hasDuplicate) {
        setDuplicateWarning(
          `Similar entry (${dup.matchedSummary}) is already recorded on this date. Click "Confirm & Save" to proceed anyway.`
        );
        setConfirmDuplicate(true);
        return;
      }
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError(null);

    const matchedCat = categories.find((c) => c.id === categoryId);
    const resolvedCategoryName = matchedCat?.name || categoryName || 'Household Expense';
    const isFixed = expenseScope === 'monthly';

    try {
      const ok = await onSaveExpense({
        ...(initialExpense ? { id: initialExpense.id, receiptUrl: initialExpense.receiptUrl } : {}),
        date,
        categoryId,
        categoryName: resolvedCategoryName,
        subcategory: subcategory.trim() || undefined,
        amount: parsedAmount,
        bankAccountId: resolvedAcc.id,
        paymentMethod,
        expenseScope,
        payee: trimmedPayee,
        description: description.trim(),
        enteredBy: enteredBy.trim() || undefined,
        visibility,
        ownerMemberId:
          visibility === 'personal'
            ? enteredBy.trim() || activeFamilyMember || familyMembers[0]?.name || 'Admin'
            : undefined,
        paymentStatus,
        isFixed,
        isRecurring: isFixed,
        notes: notes.trim(),
      });

      if (!ok) {
        setError(actionError || 'Unable to save expense. Please try again.');
        return;
      }

      onSaved?.({
        mode: isEditing ? 'edit' : 'add',
        amount: parsedAmount,
        paymentMethod,
        paymentStatus,
        accountName: resolvedAcc.name,
        updatedBalance: projectedBalance ?? resolvedAcc.currentBalance,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unexpected error while saving expense.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <ResponsiveModal
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-lg"
      headerBgClass="bg-[#FBF9F5]"
      title={isEditing ? 'Edit Expense' : 'Add Expense'}
      subtitle={
        isEditing
          ? 'Updates automatically reverse & recalculate account balance'
          : 'Record expense & automatically update Cash / Bank balance'
      }
      footer={
        <div className="flex gap-2 justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2.5 rounded-xl border border-[#E5E7EB] bg-white text-xs sm:text-sm font-semibold text-slate-700 hover:bg-[#FBF9F5] transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="expense-entry-form"
            disabled={submitting}
            className="px-5 py-2.5 rounded-xl bg-[#047857] text-xs sm:text-sm font-bold text-white shadow-sm hover:bg-[#065F46] disabled:opacity-60 transition"
          >
            {submitting
              ? 'Saving...'
              : confirmDuplicate
                ? 'Confirm & Save'
                : isEditing
                  ? 'Save Changes'
                  : 'Save Expense'}
          </button>
        </div>
      }
    >
      <form id="expense-entry-form" onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {duplicateWarning && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-900"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
            <span>{duplicateWarning}</span>
          </div>
        )}

        {/* 1. Expense Category (with Add Category option at the bottom) */}
        <ExpenseCategorySelector
          categories={categories}
          value={categoryId}
          fallbackName={categoryName}
          onChange={(id, name) => {
            setCategoryId(id);
            setCategoryName(name);
            clearDupWarning();
          }}
          onSaveCategory={onSaveCategory}
          onOpenManageCategories={onOpenManageCategories}
        />

        {/* 2. Shop / Vendor Name & Subcategory */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Shop / Vendor Name
            </label>
            <input
              type="text"
              value={payee}
              onChange={(e) => {
                setPayee(e.target.value);
                clearDupWarning();
              }}
              placeholder="e.g. More Supermarket, Nandini Milk"
              required
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-red-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Subcategory (Optional)
            </label>
            <input
              type="text"
              value={subcategory}
              onChange={(e) => setSubcategory(e.target.value)}
              placeholder="e.g. Vegetables, Snacks, Medicine"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-red-500 focus:outline-none"
            />
          </div>
        </div>

        {/* 3. Expense Description */}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Expense Description
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. Weekly vegetables & groceries, Electricity bill"
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-red-500 focus:outline-none"
          />
        </div>

        {/* 4. Amount & Expense Date */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Amount (₹)</label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  clearDupWarning();
                }}
                placeholder="e.g. 450"
                required
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-red-600 focus:border-red-500 focus:outline-none"
              />
              <AmountCalculator
                currentAmount={amountInput}
                onApply={(val) => {
                  setAmountInput(val);
                  clearDupWarning();
                }}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">Expense Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                clearDupWarning();
              }}
              required
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-red-500 focus:outline-none"
            />
          </div>
        </div>

        {/* 5. Payment Methods: Cash | UPI | Bank Account */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-bold text-slate-700">Payment Method</label>
            {!isStandardExpensePaymentMethod(paymentMethod) && (
              <span className="text-[11px] font-semibold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md">
                Current: {paymentMethod}
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {EXPENSE_PAYMENT_METHODS.map((method) => {
              const selected = paymentMethod === method;
              const Icon =
                method === 'Cash'
                  ? Wallet
                  : method === 'UPI'
                    ? Smartphone
                    : Building2;
              return (
                <button
                  key={method}
                  type="button"
                  onClick={() => handlePaymentMethodChange(method)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 px-2 text-xs sm:text-sm font-bold transition ${
                    selected
                      ? 'border-red-500 bg-red-50 text-red-700 shadow-2xs'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{method}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 6. Account Selection & Live Balance Card */}
        {isCashSelected ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-emerald-700 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-emerald-900">
                    {cashAccount?.name || 'Cash in Hand'}
                  </p>
                  <p className="text-[11px] text-emerald-700">
                    Deducts strictly from Cash Wallet (Bank accounts untouched)
                  </p>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[10px] font-bold uppercase text-emerald-700">Available</p>
                <p className="text-sm font-black text-emerald-900 tabular-nums">
                  {formatINR(cashAccount?.currentBalance ?? 0)}
                </p>
              </div>
            </div>
            {paymentStatus === 'paid' && hasValidAmount && projectedBalance !== null && (
              <div className="pt-1.5 border-t border-emerald-200/70 flex items-center justify-between text-[11px] font-semibold text-emerald-800">
                <span>Balance after save:</span>
                <span className={projectedBalance < 0 ? 'text-red-700 font-bold tabular-nums' : 'font-bold tabular-nums'}>
                  {formatINR(projectedBalance)}
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-slate-600" />
                <span>
                  {paymentMethod === 'UPI'
                    ? 'Linked Bank Account (UPI)'
                    : 'Select Bank Account'}
                </span>
              </label>
              {activeAccount && (
                <span className="text-xs font-bold text-slate-700 tabular-nums">
                  Available:{' '}
                  <span className="text-emerald-700">
                    {formatINR(activeAccount.currentBalance)}
                  </span>
                </span>
              )}
            </div>

            {registeredBankAccounts.length === 0 ? (
              <p className="text-xs font-semibold text-amber-700">
                No registered bank accounts available. Switch to Cash or add a bank account first.
              </p>
            ) : (
              <select
                value={activeAccount?.id || ''}
                onChange={(e) => setSelectedBankId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 focus:border-red-500 focus:outline-none"
              >
                {registeredBankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.nickname || b.name} {b.accountNumberMask ? `(${b.accountNumberMask})` : ''} — Avl:{' '}
                    {formatINR(b.currentBalance)}
                  </option>
                ))}
              </select>
            )}

            {activeAccount && paymentStatus === 'paid' && hasValidAmount && projectedBalance !== null && (
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 pt-0.5">
                <span>Projected balance after deduction:</span>
                <span className={projectedBalance < 0 ? 'text-red-600 font-bold tabular-nums' : 'text-emerald-700 font-bold tabular-nums'}>
                  {formatINR(projectedBalance)}
                </span>
              </div>
            )}
          </div>
        )}

        {isInsufficientBalance && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
            <span>
              Expense amount exceeds current available balance in{' '}
              <strong>{activeAccount?.name}</strong>. Saving will take balance to{' '}
              {formatINR(projectedBalance)}.
            </span>
          </div>
        )}

        {/* Entered By (Family Member) */}
        {familyMembers.length > 0 && (
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Entered By (Family Member)
            </label>
            <select
              value={enteredBy}
              onChange={(e) => setEnteredBy(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium focus:border-red-500 focus:outline-none"
            >
              <option value="">Default Member</option>
              {familyMembers.map((m) => (
                <option key={m.id} value={m.name}>
                  {m.name}{m.role ? ` (${m.role})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Optional Notes */}
        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Optional Notes
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Any extra reference, bill number, or remarks (optional)"
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-red-500 focus:outline-none resize-none"
          />
        </div>

        {/* Payment Status & Scope */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700">
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="expensePaymentStatus"
                checked={paymentStatus === 'paid'}
                onChange={() => setPaymentStatus('paid')}
                className="text-emerald-600"
              />
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>Paid Now</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="radio"
                name="expensePaymentStatus"
                checked={paymentStatus === 'pending'}
                onChange={() => setPaymentStatus('pending')}
                className="text-amber-600"
              />
              <span>Pending / Due</span>
            </label>
          </div>

          <label className="flex items-center gap-1.5 cursor-pointer text-slate-600">
            <input
              type="checkbox"
              checked={expenseScope === 'monthly'}
              onChange={(e) => setExpenseScope(e.target.checked ? 'monthly' : 'daily')}
              className="rounded text-red-600"
            />
            <span>Fixed Monthly</span>
          </label>
        </div>

        {/* Record Visibility */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs">
          <span className="font-bold text-slate-700">Visibility</span>
          <div className="inline-flex rounded-lg bg-white border border-slate-200 p-0.5">
            <button
              type="button"
              onClick={() => setVisibility('family')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                visibility === 'family' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-50'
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
      </form>
    </ResponsiveModal>
  );
};
