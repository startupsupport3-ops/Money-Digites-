import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { formatINR } from '../utils/finance';
import { getISTDateString } from '../utils/dateIST';
import { findDuplicateTransactionMatch } from '../utils/dashboardFilters';
import {
  X,
  ArrowDownRight,
  ArrowUpRight,
  ArrowLeftRight,
  Home,
  Briefcase,
  Plus,
  Check,
  AlertCircle,
  AlertTriangle,
  Wallet,
  Smartphone,
  Building2,
  Lock,
  Users,
} from 'lucide-react';
import { ExpenseCategorySelector } from './ExpenseCategorySelector';
import { AmountCalculator } from './AmountCalculator';
import { ModuleVisibility, VisibilityScope } from '../types/finance';
import {
  EXPENSE_PAYMENT_METHODS,
  INCOME_SOURCE_OPTIONS,
  getCashAccount,
  getEnabledCategories,
  getRegisteredBankAccounts,
  isCashPaymentMethod,
  resolveAccountForExpense,
} from '../utils/expenseHelpers';

interface QuickAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultTab?: 'expense' | 'income' | 'transfer' | 'rent' | 'business';
}

export const QuickAddModal: React.FC<QuickAddModalProps> = ({
  isOpen,
  onClose,
  defaultTab = 'expense',
}) => {
  const {
    db,
    selectedDate,
    activeFamilyMember,
    saveExpense,
    saveCategory,
    saveIncome,
    saveBankTransfer,
    recordRentalPayment,
    saveRentLeaseEntry,
    saveBusinessRecord,
    canSection,
    actionError,
  } = useFinance();
  const [activeTab, setActiveTab] = useState<'expense' | 'income' | 'transfer' | 'rent' | 'business'>(
    defaultTab
  );

  useBackOverlay(isOpen, onClose);

  // Form states
  const [date, setDate] = useState(() => selectedDate || getISTDateString());
  const [amount, setAmount] = useState('');
  const [bankAccountId, setBankAccountId] = useState(db?.bankAccounts[0]?.id || 'acc-sbi');
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [description, setDescription] = useState('');
  const [enteredBy, setEnteredBy] = useState(activeFamilyMember || '');

  // Expense specific
  const [categoryId, setCategoryId] = useState(db?.categories[0]?.id || 'cat-groceries');
  const [subcategory, setSubcategory] = useState('');
  const [payee, setPayee] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'pending'>('paid');
  const [isFixed, setIsFixed] = useState(false);
  const [visibility, setVisibility] = useState<VisibilityScope>('family');
  const [notes, setNotes] = useState('');

  // Income specific
  const [incomeSource, setIncomeSource] = useState('Salary');
  const [incomeStatus, setIncomeStatus] = useState<'received' | 'expected'>('received');
  const [isRecurringIncome, setIsRecurringIncome] = useState(false);

  // Transfer specific
  const [toBankAccountId, setToBankAccountId] = useState('');
  const [transferMethod, setTransferMethod] = useState('Bank Transfer');

  // Rent / Lease specific
  const [rentEntryMode, setRentEntryMode] = useState<'ledger' | 'house'>('ledger');
  const [rentLeaseDirection, setRentLeaseDirection] = useState<
    'rent_paid' | 'rent_received' | 'lease_paid' | 'lease_received'
  >('rent_paid');
  const [rentTitle, setRentTitle] = useState('');
  const [rentParty, setRentParty] = useState('');
  const [selectedHouseId, setSelectedHouseId] = useState(db?.rentalHouses[0]?.id || '');

  // Business specific
  const [businessSource, setBusinessSource] = useState(
    db?.settings.businessCategories?.[0] || 'Personal Business'
  );
  const [grossSales, setGrossSales] = useState('');
  const [commission, setCommission] = useState('');
  const [otherDeductions, setOtherDeductions] = useState('');
  const [bankReceived, setBankReceived] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const wasOpenRef = useRef(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      submittingRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const mods: Partial<ModuleVisibility> = db?.settings?.modules || {};
    const resolvedTab: 'expense' | 'income' | 'transfer' | 'rent' | 'business' =
      defaultTab === 'rent' && (mods.rentalHouses === false || !canSection('rentalHouses', 'add'))
        ? 'expense'
        : defaultTab === 'business' && (mods.business === false || !canSection('business', 'add'))
          ? 'expense'
          : defaultTab;

    setActiveTab(resolvedTab);
    setDate(selectedDate || getISTDateString());
    setSaveError(null);
    setDuplicateWarning(null);
    setConfirmDuplicate(false);
    setSuccess(false);
    setSubmitting(false);
    submittingRef.current = false;
    setEnteredBy(activeFamilyMember || db?.settings.familyMembers?.[0]?.name || '');
    setSubcategory('');
    setIncomeStatus('received');
    setIsRecurringIncome(false);
    setVisibility('family');
    setRentTitle('');
    setRentParty('');
    setRentEntryMode(db?.rentalHouses && db.rentalHouses.length > 0 ? 'ledger' : 'ledger');

    if (db) {
      const nonCashBanks = getRegisteredBankAccounts(db.bankAccounts);
      const enabledCats = getEnabledCategories(db.categories);
      if (resolvedTab === 'rent') {
        const canara = db.bankAccounts.find((b) => b.id === 'acc-canara');
        setBankAccountId(canara?.id || db.bankAccounts[0]?.id || 'acc-canara');
      } else if (resolvedTab === 'expense') {
        setBankAccountId(nonCashBanks[0]?.id || db.bankAccounts[0]?.id || 'acc-sbi');
        setPaymentMethod(nonCashBanks.length > 0 ? 'UPI' : 'Cash');
      } else {
        const firstAccId = db.bankAccounts[0]?.id || 'acc-sbi';
        setBankAccountId((prev) =>
          db.bankAccounts.some((b) => b.id === prev) ? prev : firstAccId
        );
        const secondAccId =
          db.bankAccounts.find((b) => b.id !== firstAccId)?.id || '';
        setToBankAccountId(secondAccId);
      }
      setCategoryId((prev) =>
        enabledCats.some((c) => c.id === prev)
          ? prev
          : enabledCats[0]?.id || db.categories[0]?.id || 'cat-groceries'
      );
      setSelectedHouseId((prev) =>
        db.rentalHouses.some((h) => h.id === prev) ? prev : db.rentalHouses[0]?.id || ''
      );
      setBusinessSource(db.settings.businessCategories?.[0] || 'Personal Business');
    }
  }, [isOpen, defaultTab, db, activeFamilyMember, selectedDate, canSection]);

  if (!isOpen || !db) return null;

  const activeAccounts = db.bankAccounts.filter((a) => a.accountStatus !== 'Inactive');
  const cashAccount = getCashAccount(db.bankAccounts);
  const registeredBankAccounts = getRegisteredBankAccounts(activeAccounts.length > 0 ? activeAccounts : db.bankAccounts);
  const familyMembers = db.settings.familyMembers || [];
  const expenseSelectedAccount = resolveAccountForExpense(
    db.bankAccounts,
    paymentMethod,
    isCashPaymentMethod(paymentMethod) ? cashAccount?.id : bankAccountId
  );

  const clearDupWarning = () => {
    setDuplicateWarning(null);
    setConfirmDuplicate(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setSaveError(null);

    const parsedAmt = parseFloat(amount);

    if (activeTab === 'expense') {
      if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
        setSaveError('Please enter a valid expense amount greater than ₹0.');
        return;
      }
      if (!isCashPaymentMethod(paymentMethod) && registeredBankAccounts.length === 0) {
        setSaveError('No registered bank account available. Select Cash or add a bank account.');
        return;
      }
      if (!expenseSelectedAccount) {
        setSaveError('Please select a valid payment account.');
        return;
      }
      if (!confirmDuplicate) {
        const dup = findDuplicateTransactionMatch(db, {
          kind: 'expense',
          date,
          amount: parsedAmt,
          categoryId,
          payeeOrSource: payee,
        });
        if (dup.hasDuplicate) {
          setDuplicateWarning(
            `Similar expense (${dup.matchedSummary}) already exists on this date. Click "Confirm & Save" to record anyway.`
          );
          setConfirmDuplicate(true);
          return;
        }
      }
    } else if (activeTab === 'income') {
      if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
        setSaveError('Please enter an income amount greater than ₹0.');
        return;
      }
      if (!confirmDuplicate) {
        const dup = findDuplicateTransactionMatch(db, {
          kind: 'income',
          date,
          amount: parsedAmt,
          payeeOrSource: incomeSource,
        });
        if (dup.hasDuplicate) {
          setDuplicateWarning(
            `Similar income (${dup.matchedSummary}) already exists on this date. Click "Confirm & Save" to record anyway.`
          );
          setConfirmDuplicate(true);
          return;
        }
      }
    } else if (activeTab === 'transfer') {
      if (!bankAccountId || !toBankAccountId) {
        setSaveError('Please select both From Account and To Account.');
        return;
      }
      if (bankAccountId === toBankAccountId) {
        setSaveError('From Account and To Account cannot be the same.');
        return;
      }
      if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
        setSaveError('Please enter a valid transfer amount greater than ₹0.');
        return;
      }
      if (!confirmDuplicate) {
        const dup = findDuplicateTransactionMatch(db, {
          kind: 'transfer',
          date,
          amount: parsedAmt,
          fromAccountId: bankAccountId,
          toAccountId: toBankAccountId,
        });
        if (dup.hasDuplicate) {
          setDuplicateWarning(
            `Similar transfer (${dup.matchedSummary}) already exists on this date. Click "Confirm & Save" to transfer anyway.`
          );
          setConfirmDuplicate(true);
          return;
        }
      }
    }

    submittingRef.current = true;
    setSubmitting(true);

    try {
      let ok = false;

      if (activeTab === 'expense') {
        const cat = db.categories.find((c) => c.id === categoryId);
        ok = await saveExpense({
          date,
          categoryId,
          categoryName: cat?.name || 'Household Expense',
          subcategory: subcategory.trim() || undefined,
          amount: parsedAmt,
          bankAccountId: expenseSelectedAccount!.id,
          paymentMethod,
          expenseScope: isFixed ? 'monthly' : 'daily',
          payee: payee.trim() || cat?.name || 'Expense',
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
      } else if (activeTab === 'income') {
        ok = await saveIncome({
          date,
          amount: parsedAmt,
          source: incomeSource,
          category: incomeSource,
          bankAccountId,
          paymentMethod: bankAccountId === 'acc-cash' ? 'Cash' : paymentMethod,
          description: description || incomeSource,
          receivedBy: enteredBy.trim() || undefined,
          visibility,
          ownerMemberId:
            visibility === 'personal'
              ? enteredBy.trim() || activeFamilyMember || familyMembers[0]?.name || 'Admin'
              : undefined,
          isRecurring: isRecurringIncome,
          incomeStatus,
        });
      } else if (activeTab === 'transfer') {
        ok = await saveBankTransfer({
          date,
          fromAccountId: bankAccountId,
          toAccountId: toBankAccountId,
          amount: parsedAmt,
          paymentMethod: transferMethod,
          enteredBy: enteredBy.trim() || undefined,
          visibility,
          ownerMemberId:
            visibility === 'personal'
              ? enteredBy.trim() || activeFamilyMember || familyMembers[0]?.name || 'Admin'
              : undefined,
          notes: description.trim() || notes.trim(),
        });
      } else if (activeTab === 'rent') {
        if (rentEntryMode === 'house' && db.rentalHouses.length > 0) {
          const house = db.rentalHouses.find((h) => h.id === selectedHouseId);
          if (!house) {
            setSaveError('Please select a rental house.');
            return;
          }
          const rentAmt = parseFloat(amount) || house.monthlyRent;
          ok = await recordRentalPayment(house.id, {
            amount: rentAmt,
            date,
            monthKey: date.slice(0, 7),
            bankAccountId,
            notes: description || `Rent received for ${house.name}`,
          });
        } else {
          if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
            setSaveError('Please enter a valid Rent / Lease amount greater than ₹0.');
            return;
          }
          if (!rentTitle.trim()) {
            setSaveError('Please enter a Property or Lease title.');
            return;
          }
          ok = await saveRentLeaseEntry({
            entryType: rentLeaseDirection,
            propertyName: rentTitle.trim(),
            partyName: rentParty.trim() || undefined,
            amount: parsedAmt,
            date,
            monthKey: date.slice(0, 7),
            bankAccountId,
            paymentMethod: bankAccountId === 'acc-cash' ? 'Cash' : paymentMethod,
            status:
              rentLeaseDirection === 'rent_received' || rentLeaseDirection === 'lease_received'
                ? 'received'
                : 'paid',
            description: description.trim() || undefined,
          });
        }
      } else if (activeTab === 'business') {
        const gross = parseFloat(grossSales) || 0;
        const comm = parseFloat(commission) || 0;
        const other = parseFloat(otherDeductions) || 0;
        const net = Math.max(0, gross - comm - other);
        const received = bankReceived !== '' ? parseFloat(bankReceived) || 0 : net;

        ok = await saveBusinessRecord({
          date,
          entryType: 'settlement',
          sourceName: businessSource,
          grossSales: gross,
          platformCommission: comm,
          otherExpenses: other,
          netSettlement: net,
          actualBankReceived: received,
          pendingPayout: Math.max(0, net - received),
          paymentMethod: bankAccountId === 'acc-cash' ? 'Cash' : paymentMethod,
          settlementDate: date,
          bankAccountId,
          notes: description || `${businessSource} settlement`,
        });
      }

      if (!ok) {
        setSaveError(actionError || 'Unable to save record. Please check inputs and try again.');
        return;
      }

      setSuccess(true);
      setTimeout(() => {
        setSuccess(false);
        setAmount('');
        setDescription('');
        setPayee('');
        setSubcategory('');
        setNotes('');
        setGrossSales('');
        setCommission('');
        setOtherDeductions('');
        setBankReceived('');
        clearDupWarning();
        onClose();
      }, 500);
    } catch (err: any) {
      setSaveError(err?.message || 'Unexpected error while saving.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const mods = db.settings.modules || {};
  const availableTabs = [
    {
      id: 'expense' as const,
      label: 'Expense',
      icon: ArrowDownRight,
      activeClass: 'bg-white text-rose-700 shadow-xs',
      visible: canSection('expenses', 'add'),
    },
    {
      id: 'income' as const,
      label: 'Income',
      icon: ArrowUpRight,
      activeClass: 'bg-white text-[#047857] shadow-xs',
      visible: mods.credits !== false && canSection('income', 'add'),
    },
    {
      id: 'transfer' as const,
      label: 'Transfer',
      icon: ArrowLeftRight,
      activeClass: 'bg-white text-indigo-700 shadow-xs',
      visible: mods.bankAccounts !== false && canSection('bankAccounts', 'add'),
    },
    {
      id: 'rent' as const,
      label: 'Rent',
      icon: Home,
      activeClass: 'bg-white text-[#064E3B] shadow-xs',
      visible: mods.rentalHouses !== false && canSection('rentalHouses', 'add'),
    },
    {
      id: 'business' as const,
      label: 'Business',
      icon: Briefcase,
      activeClass: 'bg-white text-amber-700 shadow-xs',
      visible: mods.business !== false && canSection('business', 'add'),
    },
  ].filter((t) => t.visible);

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick Record Entry"
      className="fixed inset-0 z-[110] flex items-start justify-center bg-slate-950/60 p-3 pt-4 sm:p-5 sm:pt-10 backdrop-blur-xs overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-2xl sm:rounded-3xl aurora-glass-card border border-[#D1FAE5]/80 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)] sm:max-h-[85vh] animate-modal-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with quick switch tabs */}
        <div className="p-4 border-b border-[#E5E7EB] bg-gradient-to-r from-[#ECFDF5]/80 via-[#FBF9F5] to-[#ECFEFF]/75 shrink-0">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-base font-extrabold font-display text-[#064E3B]">
              Quick Record Entry
            </h3>
            <button
              onClick={onClose}
              aria-label="Close quick add modal"
              className="rounded-full p-1.5 text-slate-400 hover:bg-slate-200 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div
            className="grid gap-1 bg-[#E5E7EB]/60 p-1 rounded-xl"
            style={{ gridTemplateColumns: `repeat(${Math.max(1, availableTabs.length)}, minmax(0, 1fr))` }}
          >
            {availableTabs.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`quick-add-tab-${t.id}`}
                  onClick={() => {
                    setActiveTab(t.id);
                    clearDupWarning();
                    setSaveError(null);
                  }}
                  className={`flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition ${
                    activeTab === t.id ? t.activeClass : 'text-slate-600 hover:text-[#064E3B]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Form Body */}
        <form id="quick-add-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {saveError && (
            <div
              role="alert"
              className="flex items-center gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700"
            >
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span>{saveError}</span>
            </div>
          )}

          {duplicateWarning && (
            <div
              role="status"
              className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs font-semibold text-amber-900"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <span>{duplicateWarning}</span>
            </div>
          )}

          {/* TAB 1: HOUSEHOLD EXPENSE */}
          {activeTab === 'expense' && (
            <>
              <ExpenseCategorySelector
                categories={db.categories}
                value={categoryId}
                onChange={(id) => {
                  setCategoryId(id);
                  clearDupWarning();
                }}
                onSaveCategory={saveCategory}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Shop / Vendor Name
                  </label>
                  <input
                    type="text"
                    value={payee}
                    onChange={(e) => {
                      setPayee(e.target.value);
                      clearDupWarning();
                    }}
                    placeholder="e.g. SLV Bakery, Nandini Milk"
                    required
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-red-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Subcategory (Optional)
                  </label>
                  <input
                    type="text"
                    value={subcategory}
                    onChange={(e) => setSubcategory(e.target.value)}
                    placeholder="e.g. Vegetables, Milk, Medicines"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-red-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Expense Description
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Weekly vegetables, school bus fee"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-red-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Amount (₹)</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0.01"
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        clearDupWarning();
                      }}
                      placeholder="e.g. 1500"
                      required
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-red-600 focus:border-red-500 focus:outline-none"
                    />
                    <AmountCalculator
                      currentAmount={amount}
                      onApply={(val) => {
                        setAmount(val);
                        clearDupWarning();
                      }}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Date</label>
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

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  Payment Method
                </label>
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
                        onClick={() => {
                          setPaymentMethod(method);
                          if (method !== 'Cash' && !registeredBankAccounts.some((b) => b.id === bankAccountId) && registeredBankAccounts[0]) {
                            setBankAccountId(registeredBankAccounts[0].id);
                          }
                        }}
                        className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 px-2 text-xs font-bold transition ${
                          selected
                            ? 'border-red-500 bg-red-50 text-red-700 shadow-2xs'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{method}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {isCashPaymentMethod(paymentMethod) ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-emerald-900">
                      {cashAccount?.name || 'Cash in Hand'}
                    </p>
                    <p className="text-[11px] text-emerald-700">
                      Deducts from Cash balance only
                    </p>
                  </div>
                  <span className="text-xs sm:text-sm font-black text-emerald-900 tabular-nums">
                    Avl: {formatINR(cashAccount?.currentBalance ?? 0)}
                  </span>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-slate-600">
                      {paymentMethod === 'UPI' ? 'Linked Bank Account (UPI)' : 'Select Bank Account'}
                    </label>
                    {expenseSelectedAccount && (
                      <span className="text-[11px] font-bold text-emerald-700 tabular-nums">
                        Available: {formatINR(expenseSelectedAccount.currentBalance)}
                      </span>
                    )}
                  </div>
                  <select
                    value={expenseSelectedAccount?.id || ''}
                    onChange={(e) => setBankAccountId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-red-500 focus:outline-none"
                  >
                    {registeredBankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.nickname || b.name} {b.accountNumberMask ? `(${b.accountNumberMask})` : ''} — Avl:{' '}
                        {formatINR(b.currentBalance)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Entered By
                  </label>
                  <select
                    value={enteredBy}
                    onChange={(e) => setEnteredBy(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm font-medium focus:border-red-500 focus:outline-none"
                  >
                    <option value="">Default Member</option>
                    {familyMembers.map((m) => (
                      <option key={m.id} value={m.name}>
                        {m.name}{m.role ? ` (${m.role})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Optional Notes
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Bill ref or remarks"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-red-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-4 text-xs font-medium text-slate-600 pt-1">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="status"
                    checked={paymentStatus === 'paid'}
                    onChange={() => setPaymentStatus('paid')}
                    className="text-emerald-600"
                  />
                  <span>Paid Now</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="status"
                    checked={paymentStatus === 'pending'}
                    onChange={() => setPaymentStatus('pending')}
                    className="text-amber-600"
                  />
                  <span>Pending / Due Later</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer ml-auto">
                  <input
                    type="checkbox"
                    checked={isFixed}
                    onChange={(e) => setIsFixed(e.target.checked)}
                    className="text-emerald-600 rounded"
                  />
                  <span>Fixed Monthly</span>
                </label>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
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
            </>
          )}

          {/* TAB 2: FAMILY INCOME */}
          {activeTab === 'income' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Income Source
                  </label>
                  <select
                    value={incomeSource}
                    onChange={(e) => {
                      setIncomeSource(e.target.value);
                      clearDupWarning();
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium focus:border-emerald-500 focus:outline-none"
                  >
                    {INCOME_SOURCE_OPTIONS.map((src) => (
                      <option key={src} value={src}>
                        {src}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Received By
                  </label>
                  <select
                    value={enteredBy}
                    onChange={(e) => setEnteredBy(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="">Default Member</option>
                    {familyMembers.map((m) => (
                      <option key={m.id} value={m.name}>
                        {m.name}{m.role ? ` (${m.role})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Amount (₹)</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        clearDupWarning();
                      }}
                      placeholder="e.g. 50000"
                      required
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-emerald-600 focus:border-emerald-500 focus:outline-none"
                    />
                    <AmountCalculator
                      currentAmount={amount}
                      onApply={(val) => {
                        setAmount(val);
                        clearDupWarning();
                      }}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Date</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => {
                      setDate(e.target.value);
                      clearDupWarning();
                    }}
                    required
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700">
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="quickIncomeStatus"
                      checked={incomeStatus === 'received'}
                      onChange={() => setIncomeStatus('received')}
                      className="text-emerald-600"
                    />
                    <span className="text-emerald-800">Received Now (Adds to Bank)</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="quickIncomeStatus"
                      checked={incomeStatus === 'expected'}
                      onChange={() => setIncomeStatus('expected')}
                      className="text-amber-600"
                    />
                    <span className="text-amber-800">Expected</span>
                  </label>
                </div>

                <label className="flex items-center gap-1.5 cursor-pointer text-slate-600">
                  <input
                    type="checkbox"
                    checked={isRecurringIncome}
                    onChange={(e) => setIsRecurringIncome(e.target.checked)}
                    className="rounded text-emerald-600"
                  />
                  <span>Recurring Monthly</span>
                </label>
              </div>

              {incomeStatus === 'expected' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800">
                  Expected income is tracked as planned earnings and will NOT add to Bank balance until you mark it Received.
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {incomeStatus === 'expected' ? 'Target Bank Account' : 'Deposited Into Bank Account'}
                </label>
                <select
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  {(activeAccounts.length > 0 ? activeAccounts : db.bankAccounts).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nickname || b.name} (Bal: {formatINR(b.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Description / Notes</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Salary credited for the month"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </>
          )}

          {/* TAB 3: INTERNAL BANK / CASH TRANSFER */}
          {activeTab === 'transfer' && (
            <>
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs font-medium text-indigo-900">
                Self-transfer only — moves funds between your accounts and is never counted as Income or Expense.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">From Account (-)</label>
                  <select
                    value={bankAccountId}
                    onChange={(e) => {
                      const nextFrom = e.target.value;
                      setBankAccountId(nextFrom);
                      if (nextFrom === toBankAccountId) {
                        const alt = activeAccounts.find((a) => a.id !== nextFrom)?.id || '';
                        setToBankAccountId(alt);
                      }
                      clearDupWarning();
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold focus:border-indigo-500 focus:outline-none"
                  >
                    {(activeAccounts.length > 0 ? activeAccounts : db.bankAccounts).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.nickname || b.name} ({formatINR(b.currentBalance)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">To Account (+)</label>
                  <select
                    value={toBankAccountId}
                    onChange={(e) => {
                      setToBankAccountId(e.target.value);
                      clearDupWarning();
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold focus:border-indigo-500 focus:outline-none"
                  >
                    {(activeAccounts.length > 0 ? activeAccounts : db.bankAccounts)
                      .filter((b) => b.id !== bankAccountId)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.nickname || b.name} ({formatINR(b.currentBalance)})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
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
                        clearDupWarning();
                      }}
                      placeholder="e.g. 5000"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-indigo-700 focus:border-indigo-500 focus:outline-none"
                    />
                    <AmountCalculator
                      currentAmount={amount}
                      onApply={(val) => {
                        setAmount(val);
                        clearDupWarning();
                      }}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Transfer Date</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => {
                      setDate(e.target.value);
                      clearDupWarning();
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Transfer Method</label>
                  <select
                    value={transferMethod}
                    onChange={(e) => setTransferMethod(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium focus:border-indigo-500 focus:outline-none"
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
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="">Default Member</option>
                    {familyMembers.map((m) => (
                      <option key={m.id} value={m.name}>
                        {m.name}{m.role ? ` (${m.role})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional reference or ATM withdrawal note"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </>
          )}

          {/* TAB 4: RENT & LEASE */}
          {activeTab === 'rent' && (
            <>
              {db.rentalHouses.length > 0 && (
                <div className="grid grid-cols-2 rounded-xl bg-[#FBF9F5] border border-[#E5E7EB] p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => setRentEntryMode('ledger')}
                    className={`py-1.5 rounded-lg text-xs font-bold transition ${
                      rentEntryMode === 'ledger'
                        ? 'bg-white text-[#064E3B] shadow-2xs border border-[#E5E7EB]'
                        : 'text-slate-500'
                    }`}
                  >
                    Rent &amp; Lease Entry
                  </button>
                  <button
                    type="button"
                    onClick={() => setRentEntryMode('house')}
                    className={`py-1.5 rounded-lg text-xs font-bold transition ${
                      rentEntryMode === 'house'
                        ? 'bg-white text-[#064E3B] shadow-2xs border border-[#E5E7EB]'
                        : 'text-slate-500'
                    }`}
                  >
                    Rental House Collection
                  </button>
                </div>
              )}

              {rentEntryMode === 'house' && db.rentalHouses.length > 0 ? (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Select Rental House
                    </label>
                    <select
                      value={selectedHouseId}
                      onChange={(e) => {
                        setSelectedHouseId(e.target.value);
                        const h = db.rentalHouses.find((x) => x.id === e.target.value);
                        if (h) setAmount(h.monthlyRent.toString());
                      }}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium focus:border-[#047857] focus:outline-none"
                    >
                      {db.rentalHouses.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name} — {h.tenantName} ({formatINR(h.monthlyRent)}/mo)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Rent Collected (₹)</label>
                      <input
                        type="number"
                        step="1"
                        min="1"
                        value={amount || db.rentalHouses.find((h) => h.id === selectedHouseId)?.monthlyRent || ''}
                        onChange={(e) => setAmount(e.target.value)}
                        required
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-[#047857] tabular-nums focus:border-[#047857] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Collection Date</label>
                      <input
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        required
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#047857] focus:outline-none"
                      />
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      { id: 'rent_paid' as const, label: 'Rent Paid' },
                      { id: 'rent_received' as const, label: 'Rent Received' },
                      { id: 'lease_paid' as const, label: 'Lease Paid' },
                      { id: 'lease_received' as const, label: 'Lease Received' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRentLeaseDirection(opt.id)}
                        className={`rounded-xl border py-2 px-3 text-xs font-bold transition ${
                          rentLeaseDirection === opt.id
                            ? 'border-[#047857] bg-[#ECFDF5] text-[#064E3B]'
                            : 'border-[#E5E7EB] bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Property / Title</label>
                      <input
                        type="text"
                        required
                        value={rentTitle}
                        onChange={(e) => setRentTitle(e.target.value)}
                        placeholder="e.g. Home Rent, Shop Lease"
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-[#047857] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Tenant / Owner Name</label>
                      <input
                        type="text"
                        value={rentParty}
                        onChange={(e) => setRentParty(e.target.value)}
                        placeholder="Optional"
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-[#047857] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Amount (₹)</label>
                      <input
                        type="number"
                        step="1"
                        min="1"
                        required
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="e.g. 15000"
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-bold text-[#064E3B] tabular-nums focus:border-[#047857] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Date</label>
                      <input
                        type="date"
                        required
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-[#047857] focus:outline-none"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {rentEntryMode === 'ledger' && (rentLeaseDirection === 'rent_paid' || rentLeaseDirection === 'lease_paid')
                    ? 'Paid From Account'
                    : 'Deposited Into Account'}
                </label>
                <select
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-[#047857] focus:outline-none"
                >
                  {db.bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nickname || b.name} (Bal: {formatINR(b.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {/* TAB 5: BUSINESS SETTLEMENT */}
          {activeTab === 'business' && (
            <>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Business Category
                </label>
                <select
                  value={businessSource}
                  onChange={(e) => setBusinessSource(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-medium focus:border-[#047857] focus:outline-none"
                >
                  {(db.settings.businessCategories && db.settings.businessCategories.length > 0
                    ? db.settings.businessCategories
                    : ['Personal Business']
                  ).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Gross Sales (₹)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={grossSales}
                    onChange={(e) => setGrossSales(e.target.value)}
                    placeholder="e.g. 20000"
                    required
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Commission / Deductions (₹)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={commission}
                    onChange={(e) => setCommission(e.target.value)}
                    placeholder="e.g. 4000"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm text-red-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Actual Bank Received (₹)</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={bankReceived}
                    onChange={(e) => setBankReceived(e.target.value)}
                    placeholder="If settled in bank"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold text-emerald-600 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Settlement Date</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Bank Account Receiving Money
                </label>
                <select
                  value={bankAccountId}
                  onChange={(e) => setBankAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                >
                  {db.bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} (Bal: {formatINR(b.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}
        </form>

        {/* Sticky Footer */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-1/3 rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="quick-add-form"
            disabled={submitting || success}
            className={`w-2/3 flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold text-white shadow transition ${
              success
                ? 'bg-emerald-600'
                : activeTab === 'expense'
                ? 'bg-red-600 hover:bg-red-700'
                : activeTab === 'income'
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : activeTab === 'transfer'
                ? 'bg-indigo-600 hover:bg-indigo-700'
                : activeTab === 'rent'
                ? 'bg-blue-600 hover:bg-blue-700'
                : 'bg-purple-600 hover:bg-purple-700'
            }`}
          >
            {success ? (
              <>
                <Check className="w-5 h-5" /> Saved!
              </>
            ) : submitting ? (
              'Saving Record...'
            ) : confirmDuplicate ? (
              <>
                <AlertTriangle className="w-4 h-4" /> Confirm &amp; Save
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" /> Save {activeTab.toUpperCase()} Record
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
