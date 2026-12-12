import React, { useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { BudgetRule } from '../types/finance';
import { formatINR } from '../utils/finance';
import { formatISTMonthLabel } from '../utils/dateIST';
import {
  OVERALL_MONTHLY_LIMIT_CATEGORY_ID,
  OVERALL_MONTHLY_LIMIT_CATEGORY_NAME,
  computeMonthlyExpenseBudgetStatus,
} from '../utils/dashboardFilters';
import { AmountCalculator } from '../components/AmountCalculator';
import { Target, Plus, AlertTriangle, Trash2, X, Calendar, CheckCircle2, Edit3 } from 'lucide-react';

export const BudgetsView: React.FC = () => {
  const {
    db,
    canSection,
    selectedMonth,
    saveBudget,
    deleteBudget,
    isRecordVisible,
    actionError,
  } = useFinance();
  const canAddBudget = canSection('expenses', 'add');
  const canEditBudget = canSection('expenses', 'edit');
  const canDeleteBudget = canSection('expenses', 'delete');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BudgetRule | null>(null);
  const [categoryId, setCategoryId] = useState('cat-groceries');
  const [monthKey, setMonthKey] = useState('recurring');
  const [limitAmount, setLimitAmount] = useState('');
  const [thresholdPct, setThresholdPct] = useState('80');
  const [notes, setNotes] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<BudgetRule | null>(null);
  const [adminPassword, setAdminPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const [limitModalOpen, setLimitModalOpen] = useState(false);
  const [overallLimitInput, setOverallLimitInput] = useState('');
  const [overallThresholdInput, setOverallThresholdInput] = useState('80');
  const [overallScope, setOverallScope] = useState<'recurring' | string>('recurring');
  const [overallNotes, setOverallNotes] = useState('');
  const [overallError, setOverallError] = useState<string | null>(null);

  useBackOverlay(modalOpen, () => setModalOpen(false));
  useBackOverlay(limitModalOpen, () => setLimitModalOpen(false));
  useBackOverlay(Boolean(deleteTarget), () => setDeleteTarget(null));

  const allBudgets = useMemo(() => db?.budgets || [], [db?.budgets]);
  const allExpenses = useMemo(() => db?.expenses || [], [db?.expenses]);
  const allCardTx = useMemo(() => db?.creditCardTransactions || [], [db?.creditCardTransactions]);
  const allCategories = useMemo(() => db?.categories || [], [db?.categories]);

  const overallStatus = useMemo(
    () => (db ? computeMonthlyExpenseBudgetStatus(db, selectedMonth, 6) : null),
    [db, selectedMonth]
  );

  const budgets = useMemo(
    () =>
      allBudgets.filter(
        (b) =>
          isRecordVisible(b) &&
          b.categoryId !== OVERALL_MONTHLY_LIMIT_CATEGORY_ID &&
          (b.monthKey === selectedMonth || b.monthKey === 'recurring')
      ),
    [allBudgets, selectedMonth, isRecordVisible]
  );

  const monthSpendingByCat = useMemo(() => {
    const map: Record<string, number> = {};
    allExpenses
      .filter((e) => (e.date || '').startsWith(selectedMonth))
      .forEach((e) => {
        const key = e.categoryId || e.categoryName;
        map[key] = (map[key] || 0) + Number(e.amount || 0);
      });
    allCardTx
      .filter((t) => (t.date || '').startsWith(selectedMonth))
      .forEach((t) => {
        const key = t.categoryId || t.categoryName;
        map[key] = (map[key] || 0) + Number(t.amount || 0);
      });
    return map;
  }, [allExpenses, allCardTx, selectedMonth]);

  const enriched = useMemo(() => {
    return budgets.map((b) => {
      const spent = monthSpendingByCat[b.categoryId] || 0;
      const limit = Math.max(1, Number(b.limitAmount || 0));
      const pct = Math.round((spent / limit) * 100);
      const alertAt = Number(b.alertThresholdPercent || 80);
      return {
        rule: b,
        spent,
        limit: Number(b.limitAmount || 0),
        remaining: Math.max(0, Number(b.limitAmount || 0) - spent),
        pct,
        status: pct >= 100 ? 'exceeded' : pct >= alertAt ? 'warning' : 'healthy',
      };
    });
  }, [budgets, monthSpendingByCat]);

  if (!db || !overallStatus) return null;

  const totalBudget = enriched.reduce((s, x) => s + x.limit, 0);
  const totalSpent = enriched.reduce((s, x) => s + x.spent, 0);
  const alertsCount = enriched.filter((x) => x.status !== 'healthy').length;

  const openOverallLimitModal = () => {
    setOverallError(null);
    const existingRule = overallStatus.ruleId
      ? allBudgets.find((b) => b.id === overallStatus.ruleId)
      : undefined;
    setOverallLimitInput(
      overallStatus.limitAmount > 0 ? String(overallStatus.limitAmount) : ''
    );
    setOverallThresholdInput(String(overallStatus.alertThresholdPercent || 80));
    setOverallScope(existingRule?.monthKey || 'recurring');
    setOverallNotes(existingRule?.notes || '');
    setLimitModalOpen(true);
  };

  const handleSaveOverallLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOverallError(null);
    const numericLimit = Number(overallLimitInput || 0);
    if (!Number.isFinite(numericLimit) || numericLimit <= 0) {
      setOverallError('Please enter a valid monthly expense limit greater than ₹0.');
      return;
    }
    const existingForTargetScope = allBudgets.find(
      (b) =>
        b.categoryId === OVERALL_MONTHLY_LIMIT_CATEGORY_ID &&
        b.monthKey === overallScope
    );
    const ok = await saveBudget({
      ...(existingForTargetScope ? { id: existingForTargetScope.id } : {}),
      categoryId: OVERALL_MONTHLY_LIMIT_CATEGORY_ID,
      categoryName: OVERALL_MONTHLY_LIMIT_CATEGORY_NAME,
      monthKey: overallScope,
      limitAmount: numericLimit,
      alertThresholdPercent: Math.min(100, Math.max(10, Number(overallThresholdInput || 80))),
      notes: overallNotes.trim() || 'Overall household monthly spending cap',
    });
    if (!ok) {
      setOverallError(actionError || 'Unable to save monthly expense limit.');
      return;
    }
    setLimitModalOpen(false);
  };

  const openModal = (item?: BudgetRule) => {
    setLocalError(null);
    if (item) {
      setEditing(item);
      setCategoryId(item.categoryId);
      setMonthKey(item.monthKey);
      setLimitAmount(String(item.limitAmount));
      setThresholdPct(String(item.alertThresholdPercent || 80));
      setNotes(item.notes || '');
    } else {
      setEditing(null);
      setCategoryId(allCategories[0]?.id || 'cat-groceries');
      setMonthKey('recurring');
      setLimitAmount('');
      setThresholdPct('80');
      setNotes('');
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const cat = allCategories.find((c) => c.id === categoryId);
    const ok = await saveBudget({
      ...(editing ? { id: editing.id } : {}),
      categoryId,
      categoryName: cat?.name || 'Category',
      monthKey,
      limitAmount: Number(limitAmount || 0),
      alertThresholdPercent: Math.min(100, Math.max(10, Number(thresholdPct || 80))),
      notes: notes.trim(),
    });
    if (!ok) {
      setLocalError(actionError || 'Unable to save budget rule.');
      return;
    }
    setModalOpen(false);
  };

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    const res = await deleteBudget(deleteTarget.id, adminPassword);
    if (!res.success) {
      setLocalError(res.error || 'Delete failed.');
      return;
    }
    setDeleteTarget(null);
    setAdminPassword('');
  };

  const overallBarColor =
    overallStatus.status === 'exceeded'
      ? 'bg-gradient-to-r from-rose-500 to-red-600'
      : overallStatus.status === 'warning'
        ? 'bg-gradient-to-r from-amber-500 to-orange-500'
        : 'bg-gradient-to-r from-[#047857] to-[#0D9488]';

  return (
    <div className="space-y-4">
      <div className="luxury-hero-emerald rounded-2xl p-4 sm:p-5 text-white shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#FDE68A]">
            Budget Planner · {formatISTMonthLabel(selectedMonth, 'long')}
          </span>
          <h2 className="text-lg sm:text-xl font-extrabold font-display text-white flex items-center gap-2 mt-0.5">
            <Target className="w-5 h-5 text-[#FDE68A]" />
            <span>Monthly Expense Limit &amp; Budgets</span>
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(canAddBudget || canEditBudget) && (
            <button
              type="button"
              data-testid="budgets-edit-monthly-limit-btn"
              onClick={openOverallLimitModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 border border-white/25 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-white/25 whitespace-nowrap transition"
            >
              <Edit3 className="w-3.5 h-3.5 text-[#FDE68A]" />
              <span>{overallStatus.limitAmount > 0 ? 'Edit Monthly Limit' : 'Set Monthly Limit'}</span>
            </button>
          )}
          {canAddBudget && (
            <button
              type="button"
              onClick={() => openModal()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3.5 py-2 text-xs font-bold text-[#064E3B] shadow-sm hover:bg-[#c59f2c] whitespace-nowrap transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Category Budget</span>
            </button>
          )}
        </div>
      </div>

      {/* Overall Monthly Expense Limit Card + 6-Month History */}
      <div
        data-testid="overall-monthly-limit-card"
        className="rounded-3xl aurora-glass-card p-5 sm:p-6 space-y-5 border-[#D4AF37]/35"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#047857]">
              Overall Family Expense Cap · {overallStatus.monthLabel}
            </span>
            <h3 className="text-lg font-extrabold font-display text-[#064E3B] mt-0.5">
              Monthly Expense Limit
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              {overallStatus.limitAmount > 0
                ? `${overallStatus.ruleScope === 'month' ? 'Custom cap for this month' : 'Recurring monthly limit'} · Alert at ${overallStatus.alertThresholdPercent}%`
                : 'No monthly expense cap set yet — set a clear target to track spending safely.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {overallStatus.status === 'exceeded' && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-rose-50 border border-rose-200 px-3 py-1 text-xs font-extrabold text-rose-700">
                <AlertTriangle className="w-3.5 h-3.5" />
                Over Limit by {formatINR(overallStatus.overBudgetAmount)}
              </span>
            )}
            {overallStatus.status === 'warning' && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-extrabold text-amber-800">
                <AlertTriangle className="w-3.5 h-3.5" />
                Near Limit ({overallStatus.percentUsed}%)
              </span>
            )}
            {overallStatus.status === 'healthy' && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-extrabold text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Within Budget ({overallStatus.percentUsed}%)
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl bg-[#FAF8F3] border border-emerald-900/10 p-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Monthly Limit</p>
            <p className="text-xl font-black text-[#064E3B] tabular-nums mt-1">
              {overallStatus.limitAmount > 0 ? formatINR(overallStatus.limitAmount) : 'Not Set'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#FAF8F3] border border-emerald-900/10 p-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Spent This Month</p>
            <p className="text-xl font-black text-rose-600 tabular-nums mt-1">
              {formatINR(overallStatus.spentAmount)}
            </p>
          </div>
          <div className="rounded-2xl bg-[#FAF8F3] border border-emerald-900/10 p-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {overallStatus.overBudgetAmount > 0 ? 'Exceeded Amount' : 'Remaining Allowance'}
            </p>
            <p
              className={`text-xl font-black tabular-nums mt-1 ${
                overallStatus.overBudgetAmount > 0 ? 'text-rose-700' : 'text-[#047857]'
              }`}
            >
              {overallStatus.limitAmount > 0
                ? formatINR(
                    overallStatus.overBudgetAmount > 0
                      ? overallStatus.overBudgetAmount
                      : overallStatus.remainingAmount
                  )
                : '—'}
            </p>
          </div>
        </div>

        {overallStatus.limitAmount > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Monthly Spending Progress</span>
              <span className="tabular-nums font-bold text-[#064E3B]">
                {overallStatus.percentUsed}% used
              </span>
            </div>
            <div className="h-3 rounded-full bg-slate-200/80 overflow-hidden">
              <div
                className={`h-full rounded-full aurora-bar-animate ${overallBarColor}`}
                style={{ width: `${Math.min(100, overallStatus.ringPercentage)}%` }}
              />
            </div>
          </div>
        )}

        {/* 6-Month Budget History */}
        <div className="pt-3 border-t border-emerald-900/10 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#064E3B]">
            <Calendar className="w-3.5 h-3.5 text-[#047857]" />
            <span>Monthly Budget History (Last 6 Months)</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {overallStatus.history.map((pt) => (
              <div
                key={pt.monthKey}
                className="rounded-xl bg-[#FAF8F3] border border-emerald-900/10 p-2.5 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold text-[#064E3B]">{pt.label}</span>
                  {pt.limitAmount > 0 && (
                    <span
                      className={`text-[10px] font-extrabold tabular-nums ${
                        pt.status === 'exceeded'
                          ? 'text-rose-600'
                          : pt.status === 'warning'
                            ? 'text-amber-700'
                            : 'text-[#047857]'
                      }`}
                    >
                      {Math.round(pt.percentUsed)}%
                    </span>
                  )}
                </div>
                <p className="font-extrabold text-slate-900 tabular-nums">{formatINR(pt.spentAmount)}</p>
                <p className="text-[10px] text-slate-500 tabular-nums">
                  {pt.limitAmount > 0 ? `Cap ${formatINR(pt.limitAmount)}` : 'No limit set'}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Category Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Category Budgets Total</p>
          <p className="text-2xl font-black text-[#064E3B] tabular-nums mt-1">{formatINR(totalBudget)}</p>
        </div>
        <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Spent Against Categories</p>
          <p className="text-2xl font-black text-rose-700 tabular-nums mt-1">{formatINR(totalSpent)}</p>
        </div>
        <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Category Threshold Alerts</p>
          <p className="text-2xl font-black text-amber-700 tabular-nums mt-1">{alertsCount}</p>
        </div>
      </div>

      {alertsCount > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/90 p-4 flex items-center gap-3 text-xs font-semibold text-amber-950">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
          <span>
            {alertsCount} category budget(s) have reached or exceeded their alert threshold in {formatISTMonthLabel(selectedMonth, 'long')}.
          </span>
        </div>
      )}

      {enriched.length === 0 ? (
        <div className="rounded-2xl aurora-glass-card p-8 text-center space-y-2">
          <Target className="w-8 h-8 text-emerald-500 mx-auto" />
          <p className="text-sm font-bold text-slate-800">No Category Budgets Configured</p>
          <p className="text-xs text-slate-500">
            Create recurring monthly caps for Groceries, Fuel, Dining, or Utilities to receive automatic spending alerts.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {enriched.map(({ rule, spent, limit, remaining, pct, status }) => {
            const barColor =
              status === 'exceeded'
                ? 'bg-gradient-to-r from-rose-500 to-red-600'
                : status === 'warning'
                  ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                  : 'bg-gradient-to-r from-[#047857] to-[#0D9488]';
            return (
              <div key={rule.id} className="rounded-2xl aurora-glass-card aurora-interactive p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900">{rule.categoryName}</h3>
                    <p className="text-xs text-slate-500">
                      {rule.monthKey === 'recurring' ? 'Every Month' : rule.monthKey} · Alert at {rule.alertThresholdPercent || 80}%
                    </p>
                  </div>
                  {(canEditBudget || canDeleteBudget) && (
                    <div className="flex items-center gap-1">
                      {canEditBudget && (
                        <button
                          type="button"
                          onClick={() => openModal(rule)}
                          className="rounded-lg border border-[#E5E7EB] px-2.5 py-1 text-xs font-bold text-[#064E3B] hover:bg-emerald-50"
                        >
                          Edit
                        </button>
                      )}
                      {canDeleteBudget && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(rule)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          aria-label="Delete budget"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-600">
                    Spent <strong className="text-slate-900 tabular-nums">{formatINR(spent)}</strong> of{' '}
                    <strong className="tabular-nums">{formatINR(limit)}</strong>
                  </span>
                  <span
                    className={`font-extrabold tabular-nums ${
                      status === 'exceeded'
                        ? 'text-red-600'
                        : status === 'warning'
                          ? 'text-amber-700'
                          : 'text-emerald-700'
                    }`}
                  >
                    {pct}%
                  </span>
                </div>

                <div className="h-2.5 rounded-full bg-slate-200/80 overflow-hidden">
                  <div className={`h-full rounded-full aurora-bar-animate ${barColor}`} style={{ width: `${Math.min(100, pct)}%` }} />
                </div>

                <p className="text-[11px] text-slate-500">
                  {spent > limit ? (
                    <span className="font-bold text-red-600">
                      Over limit by {formatINR(spent - limit)}
                    </span>
                  ) : (
                    <span>Remaining allowance: {formatINR(remaining)}</span>
                  )}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Overall Monthly Limit Modal */}
      {limitModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white border border-emerald-900/15 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-[#064E3B]">
                {overallStatus.limitAmount > 0 ? 'Edit Monthly Expense Limit' : 'Set Monthly Expense Limit'}
              </h3>
              <button
                type="button"
                onClick={() => setLimitModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {overallError && <p className="text-xs font-bold text-red-600">{overallError}</p>}
            <form onSubmit={handleSaveOverallLimit} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Monthly Limit (₹)</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      required
                      min="1"
                      value={overallLimitInput}
                      onChange={(e) => setOverallLimitInput(e.target.value)}
                      placeholder="e.g. 50000"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-slate-900"
                    />
                    <AmountCalculator currentAmount={overallLimitInput} onApply={setOverallLimitInput} />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Alert Threshold (%)</label>
                  <input
                    type="number"
                    min="10"
                    max="100"
                    value={overallThresholdInput}
                    onChange={(e) => setOverallThresholdInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Apply To</label>
                <select
                  value={overallScope}
                  onChange={(e) => setOverallScope(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                >
                  <option value="recurring">Every Month (Recurring Default)</option>
                  <option value={selectedMonth}>{formatISTMonthLabel(selectedMonth, 'long')} Only</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Notes</label>
                <input
                  value={overallNotes}
                  onChange={(e) => setOverallNotes(e.target.value)}
                  placeholder="Optional family budget target note"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLimitModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#047857] px-4 py-2 font-bold text-white hover:bg-[#064E3B]"
                >
                  Save Monthly Limit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white border border-emerald-900/15 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-extrabold text-slate-900">
                {editing ? 'Edit Budget Rule' : 'Add Monthly Budget'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            {localError && <p className="text-xs font-bold text-red-600">{localError}</p>}
            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Expense Category</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  {allCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Monthly Limit (₹)</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      required
                      min="1"
                      value={limitAmount}
                      onChange={(e) => setLimitAmount(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
                    />
                    <AmountCalculator currentAmount={limitAmount} onApply={setLimitAmount} />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Alert Threshold (%)</label>
                  <input
                    type="number"
                    min="10"
                    max="100"
                    value={thresholdPct}
                    onChange={(e) => setThresholdPct(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Schedule</label>
                <select
                  value={monthKey}
                  onChange={(e) => setMonthKey(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="recurring">Every Month (Recurring)</option>
                  <option value={selectedMonth}>{formatISTMonthLabel(selectedMonth, 'long')} Only</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Notes</label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional budget notes"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700"
                >
                  Save Budget
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-2xl bg-white border border-emerald-900/15 p-5 shadow-2xl space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">Delete Budget Rule</h3>
            <p className="text-xs text-slate-600">
              Delete budget for <strong>{deleteTarget.categoryName}</strong>? Enter Admin password to confirm.
            </p>
            {localError && <p className="text-xs font-bold text-red-600">{localError}</p>}
            <form onSubmit={handleDelete} className="space-y-3">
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
                  onClick={() => setDeleteTarget(null)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button type="submit" className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white">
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

