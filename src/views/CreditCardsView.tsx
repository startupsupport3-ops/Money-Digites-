import React, { useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { CreditCardRecord } from '../types/finance';
import { formatINR } from '../utils/finance';
import { getISTDateString, formatISTDateLabel } from '../utils/dateIST';
import { AmountCalculator } from '../components/AmountCalculator';
import {
  CreditCard,
  Plus,
  CheckCircle2,
  Receipt,
  ShieldCheck,
  Trash2,
  X,
  AlertCircle,
} from 'lucide-react';

export const CreditCardsView: React.FC = () => {
  const {
    db,
    canSection,
    saveCreditCard,
    deleteCreditCard,
    saveCreditCardTransaction,
    deleteCreditCardTransaction,
    payCreditCardBill,
    isRecordVisible,
    actionError,
  } = useFinance();
  const canAddCards = canSection('bankAccounts', 'add');
  const canEditCards = canSection('bankAccounts', 'edit');
  const canDeleteCards = canSection('bankAccounts', 'delete');

  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCardRecord | null>(null);
  const [txModalCardId, setTxModalCardId] = useState<string | null>(null);
  const [payModalCardId, setPayModalCardId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ type: 'card' | 'tx'; id: string; label: string } | null>(null);
  const [adminPassword, setAdminPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  // Add/Edit Card state (last4 strictly 4 digits only!)
  const [cardName, setCardName] = useState('');
  const [issuerBank, setIssuerBank] = useState('');
  const [last4, setLast4] = useState('');
  const [creditLimit, setCreditLimit] = useState('');
  const [openingOutstanding, setOpeningOutstanding] = useState('');
  const [billingCycleDay, setBillingCycleDay] = useState('5');
  const [paymentDueDay, setPaymentDueDay] = useState('22');
  const [rewardPoints, setRewardPoints] = useState('0');
  const [defaultBankAccountId, setDefaultBankAccountId] = useState('');

  // Spend Tx state
  const [txDate, setTxDate] = useState(getISTDateString());
  const [txMerchant, setTxMerchant] = useState('');
  const [txCategoryId, setTxCategoryId] = useState('cat-groceries');
  const [txAmount, setTxAmount] = useState('');
  const [txDescription, setTxDescription] = useState('');

  // Pay Bill state
  const [payDate, setPayDate] = useState(getISTDateString());
  const [payAmount, setPayAmount] = useState('');
  const [payBankAccountId, setPayBankAccountId] = useState('');
  const [payMethod, setPayMethod] = useState('UPI');
  const [payNotes, setPayNotes] = useState('');

  useBackOverlay(cardModalOpen, () => setCardModalOpen(false));
  useBackOverlay(Boolean(txModalCardId), () => setTxModalCardId(null));
  useBackOverlay(Boolean(payModalCardId), () => setPayModalCardId(null));
  useBackOverlay(Boolean(deleteTarget), () => {
    setDeleteTarget(null);
    setAdminPassword('');
  });

  if (!db) return null;

  const cards = useMemo(
    () => (db.creditCards || []).filter((c) => isRecordVisible(c)),
    [db.creditCards, isRecordVisible]
  );
  const transactions = useMemo(
    () =>
      [...(db.creditCardTransactions || [])]
        .filter((t) => isRecordVisible(t))
        .sort((a, b) => b.date.localeCompare(a.date)),
    [db.creditCardTransactions, isRecordVisible]
  );
  const payments = useMemo(
    () => [...(db.creditCardPayments || [])].sort((a, b) => b.date.localeCompare(a.date)),
    [db.creditCardPayments]
  );

  const bankAccounts = (db.bankAccounts || []).filter(
    (b) => b.accountType !== 'cash' && b.id !== 'acc-cash' && b.accountStatus !== 'Inactive'
  );

  const totalLimit = cards.reduce((s, c) => s + Number(c.creditLimit || 0), 0);
  const totalOutstanding = cards.reduce((s, c) => s + Math.max(0, Number(c.currentOutstanding || 0)), 0);
  const totalAvailable = Math.max(0, totalLimit - totalOutstanding);

  const openAddCard = (card?: CreditCardRecord) => {
    setLocalError(null);
    if (card) {
      setEditingCard(card);
      setCardName(card.cardName);
      setIssuerBank(card.issuerBank);
      setLast4(card.last4);
      setCreditLimit(String(card.creditLimit));
      setOpeningOutstanding(String(card.currentOutstanding));
      setBillingCycleDay(String(card.billingCycleDay || 5));
      setPaymentDueDay(String(card.paymentDueDay || 22));
      setRewardPoints(String(card.rewardPoints || 0));
      setDefaultBankAccountId(card.defaultBankAccountId || bankAccounts[0]?.id || '');
    } else {
      setEditingCard(null);
      setCardName('');
      setIssuerBank('');
      setLast4('');
      setCreditLimit('');
      setOpeningOutstanding('0');
      setBillingCycleDay('5');
      setPaymentDueDay('22');
      setRewardPoints('0');
      setDefaultBankAccountId(bankAccounts[0]?.id || '');
    }
    setCardModalOpen(true);
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const digitsOnly = last4.replace(/\D/g, '');
    if (digitsOnly.length !== 4) {
      setLocalError('Enter strictly the last 4 digits only (never enter full card numbers or CVV).');
      return;
    }
    const ok = await saveCreditCard({
      ...(editingCard ? { id: editingCard.id } : {}),
      cardName: cardName.trim(),
      issuerBank: issuerBank.trim(),
      last4: digitsOnly,
      creditLimit: Number(creditLimit || 0),
      currentOutstanding: Number(openingOutstanding || 0),
      billingCycleDay: Math.min(28, Math.max(1, Number(billingCycleDay || 5))),
      paymentDueDay: Math.min(28, Math.max(1, Number(paymentDueDay || 22))),
      rewardPoints: Number(rewardPoints || 0),
      defaultBankAccountId: defaultBankAccountId || undefined,
      status: 'active',
    });
    if (!ok) {
      setLocalError(actionError || 'Unable to save credit card.');
      return;
    }
    setCardModalOpen(false);
  };

  const handleSaveCardTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txModalCardId) return;
    setLocalError(null);
    const amt = Number(txAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setLocalError('Enter a valid spend amount greater than ₹0.');
      return;
    }
    const cat = db.categories.find((c) => c.id === txCategoryId);
    const ok = await saveCreditCardTransaction({
      cardId: txModalCardId,
      date: txDate,
      amount: amt,
      categoryId: txCategoryId,
      categoryName: cat?.name || 'Shopping',
      merchant: txMerchant.trim() || 'Card Purchase',
      description: txDescription.trim(),
    });
    if (!ok) {
      setLocalError(actionError || 'Unable to log card spend.');
      return;
    }
    setTxModalCardId(null);
    setTxMerchant('');
    setTxAmount('');
    setTxDescription('');
  };

  const handlePayBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalCardId) return;
    setLocalError(null);
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0 || !payBankAccountId) {
      setLocalError('Enter a valid payment amount and select a bank account.');
      return;
    }
    const ok = await payCreditCardBill(payModalCardId, {
      amount: amt,
      bankAccountId: payBankAccountId,
      date: payDate,
      paymentMethod: payMethod,
      notes: payNotes.trim(),
    });
    if (!ok) {
      setLocalError(actionError || 'Unable to pay card bill.');
      return;
    }
    setPayModalCardId(null);
    setPayAmount('');
    setPayNotes('');
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    const res =
      deleteTarget.type === 'card'
        ? await deleteCreditCard(deleteTarget.id, adminPassword)
        : await deleteCreditCardTransaction(deleteTarget.id, adminPassword);
    if (!res.success) {
      setLocalError(res.error || 'Delete failed.');
      return;
    }
    setDeleteTarget(null);
    setAdminPassword('');
  };

  return (
    <div className="space-y-6">
      <div className="luxury-hero-emerald rounded-3xl p-5 sm:p-7 text-white shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
            Credit Management
          </span>
          <h2 className="text-xl sm:text-2xl font-extrabold font-display text-white flex items-center gap-2 mt-0.5">
            <CreditCard className="w-6 h-6 text-[#D4AF37]" />
            <span>Credit Cards &amp; Bill Settlements</span>
          </h2>
          <p className="text-xs sm:text-sm text-emerald-100/90 mt-1">
            Track card spending without deducting bank balance until bill payment (zero double counting). Store last 4 digits only.
          </p>
        </div>

        {canAddCards && (
          <button
            type="button"
            onClick={() => openAddCard()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#D4AF37] px-4 py-2.5 text-xs sm:text-sm font-bold text-[#064E3B] shadow-sm hover:bg-[#c59f2c] whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Credit Card</span>
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Total Card Outstanding</p>
          <p className="text-2xl font-black text-rose-700 tabular-nums mt-1">{formatINR(totalOutstanding)}</p>
        </div>
        <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Available Credit Limit</p>
          <p className="text-2xl font-black text-[#047857] tabular-nums mt-1">{formatINR(totalAvailable)}</p>
        </div>
        <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Combined Limit</p>
          <p className="text-2xl font-black text-[#064E3B] tabular-nums mt-1">{formatINR(totalLimit)}</p>
        </div>
      </div>

      {/* Cards Grid */}
      {cards.length === 0 ? (
        <div className="rounded-2xl aurora-glass-card p-8 text-center space-y-2">
          <ShieldCheck className="w-8 h-8 text-indigo-500 mx-auto" />
          <p className="text-sm font-bold text-slate-800">No Credit Cards Added Yet</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Add your card nickname, bank, and last 4 digits to record swipes, monitor utilization, and settle monthly bills cleanly.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {cards.map((card) => {
            const limit = Math.max(1, Number(card.creditLimit || 1));
            const out = Math.max(0, Number(card.currentOutstanding || 0));
            const utilPct = Math.min(100, Math.round((out / limit) * 100));
            return (
              <div
                key={card.id}
                className="rounded-2xl aurora-glass-card aurora-interactive p-5 space-y-4 shadow-2xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-indigo-700">
                      {card.issuerBank} · •••• {card.last4}
                    </p>
                    <h3 className="text-base font-extrabold text-slate-900 mt-0.5">{card.cardName}</h3>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Cycle Day {card.billingCycleDay} · Due Day {card.paymentDueDay} · Points: {Number(card.rewardPoints || 0).toLocaleString('en-IN')}
                    </p>
                  </div>
                  {(canEditCards || canDeleteCards) && (
                    <div className="flex items-center gap-1">
                      {canEditCards && (
                        <button
                          type="button"
                          onClick={() => openAddCard(card)}
                          className="rounded-lg border border-[#E5E7EB] px-2.5 py-1 text-xs font-bold text-[#064E3B] hover:bg-emerald-50"
                        >
                          Edit
                        </button>
                      )}
                      {canDeleteCards && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ type: 'card', id: card.id, label: card.cardName })}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          aria-label="Delete card"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-slate-600">
                      Outstanding: <strong className="text-red-600 tabular-nums">{formatINR(out)}</strong>
                    </span>
                    <span className="font-semibold text-slate-500 tabular-nums">
                      Limit: {formatINR(card.creditLimit)} ({utilPct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full aurora-bar-animate ${
                        utilPct >= 75
                          ? 'bg-gradient-to-r from-rose-500 to-red-600'
                          : utilPct >= 35
                            ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                            : 'bg-gradient-to-r from-[#047857] to-[#0D9488]'
                      }`}
                      style={{ width: `${utilPct}%` }}
                    />
                  </div>
                </div>

                {canAddCards && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setLocalError(null);
                        setTxDate(getISTDateString());
                        setTxModalCardId(card.id);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white py-2 text-xs font-bold text-[#064E3B] hover:bg-[#FBF9F5]"
                    >
                      <Receipt className="w-3.5 h-3.5 text-[#047857]" />
                      <span>Log Spend</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLocalError(null);
                        setPayDate(getISTDateString());
                        setPayAmount(out > 0 ? String(out) : '');
                        setPayBankAccountId(card.defaultBankAccountId || bankAccounts[0]?.id || '');
                        setPayModalCardId(card.id);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#047857] py-2 text-xs font-bold text-white hover:bg-[#064E3B]"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Pay Bill</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Recent Card Transactions & Bill Payments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl aurora-glass-card p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900">Card Swipes &amp; Purchases ({transactions.length})</h3>
          {transactions.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No credit card purchases logged yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {transactions.slice(0, 20).map((tx) => {
                const card = cards.find((c) => c.id === tx.cardId);
                return (
                  <div key={tx.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{tx.merchant}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {formatISTDateLabel(tx.date)} · {card?.cardName || 'Card'} · {tx.categoryName}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-extrabold text-red-600 tabular-nums">{formatINR(tx.amount)}</span>
                      {canDeleteCards && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget({ type: 'tx', id: tx.id, label: tx.merchant })}
                          className="text-slate-400 hover:text-red-600 p-1"
                          aria-label="Delete transaction"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl aurora-glass-card p-5 space-y-3">
          <h3 className="text-sm font-extrabold text-slate-900">Bill Settlements ({payments.length})</h3>
          {payments.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">No bill settlements recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {payments.slice(0, 20).map((pay) => {
                const card = cards.find((c) => c.id === pay.cardId);
                const bank = db.bankAccounts.find((b) => b.id === pay.bankAccountId);
                return (
                  <div key={pay.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{card?.cardName || 'Credit Card Bill'}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {formatISTDateLabel(pay.date)} · Paid from {bank?.name || 'Bank'}
                      </p>
                    </div>
                    <span className="font-extrabold text-emerald-700 tabular-nums shrink-0">
                      {formatINR(pay.amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Add/Edit Card Modal */}
      {cardModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingCard ? 'Edit Credit Card' : 'Add Credit Card'}
              </h3>
              <button type="button" onClick={() => setCardModalOpen(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            {localError && (
              <div className="rounded-xl bg-red-50 border border-red-200 p-2.5 text-xs font-semibold text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{localError}</span>
              </div>
            )}
            <form onSubmit={handleSaveCard} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Card Name</label>
                  <input
                    required
                    value={cardName}
                    onChange={(e) => setCardName(e.target.value)}
                    placeholder="e.g. HDFC Millennia"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Issuer Bank</label>
                  <input
                    required
                    value={issuerBank}
                    onChange={(e) => setIssuerBank(e.target.value)}
                    placeholder="e.g. HDFC Bank"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Last 4 Digits</label>
                  <input
                    required
                    maxLength={4}
                    value={last4}
                    onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="4821"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Limit (₹)</label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={creditLimit}
                    onChange={(e) => setCreditLimit(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Outstanding (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={openingOutstanding}
                    onChange={(e) => setOpeningOutstanding(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Cycle Day</label>
                  <input
                    type="number"
                    min="1"
                    max="28"
                    value={billingCycleDay}
                    onChange={(e) => setBillingCycleDay(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Due Day</label>
                  <input
                    type="number"
                    min="1"
                    max="28"
                    value={paymentDueDay}
                    onChange={(e) => setPaymentDueDay(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Reward Pts</label>
                  <input
                    type="number"
                    min="0"
                    value={rewardPoints}
                    onChange={(e) => setRewardPoints(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Default Payment Bank</label>
                <select
                  value={defaultBankAccountId}
                  onChange={(e) => setDefaultBankAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select on payment</option>
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({formatINR(b.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCardModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-indigo-600 px-4 py-2 font-bold text-white hover:bg-indigo-700"
                >
                  Save Card
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Log Card Spend Modal */}
      {txModalCardId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">Log Credit Card Spend</h3>
              <button type="button" onClick={() => setTxModalCardId(null)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl bg-indigo-50 border border-indigo-200 p-3 text-xs text-indigo-900">
              Bank balance stays untouched now and only deducts when you click <strong>Pay Bill</strong>, avoiding double counting.
            </div>
            {localError && <p className="text-xs font-bold text-red-600">{localError}</p>}
            <form onSubmit={handleSaveCardTx} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Merchant</label>
                  <input
                    required
                    value={txMerchant}
                    onChange={(e) => setTxMerchant(e.target.value)}
                    placeholder="e.g. Amazon, Petrol"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Category</label>
                  <select
                    value={txCategoryId}
                    onChange={(e) => setTxCategoryId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    {db.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount (₹)</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      required
                      value={txAmount}
                      onChange={(e) => setTxAmount(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-red-600"
                    />
                    <AmountCalculator currentAmount={txAmount} onApply={setTxAmount} />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Notes</label>
                <input
                  value={txDescription}
                  onChange={(e) => setTxDescription(e.target.value)}
                  placeholder="Optional details"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTxModalCardId(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-indigo-600 px-4 py-2 font-bold text-white hover:bg-indigo-700"
                >
                  Record Swipe
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pay Bill Modal */}
      {payModalCardId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">Settle Credit Card Bill</h3>
              <button type="button" onClick={() => setPayModalCardId(null)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            {localError && <p className="text-xs font-bold text-red-600">{localError}</p>}
            <form onSubmit={handlePayBill} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Pay From Bank Account</label>
                <select
                  required
                  value={payBankAccountId}
                  onChange={(e) => setPayBankAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} — Avl: {formatINR(b.currentBalance)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Amount (₹)</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      required
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-emerald-700"
                    />
                    <AmountCalculator currentAmount={payAmount} onApply={setPayAmount} />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Date</label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Method</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="UPI">UPI</option>
                    <option value="NetBanking">NetBanking / NEFT</option>
                    <option value="Auto-Debit">Auto-Debit</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Notes</label>
                  <input
                    value={payNotes}
                    onChange={(e) => setPayNotes(e.target.value)}
                    placeholder="Ref no."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayModalCardId(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700"
                >
                  Pay Bill &amp; Update Balance
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">Confirm Delete</h3>
            <p className="text-xs text-slate-600">
              Delete <strong>{deleteTarget.label}</strong>? Enter Admin password to confirm.
            </p>
            {localError && <p className="text-xs font-bold text-red-600">{localError}</p>}
            <form onSubmit={handleConfirmDelete} className="space-y-3">
              <input
                type="password"
                required
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Admin password"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDeleteTarget(null);
                    setAdminPassword('');
                  }}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white"
                >
                  Delete
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
