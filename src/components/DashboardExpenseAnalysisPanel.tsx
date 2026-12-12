import React from 'react';
import { LanguageCode } from '../types/finance';
import {
  ExpenseAnalysisCategoryId,
  TenCategoryExpenseAnalysisResult,
  TenCategoryExpenseItem,
} from '../utils/dashboardFilters';
import { formatINR } from '../utils/finance';
import { translate, TranslationKey } from '../utils/i18n';
import { BreakdownData } from './BreakdownModal';
import { ArrowDownRight, ArrowUpRight, Layers, Minus } from 'lucide-react';

interface DashboardExpenseAnalysisPanelProps {
  analysis: TenCategoryExpenseAnalysisResult;
  periodLabel: string;
  language?: LanguageCode;
  onInspectBreakdown: (data: BreakdownData) => void;
  onNavigateToExpenses: () => void;
}

const ANALYSIS_KEY_BY_ID: Record<ExpenseAnalysisCategoryId, TranslationKey> = {
  house_rent: 'analysis.houseRent',
  bescom: 'analysis.bescom',
  groceries: 'analysis.groceries',
  food: 'analysis.food',
  education: 'analysis.education',
  medical: 'analysis.medical',
  transport: 'analysis.transport',
  salaries: 'analysis.salaries',
  business: 'analysis.business',
  other: 'analysis.other',
};

export const DashboardExpenseAnalysisPanel: React.FC<DashboardExpenseAnalysisPanelProps> =
  React.memo(({ analysis, periodLabel, language = 'en', onInspectBreakdown, onNavigateToExpenses }) => {
    const handleInspectCategory = (cat: TenCategoryExpenseItem, localizedLabel: string) => {
      onInspectBreakdown({
        title: `${localizedLabel} (${periodLabel})`,
        periodLabel: `${analysis.fromDate} → ${analysis.toDate}`,
        totalAmount: cat.amount,
        formula: `Current period: ${formatINR(cat.amount)} (${cat.sharePercent}% of analyzed expenses) • Previous comparison (${analysis.prevFromDate} → ${analysis.prevToDate}): ${formatINR(cat.previousAmount)}`,
        rows: cat.records.map((r) => ({
          id: r.id,
          date: r.date,
          title: r.title,
          subtitle: r.subtitle,
          amount: r.amount,
          badge: r.status,
          badgeClass:
            r.status === 'Paid'
              ? 'bg-emerald-100 text-emerald-800'
              : 'bg-amber-100 text-amber-800',
        })),
        navigateLabel: 'Manage Expenses',
        onNavigate: onNavigateToExpenses,
      });
    };

    return (
      <section
        aria-label="Expense Analysis 10 Categories"
        data-testid="expense-analysis-panel"
        className="rounded-2xl border border-emerald-900/12 aurora-glass-card p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#047857] shrink-0" />
              <h3 className="text-sm sm:text-base font-extrabold font-display text-[#0F172A]">
                {translate(language, 'section.expenseAnalysisTitle', 'Expense Analysis (10 Categories)')}
              </h3>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              {periodLabel} ({analysis.fromDate} → {analysis.toDate}) compared with{' '}
              <strong className="text-[#064E3B]">
                {analysis.prevFromDate} → {analysis.prevToDate}
              </strong>
            </p>
          </div>

          <div className="flex items-center gap-4 text-right tabular-nums">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Period Total
              </p>
              <p className="text-base sm:text-lg font-extrabold font-display text-[#0F172A] aurora-number-animate">
                {formatINR(analysis.totalAmount)}
              </p>
            </div>
            <div className="pl-4 border-l border-slate-200">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                vs Prev Period
              </p>
              <p
                className={`text-xs sm:text-sm font-black ${
                  analysis.overallChangePercent === null
                    ? 'text-[#047857]'
                    : analysis.overallChangePercent > 0
                      ? 'text-rose-600'
                      : analysis.overallChangePercent < 0
                        ? 'text-[#047857]'
                        : 'text-slate-500'
                }`}
              >
                {analysis.overallChangePercent === null
                  ? analysis.totalAmount > 0
                    ? 'New'
                    : '0%'
                  : `${analysis.overallChangePercent > 0 ? '+' : ''}${analysis.overallChangePercent}%`}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {analysis.categories
            .filter((cat) => cat.id !== 'house_rent' && cat.id !== 'bescom')
            .map((cat) => {
            const localizedLabel = translate(language, ANALYSIS_KEY_BY_ID[cat.id], cat.label);
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleInspectCategory(cat, localizedLabel)}
                className="text-left rounded-xl border border-emerald-900/12 bg-white/80 hover:bg-emerald-50/70 hover:border-[#D4AF37]/65 p-3.5 aurora-interactive flex flex-col justify-between gap-2.5 shadow-xs"
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="text-xs font-bold text-[#0F172A] truncate">
                        {localizedLabel}
                      </span>
                    </span>
                    <span className="text-[11px] font-bold text-slate-500 tabular-nums shrink-0">
                      {cat.sharePercent}%
                    </span>
                  </div>

                  <p className="text-base font-extrabold font-display text-[#0F172A] mt-1.5 tabular-nums aurora-number-animate">
                    {formatINR(cat.amount)}
                  </p>

                  <div className="h-1.5 w-full rounded-full bg-slate-200/80 overflow-hidden mt-2">
                    <div
                      className="h-full rounded-full aurora-bar-animate transition-all duration-300"
                      style={{
                        width: `${cat.amount > 0 ? Math.max(4, cat.sharePercent) : 0}%`,
                        backgroundColor: cat.color,
                      }}
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-1 text-[11px] pt-1 border-t border-slate-200/70 tabular-nums">
                  <span className="text-slate-500 truncate">
                    Prev: {formatINR(cat.previousAmount)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 font-bold shrink-0 ${
                      cat.comparisonDirection === 'up'
                        ? 'text-rose-600'
                        : cat.comparisonDirection === 'down'
                          ? 'text-[#047857]'
                          : cat.comparisonDirection === 'new'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                    }`}
                  >
                    {cat.comparisonDirection === 'up' && <ArrowUpRight className="w-3 h-3" />}
                    {cat.comparisonDirection === 'down' && <ArrowDownRight className="w-3 h-3" />}
                    {(cat.comparisonDirection === 'flat' || cat.comparisonDirection === 'new') && (
                      <Minus className="w-3 h-3" />
                    )}
                    <span>
                      {cat.comparisonDirection === 'new'
                        ? 'New'
                        : cat.changePercent !== null
                          ? `${cat.changePercent > 0 ? '+' : ''}${cat.changePercent}%`
                          : '0%'}
                    </span>
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    );
  });

DashboardExpenseAnalysisPanel.displayName = 'DashboardExpenseAnalysisPanel';
