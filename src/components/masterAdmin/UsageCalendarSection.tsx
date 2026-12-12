import React, { useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Users,
} from 'lucide-react';
import {
  CalendarCustomerUsageItem,
  UsageCalendarDayCell,
  UsageCalendarMode,
  UsageCalendarMonthCell,
  UsageCalendarWeekdayBucket,
  UserActivityDashboardResponse,
  formatDurationHuman,
} from '../../utils/userActivity';
import { formatISTDateLabel } from '../../utils/dateIST';

interface UsageCalendarSectionProps {
  data: UserActivityDashboardResponse;
  calendarMode: UsageCalendarMode;
  onChangeCalendarMode: (mode: UsageCalendarMode) => void;
  onShiftWeek: (deltaWeeks: number) => void;
  onShiftMonth: (deltaMonths: number) => void;
  onShiftYear: (deltaYears: number) => void;
  onSelectCustomerProfile: (uid: string) => void;
}

type SelectedCalendarDrilldown =
  | { kind: 'day'; cell: UsageCalendarDayCell }
  | { kind: 'weekday'; bucket: UsageCalendarWeekdayBucket }
  | { kind: 'month'; month: UsageCalendarMonthCell }
  | null;

export const UsageCalendarSection: React.FC<UsageCalendarSectionProps> = ({
  data,
  calendarMode,
  onChangeCalendarMode,
  onShiftWeek,
  onShiftMonth,
  onShiftYear,
  onSelectCustomerProfile,
}) => {
  const [drilldown, setDrilldown] = useState<SelectedCalendarDrilldown>(null);

  const monthGridLeadingSlots = useMemo(() => {
    const first = data.calendarData.monthDays[0];
    return first ? first.weekdayIndex : 0; // 0=Mon..6=Sun
  }, [data.calendarData.monthDays]);

  const activeDrilldown = useMemo(() => {
    if (drilldown) return drilldown;
    // Default to today's cell if in range, or first active cell
    const today = data.periodContext.todayDateIST;
    const matchDay =
      data.calendarData.monthDays.find((d) => d.dateIST === today) ||
      data.calendarData.monthDays.find((d) => d.uniqueActiveUsersCount > 0) ||
      data.calendarData.monthDays[0];
    if (calendarMode === 'week') {
      const wDay =
        data.calendarData.weekDays.find((d) => d.dateIST === today) ||
        data.calendarData.weekDays.find((d) => d.uniqueActiveUsersCount > 0) ||
        data.calendarData.weekDays[0];
      return wDay ? ({ kind: 'day', cell: wDay } as const) : null;
    }
    if (calendarMode === 'year') {
      const mCell =
        data.calendarData.yearMonths.find((m) => m.monthKey === data.periodContext.selectedMonth.monthKey) ||
        data.calendarData.yearMonths[0];
      return mCell ? ({ kind: 'month', month: mCell } as const) : null;
    }
    return matchDay ? ({ kind: 'day', cell: matchDay } as const) : null;
  }, [drilldown, data, calendarMode]);

  const renderDrilldownUsers = (users: CalendarCustomerUsageItem[]) => {
    if (users.length === 0) {
      return (
        <div className="rounded-2xl bg-slate-50 border border-slate-200 p-6 text-center text-xs text-slate-500">
          No recorded customer sessions for this selection.
        </div>
      );
    }

    return (
      <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
        {users.map((u) => (
          <div
            key={u.uid}
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white border border-slate-200/80 px-3.5 py-2.5 hover:border-[#047857]/40 transition"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-xs text-slate-900 truncate">{u.userName}</span>
                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                  {u.loginMethod}
                </span>
                {u.status === 'Active' && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Live
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 truncate">{u.email || u.uid}</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="text-right">
                <p className="text-xs font-extrabold text-[#064E3B] tabular-nums">
                  {formatDurationHuman(u.durationSeconds)}
                </p>
                <p className="text-[10px] text-slate-400">
                  {u.sessionCount} {u.sessionCount === 1 ? 'session' : 'sessions'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectCustomerProfile(u.uid)}
                className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 px-2.5 py-1.5 text-[11px] font-bold text-[#047857] transition"
              >
                <Eye className="w-3 h-3" />
                <span>Profile</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const drilldownHeaderInfo = useMemo(() => {
    if (!activeDrilldown) return null;
    if (activeDrilldown.kind === 'day') {
      return {
        title: formatISTDateLabel(activeDrilldown.cell.dateIST),
        subtitle: `${activeDrilldown.cell.weekdayShort} • Asia/Kolkata (IST)`,
        uniqueUsers: activeDrilldown.cell.uniqueActiveUsersCount,
        totalSessions: activeDrilldown.cell.totalSessions,
        totalSeconds: activeDrilldown.cell.totalUsageSeconds,
        users: activeDrilldown.cell.users,
      };
    }
    if (activeDrilldown.kind === 'weekday') {
      return {
        title: `All ${activeDrilldown.bucket.weekdayFull}s`,
        subtitle: `${activeDrilldown.bucket.activeDatesCount} active date(s) in current period`,
        uniqueUsers: activeDrilldown.bucket.uniqueActiveUsersCount,
        totalSessions: activeDrilldown.bucket.totalSessions,
        totalSeconds: activeDrilldown.bucket.totalUsageSeconds,
        users: activeDrilldown.bucket.users,
      };
    }
    return {
      title: activeDrilldown.month.monthLabel,
      subtitle: 'Monthly IST usage summary',
      uniqueUsers: activeDrilldown.month.uniqueActiveUsersCount,
      totalSessions: activeDrilldown.month.totalSessions,
      totalSeconds: activeDrilldown.month.totalUsageSeconds,
      users: activeDrilldown.month.users,
    };
  }, [activeDrilldown]);

  return (
    <div className="space-y-5" data-testid="usage-calendar-section">
      {/* Calendar Header & Period Switcher */}
      <div className="rounded-3xl aurora-glass-card border border-slate-200/80 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[#064E3B] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#D4AF37]" />
              <span>Calendar-Wise Customer Usage Monitoring (IST)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Monday–Sunday activity tracking. Click any date, month, or weekday card to inspect active customers and duration.
            </p>
          </div>

          {/* Weekly / Monthly / Yearly View Tabs */}
          <div className="flex items-center rounded-2xl bg-[#FAF8F3] border border-slate-200 p-1 gap-1">
            {(['week', 'month', 'year'] as UsageCalendarMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setDrilldown(null);
                  onChangeCalendarMode(mode);
                }}
                data-testid={`calendar-mode-${mode}`}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize transition ${
                  calendarMode === mode
                    ? 'bg-gradient-to-r from-[#064E3B] to-[#047857] text-white shadow-xs'
                    : 'text-slate-600 hover:text-[#064E3B]'
                }`}
              >
                {mode === 'week' ? 'Weekly' : mode === 'month' ? 'Monthly' : 'Yearly'}
              </button>
            ))}
          </div>
        </div>

        {/* Navigation Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#F4FBF8] border border-emerald-200/70 px-3.5 py-2.5">
          <button
            type="button"
            onClick={() => {
              setDrilldown(null);
              if (calendarMode === 'week') onShiftWeek(-1);
              else if (calendarMode === 'year') onShiftYear(-1);
              else onShiftMonth(-1);
            }}
            data-testid="calendar-prev-btn"
            className="inline-flex items-center gap-1 rounded-xl bg-white border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Prev</span>
          </button>

          <div className="text-center">
            <p className="text-sm font-extrabold text-[#064E3B]" data-testid="calendar-period-title">
              {calendarMode === 'week'
                ? data.periodContext.selectedWeek.label
                : calendarMode === 'year'
                  ? `Year ${data.periodContext.selectedYear}`
                  : data.periodContext.selectedMonth.label}
            </p>
            <p className="text-[11px] text-slate-500">
              {calendarMode === 'week'
                ? `Monday to Sunday • ${data.periodContext.selectedWeek.fromDate} – ${data.periodContext.selectedWeek.toDate}`
                : calendarMode === 'year'
                  ? '12 Months IST Activity Overview'
                  : 'Monday–Sunday Monthly Grid'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setDrilldown(null);
              if (calendarMode === 'week') onShiftWeek(1);
              else if (calendarMode === 'year') onShiftYear(1);
              else onShiftMonth(1);
            }}
            data-testid="calendar-next-btn"
            className="inline-flex items-center gap-1 rounded-xl bg-white border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
          >
            <span>Next</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Monday–Sunday Weekday Strip */}
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
            Monday–Sunday Weekday Summary (Click weekday to filter)
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {data.calendarData.weekdaySummary.map((wb) => {
              const selected =
                activeDrilldown?.kind === 'weekday' &&
                activeDrilldown.bucket.weekdayIndex === wb.weekdayIndex;
              return (
                <button
                  key={wb.weekdayShort}
                  type="button"
                  onClick={() => setDrilldown({ kind: 'weekday', bucket: wb })}
                  data-testid={`weekday-summary-${wb.weekdayShort}`}
                  className={`rounded-2xl border p-2.5 text-left transition ${
                    selected
                      ? 'border-[#D4AF37] bg-gradient-to-br from-[#064E3B] to-[#047857] text-white shadow-md'
                      : 'border-slate-200 bg-white/90 hover:border-emerald-300 text-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold">{wb.weekdayShort}</span>
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                        selected ? 'bg-white/20 text-[#FDE68A]' : 'bg-emerald-50 text-[#047857]'
                      }`}
                    >
                      {wb.uniqueActiveUsersCount}u
                    </span>
                  </div>
                  <p
                    className={`text-xs font-bold mt-1 tabular-nums ${
                      selected ? 'text-white' : 'text-[#064E3B]'
                    }`}
                  >
                    {formatDurationHuman(wb.totalUsageSeconds)}
                  </p>
                  <p className={`text-[10px] ${selected ? 'text-teal-100' : 'text-slate-400'}`}>
                    {wb.totalSessions} sess
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Calendar Grid + Selected Date Drilldown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-3xl aurora-glass-card border border-slate-200/80 p-4 sm:p-5">
          {calendarMode === 'year' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {data.calendarData.yearMonths.map((ym) => {
                const isSelected =
                  activeDrilldown?.kind === 'month' && activeDrilldown.month.monthKey === ym.monthKey;
                return (
                  <button
                    key={ym.monthKey}
                    type="button"
                    onClick={() => setDrilldown({ kind: 'month', month: ym })}
                    data-testid={`calendar-month-${ym.monthKey}`}
                    className={`rounded-2xl border p-3.5 text-left transition ${
                      isSelected
                        ? 'border-[#D4AF37] bg-gradient-to-br from-[#064E3B] to-[#047857] text-white shadow-md'
                        : ym.uniqueActiveUsersCount > 0
                          ? 'border-emerald-200 bg-emerald-50/50 hover:border-emerald-400 text-slate-900'
                          : 'border-slate-200 bg-white/80 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold">{ym.monthShort}</span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                          isSelected ? 'bg-white/20 text-[#FDE68A]' : 'bg-white border border-slate-200 text-[#047857]'
                        }`}
                      >
                        {ym.uniqueActiveUsersCount} active
                      </span>
                    </div>
                    <p
                      className={`text-sm font-extrabold mt-2 tabular-nums ${
                        isSelected ? 'text-white' : 'text-[#064E3B]'
                      }`}
                    >
                      {formatDurationHuman(ym.totalUsageSeconds)}
                    </p>
                    <p className={`text-[10px] mt-0.5 ${isSelected ? 'text-teal-100' : 'text-slate-500'}`}>
                      {ym.totalSessions} sessions
                    </p>
                  </button>
                );
              })}
            </div>
          ) : (
            <div>
              {/* Mon - Sun Header Row */}
              <div className="grid grid-cols-7 gap-1.5 mb-2 text-center">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                  <div key={d} className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 py-1">
                    {d}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {calendarMode === 'month' &&
                  Array.from({ length: monthGridLeadingSlots }).map((_, idx) => (
                    <div key={`blank-${idx}`} className="min-h-[68px] rounded-xl bg-slate-50/50" />
                  ))}

                {(calendarMode === 'week'
                  ? data.calendarData.weekDays
                  : data.calendarData.monthDays
                ).map((cell) => {
                  const isToday = cell.dateIST === data.periodContext.todayDateIST;
                  const isSelected =
                    activeDrilldown?.kind === 'day' && activeDrilldown.cell.dateIST === cell.dateIST;
                  const hasUsage = cell.uniqueActiveUsersCount > 0 || cell.totalSessions > 0;
                  return (
                    <button
                      key={cell.dateIST}
                      type="button"
                      onClick={() => setDrilldown({ kind: 'day', cell })}
                      data-testid={`calendar-day-${cell.dateIST}`}
                      className={`min-h-[68px] sm:min-h-[78px] rounded-2xl border p-2 flex flex-col justify-between text-left transition ${
                        isSelected
                          ? 'border-[#D4AF37] bg-gradient-to-br from-[#064E3B] to-[#047857] text-white shadow-md'
                          : hasUsage
                            ? 'border-emerald-200 bg-emerald-50/60 hover:border-emerald-400 text-slate-900'
                            : 'border-slate-200/80 bg-white/85 hover:border-slate-300 text-slate-700'
                      } ${isToday && !isSelected ? 'ring-2 ring-[#D4AF37]/60' : ''}`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="text-xs font-extrabold">{cell.dayNumber}</span>
                        {hasUsage && (
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                              isSelected
                                ? 'bg-white/20 text-[#FDE68A]'
                                : 'bg-[#047857] text-white'
                            }`}
                          >
                            {cell.uniqueActiveUsersCount}
                          </span>
                        )}
                      </div>

                      <div className="w-full">
                        {hasUsage ? (
                          <p
                            className={`text-[10px] font-bold truncate tabular-nums ${
                              isSelected ? 'text-teal-100' : 'text-[#064E3B]'
                            }`}
                          >
                            {formatDurationHuman(cell.totalUsageSeconds)}
                          </p>
                        ) : (
                          <p className={`text-[10px] ${isSelected ? 'text-teal-200' : 'text-slate-300'}`}>
                            —
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Drilldown Panel */}
        <div
          className="lg:col-span-5 rounded-3xl aurora-glass-card border border-slate-200/80 p-4 sm:p-5 space-y-4"
          data-testid="calendar-drilldown-panel"
        >
          {drilldownHeaderInfo ? (
            <>
              <div className="border-b border-slate-200 pb-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#D4AF37]">
                  Selected Date Breakdown
                </p>
                <h4 className="text-base font-extrabold text-[#064E3B] mt-0.5">
                  {drilldownHeaderInfo.title}
                </h4>
                <p className="text-xs text-slate-500">{drilldownHeaderInfo.subtitle}</p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-2xl bg-[#F4FBF8] border border-emerald-200/70 p-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <Users className="w-3 h-3 text-[#047857]" />
                    <span>Customers</span>
                  </p>
                  <p className="text-sm font-extrabold text-[#064E3B] mt-0.5 tabular-nums">
                    {drilldownHeaderInfo.uniqueUsers}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#FAF8F3] border border-amber-200/70 p-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    Sessions
                  </p>
                  <p className="text-sm font-extrabold text-slate-900 mt-0.5 tabular-nums">
                    {drilldownHeaderInfo.totalSessions}
                  </p>
                </div>
                <div className="rounded-2xl bg-[#F4FBF8] border border-emerald-200/70 p-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-[#047857]" />
                    <span>Active</span>
                  </p>
                  <p className="text-sm font-extrabold text-[#064E3B] mt-0.5 tabular-nums">
                    {formatDurationHuman(drilldownHeaderInfo.totalSeconds)}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-bold text-slate-700 mb-2">
                  Active Customers on This Period
                </p>
                {renderDrilldownUsers(drilldownHeaderInfo.users)}
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">Select a calendar day to view customer usage.</p>
          )}
        </div>
      </div>
    </div>
  );
};
