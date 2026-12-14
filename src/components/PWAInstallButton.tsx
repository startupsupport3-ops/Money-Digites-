import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { BrandLogo } from './BrandLogo';
import {
  Download,
  Info,
  Smartphone,
  X,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';

export const PWAInstallButton: React.FC = () => {
  const { branding, cachedLogoDataUrl } = useFinance();
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isInAppBrowser,
    swRegistered,
    swControlled,
    isSecureContext,
    isPrompting,
    lastInstallOutcome,
    install,
  } = usePWAInstall();
  const [showInfoModal, setShowInfoModal] = useState(false);

  useBackOverlay(showInfoModal, () => setShowInfoModal(false));

  // Hide install button, info icon, and installed-app message completely once running as an installed app
  if (isInstalled) {
    return null;
  }

  const handleDirectInstall = async () => {
    const res = await install();
    if (!res.installed) {
      setShowInfoModal(true);
    }
  };

  const modalContent = showInfoModal ? (
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center bg-slate-950/60 p-3 pt-4 sm:p-5 sm:pt-10 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Install ${branding.appName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) setShowInfoModal(false);
      }}
    >
      <div
        className="w-full max-w-sm rounded-2xl aurora-glass-card border border-[#E5E7EB] dark:border-emerald-800/50 p-6 shadow-2xl space-y-4 animate-modal-enter max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-[#E5E7EB] dark:border-emerald-800/50">
          <div className="flex items-center gap-2.5">
            <BrandLogo
              logoUrl={branding.logoUrl}
              cachedLogoDataUrl={cachedLogoDataUrl}
              appName={branding.appName}
              sizeClassName="w-10 h-10"
            />
            <div>
              <h3 className="text-base font-extrabold font-display text-[#064E3B] dark:text-emerald-100">
                {branding.appName}
              </h3>
              <p className="text-[11px] font-medium text-slate-500 dark:text-emerald-300/75">
                Install App &amp; Device Setup
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowInfoModal(false)}
            aria-label="Close app install guide"
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-900/50 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isInstallable && (
          <button
            type="button"
            disabled={isPrompting}
            onClick={() => void handleDirectInstall()}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:brightness-110 disabled:opacity-60 transition"
          >
            <Download className="w-4 h-4" />
            <span>{isPrompting ? 'Opening Installer...' : `Install ${branding.shortName}`}</span>
          </button>
        )}

        {isIOS ? (
          <div className="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-emerald-100">
            <p className="font-semibold text-[#064E3B] dark:text-emerald-200 flex items-center gap-1.5">
              <Smartphone className="w-4 h-4" />
              <span>Install on iPhone / iPad:</span>
            </p>
            <ol className="space-y-2 list-decimal list-inside bg-[#FAF8F3] dark:bg-[#10261F] p-3 rounded-xl border border-[#E5E7EB] dark:border-emerald-800/45">
              <li>
                Open in <strong>Safari</strong> and tap the <strong>Share</strong> icon.
              </li>
              <li>
                Tap <strong>Add to Home Screen</strong>.
              </li>
              <li>
                Tap <strong>Add</strong> to launch full-screen anytime.
              </li>
            </ol>
          </div>
        ) : (
          <div className="space-y-3">
            {isInAppBrowser && (
              <div className="flex items-start gap-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/50 p-2.5 text-xs text-rose-700 dark:text-rose-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <span>
                  In-app browsers block installation. Tap the menu <strong>(⋮)</strong> →{' '}
                  <strong>Open in Chrome</strong> first.
                </span>
              </div>
            )}

            {lastInstallOutcome === 'dismissed' && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/50 p-2.5 text-xs text-amber-800 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  Install prompt was dismissed. Use the browser menu steps below anytime.
                </span>
              </div>
            )}

            <ol className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-emerald-100 list-decimal list-inside bg-[#FAF8F3] dark:bg-[#10261F] p-3.5 rounded-xl border border-[#E5E7EB] dark:border-emerald-800/45">
              <li>
                Open in <strong>Google Chrome</strong> or Edge.
              </li>
              <li>
                Tap the browser menu <strong>(⋮)</strong> at the top-right.
              </li>
              <li>
                Choose <strong>Add to home screen</strong> → <strong>Install</strong>.
              </li>
            </ol>

            {!swControlled && isSecureContext && !isInAppBrowser && (
              <div className="flex flex-col gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/50 p-3 text-xs text-amber-900 dark:text-amber-200">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>
                    {swRegistered
                      ? 'App offline support is ready. Refresh once for 1-tap install.'
                      : 'Preparing offline app support. Refresh once if Install is unavailable.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] px-3 py-2 text-xs font-bold text-white hover:brightness-110 transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh Page</span>
                </button>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowInfoModal(false)}
          className="w-full rounded-xl border border-slate-200 dark:border-emerald-800/60 bg-white dark:bg-[#10261F] py-2.5 text-sm font-bold text-slate-700 dark:text-emerald-100 hover:bg-slate-50 dark:hover:bg-emerald-900/40 active:scale-[0.98] transition"
        >
          Close
        </button>
      </div>
    </div>
  ) : null;

  return (
    <>
      {isInstallable && (
        <button
          type="button"
          disabled={isPrompting}
          onClick={() => void handleDirectInstall()}
          data-testid="pwa-install-btn"
          aria-label={`Install ${branding.shortName}`}
          className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#ECFDF5] hover:bg-emerald-100 border border-[#D4AF37]/45 text-[#047857] dark:bg-emerald-950/70 dark:hover:bg-emerald-900 dark:border-emerald-700/50 dark:text-emerald-300 active:scale-95 disabled:opacity-60 transition shrink-0"
          title={`Install ${branding.shortName} as an app`}
        >
          <Download className="w-4 h-4" />
        </button>
      )}

      <button
        type="button"
        onClick={() => setShowInfoModal(true)}
        data-testid={isInstallable ? 'pwa-app-info-btn' : 'pwa-install-guide-btn'}
        aria-label="Install App Guide"
        title="Install App Guide"
        className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-cyan-200 bg-cyan-50/85 hover:bg-cyan-100 text-cyan-700 dark:border-emerald-700/45 dark:bg-[#10261F] dark:text-emerald-200 dark:hover:bg-emerald-900/60 active:scale-95 transition shrink-0"
      >
        <Info className="w-4 h-4" />
      </button>

      {modalContent && typeof document !== 'undefined' && document.body
        ? createPortal(modalContent, document.body)
        : modalContent}
    </>
  );
};
