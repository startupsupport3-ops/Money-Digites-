import React, { useMemo, useState } from 'react';
import { DonutSliceItem } from '../utils/dashboardFilters';
import { formatINR } from '../utils/finance';

interface InteractiveDonutChartProps {
  title: string;
  subtitle?: string;
  slices: DonutSliceItem[];
  totalAmount: number;
  centerLabel?: string;
  centerValueOverride?: string;
  emptyMessage?: string;
  footerNote?: string;
  testId?: string;
  onSelectSlice?: (slice: DonutSliceItem) => void;
  onInspectAll?: () => void;
}

const RADIUS = 54;
const STROKE_WIDTH = 22;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export const InteractiveDonutChart: React.FC<InteractiveDonutChartProps> = React.memo(
  ({
    title,
    subtitle,
    slices,
    totalAmount,
    centerLabel = 'Total',
    centerValueOverride,
    emptyMessage = 'No records in selected period.',
    footerNote,
    testId,
    onSelectSlice,
    onInspectAll,
  }) => {
    const [activeId, setActiveId] = useState<string | null>(null);

    const computedArcs = useMemo(() => {
      const valid = slices.filter((s) => s.amount > 0);
      const sum = valid.reduce((acc, s) => acc + s.amount, 0);
      if (sum <= 0) return [];
      let cumulative = 0;
      return valid.map((slice) => {
        const fraction = slice.amount / sum;
        const dashLength = fraction * CIRCUMFERENCE;
        const offset = -cumulative * CIRCUMFERENCE;
        cumulative += fraction;
        return {
          slice,
          dashArray: `${Math.max(1.5, dashLength - 1.5)} ${CIRCUMFERENCE}`,
          dashOffset: offset,
        };
      });
    }, [slices]);

    const activeSlice = useMemo(
      () => slices.find((s) => s.id === activeId) || null,
      [slices, activeId]
    );

    const hasData = computedArcs.length > 0;

    return (
      <div
        data-testid={testId}
        className="rounded-2xl border border-emerald-900/12 aurora-glass-card aurora-interactive p-4 sm:p-5 flex flex-col justify-between gap-3 hover:border-[#D4AF37]/65 transition"
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h4 className="text-xs font-extrabold font-display uppercase tracking-wider text-[#064E3B] truncate">
                {title}
              </h4>
              {subtitle && (
                <p className="text-[11px] text-slate-500 mt-0.5 truncate">{subtitle}</p>
              )}
            </div>
            {onInspectAll && (
              <button
                type="button"
                onClick={onInspectAll}
                className="text-[11px] font-bold text-[#047857] hover:text-[#064E3B] hover:underline shrink-0"
              >
                Details
              </button>
            )}
          </div>

          <div className="mt-4 flex flex-col sm:flex-row items-center gap-4">
            {/* Interactive SVG Donut Ring */}
            <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
              <svg
                viewBox="0 0 144 144"
                role="img"
                aria-label={`${title} donut chart`}
                className="w-full h-full -rotate-90 drop-shadow-[0_4px_12px_rgba(4,120,87,0.12)]"
              >
                <circle
                  cx="72"
                  cy="72"
                  r={RADIUS}
                  fill="none"
                  stroke="rgba(148, 163, 184, 0.24)"
                  strokeWidth={STROKE_WIDTH}
                />
                {computedArcs.map(({ slice, dashArray, dashOffset }) => {
                  const isActive = activeId === slice.id;
                  return (
                    <circle
                      key={slice.id}
                      cx="72"
                      cy="72"
                      r={RADIUS}
                      fill="none"
                      stroke={slice.color}
                      strokeWidth={isActive ? STROKE_WIDTH + 3 : STROKE_WIDTH}
                      strokeDasharray={dashArray}
                      strokeDashoffset={dashOffset}
                      opacity={activeId && !isActive ? 0.5 : 1}
                      className="cursor-pointer luxury-ring-progress"
                      onMouseEnter={() => setActiveId(slice.id)}
                      onMouseLeave={() => setActiveId(null)}
                      onClick={() => onSelectSlice?.(slice)}
                    >
                      <title>
                        {slice.label}: {formatINR(slice.amount)} ({slice.percentage}%)
                      </title>
                    </circle>
                  );
                })}
              </svg>

              <button
                type="button"
                onClick={() => {
                  if (activeSlice && onSelectSlice) onSelectSlice(activeSlice);
                  else if (onInspectAll) onInspectAll();
                }}
                className="absolute inset-4 rounded-full flex flex-col items-center justify-center text-center px-1.5 focus:outline-none"
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 truncate max-w-[84px]">
                  {activeSlice ? activeSlice.label : centerLabel}
                </span>
                <span className="text-xs sm:text-sm font-extrabold font-display text-[#0F172A] tabular-nums leading-tight mt-0.5">
                  {activeSlice
                    ? formatINR(activeSlice.amount)
                    : centerValueOverride || formatINR(totalAmount)}
                </span>
                {activeSlice ? (
                  <span className="text-[10px] font-extrabold text-[#047857] tabular-nums mt-0.5">
                    {activeSlice.percentage}%
                  </span>
                ) : null}
              </button>
            </div>

            {/* Interactive Legend with Exact ₹ Amounts & % */}
            <div className="w-full min-w-0 flex-1">
              {!hasData ? (
                <div className="py-4 text-center sm:text-left">
                  <p className="text-xs font-bold text-[#0F172A] tabular-nums">₹0</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{emptyMessage}</p>
                </div>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {slices.map((slice) => {
                    const isActive = activeId === slice.id;
                    return (
                      <button
                        key={slice.id}
                        type="button"
                        onMouseEnter={() => setActiveId(slice.id)}
                        onMouseLeave={() => setActiveId(null)}
                        onClick={() => onSelectSlice?.(slice)}
                        className={`w-full text-left rounded-lg px-2 py-1.5 transition flex items-center justify-between gap-2 ${
                          isActive
                            ? 'bg-emerald-50/90 ring-1 ring-emerald-500/35'
                            : 'hover:bg-emerald-50/70'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: slice.color }}
                          />
                          <span className="text-xs font-semibold text-slate-700 truncate">
                            {slice.label}
                          </span>
                        </span>
                        <span className="flex items-center gap-2 shrink-0 tabular-nums">
                          <span className="text-xs font-bold text-[#0F172A]">
                            {formatINR(slice.amount)}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-500 w-11 text-right">
                            {slice.percentage}%
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {footerNote && (
          <p className="text-[11px] text-slate-500 pt-2.5 border-t border-slate-200/80 truncate">
            {footerNote}
          </p>
        )}
      </div>
    );
  }
);

InteractiveDonutChart.displayName = 'InteractiveDonutChart';
