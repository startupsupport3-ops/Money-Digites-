import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calculator, Delete, X, Check } from 'lucide-react';
import { LanguageCode } from '../types/finance';
import { translate } from '../utils/i18n';
import { useOptionalLanguage } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';

interface AmountCalculatorProps {
  currentAmount?: string | number;
  onApply: (value: string) => void;
  buttonTitle?: string;
  language?: LanguageCode;
}

/**
 * Deterministic arithmetic parser supporting +, -, *, / and decimals (no eval).
 */
export function evaluateSafeArithmetic(rawExpr: string): number | null {
  const cleaned = String(rawExpr || '').replace(/[^0-9+\-*/.]/g, '');
  if (!cleaned) return null;

  const tokens: Array<number | string> = [];
  let numBuf = '';

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      numBuf += ch;
    } else if ('+-*/'.includes(ch)) {
      if (numBuf) {
        const parsed = Number(numBuf);
        if (!Number.isFinite(parsed)) return null;
        tokens.push(parsed);
        numBuf = '';
      } else if (ch === '-' && tokens.length === 0) {
        numBuf = '-';
        continue;
      } else {
        // Replace trailing operator cleanly
        if (tokens.length > 0 && typeof tokens[tokens.length - 1] === 'string') {
          tokens[tokens.length - 1] = ch;
        }
        continue;
      }
      tokens.push(ch);
    }
  }

  if (numBuf && numBuf !== '-') {
    const parsed = Number(numBuf);
    if (!Number.isFinite(parsed)) return null;
    tokens.push(parsed);
  }

  if (tokens.length === 0) return null;
  if (typeof tokens[tokens.length - 1] === 'string') {
    tokens.pop();
  }
  if (tokens.length === 0) return null;

  // Pass 1: * and /
  const pass1: Array<number | string> = [tokens[0]];
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i];
    const rhs = Number(tokens[i + 1]);
    if (!Number.isFinite(rhs)) return null;
    if (op === '*' || op === '/') {
      const lhs = Number(pass1.pop());
      if (op === '/' && rhs === 0) return null;
      pass1.push(op === '*' ? lhs * rhs : lhs / rhs);
    } else {
      pass1.push(op, rhs);
    }
  }

  // Pass 2: + and -
  let acc = Number(pass1[0]);
  if (!Number.isFinite(acc)) return null;
  for (let i = 1; i < pass1.length; i += 2) {
    const op = pass1[i];
    const rhs = Number(pass1[i + 1]);
    if (!Number.isFinite(rhs)) return null;
    acc = op === '+' ? acc + rhs : acc - rhs;
  }

  return Number.isFinite(acc) ? Math.round(acc * 100) / 100 : null;
}

const KEY_LABELS: Record<string, string> = {
  '/': '÷',
  '*': '×',
  '-': '−',
  '+': '+',
};

export const AmountCalculator: React.FC<AmountCalculatorProps> = ({
  currentAmount,
  onApply,
  buttonTitle,
  language: languageProp,
}) => {
  const contextLanguage = useOptionalLanguage();
  const activeLanguage = languageProp ?? contextLanguage;

  const [open, setOpen] = useState(false);
  const [expression, setExpression] = useState('');

  useBackOverlay(open, () => setOpen(false));

  const handleOpen = () => {
    const initial =
      currentAmount !== undefined && currentAmount !== null ? String(currentAmount).trim() : '';
    setExpression(initial && Number(initial) > 0 ? initial : '');
    setOpen((prev) => !prev);
  };

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  const previewValue = useMemo(() => evaluateSafeArithmetic(expression), [expression]);

  const appendChar = (char: string) => {
    setExpression((prev) => {
      if (char === '.') {
        const lastOpIdx = Math.max(
          prev.lastIndexOf('+'),
          prev.lastIndexOf('-'),
          prev.lastIndexOf('*'),
          prev.lastIndexOf('/')
        );
        const segment = prev.slice(lastOpIdx + 1);
        if (segment.includes('.')) return prev;
      }
      return prev + char;
    });
  };

  const handleEquals = () => {
    const res = evaluateSafeArithmetic(expression);
    if (res !== null) {
      setExpression(String(Math.max(0, res)));
    }
  };

  const handleApply = () => {
    const res = evaluateSafeArithmetic(expression);
    if (res !== null && res >= 0) {
      onApply(String(res));
    }
    setOpen(false);
  };

  const keys = [
    ['7', '8', '9', '/'],
    ['4', '5', '6', '*'],
    ['1', '2', '3', '-'],
    ['0', '.', '=', '+'],
  ];

  const calcLabel = translate(activeLanguage, 'action.calculator', 'Calculator');
  const titleText = translate(activeLanguage, 'calc.title', 'Quick Calculator');
  const clearText = translate(activeLanguage, 'calc.clear', 'Clear');
  const delText = translate(activeLanguage, 'calc.del', 'Del');
  const useAmountText = translate(activeLanguage, 'calc.useAmount', 'Use Amount');
  const closeText = translate(activeLanguage, 'calc.close', 'Close');
  const resolvedButtonTitle =
    buttonTitle ?? translate(activeLanguage, 'calc.openTooltip', 'Open built-in amount calculator');

  const calculatorDialog = (
    <div
      className="fixed inset-0 z-[1100] flex items-center justify-center bg-[#173B32]/45 p-3 sm:p-4 overflow-hidden"
      role="presentation"
      data-testid="amount-calculator-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setOpen(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="amount-calculator-title"
        data-testid="amount-calculator-modal"
        className="w-full max-w-[min(22.5rem,calc(100vw-1.5rem))] sm:max-w-[24rem] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden rounded-2xl border border-[#E3EAE5] bg-white shadow-2xl text-[#173B32]"
      >
        {/* Sticky Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-[#E3EAE5] bg-[#F8FAF8]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EEF3F0] border border-[#E3EAE5] text-[#087F5B]">
              <Calculator className="w-4 h-4" />
            </span>
            <h2
              id="amount-calculator-title"
              className="text-sm sm:text-base font-extrabold font-display tracking-tight text-[#173B32] truncate"
            >
              {titleText}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            data-testid="calculator-close-btn"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E3EAE5] bg-white text-slate-500 hover:bg-[#EEF3F0] hover:text-[#173B32] active:scale-95 transition"
            aria-label={closeText}
            title={closeText}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Calculator Display & Keypad */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3.5 sm:p-4 space-y-3">
          <div className="rounded-xl bg-[#173B32] border border-[#087F5B]/30 px-3.5 py-2.5 text-right min-w-0">
            <div
              data-testid="calculator-expression"
              className="text-xs font-mono text-emerald-100/80 overflow-x-auto whitespace-nowrap min-h-[18px] tabular-nums"
            >
              {expression || '0'}
            </div>
            <div
              data-testid="calculator-preview"
              className="text-xl sm:text-2xl font-extrabold font-mono text-emerald-300 tabular-nums truncate"
            >
              {previewValue !== null ? `₹${Math.max(0, previewValue).toLocaleString('en-IN')}` : '₹0'}
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => setExpression('')}
              data-testid="calculator-clear-btn"
              className="col-span-2 min-h-[44px] rounded-xl border border-rose-200/80 bg-rose-50 px-2 text-xs sm:text-sm font-bold text-rose-700 hover:bg-rose-100 active:scale-[0.98] transition truncate"
            >
              {clearText}
            </button>
            <button
              type="button"
              onClick={() => setExpression((prev) => prev.slice(0, -1))}
              data-testid="calculator-del-btn"
              className="col-span-2 min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl border border-[#E3EAE5] bg-[#EEF3F0] px-2 text-xs sm:text-sm font-bold text-[#173B32] hover:bg-[#E3EAE5] active:scale-[0.98] transition min-w-0"
              aria-label={delText}
            >
              <Delete className="w-4 h-4 shrink-0" />
              <span className="truncate">{delText}</span>
            </button>

            {keys.flat().map((key) => {
              const isOp = '+-*/'.includes(key);
              const isEq = key === '=';
              const displayLabel = KEY_LABELS[key] ?? key;
              return (
                <button
                  key={key}
                  type="button"
                  data-testid={`calculator-key-${key}`}
                  onClick={() => (isEq ? handleEquals() : appendChar(key))}
                  aria-label={displayLabel}
                  className={`min-h-[44px] sm:min-h-[46px] min-w-0 rounded-xl text-sm sm:text-base font-bold font-mono tabular-nums active:scale-[0.98] transition ${
                    isEq
                      ? 'bg-[#087F5B] text-white hover:bg-[#06684A] shadow-xs'
                      : isOp
                        ? 'bg-[#FDF8EC] text-[#8C6D23] border border-[#D6B46A]/60 hover:bg-[#FAF0D6]'
                        : 'bg-[#F8FAF8] text-[#173B32] border border-[#E3EAE5] hover:bg-[#EEF3F0]'
                  }`}
                >
                  {displayLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="shrink-0 flex items-center gap-2.5 px-3.5 sm:px-4 py-3 border-t border-[#E3EAE5] bg-[#F8FAF8] safe-bottom">
          <button
            type="button"
            onClick={() => setOpen(false)}
            data-testid="calculator-cancel-btn"
            className="min-h-[44px] px-4 rounded-xl border border-[#E3EAE5] bg-white text-xs sm:text-sm font-bold text-[#173B32] hover:bg-[#EEF3F0] active:scale-[0.98] transition shrink-0 whitespace-nowrap"
          >
            {closeText}
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={previewValue === null || previewValue < 0}
            data-testid="calculator-apply-btn"
            className="flex-1 min-w-0 min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-[#087F5B] px-4 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-[#06684A] disabled:opacity-50 active:scale-[0.98] transition"
          >
            <Check className="w-4 h-4 shrink-0" />
            <span className="truncate">{useAmountText}</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative inline-block shrink-0">
      <button
        type="button"
        onClick={handleOpen}
        title={resolvedButtonTitle}
        aria-label={calcLabel}
        aria-expanded={open}
        data-testid="calculator-open-btn"
        className={`inline-flex items-center justify-center rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
          open
            ? 'border-[#087F5B] bg-[#EEF3F0] text-[#087F5B]'
            : 'border-slate-300 bg-slate-50 text-slate-600 hover:bg-[#EEF3F0] hover:text-[#173B32]'
        }`}
      >
        <Calculator className="w-4 h-4" />
      </button>

      {open &&
        (typeof document !== 'undefined' ? createPortal(calculatorDialog, document.body) : calculatorDialog)}
    </div>
  );
};
