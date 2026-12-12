import React, { useMemo, useState } from 'react';
import { FamilyFinanceDB, VehicleProfile } from '../../types/finance';
import { formatINR } from '../../utils/finance';
import { getISTDateString, getISTYearMonth, shiftYearMonth } from '../../utils/dateIST';
import {
  buildVehicleCalendarEventsMap,
  VehicleCalendarCategory,
  VehicleCalendarDayEvent,
} from '../../utils/vehicleFinance';
import { ResponsiveModal } from '../ResponsiveModal';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';

interface VehicleCalendarTabProps {
  db: FamilyFinanceDB;
  vehicles: VehicleProfile[];
  selectedVehicleId: string;
}

const DOT_COLOR_MAP: Record<VehicleCalendarCategory, string> = {
  driving: 'bg-emerald-600',
  fuel: 'bg-blue-600',
  maintenance: 'bg-orange-500',
  service_due: 'bg-red-600',
  doc_expiry: 'bg-purple-600',
};

const BADGE_CLASS_MAP: Record<VehicleCalendarCategory, string> = {
  driving: 'bg-emerald-100 text-emerald-800',
  fuel: 'bg-blue-100 text-blue-800',
  maintenance: 'bg-orange-100 text-orange-800',
  service_due: 'bg-red-100 text-red-700',
  doc_expiry: 'bg-purple-100 text-purple-800',
};

export const VehicleCalendarTab: React.FC<VehicleCalendarTabProps> = ({
  db,
  selectedVehicleId,
}) => {
  const [viewMode, setViewMode] = useState<'monthly' | 'weekly' | 'daily'>('monthly');
  const [monthKey, setMonthKey] = useState(getISTYearMonth());
  const [selectedDay, setSelectedDay] = useState<string>(getISTDateString());
  const [dayModalDate, setDayModalDate] = useState<string | null>(null);
  const [filters, setFilters] = useState<Record<VehicleCalendarCategory, boolean>>({
    driving: true,
    fuel: true,
    maintenance: true,
    service_due: true,
    doc_expiry: true,
  });

  const allEventsMap = useMemo(
    () =>
      buildVehicleCalendarEventsMap(db, {
        vehicleId: selectedVehicleId,
      }),
    [db, selectedVehicleId]
  );

  const filteredEventsMap = useMemo(() => {
    const out = new Map<string, VehicleCalendarDayEvent[]>();
    for (const [dt, evs] of allEventsMap.entries()) {
      const keep = evs.filter((e) => filters[e.category]);
      if (keep.length > 0) out.set(dt, keep);
    }
    return out;
  }, [allEventsMap, filters]);

  const [yearNum, monthNum] = monthKey.split('-').map(Number);

  const monthDays = useMemo(() => {
    const firstDayOfWeek = new Date(Date.UTC(yearNum, monthNum - 1, 1)).getUTCDay();
    const totalDays = new Date(Date.UTC(yearNum, monthNum, 0)).getUTCDate();
    const cells: Array<{ date: string | null; day: number | null }> = [];
    for (let i = 0; i < firstDayOfWeek; i++) cells.push({ date: null, day: null });
    for (let d = 1; d <= totalDays; d++) {
      cells.push({
        date: `${yearNum}-${String(monthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
        day: d,
      });
    }
    return cells;
  }, [yearNum, monthNum]);

  const weeklyDays = useMemo(() => {
    const [sy, sm, sd] = selectedDay.split('-').map(Number);
    const base = new Date(Date.UTC(sy, sm - 1, sd));
    const dow = base.getUTCDay();
    const res: string[] = [];
    for (let i = 0; i < 7; i++) {
      const dt = new Date(Date.UTC(sy, sm - 1, sd - dow + i));
      res.push(dt.toISOString().slice(0, 10));
    }
    return res;
  }, [selectedDay]);

  const modalEvents = dayModalDate ? filteredEventsMap.get(dayModalDate) || [] : [];

  return (
    <div className="space-y-4">
      {/* Controls & Color Filters */}
      <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMonthKey((m) => shiftYearMonth(m, -1))}
              className="p-2 rounded-xl border border-[#E3EAE5] hover:bg-[#EEF3F0]"
              aria-label="Previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[#087F5B]" />
              <input
                type="month"
                value={monthKey}
                onChange={(e) => e.target.value && setMonthKey(e.target.value)}
                className="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-bold text-[#173B32]"
              />
            </div>
            <button
              type="button"
              onClick={() => setMonthKey((m) => shiftYearMonth(m, 1))}
              className="p-2 rounded-xl border border-[#E3EAE5] hover:bg-[#EEF3F0]"
              aria-label="Next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="inline-flex rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] p-0.5">
            {(['monthly', 'weekly', 'daily'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize ${
                  viewMode === m ? 'bg-[#087F5B] text-white' : 'text-slate-600'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {/* Color Legend Toggles */}
        <div className="flex flex-wrap gap-2 pt-1">
          {(
            [
              { key: 'driving', label: 'Driving / KM', dot: 'bg-emerald-600' },
              { key: 'fuel', label: 'Fuel / EV Refill', dot: 'bg-blue-600' },
              { key: 'maintenance', label: 'Maintenance / Repair', dot: 'bg-orange-500' },
              { key: 'service_due', label: 'Service Due / Overdue', dot: 'bg-red-600' },
              { key: 'doc_expiry', label: 'Document Expiry', dot: 'bg-purple-600' },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilters((prev) => ({ ...prev, [f.key]: !prev[f.key] }))}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                filters[f.key]
                  ? 'border-[#173B32]/20 bg-[#F8FAF8] text-[#173B32]'
                  : 'border-slate-200 bg-white text-slate-400 line-through'
              }`}
            >
              <span className={`w-2.5 h-2.5 rounded-full ${f.dot}`} />
              <span>{f.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Calendar Views */}
      {viewMode === 'monthly' && (
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-4">
          <div className="grid grid-cols-7 text-center text-[11px] font-bold text-slate-400 uppercase pb-2">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {monthDays.map((cell, i) => {
              if (!cell.date) return <div key={`blank-${i}`} className="min-h-[68px]" />;
              const events = filteredEventsMap.get(cell.date) || [];
              const uniqueCategories = Array.from(new Set(events.map((e) => e.category)));
              const isToday = cell.date === getISTDateString();
              return (
                <button
                  key={cell.date}
                  type="button"
                  onClick={() => {
                    setSelectedDay(cell.date!);
                    setDayModalDate(cell.date!);
                  }}
                  className={`min-h-[68px] p-1.5 rounded-xl border text-left flex flex-col justify-between transition hover:border-[#087F5B] ${
                    isToday
                      ? 'border-[#087F5B] bg-[#EEF3F0]/60'
                      : events.length > 0
                        ? 'border-[#E3EAE5] bg-[#F8FAF8]'
                        : 'border-slate-100 bg-white'
                  }`}
                >
                  <span className="text-xs font-extrabold text-[#173B32]">{cell.day}</span>
                  {uniqueCategories.length > 0 && (
                    <div className="space-y-1">
                      <div className="flex flex-wrap gap-1">
                        {uniqueCategories.map((cat) => (
                          <span
                            key={cat}
                            className={`w-2 h-2 rounded-full ${DOT_COLOR_MAP[cat]}`}
                          />
                        ))}
                      </div>
                      <span className="text-[10px] font-bold text-slate-500 block truncate">
                        {events.length} event{events.length > 1 ? 's' : ''}
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {viewMode === 'weekly' && (
        <div className="rounded-2xl border border-[#E3EAE5] bg-white divide-y divide-[#EEF3F0]">
          {weeklyDays.map((d) => {
            const evs = filteredEventsMap.get(d) || [];
            return (
              <div key={d} className="p-4 flex flex-wrap items-start justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setDayModalDate(d)}
                  className="font-extrabold text-[#173B32] hover:underline"
                >
                  {d}
                </button>
                <div className="flex flex-wrap gap-1.5">
                  {evs.length === 0 ? (
                    <span className="text-slate-400">No events</span>
                  ) : (
                    evs.map((e) => (
                      <span
                        key={e.id}
                        className={`px-2 py-0.5 rounded-lg font-bold ${BADGE_CLASS_MAP[e.category]}`}
                      >
                        {e.title}
                      </span>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {viewMode === 'daily' && (
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-extrabold text-sm text-[#173B32]">Daily Activity — {selectedDay}</h4>
            <input
              type="date"
              value={selectedDay}
              onChange={(e) => e.target.value && setSelectedDay(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>
          {(filteredEventsMap.get(selectedDay) || []).length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              No vehicle activity recorded on {selectedDay}.
            </p>
          ) : (
            <div className="space-y-2">
              {(filteredEventsMap.get(selectedDay) || []).map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded-xl border border-[#EEF3F0] bg-[#F8FAF8] flex items-center justify-between text-xs"
                >
                  <div>
                    <p className="font-bold text-[#173B32]">
                      {ev.vehicleName} — {ev.title}
                    </p>
                    <p className="text-slate-500">{ev.subtitle}</p>
                  </div>
                  {typeof ev.amount === 'number' && ev.amount > 0 && (
                    <span className="font-black text-[#087F5B] tabular-nums">
                      {formatINR(ev.amount)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Daily Summary Modal */}
      {dayModalDate && (
        <ResponsiveModal
          isOpen={Boolean(dayModalDate)}
          onClose={() => setDayModalDate(null)}
          maxWidthClass="max-w-lg"
          title={`Vehicle Day Summary — ${dayModalDate}`}
          subtitle={`${modalEvents.length} activity event(s)`}
        >
          {modalEvents.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No vehicle driving, fuel, maintenance, service, or document events on this date.
            </p>
          ) : (
            <div className="space-y-2.5">
              {modalEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase mb-1 ${
                        BADGE_CLASS_MAP[ev.category]
                      }`}
                    >
                      {ev.category.replace('_', ' ')}
                    </span>
                    <p className="font-extrabold text-[#173B32]">
                      {ev.vehicleName} — {ev.title}
                    </p>
                    <p className="text-slate-500">{ev.subtitle}</p>
                  </div>
                  {typeof ev.amount === 'number' && ev.amount > 0 && (
                    <span className="font-black text-[#087F5B] tabular-nums shrink-0">
                      {formatINR(ev.amount)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </ResponsiveModal>
      )}
    </div>
  );
};
