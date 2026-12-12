import React, { useEffect, useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { formatINR } from '../utils/finance';
import { formatISTMonthLabel, getISTDateString, shiftYearMonth } from '../utils/dateIST';
import {
  EXPENSE_PAYMENT_METHODS,
  getCashAccount,
  getRegisteredBankAccounts,
  isCashPaymentMethod,
  resolveAccountForExpense,
} from '../utils/expenseHelpers';
import {
  buildMonthDueDate,
  getHouseRentConfig,
  getHouseRentHistory,
  getHouseRentMonthState,
} from '../utils/houseRentBescom';
import { clearCycleNotified } from '../utils/reminderNotifications';
import {
  AlertCircle,
  BellOff,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Edit2,
  Home,
  PauseCircle,
  PlayCircle,
  Smartphone,
  Wallet,
} from 'lucide-react';

interface HouseRentTrackerPanelProps {
  onOpenNotificationSettings?: () => void;
}

export const HouseRentTrackerPanel: React.FC<HouseRentTrackerPanelProps> = ({
  onOpenNotificationSettings,
}) => {
  const {
    db,
    accountMode,
    firebaseUser,
    selectedMonth,
    saveHouseRentMonth,
    actionError,
  } = useFinance();

  const [monthKey, setMonthKey] = useState(selectedMonth);
  const [amountInput, setAmountInput] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [status, setStatus] = useState<'paid' | 'pending'>('pending');
  const [paymentMethod, setPaymentMethod] = useState<string>('Bank Account');
  const [bankAccountId, setBankAccountId] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState<string>(getISTDateString());
  const [notes, setNotes] = useState('');
  const [frequency, setFrequency] = useState<'this_month' | 'monthly'>('monthly');
  const [paused, setPaused] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    message: string;
    accountName: string;
    balanceAfter?: number;
  } | null>(null);

  const namespace =
    accountMode === 'firebase_user' ? firebaseUser?.uid || 'firebase' : 'admin';

  const currentMonthState = useMemo(() => {
    if (!db) return null;
    return getHouseRentMonthState(db, monthKey);
  }, [db, monthKey]);

  const history = useMemo(() => {
    if (!db) return [];
    return getHouseRentHistory(db);
  }, [db]);

  const cashAccount = useMemo(
    () => (db ? getCashAccount(db.bankAccounts) : undefined),
    [db]
  );
  const registeredBankAccounts = useMemo(
    () => (db ? getRegisteredBankAccounts(db.bankAccounts) : []),
    [db]
  );
  const rentConfig = useMemo(() => (db ? getHouseRentConfig(db) : null), [db]);

  useEffect(() => {
    if (!currentMonthState) return;
    const suggestedAmount =
      currentMonthState.amount > 0
        ? currentMonthState.amount
        : !currentMonthState.hasMonthRecord && (rentConfig?.defaultAmount || 0) > 0
          ? rentConfig!.defaultAmount
          : 0;
    setAmountInput(suggestedAmount > 0 ? String(suggestedAmount) : '');
    setDueDate(currentMonthState.dueDate);
    setStatus(currentMonthState.status);
    setPaymentMethod(currentMonthState.paymentMethod || 'Bank Account');
    setBankAccountId(currentMonthState.bankAccountId || registeredBankAccounts[0]?.id || '');
    setPaymentDate(currentMonthState.paymentDate || getISTDateString());
    setNotes(currentMonthState.notes || '');
    setFrequency(currentMonthState.frequency === 'this_month' ? 'this_month' : 'monthly');
    setPaused(Boolean(currentMonthState.paused));
    setError(null);
  }, [currentMonthState, monthKey, rentConfig?.defaultAmount]);

  if (!db || !currentMonthState) return null;

  const parsedAmount = Math.max(0, Number(amountInput) || 0);
  const isCashSelected = isCashPaymentMethod(paymentMethod);
  const activeAccount = resolveAccountForExpense(
    db.bankAccounts,
    paymentMethod,
    isCashSelected ? cashAccount?.id : bankAccountId
  );

  const handleSave = async (overrideStatus?: 'paid' | 'pending') => {
    if (submitting) return;
    const rawNum = amountInput.trim() === '' ? 0 : Number(amountInput);
    if (!Number.isFinite(rawNum) || rawNum < 0) {
      setError('Rent amount cannot be negative.');
      return;
    }

    const nextStatus: 'paid' | 'pending' =
      rawNum > 0 ? overrideStatus || status : 'pending';
    const resolvedDueDate =
      dueDate && dueDate.startsWith(monthKey)
        ? dueDate
        : buildMonthDueDate(monthKey, rentConfig?.dueDay || 5);
    const resolvedPaymentDate =
      nextStatus === 'paid' ? paymentDate || getISTDateString() : paymentDate || '';

    if (rawNum > 0 && !isCashSelected && registeredBankAccounts.length === 0) {
      setError('Please add a registered bank account first or switch payment method to Cash.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setFeedback(null);

    try {
      const ok = await saveHouseRentMonth({
        monthKey,
        amount: rawNum,
        dueDate: resolvedDueDate,
        dueDay: parseInt(resolvedDueDate.slice(8, 10), 10) || 5,
        status: nextStatus,
        frequency,
        paused,
        autoAdvanceNextMonth: frequency === 'monthly' && nextStatus === 'paid' && !paused,
        paymentMethod,
        bankAccountId: activeAccount?.id || bankAccountId,
        paymentDate: resolvedPaymentDate || undefined,
        notes: notes.trim(),
      });

      if (!ok) {
        setError(actionError || 'Unable to save House Rent record.');
        return;
      }

      if (nextStatus === 'paid' || rawNum === 0 || paused) {
        clearCycleNotified(`house_rent:${monthKey}`, namespace);
      }

      const updatedAcc = db.bankAccounts.find((b) => b.id === activeAccount?.id);
      setStatus(nextStatus);
      setFeedback({
        message:
          rawNum === 0
            ? `Saved ₹0 for ${formatISTMonthLabel(monthKey, 'long')} — reminder turned off.`
            : paused
              ? `House Rent reminder paused for ${formatISTMonthLabel(monthKey, 'long')}.`
              : nextStatus === 'paid'
                ? `House Rent for ${formatISTMonthLabel(monthKey, 'long')} marked Paid (${formatINR(rawNum)} via ${paymentMethod}).`
                : `House Rent for ${formatISTMonthLabel(monthKey, 'long')} saved as Pending (${formatINR(rawNum)}).`,
        accountName: activeAccount?.name || 'Account',
        balanceAfter: updatedAcc?.currentBalance,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleTogglePause = async () => {
    if (submitting) return;
    const nextPaused = !paused;
    setPaused(nextPaused);
    setSubmitting(true);
    setError(null);
    try {
      const ok = await saveHouseRentMonth({
        ...currentMonthState,
        monthKey,
        amount: parsedAmount,
        dueDate: dueDate || currentMonthState.dueDate,
        status,
        frequency,
        paused: nextPaused,
        paymentMethod,
        bankAccountId: activeAccount?.id || bankAccountId,
        paymentDate: paymentDate || undefined,
        notes: notes.trim(),
      });
      if (ok && nextPaused) {
        clearCycleNotified(`house_rent:${monthKey}`, namespace);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 via-indigo-50/60 to-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <Home className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black text-slate-900">
                House Rent Monthly Tracker
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Track monthly household rent for{' '}
                <strong>{formatISTMonthLabel(monthKey, 'long')}</strong>. Paid status automatically
                stops reminders for that month and starts fresh in the next month.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleTogglePause()}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition whitespace-nowrap ${
                paused
                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {paused ? (
                <>
                  <PlayCircle className="w-3.5 h-3.5" /> Resume Alert
                </>
              ) : (
                <>
                  <PauseCircle className="w-3.5 h-3.5" /> Pause Alert
                </>
              )}
            </button>
            {onOpenNotificationSettings && (
              <button
                type="button"
                onClick={onOpenNotificationSettings}
                className="px-3 py-1.5 rounded-xl border border-blue-200 bg-white text-xs font-bold text-blue-700 hover:bg-blue-50 transition whitespace-nowrap"
              >
                Reminder &amp; Chime Settings
              </button>
            )}
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap ${
                paused
                  ? 'bg-slate-100 text-slate-600'
                  : currentMonthState.amount <= 0
                    ? 'bg-slate-100 text-slate-600'
                    : currentMonthState.status === 'paid'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
              }`}
            >
              {paused ? (
                <>
                  <PauseCircle className="w-3.5 h-3.5" /> Reminder Paused
                </>
              ) : currentMonthState.amount <= 0 ? (
                <>
                  <BellOff className="w-3.5 h-3.5" /> No Rent / No Reminder
                </>
              ) : currentMonthState.status === 'paid' ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" /> Paid ({formatINR(currentMonthState.amount)})
                </>
              ) : (
                <>
                  <Clock className="w-3.5 h-3.5" /> Pending ({formatINR(currentMonthState.amount)})
                </>
              )}
            </span>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
        >
          <div className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{feedback.message}</span>
          </div>
          {feedback.balanceAfter !== undefined && (
            <span className="font-semibold text-emerald-800 shrink-0">
              {feedback.accountName}: <strong>{formatINR(feedback.balanceAfter)}</strong>
            </span>
          )}
        </div>
      )}

      {/* Main Entry Form */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Rent Month
            </label>
            <div className="flex gap-1.5">
              <input
                type="month"
                value={monthKey}
                onChange={(e) => {
                  if (e.target.value) {
                    setMonthKey(e.target.value);
                    setFeedback(null);
                  }
                }}
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setMonthKey(shiftYearMonth(monthKey, 1));
                  setFeedback(null);
                }}
                className="px-2.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 hover:bg-slate-100"
                title="Jump to next month cycle"
              >
                Next
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Monthly Rent Amount (₹)
            </label>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step="1"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="0 for no rent / blank"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold text-blue-700 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Monthly Due Date
            </label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        {parsedAmount <= 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-600">
            <BellOff className="w-4 h-4 text-slate-500 shrink-0" />
            <span>
              Rent amount is ₹0 or blank — <strong>no reminder or notification will be triggered</strong> for{' '}
              {formatISTMonthLabel(monthKey, 'long')}.
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Payment Status ({formatISTMonthLabel(monthKey, 'short')})
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setStatus('pending')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 px-3 text-xs font-bold transition ${
                    status === 'pending'
                      ? 'border-amber-500 bg-amber-50 text-amber-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Pending</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStatus('paid')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 px-3 text-xs font-bold transition ${
                    status === 'paid'
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Paid</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Payment Date
              </label>
              <input
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Payment Method + Account Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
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
                    onClick={() => setPaymentMethod(method)}
                    className={`flex items-center justify-center gap-1 rounded-xl border py-2 px-2 text-xs font-bold transition ${
                      selected
                        ? 'border-blue-600 bg-blue-50 text-blue-800'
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

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              {isCashSelected ? 'Cash Wallet Balance' : 'Bank Account for Deduction'}
            </label>
            {isCashSelected ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 flex items-center justify-between text-xs font-bold text-emerald-900">
                <span>{cashAccount?.name || 'Cash in Hand'}</span>
                <span>{formatINR(cashAccount?.currentBalance ?? 0)}</span>
              </div>
            ) : (
              <select
                value={activeAccount?.id || ''}
                onChange={(e) => setBankAccountId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
              >
                {registeredBankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — Avl: {formatINR(b.currentBalance)}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              How often would you like to receive this reminder?
            </label>
            <select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as 'this_month' | 'monthly')}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
            >
              <option value="monthly">Every Month (Auto-schedule next month)</option>
              <option value="this_month">This Month Only</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Optional Notes
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Paid via NEFT / UPI ref or maintenance note"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {parsedAmount > 0 && status !== 'paid' && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSave('paid')}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50 transition"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? 'Saving...' : 'Mark Rent Paid & Stop Reminder'}</span>
            </button>
          )}
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSave()}
            className="px-5 py-2.5 rounded-xl bg-blue-600 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-blue-700 disabled:opacity-50 transition"
          >
            {submitting ? 'Saving...' : 'Save Rent Settings'}
          </button>
        </div>
      </div>

      {/* Month-Wise House Rent History */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-blue-600" />
            <span>Month-Wise House Rent History</span>
          </h4>
          <span className="text-[11px] font-semibold text-slate-500">
            {history.length} {history.length === 1 ? 'month' : 'months'} recorded
          </span>
        </div>

        {history.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No monthly house rent history recorded yet. Enter monthly rent above to begin tracking.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/70 text-[11px] font-bold uppercase text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="px-4 py-2.5">Month &amp; Year</th>
                  <th className="px-4 py-2.5">Rent Amount</th>
                  <th className="px-4 py-2.5">Due Date</th>
                  <th className="px-4 py-2.5">Payment Date</th>
                  <th className="px-4 py-2.5">Method &amp; Account</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((item) => {
                  const acc = db.bankAccounts.find((b) => b.id === item.bankAccountId);
                  return (
                    <tr
                      key={item.monthKey}
                      className={item.monthKey === monthKey ? 'bg-blue-50/40' : 'hover:bg-slate-50'}
                    >
                      <td className="px-4 py-2.5 font-bold text-slate-800 whitespace-nowrap">
                        {formatISTMonthLabel(item.monthKey, 'long')}
                      </td>
                      <td className="px-4 py-2.5 font-black text-slate-900 whitespace-nowrap">
                        {formatINR(item.amount)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                        {item.dueDate}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">
                        {item.status === 'paid' && item.paymentDate ? item.paymentDate : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {item.amount > 0 ? (
                          <span>
                            {item.paymentMethod}
                            {acc ? ` (${acc.name})` : ''}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {item.amount <= 0 ? (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600">
                            ₹0 (No Rent)
                          </span>
                        ) : item.status === 'paid' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">
                            <CheckCircle2 className="w-3 h-3" /> Paid
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                            <Clock className="w-3 h-3" /> Pending
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setMonthKey(item.monthKey)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                        >
                          <Edit2 className="w-3 h-3" />
                          <span>Open</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
