import React, { useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  CheckCircle2,
  Image as ImageIcon,
  LogOut,
  ShieldCheck,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { BrandLogo } from './BrandLogo';
import { AuroraBackground } from './AuroraBackground';
import { UserLoginActivityPanel } from './UserLoginActivityPanel';
import { BrandingSettingsPanel } from './BrandingSettingsPanel';
import { NotificationSoundSettingsPanel } from './NotificationSoundSettingsPanel';

type MasterAdminSection = 'monitoring' | 'branding' | 'sounds';

/**
 * Isolated Pearl Aurora Emerald Luxury shell for the Master Admin Customer Monitoring & Branding Portal.
 * Strictly gated to verified server Admin sessions (`accountMode === 'admin' && isAdmin && masterAdminActive`).
 * Displays zero customer financial records.
 */
export const MasterAdminShell: React.FC = () => {
  const {
    accountMode,
    isAdmin,
    masterAdminActive,
    setMasterAdminActive,
    logoutWorkspace,
    branding,
    cachedLogoDataUrl,
    isOnline,
    toast,
    dismissToast,
  } = useFinance();

  const [activeSection, setActiveSection] = useState<MasterAdminSection>('monitoring');

  if (accountMode !== 'admin' || !isAdmin || !masterAdminActive) {
    return null;
  }

  return (
    <div
      className="pearl-aurora-shell relative min-h-screen bg-[#FAF8F3] text-[#0F172A] flex flex-col font-sans"
      data-testid="master-admin-shell"
    >
      <AuroraBackground />

      {/* Top Sticky Master Admin Header */}
      <header className="sticky top-0 z-30 aurora-hero-gradient text-white border-b border-[#D4AF37]/45 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo
              logoUrl={branding.logoUrl}
              cachedLogoDataUrl={cachedLogoDataUrl}
              appName={branding.appName || 'TM Cashbook'}
              sizeClassName="w-10 h-10"
              textSizeClassName="text-base"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-extrabold font-display tracking-tight text-white truncate">
                  {branding.appName || 'TM Cashbook'} – Master Admin
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider bg-[#D4AF37]/20 text-[#FDE68A] border border-[#D4AF37]/60">
                  <ShieldCheck className="w-3 h-3" />
                  Admin Portal
                </span>
              </div>
              <p className="text-[11px] text-teal-100/90 truncate">
                Usage Monitoring, Logo &amp; Branding Controls (IST) • Financial Records Isolated
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isOnline && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-amber-500/20 border border-amber-300/40 px-2.5 py-1.5 text-[11px] font-bold text-amber-100">
                <WifiOff className="w-3.5 h-3.5" />
                Offline
              </span>
            )}
            <button
              type="button"
              onClick={() => setMasterAdminActive(false)}
              data-testid="switch-to-finance-workspace-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-2 text-xs font-bold text-white transition"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-[#FDE68A]" />
              <span>Finance Workspace</span>
            </button>
            <button
              type="button"
              onClick={() => void logoutWorkspace()}
              data-testid="master-admin-logout-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/85 hover:bg-rose-600 px-3 py-2 text-xs font-bold text-white shadow-sm transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out</span>
            </button>
          </div>
        </div>

        {/* Master Admin Sub-Navigation */}
        <div className="border-t border-white/15 bg-[#043628]/70 backdrop-blur-xs">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="master-admin-tab-monitoring"
              onClick={() => setActiveSection('monitoring')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                activeSection === 'monitoring'
                  ? 'bg-white text-[#064E3B] shadow-xs'
                  : 'text-teal-100 hover:bg-white/15'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Activity &amp; Usage</span>
            </button>
            <button
              type="button"
              data-testid="master-admin-tab-branding"
              onClick={() => setActiveSection('branding')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                activeSection === 'branding'
                  ? 'bg-white text-[#064E3B] shadow-xs border border-[#D4AF37]/60'
                  : 'text-teal-100 hover:bg-white/15'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Logo &amp; Branding Settings</span>
            </button>
            <button
              type="button"
              data-testid="master-admin-tab-sounds"
              onClick={() => setActiveSection('sounds')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                activeSection === 'sounds'
                  ? 'bg-white text-[#064E3B] shadow-xs border border-[#D4AF37]/60'
                  : 'text-teal-100 hover:bg-white/15'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Notification Sound Settings</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-6">
        {activeSection === 'monitoring' ? (
          <UserLoginActivityPanel isMasterAdminView />
        ) : activeSection === 'branding' ? (
          <section data-testid="master-admin-branding-section" className="space-y-4">
            <BrandingSettingsPanel />
          </section>
        ) : (
          <section data-testid="master-admin-sounds-section" className="space-y-4">
            <NotificationSoundSettingsPanel />
          </section>
        )}
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-[#E5E7EB] bg-[#FAF8F3]/85 backdrop-blur-xs px-4 sm:px-6 lg:px-8 py-3.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span className="font-bold text-[#064E3B]">{branding.appName || 'TM Cashbook'} – Master Admin</span>
          <span>{branding.footerText || 'Powered by TM Digital'}</span>
        </div>
      </footer>

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-6 right-4 sm:right-6 z-[1160] max-w-sm rounded-2xl border px-4 py-3 shadow-xl flex items-center gap-3 text-xs animate-modal-enter ${
            toast.tone === 'error'
              ? 'bg-rose-950 border-rose-700 text-white'
              : 'bg-[#047857] border-[#D4AF37]/60 text-white'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 text-[#D4AF37] shrink-0" />
          <span className="font-semibold flex-1 leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={dismissToast}
            aria-label="Dismiss notification"
            className="p-1 rounded-lg hover:bg-white/15 transition shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
