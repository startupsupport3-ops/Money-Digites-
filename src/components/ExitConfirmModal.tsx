import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useFinance } from '../context/FinanceContext';
import { LogOut, ShieldCheck, X } from 'lucide-react';

interface ExitConfirmModalProps {
  isOpen: boolean;
  onStay: () => void;
  onConfirmExit: () => void;
}

export const ExitConfirmModal: React.FC<ExitConfirmModalProps> = ({
  isOpen,
  onStay,
  onConfirmExit,
}) => {
  const { language } = useFinance();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onStay();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onStay]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-[#173B32]/50 p-4 backdrop-blur-xs"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onStay();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="kutumba-exit-confirm-title"
        data-testid="exit-confirm-modal"
        className="w-full max-w-sm rounded-2xl border border-[#E3EAE5] bg-white p-5 sm:p-6 shadow-2xl space-y-4 text-[#173B32]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF3F0] border border-[#D6B46A]/45 text-[#087F5B]">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="kutumba-exit-confirm-title"
                className="text-base font-extrabold font-display tracking-tight text-[#173B32] leading-snug"
              >
                Do you want to exit Kutumba Finance?
              </h2>
              {language === 'kn' && (
                <p className="text-xs font-semibold text-[#087F5B] mt-0.5">
                  ಕುಟುಂಬ ಫೈನಾನ್ಸ್‌ನಿಂದ ಹೊರಹೋಗಲು ಬಯಸುವಿರಾ?
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onStay}
            aria-label="Close exit confirmation"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-[#EEF3F0] hover:text-[#173B32] transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
          All your financial records, balances, and saved entries remain safely preserved.
        </p>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onStay}
            data-testid="exit-stay-btn"
            className="flex-1 min-h-[46px] rounded-xl bg-[#087F5B] px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-[#06684A] active:scale-[0.98] transition"
          >
            No, Stay
          </button>
          <button
            type="button"
            onClick={onConfirmExit}
            data-testid="exit-confirm-btn"
            className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E3EAE5] bg-white px-4 py-2.5 text-xs sm:text-sm font-bold text-[#173B32] hover:bg-[#EEF3F0] active:scale-[0.98] transition"
          >
            <LogOut className="w-4 h-4 text-slate-500" />
            <span>Yes, Exit</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
