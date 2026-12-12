import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Check,
  Wallet,
  X,
} from 'lucide-react';
import { FamilyFinanceDB } from '../types/finance';
import {
  ExpensePeriodPopupPreset,
  computeExpensePeriodPopupSummary,
} from '../utils/dashboardFilters';
import { formatINR } from '../utils/finance';
import { getISTDateString } from '../utils/dateIST';

export const EXPENSE_PERIOD_OPTIONS: Array<{
  id: ExpensePeriodPopupPreset;
  label: string;
}> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'last_7_days', label: 'Last 7 Days' },
  { id: 'last_week', label: 'Last Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'previous_month', label: 'Last Month' },
  { id: 'custom_range', label: 'Custom Date Range' },
];

export function getExpensePeriodLabel(preset: ExpensePeriodPopupPreset): string {
  return EXPENSE_PERIOD_OPTIONS.find((item) => item.id === preset)?.label || 'This Month';
}

interface ExpensePeriodPopupProps {
  isOpen: boolean;
  onClose: () => void;
  db: FamilyFinanceDB;
  activePreset: ExpensePeriodPopupPreset;
  customFromDate: string;
  customToDate: string;
  selectedMonth: string;
  onApplyPeriod: (
    preset: ExpensePeriodPopupPreset,
    range: { fromDate: string; toDate: string }
  ) => void;
}

export const ExpensePeriodPopup: React.FC<ExpensePeriodPopupProps> = ({
  isOpen,
  onClose,
  db,
  activePreset,
  customFromDate,
  customToDate,
  selectedMonth,
  onApplyPeriod,
}) => {
  const [draftPreset, setDraftPreset] = useState<ExpensePeriodPopupPreset>(activePreset);
  const [draftFrom, setDraftFrom] = useState<string>(customFromDate || getISTDateString());
  const [draftTo, setDraftTo] = useState<string>(customToDate || getISTDateString());

  useEffect(() => {
    if (isOpen) {
      setDraftPreset(activePreset);
      setDraftFrom(customFromDate || getISTDateString());
      setDraftTo(customToDate || getISTDateString());
    }
  }, [isOpen, activePreset, customFromDate, customToDate]);

  const summary = useMemo(
    () =>
      computeExpensePeriodPopupSummary(db, draftPreset, {
        selectedMonth,
        customFromDate: draftFrom,
        customToDate: draftTo,
      }),
    [db, draftPreset, selectedMonth, draftFrom, draftTo]
  );

  if (!isOpen || typeof document === 'undefined') return null;

  const content = (
    <div
      className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-period-popup-title"
      data-testid="expense-period-popup"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-t-3xl sm:rounded-2xl border border-emerald-900/15 bg-[#FAF8F3] text-slate-900 shadow-2xl dark:border-emerald-700/45 dark:bg-[#0D201A] dark:text-emerald-50 flex max-h-[90dvh] flex-col overflow-hidden animate-modal-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-emerald-900/10 bg-white px-5 py-4 dark:border-emerald-800/50 dark:bg-[#091813]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-white shadow-sm">
              <Calendar className="h-4 w-4" />
            </div>
            <div>
              <h3
                id="expense-period-popup-title"
                className="text-base font-extrabold font-display text-[#064E3B] dark:text-emerald-100"
              >
                Period Summary
              </h3>
              <p className="text-xs text-slate-500 dark:text-emerald-300/75">
                {summary.range.fromDate} to {summary.range.toDate}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close period selector"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-emerald-800 dark:bg-[#10261F] dark:text-emerald-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {EXPENSE_PERIOD_OPTIONS.map((option) => {
              const isSelected = draftPreset === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  data-testid={`dashboard-date-preset-${option.id}`}
                  onClick={() => setDraftPreset(option.id)}
                  className={`min-h-[42px] rounded-xl px-3 py-2 text-xs font-bold transition border text-left ${
                    option.id === 'custom_range' ? 'col-span-2 sm:col-span-2' : ''
                  } ${
                    isSelected
                      ? 'bg-[#047857] text-white border-[#047857] shadow-sm'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-500/40 dark:bg-[#10261F] dark:text-emerald-100 dark:border-emerald-800/50'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          {draftPreset === 'custom_range' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-emerald-900/10 bg-white p-3.5 dark:border-emerald-800/45 dark:bg-[#10261F]">
              <label className="block space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/75">
                  From Date
                </span>
                <input
                  type="date"
                  value={draftFrom}
                  onChange={(e) => setDraftFrom(e.target.value)}
                  data-testid="expense-period-from-input"
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900 dark:border-emerald-700/40 dark:bg-[#091813] dark:text-emerald-50"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/75">
                  To Date
                </span>
                <input
                  type="date"
                  value={draftTo}
                  onChange={(e) => setDraftTo(e.target.value)}
                  data-testid="expense-period-to-input"
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-900 dark:border-emerald-700/40 dark:bg-[#091813] dark:text-emerald-50"
                />
              </label>
            </div>
          )}

          {/* Income / Expenses / Balance summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div
              data-testid="period-popup-income-card"
              className="rounded-2xl border border-emerald-200/80 bg-white p-3.5 dark:border-emerald-700/40 dark:bg-[#10261F]"
            >
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                <span>Income</span>
                <ArrowDownRight className="h-4 w-4" />
              </div>
              <p className="mt-1.5 text-lg font-extrabold tabular-nums text-[#064E3B] dark:text-emerald-100">
                {formatINR(summary.totalIncome)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-emerald-300/70">
                {summary.incomeCount} {summary.incomeCount === 1 ? 'entry' : 'entries'}
              </p>
            </div>

            <div
              data-testid="period-popup-expenses-card"
              className="rounded-2xl border border-rose-200/80 bg-white p-3.5 dark:border-rose-800/40 dark:bg-[#10261F]"
            >
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                <span>Expenses</span>
                <ArrowUpRight className="h-4 w-4" />
              </div>
              <p className="mt-1.5 text-lg font-extrabold tabular-nums text-rose-700 dark:text-rose-300">
                {formatINR(summary.totalExpenses)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-emerald-300/70">
                {summary.expenseCount} {summary.expenseCount === 1 ? 'entry' : 'entries'}
              </p>
            </div>

            <div
              data-testid="period-popup-balance-card"
              className="rounded-2xl border border-[#D4AF37]/40 bg-white p-3.5 dark:border-amber-500/35 dark:bg-[#10261F]"
            >
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#8C6D23] dark:text-amber-300">
                <span>Balance</span>
                <Wallet className="h-4 w-4" />
              </div>
              <p
                className={`mt-1.5 text-lg font-extrabold tabular-nums ${
                  summary.netBalance >= 0
                    ? 'text-[#047857] dark:text-emerald-200'
                    : 'text-rose-700 dark:text-rose-300'
                }`}
              >
                {summary.netBalance >= 0 ? '' : '-'}
                {formatINR(Math.abs(summary.netBalance))}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-emerald-300/70">
                Income minus expenses
              </p>
            </div>
          </div>

          {/* Payment Split & Top Categories */}
          <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 space-y-3 dark:border-emerald-800/45 dark:bg-[#10261F]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-emerald-200/85">
              <span>
                UPI: <strong className="tabular-nums">{formatINR(summary.upiTotal)}</strong>
              </span>
              <span>
                Bank: <strong className="tabular-nums">{formatINR(summary.bankTotal)}</strong>
              </span>
              <span>
                Cash: <strong className="tabular-nums">{formatINR(summary.cashTotal)}</strong>
              </span>
            </div>

            {summary.topCategories.length > 0 ? (
              <div className="space-y-1.5 border-t border-slate-100 pt-2.5 dark:border-emerald-800/40">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/75">
                  Top Categories
                </p>
                {summary.topCategories.map((cat) => (
                  <div
                    key={cat.categoryId || cat.categoryName}
                    className="flex items-center justify-between text-xs"
                  >
                    <span className="flex items-center gap-2 font-medium text-slate-700 dark:text-emerald-100">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color || '#047857' }}
                      />
                      <span className="truncate">{cat.categoryName}</span>
                    </span>
                    <span className="font-bold tabular-nums text-slate-900 dark:text-emerald-50">
                      {formatINR(cat.totalAmount)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="border-t border-slate-100 pt-2.5 text-xs text-slate-500 dark:border-emerald-800/40 dark:text-emerald-300/70">
                No expenses recorded for this period.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-emerald-900/10 bg-white px-5 py-3.5 dark:border-emerald-800/50 dark:bg-[#091813]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-emerald-800 dark:text-emerald-100 dark:hover:bg-emerald-900/40"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="expense-period-apply-btn"
            onClick={() => {
              onApplyPeriod(draftPreset, {
                fromDate: summary.range.fromDate,
                toDate: summary.range.toDate,
              });
              onClose();
            }}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#047857] px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#064E3B] transition"
          >
            <Check className="h-4 w-4" />
            <span>Apply Period</span>
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
};
