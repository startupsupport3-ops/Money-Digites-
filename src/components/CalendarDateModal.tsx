import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { getISTDateString, shiftYearMonth } from '../utils/dateIST';
import { useBackOverlay } from '../context/BackNavigationContext';

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export interface CalendarDateModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  selectedDate?: string | null;
  initialYearMonth?: string;
  activityByDate?: Record<string, number>;
  allowEntireMonth?: boolean;
  onSelectDate: (dateStr: string) => void;
  onSelectEntireMonth?: (yearMonth: string) => void;
  minDate?: string;
  maxDate?: string;
}

function parseYearMonth(ym?: string | null): [number, number] {
  const fallback = getISTDateString().slice(0, 7);
  const raw = ym && /^\d{4}-\d{2}/.test(ym) ? ym.slice(0, 7) : fallback;
  const [yStr, mStr] = raw.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  return [
    Number.isFinite(y) && y >= 2000 && y <= 2100 ? y : 2026,
    Number.isFinite(m) && m >= 1 && m <= 12 ? m : 11,
  ];
}

export const CalendarDateModal: React.FC<CalendarDateModalProps> = ({
  isOpen,
  onClose,
  title = 'Select Month, Year or Date (IST)',
  selectedDate,
  initialYearMonth,
  activityByDate,
  allowEntireMonth = false,
  onSelectDate,
  onSelectEntireMonth,
  minDate,
  maxDate,
}) => {
  const todayIST = getISTDateString();
  const [initY, initM] = parseYearMonth(selectedDate || initialYearMonth);
  const [pickerYear, setPickerYear] = useState(initY);
  const [pickerMonth, setPickerMonth] = useState(initM);

  useBackOverlay(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return;
    const [y, m] = parseYearMonth(selectedDate || initialYearMonth);
    setPickerYear(y);
    setPickerMonth(m);
  }, [isOpen, selectedDate, initialYearMonth]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(Date.UTC(pickerYear, pickerMonth - 1, 1));
    // Monday=0 .. Sunday=6
    const startOffset = (firstDay.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(pickerYear, pickerMonth, 0)).getUTCDate();

    const cells: Array<{ day: number | null; dateStr?: string }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const mStr = String(pickerMonth).padStart(2, '0');
      const dStr = String(d).padStart(2, '0');
      cells.push({ day: d, dateStr: `${pickerYear}-${mStr}-${dStr}` });
    }
    return cells;
  }, [pickerYear, pickerMonth]);

  if (!isOpen) return null;

  const yearOptions = Array.from({ length: 31 }, (_, idx) => 2015 + idx);
  if (!yearOptions.includes(pickerYear)) {
    yearOptions.push(pickerYear);
    yearOptions.sort((a, b) => a - b);
  }

  const handleShiftPickerMonth = (offset: number) => {
    const nextYm = shiftYearMonth(
      `${pickerYear}-${String(pickerMonth).padStart(2, '0')}`,
      offset
    );
    const [ny, nm] = nextYm.split('-').map((n) => parseInt(n, 10));
    setPickerYear(ny);
    setPickerMonth(nm);
  };

  const handleApplyMonth = () => {
    const ym = `${pickerYear}-${String(pickerMonth).padStart(2, '0')}`;
    onSelectEntireMonth?.(ym);
    onClose();
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center bg-slate-950/60 p-3 pt-4 sm:p-5 sm:pt-10 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Calendar date picker"
      data-testid="calendar-date-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        data-testid="calendar-modal-dialog"
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0D201A] shadow-2xl border border-slate-200 dark:border-emerald-800/60 overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)] animate-modal-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-4 py-3 border-b border-slate-100 dark:border-emerald-800/50 bg-slate-50 dark:bg-[#091813] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Calendar className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="text-sm font-bold text-slate-800 dark:text-emerald-50 truncate">{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close calendar"
            data-testid="calendar-close-btn"
            className="p-1.5 rounded-full text-slate-400 dark:text-emerald-300 hover:bg-slate-200 dark:hover:bg-emerald-900/50 hover:text-slate-700 dark:hover:text-white transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Calendar Body */}
        <div className="flex-1 min-h-0 p-4 overflow-y-auto overscroll-contain space-y-4">
          {/* Month & Year Navigation */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleShiftPickerMonth(-1)}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-emerald-800/50 hover:bg-slate-100 dark:hover:bg-emerald-900/40 text-slate-600 dark:text-emerald-200 transition"
              aria-label="Picker previous month"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2">
              <select
                aria-label="Select month"
                value={pickerMonth}
                onChange={(e) => setPickerMonth(parseInt(e.target.value, 10))}
                className="rounded-lg border border-slate-300 dark:border-emerald-800/60 px-2.5 py-1.5 text-xs font-bold text-slate-800 dark:text-emerald-100 bg-white dark:bg-[#10261F] focus:border-emerald-500 focus:outline-none"
              >
                {MONTH_NAMES.map((name, i) => (
                  <option key={name} value={i + 1}>
                    {name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select year"
                value={pickerYear}
                onChange={(e) => setPickerYear(parseInt(e.target.value, 10))}
                className="rounded-lg border border-slate-300 dark:border-emerald-800/60 px-2.5 py-1.5 text-xs font-bold text-slate-800 dark:text-emerald-100 bg-white dark:bg-[#10261F] focus:border-emerald-500 focus:outline-none"
              >
                {yearOptions.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => handleShiftPickerMonth(1)}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-emerald-800/50 hover:bg-slate-100 dark:hover:bg-emerald-900/40 text-slate-600 dark:text-emerald-200 transition"
              aria-label="Picker next month"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-slate-400 dark:text-emerald-300/70">
            <div>Mo</div>
            <div>Tu</div>
            <div>We</div>
            <div>Th</div>
            <div>Fr</div>
            <div>Sa</div>
            <div>Su</div>
          </div>

          {/* Day Grid */}
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, idx) => {
              if (!cell.day || !cell.dateStr) {
                return <div key={`empty-${idx}`} className="h-9" />;
              }
              const isSelected = selectedDate === cell.dateStr;
              const isToday = todayIST === cell.dateStr;
              const hasActivity = Boolean(activityByDate?.[cell.dateStr]);
              const isDisabled = Boolean(
                (minDate && cell.dateStr < minDate) || (maxDate && cell.dateStr > maxDate)
              );

              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  disabled={isDisabled}
                  data-testid={`calendar-day-${cell.dateStr}`}
                  onClick={() => {
                    onSelectDate(cell.dateStr!);
                    onClose();
                  }}
                  className={`h-9 rounded-lg flex flex-col items-center justify-center text-xs font-semibold relative transition ${
                    isDisabled
                      ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                      : isSelected
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : isToday
                          ? 'bg-emerald-50 dark:bg-emerald-900/55 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-600'
                          : 'hover:bg-slate-100 dark:hover:bg-emerald-900/40 text-slate-700 dark:text-emerald-100'
                  }`}
                >
                  <span>{cell.day}</span>
                  {hasActivity && !isDisabled && (
                    <span
                      className={`w-1 h-1 rounded-full mt-0.5 ${
                        isSelected ? 'bg-white' : 'bg-emerald-500'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 px-4 py-3 bg-slate-50 dark:bg-[#091813] border-t border-slate-200 dark:border-emerald-800/50 flex items-center justify-between gap-2">
          <button
            type="button"
            data-testid="calendar-today-btn"
            onClick={() => {
              onSelectDate(todayIST);
              onClose();
            }}
            className="rounded-xl bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-700/60 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition"
          >
            Today (IST)
          </button>

          {allowEntireMonth && onSelectEntireMonth ? (
            <button
              type="button"
              onClick={handleApplyMonth}
              className="rounded-xl bg-[#047857] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#064E3B] transition"
            >
              Entire {MONTH_NAMES[pickerMonth - 1]} {pickerYear}
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 dark:border-emerald-800/60 bg-white dark:bg-[#10261F] px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-emerald-100 hover:bg-slate-100 dark:hover:bg-emerald-900/40 transition"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
