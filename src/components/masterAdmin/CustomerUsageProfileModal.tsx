import React from 'react';
import {
  Activity,
  Calendar,
  Clock,
  Lock,
  Monitor,
  ShieldCheck,
  Sliders,
  UserCheck,
  X,
} from 'lucide-react';
import {
  LoginHistoryRow,
  UserLoginDetailsRow,
  formatDurationHuman,
} from '../../utils/userActivity';
import { formatISTDateLabel, formatISTDateTimeDisplay } from '../../utils/dateIST';

interface CustomerUsageProfileModalProps {
  customer: UserLoginDetailsRow | null;
  customerSessions: LoginHistoryRow[];
  loadingSessions?: boolean;
  onClose: () => void;
  onEditLimit: (customer: UserLoginDetailsRow) => void;
}

export const CustomerUsageProfileModal: React.FC<CustomerUsageProfileModalProps> = ({
  customer,
  customerSessions,
  loadingSessions = false,
  onClose,
  onEditLimit,
}) => {
  if (!customer) return null;

  const recentDays = customer.dailyHistory.slice(0, 14);
  const maxDaySec = Math.max(60, ...recentDays.map((d) => d.durationSeconds));

  const limitBadgeColor =
    customer.limitInfo.limitStatus === 'Limit reached'
      ? 'bg-rose-100 text-rose-800 border-rose-200'
      : customer.limitInfo.limitStatus === 'Near limit'
        ? 'bg-amber-100 text-amber-800 border-amber-200'
        : customer.limitInfo.limitStatus === 'Within limit'
          ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
          : 'bg-slate-100 text-slate-600 border-slate-200';

  return (
    <div
      className="fixed inset-0 z-[1190] flex items-center justify-center p-3 sm:p-5 bg-slate-900/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      data-testid="customer-usage-profile-modal"
    >
      <div className="w-full max-w-4xl max-h-[90vh] rounded-3xl aurora-glass-card border border-[#D4AF37]/45 shadow-2xl overflow-hidden flex flex-col animate-modal-enter">
        {/* Header */}
        <div className="aurora-hero-gradient px-5 sm:px-6 py-4 text-white flex flex-wrap items-center justify-between gap-3 border-b border-[#D4AF37]/40 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white/15 border border-[#D4AF37]/60 flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5 text-[#FDE68A]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base sm:text-lg font-extrabold truncate">{customer.userName}</h3>
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold uppercase ${
                    customer.status === 'Active'
                      ? 'bg-emerald-400/25 text-white border border-emerald-200/40'
                      : 'bg-white/15 text-teal-100'
                  }`}
                >
                  {customer.status}
                </span>
              </div>
              <p className="text-xs text-teal-100/90 truncate">
                {customer.email || 'No email recorded'} • Registered{' '}
                {formatISTDateTimeDisplay(customer.registeredAt)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onEditLimit(customer)}
              data-testid="profile-edit-limit-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-[#D4AF37]/50 px-3 py-1.5 text-xs font-bold text-[#FDE68A] transition"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Edit Usage Limit</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close customer profile"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {/* Privacy Notice */}
          <div className="rounded-2xl bg-[#F4FBF8] border border-emerald-200 px-3.5 py-2.5 text-[11px] font-semibold text-[#064E3B] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#047857] shrink-0" />
            <span>
              Privacy Isolated: Only authentication &amp; usage timing metrics are shown. Customer financial records remain strictly private.
            </span>
          </div>

          {/* Key Usage Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-white border border-slate-200/80 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Today / Yesterday
              </p>
              <p className="text-sm font-extrabold text-[#064E3B] mt-1 tabular-nums">
                {formatDurationHuman(customer.todayUsageSeconds)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Yest: {formatDurationHuman(customer.yesterdayUsageSeconds)}
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200/80 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Selected Week
              </p>
              <p className="text-sm font-extrabold text-[#064E3B] mt-1 tabular-nums">
                {formatDurationHuman(customer.weekUsageSeconds)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {customer.weekSessions} logins • {customer.weekActiveDays}d active
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200/80 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Selected Month
              </p>
              <p className="text-sm font-extrabold text-[#064E3B] mt-1 tabular-nums">
                {formatDurationHuman(customer.monthUsageSeconds)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {customer.monthSessions} logins • {customer.monthActiveDays}d active
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200/80 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Lifetime Total
              </p>
              <p className="text-sm font-extrabold text-[#064E3B] mt-1 tabular-nums">
                {formatDurationHuman(customer.totalUsageSeconds)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {customer.totalLogins} total logins • {customer.totalActiveDays}d
              </p>
            </div>
          </div>

          {/* Usage Limit & Quota Card */}
          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#D4AF37]" />
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Configured Usage Limits &amp; Remaining Quota
                </h4>
              </div>
              <div className="flex items-center gap-2">
                {customer.limitInfo.restrictOnLimitReached && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 border border-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                    <Lock className="w-3 h-3" />
                    Enforcement On
                  </span>
                )}
                <span className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold ${limitBadgeColor}`}>
                  {customer.limitInfo.limitStatus}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl bg-[#FAF8F3] border border-slate-200 p-3">
                <p className="text-[10px] font-bold uppercase text-slate-400">Daily Quota</p>
                <p className="font-extrabold text-slate-800 mt-0.5">
                  Limit:{' '}
                  {customer.limitInfo.effectiveDailyMinutes !== null
                    ? formatDurationHuman(customer.limitInfo.effectiveDailyMinutes * 60)
                    : 'Unlimited'}
                </p>
                <p className="text-[11px] text-[#047857] font-semibold mt-0.5">
                  Remaining:{' '}
                  {customer.limitInfo.remainingTodaySeconds !== null
                    ? formatDurationHuman(customer.limitInfo.remainingTodaySeconds)
                    : '—'}
                </p>
              </div>
              <div className="rounded-xl bg-[#FAF8F3] border border-slate-200 p-3">
                <p className="text-[10px] font-bold uppercase text-slate-400">Weekly Quota</p>
                <p className="font-extrabold text-slate-800 mt-0.5">
                  Limit:{' '}
                  {customer.limitInfo.effectiveWeeklyMinutes !== null
                    ? formatDurationHuman(customer.limitInfo.effectiveWeeklyMinutes * 60)
                    : 'Unlimited'}
                </p>
                <p className="text-[11px] text-[#047857] font-semibold mt-0.5">
                  Remaining:{' '}
                  {customer.limitInfo.remainingWeekSeconds !== null
                    ? formatDurationHuman(customer.limitInfo.remainingWeekSeconds)
                    : '—'}
                </p>
              </div>
              <div className="rounded-xl bg-[#FAF8F3] border border-slate-200 p-3">
                <p className="text-[10px] font-bold uppercase text-slate-400">Monthly Quota</p>
                <p className="font-extrabold text-slate-800 mt-0.5">
                  Limit:{' '}
                  {customer.limitInfo.effectiveMonthlyMinutes !== null
                    ? formatDurationHuman(customer.limitInfo.effectiveMonthlyMinutes * 60)
                    : 'Unlimited'}
                </p>
                <p className="text-[11px] text-[#047857] font-semibold mt-0.5">
                  Remaining:{' '}
                  {customer.limitInfo.remainingMonthSeconds !== null
                    ? formatDurationHuman(customer.limitInfo.remainingMonthSeconds)
                    : '—'}
                </p>
              </div>
            </div>
          </div>

          {/* Per-Customer Recent Usage Mini-Chart + Account Details */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#047857]" />
                <span>Customer Daily Usage Chart</span>
              </h4>
              {recentDays.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">No active days recorded yet.</p>
              ) : (
                <div className="flex items-end gap-1.5 h-32 pt-2 border-b border-slate-200 pb-2">
                  {[...recentDays].reverse().map((d) => {
                    const pct =
                      d.durationSeconds > 0
                        ? Math.max(10, Math.round((d.durationSeconds / maxDaySec) * 100))
                        : 5;
                    return (
                      <div
                        key={d.dateIST}
                        className="flex-1 flex flex-col items-center justify-end h-full"
                        title={`${formatISTDateLabel(d.dateIST)}: ${formatDurationHuman(d.durationSeconds)} (${d.sessionCount} logins)`}
                      >
                        <div
                          className="w-full rounded-t-md bg-gradient-to-t from-[#064E3B] to-[#14B8A6]"
                          style={{ height: `${pct}%` }}
                        />
                        <span className="text-[9px] text-slate-400 mt-1">{d.dateIST.slice(8, 10)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-2 text-xs">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                <Monitor className="w-3.5 h-3.5 text-[#047857]" />
                <span>Account, Capacity &amp; Device Metadata</span>
              </h4>
              <div className="space-y-1.5 pt-1">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Auth Provider &amp; Verification</span>
                  <span className="font-bold text-slate-800">
                    {customer.loginMethod} •{' '}
                    <span className={customer.emailVerified ? 'text-[#047857]' : 'text-amber-700'}>
                      {customer.emailVerified ? 'Verified' : 'Unverified'}
                    </span>
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">First Login (IST)</span>
                  <span className="font-semibold text-slate-700">
                    {customer.firstLoginAt ? formatISTDateTimeDisplay(customer.firstLoginAt) : 'Never'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Last Login (IST)</span>
                  <span className="font-semibold text-slate-700">
                    {customer.lastLoginAt ? formatISTDateTimeDisplay(customer.lastLoginAt) : 'Never'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Last Active (IST)</span>
                  <span className="font-semibold text-slate-700">
                    {customer.lastActiveAt ? formatISTDateTimeDisplay(customer.lastActiveAt) : '—'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Devices Used ({customer.deviceCount ?? 0})</span>
                  <span className="font-semibold text-slate-700 truncate max-w-[220px]" title={(customer.usedDevices || []).join(', ')}>
                    {customer.usedDevices && customer.usedDevices.length > 0
                      ? customer.usedDevices.join(', ')
                      : customer.lastDeviceLabel || 'Unknown'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Backup Health Status</span>
                  <span className="font-bold text-[#064E3B] uppercase">
                    {customer.backupStatusLabel || 'never'}
                    {customer.lastBackupAt ? ` (${formatISTDateTimeDisplay(customer.lastBackupAt)})` : ''}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Capacity Usage</span>
                  <span className="font-semibold text-slate-700 tabular-nums">
                    {customer.dbRecordCount !== null ? `${customer.dbRecordCount} records` : 'Records n/a'} •{' '}
                    {customer.uploadCount !== null ? `${customer.uploadCount} uploads` : '0 uploads'} •{' '}
                    {customer.storageBytes !== null
                      ? `${(customer.storageBytes / 1024).toFixed(1)} KB`
                      : 'Storage n/a'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Login History Table */}
          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[#047857]" />
              <span>Customer Login &amp; Session History</span>
            </h4>
            {loadingSessions ? (
              <p className="text-xs text-slate-500 py-4 text-center">Loading sessions...</p>
            ) : customerSessions.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                No session records found for this customer yet.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-60 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Login Time (IST)</th>
                      <th className="py-2 pr-3">Logout Time (IST)</th>
                      <th className="py-2 pr-3">Duration</th>
                      <th className="py-2 pr-3">Device</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {customerSessions.map((sess) => (
                      <tr key={sess.sessionId}>
                        <td className="py-2 pr-3 whitespace-nowrap text-slate-700">
                          {formatISTDateTimeDisplay(sess.loginAt)}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap text-slate-500">
                          {sess.logoutAt ? formatISTDateTimeDisplay(sess.logoutAt) : 'Active'}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap font-bold text-[#064E3B] tabular-nums">
                          {formatDurationHuman(sess.durationSeconds)}
                        </td>
                        <td className="py-2 pr-3 text-slate-600 truncate max-w-[180px]">
                          {sess.deviceLabel || 'Browser'}
                        </td>
                        <td className="py-2">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              sess.sessionStatus === 'Active'
                                ? 'bg-emerald-100 text-emerald-800'
                                : sess.sessionStatus === 'Timed Out'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {sess.sessionStatus}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
