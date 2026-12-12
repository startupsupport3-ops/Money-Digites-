import React, { useEffect, useId, useRef, useState } from 'react';
import { PrimaryBalanceIndicator } from '../utils/dashboardFilters';
import { formatINR } from '../utils/finance';
import type { DashboardCardStyle } from '../types/finance';

interface CircularIndicatorCardProps {
  indicator: PrimaryBalanceIndicator;
  icon?: React.ReactNode;
  iconBgClass?: string;
  onClick?: () => void;
  testId?: string;
  amountTestId?: string;
  isProminent?: boolean;
  cardStyle?: DashboardCardStyle;
}

const RADIUS = 34;
const STROKE = 7;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function useCountUpNumber(target: number, durationMs = 520): number {
  const safeTarget = Number.isFinite(target) ? target : 0;
  const [displayValue, setDisplayValue] = useState<number>(() =>
    prefersReducedMotion() ? safeTarget : 0
  );
  const prevValueRef = useRef<number>(prefersReducedMotion() ? safeTarget : 0);

  useEffect(() => {
    if (prefersReducedMotion()) {
      prevValueRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    const startValue = prevValueRef.current;
    if (Math.abs(safeTarget - startValue) < 0.01) {
      prevValueRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = startValue + (safeTarget - startValue) * eased;
      setDisplayValue(progress >= 1 ? safeTarget : Math.round(next));
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        prevValueRef.current = safeTarget;
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      prevValueRef.current = safeTarget;
    };
  }, [safeTarget, durationMs]);

  return displayValue;
}

export const CircularIndicatorCard: React.FC<CircularIndicatorCardProps> = React.memo(
  ({
    indicator,
    icon,
    iconBgClass,
    onClick,
    testId,
    amountTestId,
    isProminent = false,
    cardStyle = 'aurora_glass',
  }) => {
    const gradId = useId().replace(/:/g, '');
    const targetPct = Math.max(
      0,
      Math.min(100, Number.isFinite(indicator.percentage) ? indicator.percentage : 0)
    );
    const displayPct = Number.isFinite(indicator.displayPercentage)
      ? indicator.displayPercentage
      : 0;
    const [animatedPct, setAnimatedPct] = useState<number>(() =>
      prefersReducedMotion() ? targetPct : 0
    );

    useEffect(() => {
      if (prefersReducedMotion()) {
        setAnimatedPct(targetPct);
        return;
      }
      const raf = requestAnimationFrame(() => setAnimatedPct(targetPct));
      return () => cancelAnimationFrame(raf);
    }, [targetPct]);

    const animatedAmount = useCountUpNumber(indicator.amount, 540);
    const dashOffset = CIRCUMFERENCE * (1 - animatedPct / 100);

    const cardSurfaceClass =
      cardStyle === 'royal_gold'
        ? isProminent
          ? 'border-[#D4AF37]/80 bg-gradient-to-br from-[#FFFDF7] via-[#FAF5E4] to-[#ECFDF5] dark:from-[#0C211A] dark:via-[#142921] dark:to-[#1F1B10] shadow-[0_14px_34px_rgba(212,175,55,0.16)]'
          : 'border-[#D4AF37]/55 bg-gradient-to-br from-[#FFFEFA] to-[#FBF7EB] dark:from-[#0A1D17] dark:to-[#13221B]'
        : cardStyle === 'minimal_emerald'
          ? isProminent
            ? 'border-emerald-600/50 bg-white dark:bg-[#0D231C] shadow-[0_10px_24px_rgba(4,120,87,0.10)]'
            : 'border-emerald-900/15 bg-white dark:border-emerald-800/50 dark:bg-[#0A1D17]'
          : isProminent
            ? 'aurora-glass-card border-[#D4AF37]/65 ring-1 ring-[#D4AF37]/25 shadow-[0_12px_30px_rgba(4,120,87,0.12)]'
            : 'aurora-glass-card border-emerald-900/12 dark:border-emerald-800/45';

    return (
      <button
        type="button"
        onClick={onClick}
        data-testid={testId || `circular-indicator-${indicator.id}`}
        data-card-style={cardStyle}
        className={`w-full text-center sm:text-left rounded-3xl border aurora-interactive animate-view-enter p-3.5 sm:p-5 flex flex-col sm:flex-row items-center gap-2.5 sm:gap-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#D4AF37]/75 hover:shadow-[0_14px_30px_rgba(4,120,87,0.14),0_0_0_2px_rgba(212,175,55,0.22)] active:scale-[0.97] active:shadow-[0_0_22px_rgba(13,148,136,0.25)] ${cardSurfaceClass}`}
      >
        <div className="relative w-16 h-16 sm:w-20 sm:h-20 shrink-0 flex items-center justify-center">
          <svg
            viewBox="0 0 88 88"
            className="w-full h-full -rotate-90 drop-shadow-[0_4px_12px_rgba(4,120,87,0.12)]"
            role="img"
            aria-label={`${indicator.label}: ${displayPct}%`}
          >
            <defs>
              <linearGradient id={`ring-${gradId}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={indicator.accentColor} />
                <stop offset="100%" stopColor={cardStyle === 'royal_gold' ? '#D4AF37' : '#10B981'} />
              </linearGradient>
            </defs>
            <circle
              cx="44"
              cy="44"
              r={RADIUS}
              fill="none"
              stroke="rgba(148, 163, 184, 0.24)"
              strokeWidth={STROKE}
            />
            <circle
              cx="44"
              cy="44"
              r={RADIUS}
              fill="none"
              stroke={`url(#ring-${gradId})`}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              className="luxury-ring-progress"
            />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-[11px] sm:text-xs font-extrabold text-[#064E3B] dark:text-emerald-200 tabular-nums">
            {displayPct}%
          </span>
        </div>

        <div className="min-w-0 flex-1 w-full">
          <div className="flex items-center justify-center sm:justify-start gap-1.5">
            {icon && (
              <span
                className={`inline-flex items-center justify-center w-5 h-5 rounded-lg shrink-0 ${
                  iconBgClass || 'bg-emerald-50 text-[#047857] dark:bg-emerald-950/70 dark:text-emerald-300'
                }`}
              >
                {icon}
              </span>
            )}
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#047857] dark:text-emerald-300 truncate">
              {indicator.label}
            </p>
          </div>
          <p
            data-testid={amountTestId}
            className={`font-extrabold font-display text-[#0F172A] dark:text-emerald-50 mt-1 tabular-nums aurora-number-animate truncate ${
              isProminent ? 'text-lg sm:text-2xl text-[#064E3B] dark:text-emerald-200' : 'text-base sm:text-xl'
            }`}
          >
            {formatINR(animatedAmount)}
          </p>
          <p className="text-[11px] font-medium text-slate-600 dark:text-emerald-200/75 mt-0.5 line-clamp-2 leading-snug">
            {indicator.subtitle}
          </p>
        </div>
      </button>
    );
  }
);

CircularIndicatorCard.displayName = 'CircularIndicatorCard';
