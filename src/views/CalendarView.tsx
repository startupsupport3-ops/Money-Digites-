import React, { useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { formatINR, getHouseForMonth } from '../utils/finance';
import { formatISTDateLabel, formatISTMonthLabel, getISTDateString, shiftYearMonth } from '../utils/dateIST';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ArrowDownRight,
  ArrowUpRight,
  CreditCard,
  Home,
  Landmark,
  Bell,
  Briefcase,
  X,
} from 'lucide-react';

interface AgendaEvent {
  id: string;
  date: string;
  kind: 'income' | 'expense' | 'loan' | 'rent' | 'credit_card' | 'reminder' | 'party';
  title: string;
  subtitle: string;
  amount: number;
  statusLabel: string;
  tone: 'emerald' | 'red' | 'amber' | 'indigo' | 'slate';
}

export const CalendarView: React.FC = () => {
  const { db, selectedMonth, setSelectedMonth, isRecordVisible } = useFinance();
  const [viewMode, setViewMode] = useState<'monthly' | 'weekly' | 'daily'>('monthly');
  const [typeFilter, setTypeFilter] = useState<'all' | AgendaEvent['kind']>('all');
  const [selectedDay, setSelectedDay] = useState<string>(() => {
    const today = getISTDateString();
    return today.startsWith(selectedMonth) ? today : `${selectedMonth}-01`;
  });

  if (!db) return null;

  const [yearNum, monthNum] = selectedMonth.split('-').map(Number);
  const daysInMonth = new Date(yearNum, monthNum, 0).getDate();
  const firstWeekday = new Date(yearNum, monthNum - 1, 1).getDay(); // 0 = Sun

  const allEvents = useMemo<AgendaEvent[]>(() => {
    const events: AgendaEvent[] = [];

    // 1. Incomes in month
    (db.incomes || [])
      .filter((i) => isRecordVisible(i) && (i.date || '').startsWith(selectedMonth))
      .forEach((inc) => {
        events.push({
          id: `inc-${inc.id}`,
          date: inc.date,
          kind: 'income',
          title: inc.source || 'Income',
          subtitle: inc.description || inc.paymentMethod || 'Family Income',
          amount: Number(inc.amount || 0),
          statusLabel: inc.incomeStatus === 'expected' ? 'Expected' : 'Received',
          tone: inc.incomeStatus === 'expected' ? 'amber' : 'emerald',
        });
      });

    // 2. Expenses in month
    (db.expenses || [])
      .filter((e) => isRecordVisible(e) && (e.date || '').startsWith(selectedMonth))
      .forEach((exp) => {
        events.push({
          id: `exp-${exp.id}`,
          date: exp.date,
          kind: 'expense',
          title: exp.payee || exp.categoryName,
          subtitle: `${exp.categoryName} · ${exp.paymentMethod || 'Paid'}`,
          amount: Number(exp.amount || 0),
          statusLabel: exp.paymentStatus === 'pending' ? 'Pending' : 'Paid',
          tone: exp.paymentStatus === 'pending' ? 'amber' : 'red',
        });
      });

    // 3. Loan EMI due dates
    (db.loans || [])
      .filter((l) => isRecordVisible(l) && Number(l.remainingBalance || 0) > 0)
      .forEach((loan) => {
        const day = Math.min(daysInMonth, Math.max(1, Number(loan.paymentDueDate || 5)));
        const dueDate = `${selectedMonth}-${String(day).padStart(2, '0')}`;
        const paidThisMonth = (loan.paymentHistory || []).some((p) => (p.date || '').startsWith(selectedMonth));
        events.push({
          id: `loan-${loan.id}`,
          date: dueDate,
          kind: 'loan',
          title: `${loan.name} EMI`,
          subtitle: `Lender: ${loan.lender}`,
          amount: Number(loan.emiAmount || 0),
          statusLabel: paidThisMonth ? 'Paid' : 'Due',
          tone: paidThisMonth ? 'emerald' : 'amber',
        });
      });

    // 4. Rental House & BESCOM dues (only when Rent & Lease module is enabled)
    if (db.settings?.modules?.rentalHouses !== false) {
      (db.rentalHouses || []).forEach((house) => {
      const snap = getHouseForMonth(house, selectedMonth);
      const rentDay = Math.min(daysInMonth, Math.max(1, Number(house.rentDueDate || 5)));
      const rentDate = `${selectedMonth}-${String(rentDay).padStart(2, '0')}`;
      if (Number(snap.monthlyRent || 0) > 0) {
        events.push({
          id: `rent-${house.id}`,
          date: rentDate,
          kind: 'rent',
          title: `${house.name} Rent`,
          subtitle: `Tenant: ${house.tenantName || 'N/A'}`,
          amount: Number(snap.monthlyRent || 0),
          statusLabel: snap.rentStatus === 'received' ? 'Received' : 'Pending',
          tone: snap.rentStatus === 'received' ? 'emerald' : 'indigo',
        });
      }
      });
    }

    // 5. Credit Card due dates & transactions
    (db.creditCards || [])
      .filter((c) => isRecordVisible(c) && c.status !== 'inactive' && Number(c.currentOutstanding || 0) > 0)
      .forEach((card) => {
        const day = Math.min(daysInMonth, Math.max(1, Number(card.paymentDueDay || 15)));
        events.push({
          id: `cc-due-${card.id}`,
          date: `${selectedMonth}-${String(day).padStart(2, '0')}`,
          kind: 'credit_card',
          title: `${card.cardName} (•••• ${card.last4}) Due`,
          subtitle: card.issuerBank,
          amount: Number(card.currentOutstanding || 0),
          statusLabel: 'Bill Due',
          tone: 'amber',
        });
      });

    // 7. Reminders & Business Party Due Dates
    (db.recurringReminders || [])
      .filter((r) => !r.paused && (r.dueDate || '').startsWith(selectedMonth))
      .forEach((rem) => {
        events.push({
          id: `rem-${rem.id}`,
          date: rem.dueDate,
          kind: 'reminder',
          title: rem.title,
          subtitle: rem.category || 'Reminder',
          amount: Number(rem.amount || 0),
          statusLabel: rem.status === 'paid' ? 'Done' : 'Pending',
          tone: rem.status === 'paid' ? 'emerald' : 'amber',
        });
      });

    (db.businessParties || [])
      .filter((p) => Number(p.balanceAmount || 0) > 0 && (p.dueDate || '').startsWith(selectedMonth))
      .forEach((p) => {
        events.push({
          id: `party-${p.id}`,
          date: p.dueDate!,
          kind: 'party',
          title: `${p.name} (${p.partyType === 'customer' ? 'Collect' : 'Pay'})`,
          subtitle: p.businessName || 'Business Party',
          amount: Number(p.balanceAmount || 0),
          statusLabel: 'Pending',
          tone: p.partyType === 'customer' ? 'emerald' : 'red',
        });
      });

    return events.sort((a, b) => a.date.localeCompare(b.date));
  }, [db, selectedMonth, daysInMonth, isRecordVisible]);

  const filteredEvents = useMemo(
    () => (typeFilter === 'all' ? allEvents : allEvents.filter((e) => e.kind === typeFilter)),
    [allEvents, typeFilter]
  );

  const eventsByDate = useMemo(() => {
    const map: Record<string, AgendaEvent[]> = {};
    filteredEvents.forEach((ev) => {
      if (!map[ev.date]) map[ev.date] = [];
      map[ev.date].push(ev);
    });
    return map;
  }, [filteredEvents]);

  const activeDayStr = selectedDay.startsWith(selectedMonth) ? selectedDay : `${selectedMonth}-01`;
  const activeDayEvents = eventsByDate[activeDayStr] || [];

  // Weekly window around activeDayStr (Sun - Sat or 7-day chunk containing day)
  const weeklyDates = useMemo(() => {
    const dayNum = Math.min(daysInMonth, Math.max(1, Number(activeDayStr.slice(8, 10)) || 1));
    const dObj = new Date(yearNum, monthNum - 1, dayNum);
    const startOffset = dayNum - dObj.getDay();
    const list: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const targetDay = startOffset + i;
      if (targetDay >= 1 && targetDay <= daysInMonth) {
        list.push(`${selectedMonth}-${String(targetDay).padStart(2, '0')}`);
      }
    }
    return list;
  }, [activeDayStr, daysInMonth, yearNum, monthNum, selectedMonth]);

  const getToneBadge = (tone: AgendaEvent['tone']) => {
    if (tone === 'emerald') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    if (tone === 'red') return 'bg-red-50 text-red-700 border-red-200';
    if (tone === 'amber') return 'bg-amber-50 text-amber-800 border-amber-200';
    if (tone === 'indigo') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    return 'bg-slate-100 text-slate-700 border-slate-200';
  };

  const getKindIcon = (kind: AgendaEvent['kind']) => {
    switch (kind) {
      case 'income':
        return ArrowUpRight;
      case 'expense':
        return ArrowDownRight;
      case 'credit_card':
        return CreditCard;
      case 'rent':
        return Home;
      case 'loan':
        return Landmark;
      case 'party':
        return Briefcase;
      default:
        return Bell;
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="luxury-hero-emerald rounded-3xl p-5 sm:p-6 text-white shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
            Schedule &amp; Cashflow
          </span>
          <h2 className="text-xl sm:text-2xl font-extrabold font-display text-white flex items-center gap-2 mt-0.5">
            <CalendarDays className="w-6 h-6 text-[#D4AF37]" />
            <span>Financial Calendar &amp; Agenda</span>
          </h2>
          <p className="text-xs sm:text-sm text-emerald-100/90 mt-0.5">
            Track daily income, expenses, EMIs, Credit Card dues &amp; Rental schedules together.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-white/10 border border-white/20 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setSelectedMonth(shiftYearMonth(selectedMonth, -1))}
              className="p-1.5 rounded-lg text-white hover:bg-white/15"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 text-xs font-bold text-white whitespace-nowrap tabular-nums">
              {formatISTMonthLabel(selectedMonth, 'long')}
            </span>
            <button
              type="button"
              onClick={() => setSelectedMonth(shiftYearMonth(selectedMonth, 1))}
              className="p-1.5 rounded-lg text-white hover:bg-white/15"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="inline-flex rounded-xl bg-white/10 p-1 border border-white/20">
            {(['monthly', 'weekly', 'daily'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold capitalize transition whitespace-nowrap ${
                  viewMode === m ? 'bg-[#D4AF37] text-[#064E3B] shadow-2xs' : 'text-emerald-100 hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Type Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'all', label: 'All Events' },
            { id: 'expense', label: 'Expenses' },
            { id: 'income', label: 'Income' },
            { id: 'loan', label: 'Loan EMIs' },
            { id: 'rent', label: 'Rent & Lease' },
            { id: 'credit_card', label: 'Credit Cards' },
            { id: 'party', label: 'Business Parties' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTypeFilter(item.id)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition whitespace-nowrap ${
              typeFilter === item.id
                ? 'border-[#047857] bg-[#047857] text-white'
                : 'border-[#E5E7EB] bg-white text-[#064E3B] hover:bg-emerald-50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Main Calendar Area */}
        <div className="xl:col-span-2 rounded-2xl aurora-glass-card p-4 sm:p-5 shadow-2xs">
          {viewMode === 'monthly' && (
            <>
              <div className="grid grid-cols-7 text-center text-[11px] font-bold uppercase tracking-wider text-slate-400 pb-2 border-b border-slate-100">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <div key={d}>{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5 pt-2">
                {Array.from({ length: firstWeekday }).map((_, idx) => (
                  <div key={`pad-${idx}`} className="min-h-[76px] rounded-xl bg-slate-50/40" />
                ))}
                {Array.from({ length: daysInMonth }).map((_, idx) => {
                  const day = idx + 1;
                  const dateStr = `${selectedMonth}-${String(day).padStart(2, '0')}`;
                  const dayEvents = eventsByDate[dateStr] || [];
                  const isSelected = activeDayStr === dateStr;
                  const isToday = dateStr === getISTDateString();

                  const dayInflow = dayEvents
                    .filter((e) => e.kind === 'income' || (e.kind === 'rent' && e.statusLabel === 'Received'))
                    .reduce((s, e) => s + e.amount, 0);
                  const dayOutflow = dayEvents
                    .filter((e) => e.kind !== 'income' && !(e.kind === 'rent' && e.statusLabel === 'Received'))
                    .reduce((s, e) => s + e.amount, 0);

                  return (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() => setSelectedDay(dateStr)}
                      className={`min-h-[76px] rounded-xl border p-1.5 text-left flex flex-col justify-between transition ${
                        isSelected
                          ? 'border-emerald-600 bg-emerald-50/60 ring-1 ring-emerald-600'
                          : isToday
                            ? 'border-indigo-300 bg-indigo-50/40'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span
                          className={`text-xs font-extrabold tabular-nums ${
                            isSelected ? 'text-emerald-800' : isToday ? 'text-indigo-700' : 'text-slate-700'
                          }`}
                        >
                          {day}
                        </span>
                        {dayEvents.length > 0 && (
                          <span className="text-[10px] font-bold text-slate-400">
                            {dayEvents.length}
                          </span>
                        )}
                      </div>

                      <div className="space-y-0.5 w-full overflow-hidden">
                        {dayInflow > 0 && (
                          <p className="text-[10px] font-bold text-emerald-700 truncate tabular-nums">
                            +{formatINR(dayInflow)}
                          </p>
                        )}
                        {dayOutflow > 0 && (
                          <p className="text-[10px] font-bold text-red-600 truncate tabular-nums">
                            -{formatINR(dayOutflow)}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {viewMode === 'weekly' && (
            <div className="space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900">
                Week Containing {formatISTDateLabel(activeDayStr)}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {weeklyDates.map((dStr) => {
                  const list = eventsByDate[dStr] || [];
                  return (
                    <div
                      key={dStr}
                      onClick={() => setSelectedDay(dStr)}
                      className={`rounded-xl border p-3 cursor-pointer transition ${
                        activeDayStr === dStr
                          ? 'border-emerald-500 bg-emerald-50/50'
                          : 'border-slate-200 bg-slate-50/40 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-extrabold text-slate-800">
                          {formatISTDateLabel(dStr)}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-500">
                          {list.length} item(s)
                        </span>
                      </div>
                      {list.length === 0 ? (
                        <p className="text-xs text-slate-400">No items scheduled</p>
                      ) : (
                        <div className="space-y-1.5">
                          {list.slice(0, 4).map((ev) => (
                            <div key={ev.id} className="flex items-center justify-between text-xs">
                              <span className="truncate font-medium text-slate-700">{ev.title}</span>
                              <span className="font-bold tabular-nums text-slate-900 shrink-0 ml-2">
                                {formatINR(ev.amount)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {viewMode === 'daily' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-slate-900">
                  Daily Agenda — {formatISTDateLabel(activeDayStr)}
                </h3>
                <input
                  type="date"
                  value={activeDayStr}
                  onChange={(e) => {
                    if (e.target.value) {
                      setSelectedDay(e.target.value);
                      setSelectedMonth(e.target.value.slice(0, 7));
                    }
                  }}
                  className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold"
                />
              </div>

              {activeDayEvents.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  No scheduled dues or transactions on {formatISTDateLabel(activeDayStr)}.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {activeDayEvents.map((ev) => {
                    const Icon = getKindIcon(ev.kind);
                    return (
                      <div key={ev.id} className="flex items-center justify-between gap-3 p-3.5">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="rounded-xl bg-slate-100 p-2 text-slate-600 shrink-0">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">{ev.title}</p>
                            <p className="text-[11px] text-slate-500 truncate">{ev.subtitle}</p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-extrabold tabular-nums text-slate-900">
                            {formatINR(ev.amount)}
                          </p>
                          <span
                            className={`inline-block mt-0.5 rounded-md border px-2 py-0.5 text-[10px] font-bold ${getToneBadge(
                              ev.tone
                            )}`}
                          >
                            {ev.statusLabel}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Side: Selected Day Detail Drawer */}
        <div className="rounded-2xl aurora-glass-card p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                {formatISTDateLabel(activeDayStr)}
              </h3>
              <p className="text-xs text-slate-500">
                {activeDayEvents.length} item(s) on selected day
              </p>
            </div>
            {selectedDay !== getISTDateString() && (
              <button
                type="button"
                onClick={() => setSelectedDay(getISTDateString())}
                className="text-xs font-bold text-emerald-700 hover:underline flex items-center gap-1"
              >
                <X className="w-3 h-3" />
                <span>Today</span>
              </button>
            )}
          </div>

          {activeDayEvents.length === 0 ? (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-5 text-center text-xs text-slate-500">
              Tap any highlighted date on the calendar to inspect scheduled bills, EMIs, or daily cashflow.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
              {activeDayEvents.map((ev) => {
                const Icon = getKindIcon(ev.kind);
                return (
                  <div
                    key={ev.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 flex items-start justify-between gap-2.5"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{ev.title}</p>
                        <p className="text-[11px] text-slate-500 truncate">{ev.subtitle}</p>
                        <span
                          className={`inline-block mt-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${getToneBadge(
                            ev.tone
                          )}`}
                        >
                          {ev.statusLabel}
                        </span>
                      </div>
                    </div>
                    <span className="text-xs font-extrabold tabular-nums text-slate-900 shrink-0">
                      {formatINR(ev.amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
