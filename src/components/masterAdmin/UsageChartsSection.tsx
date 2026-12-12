import React from 'react';
import { BarChart3, Clock, TrendingUp, Users } from 'lucide-react';
import {
  UserActivityDashboardResponse,
  formatDurationHuman,
} from '../../utils/userActivity';

interface UsageChartsSectionProps {
  data: UserActivityDashboardResponse;
  onSelectCustomerProfile: (uid: string) => void;
}

export const UsageChartsSection: React.FC<UsageChartsSectionProps> = ({
  data,
  onSelectCustomerProfile,
}) => {
  const { dailyTrend, weeklyWeekdays, monthlyTrend, usageVsLimitComparison } = data.charts;

  const maxDailySec = Math.max(60, ...dailyTrend.map((d) => d.totalSeconds));
  const maxWeekdaySec = Math.max(60, ...weeklyWeekdays.map((d) => d.totalSeconds));
  const maxMonthSec = Math.max(60, ...monthlyTrend.map((m) => m.totalSeconds));

  return (
    <div className="space-y-5" data-testid="usage-charts-section">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Daily Usage Trend (14 Days IST) */}
        <div className="rounded-3xl aurora-glass-card border border-slate-200/80 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-extrabold text-[#064E3B] flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#047857]" />
                <span>Daily Customer Usage Trend (Last 14 Days)</span>
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Real recorded active time and unique customers per IST date
              </p>
            </div>
          </div>

          <div className="flex items-end gap-1.5 h-44 pt-4 border-b border-slate-200 pb-2">
            {dailyTrend.map((pt) => {
              const heightPct = pt.totalSeconds > 0 ? Math.max(8, Math.round((pt.totalSeconds / maxDailySec) * 100)) : 4;
              return (
                <div
                  key={pt.dateIST}
                  className="flex-1 flex flex-col items-center justify-end h-full group"
                  title={`${pt.label}: ${formatDurationHuman(pt.totalSeconds)} • ${pt.uniqueUsers} customer(s)`}
                >
                  <span className="text-[9px] font-bold text-slate-500 mb-1 opacity-0 group-hover:opacity-100 transition">
                    {pt.uniqueUsers}u
                  </span>
                  <div
                    className={`w-full rounded-t-lg transition-all ${
                      pt.totalSeconds > 0
                        ? 'bg-gradient-to-t from-[#064E3B] via-[#047857] to-[#14B8A6]'
                        : 'bg-slate-200/70'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                  <span className="text-[9px] font-semibold text-slate-400 mt-1.5 truncate max-w-full">
                    {pt.dateIST.slice(8, 10)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Weekly Monday–Sunday Chart */}
        <div className="rounded-3xl aurora-glass-card border border-slate-200/80 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-extrabold text-[#064E3B] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#D4AF37]" />
                <span>Weekly Activity (Monday – Sunday)</span>
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {data.periodContext.selectedWeek.label}
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {weeklyWeekdays.map((day) => {
              const widthPct =
                day.totalSeconds > 0 ? Math.max(6, Math.round((day.totalSeconds / maxWeekdaySec) * 100)) : 0;
              return (
                <div key={day.weekdayShort} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700 w-12">{day.weekdayShort}</span>
                    <span className="text-[11px] text-slate-500">
                      {day.uniqueUsers} customer{day.uniqueUsers === 1 ? '' : 's'} • {day.sessions} sess
                    </span>
                    <span className="font-extrabold text-[#064E3B] tabular-nums w-16 text-right">
                      {formatDurationHuman(day.totalSeconds)}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#047857] to-[#D4AF37] transition-all"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Yearly / Monthly Trend Chart */}
        <div className="rounded-3xl aurora-glass-card border border-slate-200/80 p-5 space-y-4">
          <div>
            <h4 className="text-sm font-extrabold text-[#064E3B] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#0D9488]" />
              <span>Monthly Activity Overview ({data.periodContext.selectedYear})</span>
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Total active hours &amp; unique customers across months
            </p>
          </div>

          <div className="flex items-end gap-2 h-40 pt-3 border-b border-slate-200 pb-2">
            {monthlyTrend.map((m) => {
              const pct =
                m.totalSeconds > 0 ? Math.max(8, Math.round((m.totalSeconds / maxMonthSec) * 100)) : 4;
              return (
                <div
                  key={m.monthKey}
                  className="flex-1 flex flex-col items-center justify-end h-full group"
                  title={`${m.label}: ${formatDurationHuman(m.totalSeconds)} • ${m.uniqueUsers} customers • ${m.sessions} logins`}
                >
                  <div
                    className={`w-full rounded-t-lg transition-all ${
                      m.totalSeconds > 0
                        ? 'bg-gradient-to-t from-[#0D9488] to-[#D4AF37]'
                        : 'bg-slate-200/70'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                  <span className="text-[10px] font-bold text-slate-500 mt-1.5">{m.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Active Usage vs Configured Limit Comparison */}
        <div className="rounded-3xl aurora-glass-card border border-slate-200/80 p-5 space-y-4">
          <div>
            <h4 className="text-sm font-extrabold text-[#064E3B] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#047857]" />
              <span>Customer Usage vs Limit Comparison</span>
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Actual usage compared against configured limits (monitoring only unless restricted)
            </p>
          </div>

          {usageVsLimitComparison.length === 0 ? (
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-6 text-center text-xs text-slate-500">
              No recorded customer usage yet.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
              {usageVsLimitComparison.map((row) => {
                const pct =
                  row.percentUsed !== null
                    ? Math.min(100, Math.max(4, row.percentUsed))
                    : row.usedSeconds > 0
                      ? 35
                      : 0;
                const barTone =
                  row.limitStatus === 'Limit reached'
                    ? 'bg-rose-500'
                    : row.limitStatus === 'Near limit'
                      ? 'bg-amber-500'
                      : 'bg-gradient-to-r from-[#064E3B] to-[#10B981]';

                return (
                  <button
                    key={row.uid}
                    type="button"
                    onClick={() => onSelectCustomerProfile(row.uid)}
                    className="w-full text-left rounded-2xl bg-white/80 border border-slate-200/70 hover:border-emerald-300 px-3 py-2 transition space-y-1"
                  >
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-bold text-slate-800 truncate">{row.userName}</span>
                      <span className="text-[11px] font-semibold text-slate-600 tabular-nums shrink-0">
                        {formatDurationHuman(row.usedSeconds)} /{' '}
                        {row.limitSeconds !== null
                          ? `${formatDurationHuman(row.limitSeconds)} (${row.periodLabel})`
                          : `No limit (${row.periodLabel})`}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div className={`h-full rounded-full ${barTone}`} style={{ width: `${pct}%` }} />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
