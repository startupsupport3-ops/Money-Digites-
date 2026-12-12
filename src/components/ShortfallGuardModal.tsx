import React from 'react';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { formatINR } from '../utils/finance';
import { AlertTriangle, ShieldAlert, X } from 'lucide-react';

export const ShortfallGuardModal: React.FC = () => {
  const { pendingShortfallPrompt, confirmShortfallProceed, cancelShortfallProceed } = useFinance();

  useBackOverlay(Boolean(pendingShortfallPrompt), cancelShortfallProceed);

  if (!pendingShortfallPrompt) return null;

  const { details, actionLabel } = pendingShortfallPrompt;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortfall-guard-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-amber-100 p-2.5 text-amber-700 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 id="shortfall-guard-title" className="text-base font-extrabold text-slate-900">
                Insufficient Balance Warning
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {actionLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={cancelShortfallProceed}
            aria-label="Cancel transaction"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2 text-xs text-slate-700">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-600">Selected Account</span>
            <span className="font-bold text-slate-900">{details.accountName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-600">Current Balance</span>
            <span className="font-bold tabular-nums text-slate-900">
              {formatINR(details.currentBalance)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-600">Requested Outflow</span>
            <span className="font-bold tabular-nums text-red-700">
              {formatINR(details.requestedOutflow)}
            </span>
          </div>
          <div className="pt-2 border-t border-amber-200/80 flex items-center justify-between">
            <span className="font-bold text-amber-900">Shortfall Amount</span>
            <span className="font-extrabold tabular-nums text-red-700">
              {formatINR(details.shortfall)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-600">Projected Balance if Proceeded</span>
            <span className="font-bold tabular-nums text-red-700">
              {formatINR(details.projectedBalance)}
            </span>
          </div>
        </div>

        <p className="text-xs text-slate-600 leading-relaxed flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <span>
            Overdraft protection is active for this account. You can cancel to pick a different bank account, or proceed anyway if you want to allow this negative balance.
          </span>
        </p>

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={cancelShortfallProceed}
            className="flex-1 rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
          >
            Cancel & Choose Another
          </button>
          <button
            type="button"
            onClick={confirmShortfallProceed}
            className="flex-1 rounded-xl bg-amber-600 py-2.5 text-xs font-bold text-white hover:bg-amber-700 transition"
          >
            Proceed Anyway
          </button>
        </div>
      </div>
    </div>
  );
};
