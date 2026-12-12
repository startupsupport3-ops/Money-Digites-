import React from 'react';
import { ResponsiveModal } from './ResponsiveModal';
import { formatINR } from '../utils/finance';
import { formatISTDateLabel } from '../utils/dateIST';
import { ExternalLink, Calculator } from 'lucide-react';

export interface BreakdownRow {
  id: string;
  date?: string;
  title: string;
  subtitle?: string;
  amount: number;
  badge?: string;
  badgeClass?: string;
}

export interface BreakdownData {
  title: string;
  periodLabel: string;
  totalAmount: number;
  formula?: string;
  rows: BreakdownRow[];
  emptyMessage?: string;
  navigateLabel?: string;
  onNavigate?: () => void;
}

interface BreakdownModalProps {
  data: BreakdownData | null;
  onClose: () => void;
}

export const BreakdownModal: React.FC<BreakdownModalProps> = ({ data, onClose }) => {
  if (!data) return null;

  return (
    <ResponsiveModal
      isOpen={Boolean(data)}
      onClose={onClose}
      maxWidthClass="max-w-xl"
      headerBgClass="bg-[#FBF9F5] dark:bg-[#091813]"
      title={data.title}
      subtitle={`Traceable source records · ${data.periodLabel}`}
      footer={
        <div className="flex items-center justify-between gap-2">
          {data.onNavigate ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                data.onNavigate?.();
              }}
              className="flex items-center gap-1.5 rounded-xl bg-[#047857] px-4 py-2 text-xs font-bold text-white hover:bg-[#064E3B] transition"
            >
              <span>{data.navigateLabel || 'Open Module'}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#E5E7EB] dark:border-emerald-800/60 bg-white dark:bg-[#10261F] px-4 py-2 text-xs font-bold text-[#111827] dark:text-emerald-100 hover:bg-slate-50 dark:hover:bg-emerald-900/40 transition"
          >
            Close
          </button>
        </div>
      }
    >
      <div className="rounded-2xl luxury-hero-emerald text-white p-4 flex items-center justify-between gap-3 border border-[#D4AF37]/40">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#ECFDF5]/80">
            Verified Total ({data.periodLabel})
          </p>
          <p className="text-2xl font-extrabold font-display mt-0.5 tabular-nums">
            {formatINR(data.totalAmount)}
          </p>
        </div>
        <div className="text-right text-xs text-[#ECFDF5]/85 tabular-nums">
          <span className="font-bold text-white">{data.rows.length}</span> source{' '}
          {data.rows.length === 1 ? 'entry' : 'entries'}
        </div>
      </div>

      {data.formula && (
        <div className="flex items-start gap-2 rounded-xl bg-[#ECFDF5] dark:bg-emerald-950/60 border border-[#D1FAE5] dark:border-emerald-800/50 px-3.5 py-2.5 text-xs text-[#064E3B] dark:text-emerald-200">
          <Calculator className="w-4 h-4 text-[#047857] dark:text-emerald-300 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Calculation: </span>
            <span>{data.formula}</span>
          </div>
        </div>
      )}

      {data.rows.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500 dark:text-emerald-300/75 border border-dashed border-[#E5E7EB] dark:border-emerald-800/50 rounded-xl">
          {data.emptyMessage || 'No matching source records for this selection.'}
        </div>
      ) : (
        <div className="divide-y divide-[#F3F4F6] dark:divide-emerald-800/45 border border-[#E5E7EB] dark:border-emerald-800/50 rounded-xl overflow-hidden">
          {data.rows.map((row) => (
            <div
              key={row.id}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white dark:bg-[#0D201A] hover:bg-[#FBF9F5] dark:hover:bg-emerald-950/50"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-[#111827] dark:text-emerald-100 truncate">{row.title}</p>
                <p className="text-xs text-slate-500 dark:text-emerald-300/75 truncate mt-0.5">
                  {[
                    row.date ? formatISTDateLabel(row.date) : '',
                    row.badge || '',
                    row.subtitle || 'Recorded entry',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <span className="text-sm font-bold text-[#064E3B] dark:text-emerald-200 shrink-0 tabular-nums">
                {formatINR(row.amount)}
              </span>
            </div>
          ))}
        </div>
      )}
    </ResponsiveModal>
  );
};
