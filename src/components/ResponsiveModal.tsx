import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useBackOverlay } from '../context/BackNavigationContext';

interface ResponsiveModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  maxWidthClass?: string;
  headerBgClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Reusable responsive modal enforcing sticky header + scrollable body + sticky footer,
 * portaled directly to document.body and anchored near the top of the current screen
 * so users never need to scroll down to reach Customize Home, Breakdown, or Performance options.
 */
export const ResponsiveModal: React.FC<ResponsiveModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-lg',
  headerBgClass = 'bg-white',
  footer,
  children,
}) => {
  useBackOverlay(isOpen, onClose);

  if (!isOpen) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center bg-slate-950/60 p-3 pt-4 sm:p-5 sm:pt-10 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidthClass} rounded-2xl sm:rounded-3xl aurora-glass-card border border-emerald-900/15 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)] sm:max-h-[85vh] animate-modal-enter`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div
          className={`shrink-0 px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200/80 dark:border-emerald-800/50 flex items-center justify-between gap-3 ${
            headerBgClass === 'bg-white'
              ? 'bg-gradient-to-r from-[#FAF8F3] via-emerald-50/75 to-white dark:bg-none dark:bg-[#091813]'
              : headerBgClass
          }`}
        >
          <div className="min-w-0">
            <h3 className="text-base font-extrabold font-display text-[#0F172A] dark:text-emerald-50 truncate">{title}</h3>
            {subtitle && <p className="text-xs text-slate-500 dark:text-emerald-300/80 mt-0.5 truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-full p-1.5 text-slate-500 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-900/50 hover:text-[#064E3B] dark:hover:text-white active:scale-95 transition shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-5 py-4 space-y-4 text-slate-800 dark:text-emerald-100 bg-white/85 dark:bg-[#0D201A]/95">
          {children}
        </div>

        {/* Sticky Footer */}
        {footer && (
          <div className="shrink-0 px-4 sm:px-5 py-3 bg-[#FAF8F3] dark:bg-[#091813] border-t border-slate-200/80 dark:border-emerald-800/50 safe-bottom">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
