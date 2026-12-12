import React, { useEffect, useRef, useState } from 'react';
import { formatINR } from '../utils/finance';
import type { DashboardCardStyle } from '../types/finance';
import { ChevronRight } from 'lucide-react';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useCountUpNumber(target: number, durationMs = 480): number {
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

export interface BankingSummaryCardProps {
  id: string;
  title: string;
  amount: number;
  subtitle: string;
  secondaryMeta?: string;
  icon: React.ReactNode;
  iconBoxClass?: string;
  iconAnimClass?: string;
  amountClass?: string;
  progressPercent?: number;
  progressBarClass?: string;
  onClick?: () => void;
  testId?: string;
  amountTestId?: string;
  cardStyle?: DashboardCardStyle;
  variant?: 'balance-hero' | 'balance-card' | 'summary';
  isEmpty?: boolean;
  emptyLabel?: string;
}

export const BankingSummaryCard: React.FC<BankingSummaryCardProps> = React.memo(
  ({
    id,
    title,
    amount,
    subtitle,
    secondaryMeta,
    icon,
    iconBoxClass,
    iconAnimClass = '',
    amountClass,
    progressPercent,
    progressBarClass = 'bg-emerald-500',
    onClick,
    testId,
    amountTestId,
    cardStyle = 'aurora_glass',
    variant = 'summary',
    isEmpty = false,
    emptyLabel,
  }) => {
    const animatedAmount = useCountUpNumber(amount, 460);

    if (variant === 'balance-hero') {
      return (
        <button
          type="button"
          onClick={onClick}
          data-testid={testId || `banking-card-${id}`}
          data-card-style={cardStyle}
          className="group relative w-full text-left rounded-2xl luxury-hero-emerald border border-[#D4AF37]/50 p-4 sm:p-5 text-white shadow-md hover:-translate-y-0.5 hover:shadow-xl active:scale-[0.99] transition-all duration-200 overflow-hidden cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#FDE68A]">
                  {title}
                </span>
              </div>
              <p
                data-testid={amountTestId}
                className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight text-white tabular-nums mt-1.5 aurora-number-animate truncate"
              >
                {formatINR(animatedAmount)}
              </p>
              <p className="text-[11px] sm:text-xs text-emerald-100/90 mt-1 truncate">
                {subtitle}
              </p>
            </div>
            <div className="flex flex-col items-end justify-between gap-2 shrink-0">
              <div
                className={`w-10 h-10 rounded-xl bg-white/15 border border-[#D4AF37]/45 text-[#FDE68A] flex items-center justify-center shadow-xs ${iconAnimClass}`}
              >
                {icon}
              </div>
              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#FDE68A]/90 group-hover:translate-x-0.5 transition-transform">
                <span>Details</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>
        </button>
      );
    }

    const surfaceClass =
      cardStyle === 'royal_gold'
        ? 'border-[#D4AF37]/50 bg-gradient-to-br from-[#FFFEFA] to-[#FBF7EB] dark:from-[#0C211A] dark:to-[#13221B]'
        : cardStyle === 'minimal_emerald'
          ? 'border-emerald-900/15 bg-white dark:border-emerald-800/50 dark:bg-[#0B1F18]'
          : 'aurora-glass-card border-emerald-900/12 dark:border-emerald-800/45';

    const isBalanceCard = variant === 'balance-card';

    return (
      <button
        type="button"
        onClick={onClick}
        data-testid={testId || `banking-card-${id}`}
        data-card-style={cardStyle}
        className={`group w-full text-left rounded-2xl border aurora-interactive p-3.5 sm:p-4 flex flex-col justify-between gap-2 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#D4AF37]/70 hover:shadow-[0_10px_24px_rgba(4,120,87,0.12)] active:scale-[0.98] cursor-pointer ${
          isBalanceCard
            ? 'min-h-[104px] sm:min-h-[112px]'
            : 'min-h-[92px] sm:min-h-[98px]'
        } ${surfaceClass}`}
      >
        <div className="flex items-start justify-between gap-2 w-full">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center shrink-0 ${
                iconBoxClass ||
                'bg-emerald-50 text-[#047857] border border-emerald-200/80 dark:bg-emerald-950/70 dark:border-emerald-800/60 dark:text-emerald-300'
              } ${iconAnimClass}`}
            >
              {icon}
            </span>
            <span className="text-[11px] sm:text-xs font-extrabold uppercase tracking-wider text-[#064E3B] dark:text-emerald-200 truncate">
              {title}
            </span>
          </div>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-emerald-400/70 shrink-0 mt-1 group-hover:translate-x-0.5 group-hover:text-[#047857] dark:group-hover:text-emerald-200 transition-transform" />
        </div>

        <div className="min-w-0 w-full">
          {isEmpty && emptyLabel ? (
            <p
              data-testid={amountTestId}
              className="text-sm sm:text-base font-extrabold text-slate-500 dark:text-emerald-200/75 truncate"
            >
              {emptyLabel}
            </p>
          ) : (
            <p
              data-testid={amountTestId}
              className={`font-extrabold font-display tabular-nums aurora-number-animate truncate ${
                isBalanceCard ? 'text-lg sm:text-xl' : 'text-base sm:text-lg'
              } ${amountClass || 'text-[#0F172A] dark:text-emerald-50'}`}
            >
              {formatINR(animatedAmount)}
            </p>
          )}

          {typeof progressPercent === 'number' && Number.isFinite(progressPercent) && (
            <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-[#0A1914] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${progressBarClass}`}
                style={{ width: `${Math.max(0, Math.min(100, progressPercent))}%` }}
              />
            </div>
          )}

          <p className="text-[11px] text-slate-600 dark:text-emerald-200/80 truncate mt-1">
            {subtitle}
          </p>
          {secondaryMeta && (
            <p className="text-[10px] font-semibold text-slate-500 dark:text-emerald-300/75 truncate mt-0.5 tabular-nums">
              {secondaryMeta}
            </p>
          )}
        </div>
      </button>
    );
  }
);

BankingSummaryCard.displayName = 'BankingSummaryCard';
