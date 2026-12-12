import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Lock,
  RotateCcw,
  Shield,
  Sliders,
  X,
} from 'lucide-react';
import {
  UsageLimitConfig,
  UserLoginDetailsRow,
  formatDurationHuman,
} from '../../utils/userActivity';
import {
  updateCustomerUsageLimits,
  updateGlobalUsageLimits,
} from '../../utils/activityTrackerClient';

interface UsageLimitModalProps {
  isOpen: boolean;
  mode: 'global' | 'customer';
  customer?: UserLoginDetailsRow | null;
  usageLimits: UsageLimitConfig;
  adminToken: string | null;
  onClose: () => void;
  onSaved: () => void;
}

function minutesToInputString(val: number | null | undefined): string {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? String(val) : '';
}

function parseMinutesInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.max(1, Math.min(44_640, Math.round(num)));
}

export const UsageLimitModal: React.FC<UsageLimitModalProps> = ({
  isOpen,
  mode,
  customer,
  usageLimits,
  adminToken,
  onClose,
  onSaved,
}) => {
  const [dailyInput, setDailyInput] = useState('');
  const [weeklyInput, setWeeklyInput] = useState('');
  const [monthlyInput, setMonthlyInput] = useState('');
  const [nearPercent, setNearPercent] = useState(80);
  const [restrictOnLimitReached, setRestrictOnLimitReached] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    if (mode === 'global') {
      setDailyInput(minutesToInputString(usageLimits.defaultDailyMinutes));
      setWeeklyInput(minutesToInputString(usageLimits.defaultWeeklyMinutes));
      setMonthlyInput(minutesToInputString(usageLimits.defaultMonthlyMinutes));
      setNearPercent(usageLimits.nearLimitThresholdPercent || 80);
      setRestrictOnLimitReached(false);
      setNote('');
    } else if (customer) {
      const ov = usageLimits.customerLimits?.[customer.uid];
      setDailyInput(minutesToInputString(ov?.dailyMinutes));
      setWeeklyInput(minutesToInputString(ov?.weeklyMinutes));
      setMonthlyInput(minutesToInputString(ov?.monthlyMinutes));
      setRestrictOnLimitReached(ov?.restrictOnLimitReached === true);
      setNote(ov?.note || '');
    }
  }, [isOpen, mode, customer, usageLimits]);

  if (!isOpen) return null;
  if (mode === 'customer' && !customer) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);

    if (mode === 'global') {
      const res = await updateGlobalUsageLimits({
        adminToken,
        defaultDailyMinutes: parseMinutesInput(dailyInput),
        defaultWeeklyMinutes: parseMinutesInput(weeklyInput),
        defaultMonthlyMinutes: parseMinutesInput(monthlyInput),
        nearLimitThresholdPercent: nearPercent,
      });
      setSaving(false);
      if (!res.ok) {
        setErrorMsg(res.error || 'Unable to save global limits.');
        return;
      }
      onSaved();
      onClose();
      return;
    }

    if (customer) {
      const res = await updateCustomerUsageLimits({
        adminToken,
        uid: customer.uid,
        dailyMinutes: parseMinutesInput(dailyInput),
        weeklyMinutes: parseMinutesInput(weeklyInput),
        monthlyMinutes: parseMinutesInput(monthlyInput),
        restrictOnLimitReached,
        note: note.trim() || null,
      });
      setSaving(false);
      if (!res.ok) {
        setErrorMsg(res.error || 'Unable to save customer limits.');
        return;
      }
      onSaved();
      onClose();
    }
  };

  const handleClearOverride = async () => {
    if (!customer) return;
    setSaving(true);
    setErrorMsg(null);
    const res = await updateCustomerUsageLimits({
      adminToken,
      uid: customer.uid,
      clearOverride: true,
    });
    setSaving(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Unable to reset customer limits.');
      return;
    }
    onSaved();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      data-testid="usage-limit-modal"
    >
      <div className="w-full max-w-lg rounded-3xl aurora-glass-card border border-[#D4AF37]/40 shadow-2xl overflow-hidden animate-modal-enter">
        <div className="aurora-hero-gradient px-6 py-4 text-white flex items-center justify-between border-b border-[#D4AF37]/40">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
              <Sliders className="w-4 h-4 text-[#FDE68A]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold truncate">
                {mode === 'global'
                  ? 'Global Customer Usage Limits'
                  : `Customer Limit: ${customer?.userName}`}
              </h3>
              <p className="text-[11px] text-teal-100/90 truncate">
                {mode === 'global'
                  ? 'Default thresholds applied to customers without custom overrides'
                  : customer?.email || customer?.uid}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close usage limit modal"
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4">
          {errorMsg && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-700 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {mode === 'customer' && customer && (
            <div className="rounded-2xl bg-[#F4FBF8] border border-emerald-200/80 p-3.5 grid grid-cols-3 gap-2 text-center">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Today</p>
                <p className="text-xs font-extrabold text-[#064E3B] mt-0.5">
                  {formatDurationHuman(customer.todayUsageSeconds)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">This Week</p>
                <p className="text-xs font-extrabold text-[#064E3B] mt-0.5">
                  {formatDurationHuman(customer.weekUsageSeconds)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">This Month</p>
                <p className="text-xs font-extrabold text-[#064E3B] mt-0.5">
                  {formatDurationHuman(customer.monthUsageSeconds)}
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Daily Limit (mins)
              </label>
              <div className="relative">
                <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={dailyInput}
                  onChange={(e) => setDailyInput(e.target.value)}
                  data-testid="limit-daily-input"
                  placeholder={
                    mode === 'customer' && usageLimits.defaultDailyMinutes
                      ? `Default (${usageLimits.defaultDailyMinutes}m)`
                      : 'No limit'
                  }
                  className="w-full rounded-xl border border-slate-200 pl-8 pr-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-[#047857] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Weekly Limit (mins)
              </label>
              <div className="relative">
                <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="number"
                  min={1}
                  max={10080}
                  value={weeklyInput}
                  onChange={(e) => setWeeklyInput(e.target.value)}
                  data-testid="limit-weekly-input"
                  placeholder={
                    mode === 'customer' && usageLimits.defaultWeeklyMinutes
                      ? `Default (${usageLimits.defaultWeeklyMinutes}m)`
                      : 'No limit'
                  }
                  className="w-full rounded-xl border border-slate-200 pl-8 pr-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-[#047857] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Monthly Limit (mins)
              </label>
              <div className="relative">
                <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="number"
                  min={1}
                  max={44640}
                  value={monthlyInput}
                  onChange={(e) => setMonthlyInput(e.target.value)}
                  data-testid="limit-monthly-input"
                  placeholder={
                    mode === 'customer' && usageLimits.defaultMonthlyMinutes
                      ? `Default (${usageLimits.defaultMonthlyMinutes}m)`
                      : 'No limit'
                  }
                  className="w-full rounded-xl border border-slate-200 pl-8 pr-2.5 py-2 text-xs font-semibold text-slate-800 focus:border-[#047857] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {mode === 'global' ? (
            <div className="rounded-2xl bg-[#FAF8F3] border border-slate-200 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span>Near-Limit Alert Threshold</span>
                <span className="text-[#047857]">{nearPercent}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={95}
                step={5}
                value={nearPercent}
                onChange={(e) => setNearPercent(Number(e.target.value))}
                className="w-full accent-[#047857]"
              />
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Leave minutes blank for no limit. Setting limits tracks status badges cleanly without auto-blocking customers.
              </p>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Admin Note (optional)
                </label>
                <input
                  type="text"
                  maxLength={180}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Extended quota for family review"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-[#047857] focus:outline-none"
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/80 p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={restrictOnLimitReached}
                  onChange={(e) => setRestrictOnLimitReached(e.target.checked)}
                  data-testid="limit-restrict-checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-amber-300 text-amber-700 focus:ring-amber-600"
                />
                <div className="text-xs">
                  <p className="font-bold text-amber-950 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-700" />
                    <span>Enforce access pause when limit is reached (Optional)</span>
                  </p>
                  <p className="text-[11px] text-amber-800/90 mt-0.5 leading-relaxed">
                    Disabled by default so existing customers are never auto-blocked. Turn on only if you explicitly want to enforce quota lockouts for this customer.
                  </p>
                </div>
              </label>
            </>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
            {mode === 'customer' && customer?.limitInfo.hasCustomOverride ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleClearOverride}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset to Global</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500">
                <Shield className="w-3.5 h-3.5 text-[#047857]" />
                <span>Audit logged</span>
              </div>
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                data-testid="save-usage-limit-btn"
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#064E3B] to-[#047857] hover:opacity-95 px-4 py-2 text-xs font-bold text-white shadow-sm disabled:opacity-50 transition"
              >
                <Check className="w-3.5 h-3.5 text-[#FDE68A]" />
                <span>{saving ? 'Saving...' : 'Save Limits'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
