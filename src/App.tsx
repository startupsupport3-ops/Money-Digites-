import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  FinanceProvider,
  useFinance,
  readCachedBranding,
  readCachedLogoDataUrl,
} from './context/FinanceContext';
import { BrandLogo } from './components/BrandLogo';
import { Header } from './components/Header';
import { Navigation, NavTab } from './components/Navigation';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExitConfirmModal } from './components/ExitConfirmModal';
import { AuroraBackground } from './components/AuroraBackground';
import { BackNavigationProvider, useBackNavigation } from './context/BackNavigationContext';
import {
  useTheme,
  hasStoredThemeForUser,
  hasStoredSceneForUser,
  persistTheme,
  persistBackgroundScene,
} from './hooks/useTheme';
import {
  CURRENT_TERMS_VERSION,
  hasAcceptedTerms,
  markTermsAcceptedLocally,
} from './utils/termsHelpers';
import { getISTTimestamp } from './utils/dateIST';
import {
  GoogleAuthProvider,
  UserCredential,
  browserPopupRedirectResolver,
  signInWithPopup,
} from 'firebase/auth';
import { auth as firebaseAuthClient } from './firebase';
import { isMobileOrTouchBrowser } from './utils/firebaseAuthConfig';
import {
  SLOW_SERVER_MESSAGE,
  SPLASH_STATUS_MESSAGE,
  WELCOME_SPLASH_MESSAGE,
  WELCOME_SPLASH_TAGLINE,
} from './utils/startupResilience';
import {
  Loader2,
  Lock,
  KeyRound,
  ShieldCheck,
  AlertCircle,
  Eye,
  EyeOff,
  Check,
  Cloud,
  Mail,
  UserPlus,
  LogIn,
  RefreshCw,
  LogOut,
  ExternalLink,
  Users,
  X,
  CheckCircle2,
  Sun,
  Moon,
} from 'lucide-react';

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const RELOAD_KEY = 'kutumba_chunk_reload_at';
    try {
      return await factory();
    } catch (err) {
      const msg = String((err as any)?.message || err || '').toLowerCase();
      const isChunkError =
        msg.includes('dynamically imported module') ||
        msg.includes('loading chunk') ||
        msg.includes('loading css chunk') ||
        msg.includes('failed to fetch');
      if (isChunkError && typeof window !== 'undefined' && navigator.onLine) {
        try {
          const last = Number(sessionStorage.getItem(RELOAD_KEY) || '0');
          if (Date.now() - last > 15_000) {
            sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
            window.location.reload();
            return await new Promise<{ default: T }>(() => {});
          }
        } catch {
          // Ignore storage error
        }
      }
      throw err;
    }
  });
}

const TermsPrivacyModal = lazyWithRetry(() =>
  import('./components/TermsPrivacyModal').then((m) => ({ default: m.TermsPrivacyModal }))
);
const DashboardView = lazyWithRetry(() =>
  import('./views/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const RentalHousesView = lazyWithRetry(() =>
  import('./views/RentalHousesView').then((m) => ({ default: m.RentalHousesView }))
);
const ExpensesView = lazyWithRetry(() =>
  import('./views/ExpensesView').then((m) => ({ default: m.ExpensesView }))
);
const CreditsView = lazyWithRetry(() =>
  import('./views/CreditsView').then((m) => ({ default: m.CreditsView }))
);
const BankAccountsView = lazyWithRetry(() =>
  import('./views/BankAccountsView').then((m) => ({ default: m.BankAccountsView }))
);
const BusinessFinanceView = lazyWithRetry(() =>
  import('./views/BusinessFinanceView').then((m) => ({ default: m.BusinessFinanceView }))
);
const SavingsTrackerView = lazyWithRetry(() =>
  import('./views/SavingsTrackerView').then((m) => ({ default: m.SavingsTrackerView }))
);
const LoanTrackerView = lazyWithRetry(() =>
  import('./views/LoanTrackerView').then((m) => ({ default: m.LoanTrackerView }))
);
const MoneyGivenView = lazyWithRetry(() =>
  import('./views/MoneyGivenView').then((m) => ({ default: m.MoneyGivenView }))
);
const RemindersView = lazyWithRetry(() =>
  import('./views/RemindersView').then((m) => ({ default: m.RemindersView }))
);
const ReportsView = lazyWithRetry(() =>
  import('./views/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const AdminSettingsView = lazyWithRetry(() =>
  import('./views/AdminSettingsView').then((m) => ({ default: m.AdminSettingsView }))
);
const CalendarView = lazyWithRetry(() =>
  import('./views/CalendarView').then((m) => ({ default: m.CalendarView }))
);
const CreditCardsView = lazyWithRetry(() =>
  import('./views/CreditCardsView').then((m) => ({ default: m.CreditCardsView }))
);
const BudgetsView = lazyWithRetry(() =>
  import('./views/BudgetsView').then((m) => ({ default: m.BudgetsView }))
);
const StatementImportView = lazyWithRetry(() =>
  import('./views/StatementImportView').then((m) => ({ default: m.StatementImportView }))
);
const AiCoachView = lazyWithRetry(() =>
  import('./views/AiCoachView').then((m) => ({ default: m.AiCoachView }))
);
const VehicleManagerView = lazyWithRetry(() =>
  import('./views/VehicleManagerView').then((m) => ({ default: m.VehicleManagerView }))
);
const ChittiView = lazyWithRetry(() =>
  import('./views/ChittiView').then((m) => ({ default: m.ChittiView }))
);

const GlobalSearchModal = lazyWithRetry(() =>
  import('./components/GlobalSearchModal').then((m) => ({ default: m.GlobalSearchModal }))
);
const QuickAddModal = lazyWithRetry(() =>
  import('./components/QuickAddModal').then((m) => ({ default: m.QuickAddModal }))
);
const AdminLoginModal = lazyWithRetry(() =>
  import('./components/AdminLoginModal').then((m) => ({ default: m.AdminLoginModal }))
);
const RemindersModal = lazyWithRetry(() =>
  import('./components/RemindersModal').then((m) => ({ default: m.RemindersModal }))
);
const SmartReminderBanner = lazyWithRetry(() =>
  import('./components/SmartReminderBanner').then((m) => ({ default: m.SmartReminderBanner }))
);
const NotificationSettingsModal = lazyWithRetry(() =>
  import('./components/NotificationSettingsModal').then((m) => ({
    default: m.NotificationSettingsModal,
  }))
);
const ShortfallGuardModal = lazyWithRetry(() =>
  import('./components/ShortfallGuardModal').then((m) => ({
    default: m.ShortfallGuardModal,
  }))
);
const OnboardingWizard = lazyWithRetry(() =>
  import('./components/OnboardingWizard').then((m) => ({
    default: m.OnboardingWizard,
  }))
);
const MasterAdminShell = lazyWithRetry(() =>
  import('./components/MasterAdminShell').then((m) => ({
    default: m.MasterAdminShell,
  }))
);

const ViewLoadingFallback: React.FC = () => (
  <div className="flex flex-col items-center justify-center py-20 text-slate-600 dark:text-emerald-200">
    <div className="p-4 rounded-2xl aurora-glass-card border border-[#E5E7EB] dark:border-emerald-800/60 flex flex-col items-center gap-2.5">
      <Loader2 className="w-6 h-6 animate-spin text-[#047857] dark:text-emerald-400" />
      <span className="text-xs font-semibold tracking-wide text-slate-600 dark:text-emerald-200">Loading section...</span>
    </div>
  </div>
);

function SignInGate() {
  const {
    branding,
    cachedLogoDataUrl,
    publicSecurityQuestion,
    firebaseUser,
    pendingEmailVerification,
    authGateError,
    clearAuthGateError,
    loginAdmin,
    googleRedirectPending,
    loginWithGoogleWorkspace,
    retryWorkspaceLoad,
    loginWithEmailPassword,
    resendVerificationEmail,
    checkEmailVerificationStatus,
    sendCloudPasswordResetEmail,
    logoutWorkspace,
    resetPasswordWithSecurity,
    isOnline,
    adminCloudUser,
    adminCloudSyncState,
    adminCloudError,
    serverNeedsCloudHydration,
    connectAdminCloudSync,
  } = useFinance();

  // Internal server-admin sign-in is only surfaced when explicitly requested via ?admin=1 or #admin-portal
  const isInternalAdminRoute =
    typeof window !== 'undefined' &&
    (new URLSearchParams(window.location.search).get('admin') === '1' ||
      window.location.hash === '#admin-portal');

  const [portalTab, setPortalTab] = useState<'cloud' | 'admin'>(
    isInternalAdminRoute ? 'admin' : 'cloud'
  );
  const [cloudSubMode, setCloudSubMode] = useState<'signin' | 'register' | 'forgot'>('signin');
  const [cloudEmail, setCloudEmail] = useState('');
  const [cloudPassword, setCloudPassword] = useState('');
  const [cloudName, setCloudName] = useState('');
  const [acceptedRegisterTerms, setAcceptedRegisterTerms] = useState(false);
  const [termsViewOpen, setTermsViewOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [showCloudPassword, setShowCloudPassword] = useState(false);
  const { theme, toggleTheme } = useTheme(firebaseUser?.uid);

  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [securityAnswer, setSecurityAnswer] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [offerRedirectFallback, setOfferRedirectFallback] = useState(false);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);
  const googlePopupLockRef = useRef<boolean>(false);

  const [masterModalOpen, setMasterModalOpen] = useState(false);
  const [masterMode, setMasterMode] = useState<'login' | 'forgot'>('login');
  const [masterPassword, setMasterPassword] = useState('');
  const [showMasterPassword, setShowMasterPassword] = useState(false);
  const [masterRemember, setMasterRemember] = useState(false);
  const [masterSecurityAnswer, setMasterSecurityAnswer] = useState('');
  const [masterNewPassword, setMasterNewPassword] = useState('');
  const [masterSubmitting, setMasterSubmitting] = useState(false);
  const [masterError, setMasterError] = useState('');
  const [masterSuccess, setMasterSuccess] = useState('');

  const isEmbeddedIframe =
    typeof window !== 'undefined' && window.self !== window.top;
  const preferMobileRedirectOption = !isEmbeddedIframe && isMobileOrTouchBrowser();
  const googleAuthBusy = submitting || googleRedirectPending;
  const activeError = errorMsg || authGateError || '';

  useEffect(() => {
    if (activeError && errorBannerRef.current) {
      errorBannerRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeError]);

  const handleGoogleSignIn = async (preferRedirect = false) => {
    if (submitting || googleRedirectPending || googlePopupLockRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setErrorMsg('Internet connection is required for Google Cloud sign-in.');
      return;
    }
    if (preferRedirect && isEmbeddedIframe) {
      setErrorMsg(
        'Google Redirect sign-in cannot run inside an embedded preview frame. Allow popups or open TM Cashbook in a new browser tab.'
      );
      setOfferRedirectFallback(true);
      return;
    }

    // Start Firebase signInWithPopup directly in the click handler call stack
    // before React state transitions or async operations so browsers allow the popup.
    let popupCredentialPromise: Promise<UserCredential> | undefined;
    if (!preferRedirect) {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      popupCredentialPromise = signInWithPopup(
        firebaseAuthClient,
        provider,
        browserPopupRedirectResolver
      );
    }

    googlePopupLockRef.current = true;
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    clearAuthGateError();
    setOfferRedirectFallback(false);

    try {
      const res = await loginWithGoogleWorkspace({
        preferRedirect,
        popupCredentialPromise,
      });
      if (!res.success) {
        setErrorMsg(res.error || 'Google sign-in failed.');
        if (res.canOfferRedirectFallback || isEmbeddedIframe) {
          setOfferRedirectFallback(true);
        }
      }
    } finally {
      googlePopupLockRef.current = false;
      setSubmitting(false);
    }
  };

  const handleRetryWorkspace = async () => {
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    clearAuthGateError();
    const res = await retryWorkspaceLoad();
    setSubmitting(false);
    if (!res.success && res.error) {
      setErrorMsg(res.error);
    }
  };

  const handleSwitchAccount = async () => {
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    clearAuthGateError();
    setOfferRedirectFallback(false);
    await logoutWorkspace();
    setSubmitting(false);
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cloudSubMode === 'forgot') return;
    if (cloudSubMode === 'register' && !cloudName.trim()) {
      setErrorMsg('Please enter your full name.');
      return;
    }
    if (!cloudEmail.trim() || !cloudPassword) {
      setErrorMsg('Please enter your email address and password.');
      return;
    }
    if (cloudSubMode === 'register' && cloudPassword.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (cloudSubMode === 'register' && !acceptedRegisterTerms) {
      setErrorMsg('Please accept the Terms of Service and Privacy Policy to create your account.');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    clearAuthGateError();
    if (cloudSubMode === 'register' && acceptedRegisterTerms && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          `kutumba_terms_reg_${cloudEmail.trim().toLowerCase()}`,
          getISTTimestamp()
        );
      } catch {
        // Ignore storage write error
      }
    }
    const res = await loginWithEmailPassword(
      cloudEmail.trim(),
      cloudPassword,
      cloudSubMode,
      cloudSubMode === 'register' ? cloudName.trim() : undefined
    );
    setSubmitting(false);
    if (res.verificationRequired) {
      setCloudPassword('');
      if (res.error) {
        setErrorMsg(res.error);
      } else {
        setSuccessMsg(
          `Verification email sent to ${cloudEmail.trim()}. Please verify your email before continuing.`
        );
      }
      return;
    }
    if (!res.success) {
      setErrorMsg(res.error || 'Authentication failed.');
    }
  };

  const handleResendVerificationEmail = async () => {
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    clearAuthGateError();
    const res = await resendVerificationEmail();
    setSubmitting(false);
    if (!res.success) {
      setErrorMsg(res.error || 'Unable to resend verification email.');
      return;
    }
    if (res.message) {
      setSuccessMsg(res.message);
    }
  };

  const handleCheckVerification = async () => {
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    clearAuthGateError();
    const res = await checkEmailVerificationStatus();
    setSubmitting(false);
    if (!res.verified) {
      setErrorMsg(res.error || 'Please verify your email before continuing.');
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmail = (resetEmail || cloudEmail).trim();
    if (!targetEmail) {
      setErrorMsg('Please enter your registered email address.');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    clearAuthGateError();
    const res = await sendCloudPasswordResetEmail(targetEmail);
    setSubmitting(false);
    if (!res.success) {
      setErrorMsg(res.error || 'Unable to send password reset email.');
      return;
    }
    setSuccessMsg(
      res.message || `Password reset link sent to ${targetEmail}. Please check your inbox.`
    );
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setErrorMsg('Please enter your Admin password');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    clearAuthGateError();
    const res = await loginAdmin(password, rememberDevice);
    setSubmitting(false);
    if (!res.success) {
      setErrorMsg(res.error || 'Incorrect password');
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!securityAnswer || newPassword.length < 4) {
      setErrorMsg('Provide security answer and a new password (min 4 chars)');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    const res = await resetPasswordWithSecurity(securityAnswer, newPassword);
    setSubmitting(false);
    if (res.success) {
      setSuccessMsg('Password updated. Sign in with your new password.');
      setMode('login');
      setPassword('');
      setSecurityAnswer('');
      setNewPassword('');
    } else {
      setErrorMsg(res.error || 'Recovery failed');
    }
  };

  const handleMasterAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!masterPassword) {
      setMasterError('Please enter your Master Admin passphrase.');
      return;
    }
    setMasterSubmitting(true);
    setMasterError('');
    setMasterSuccess('');
    clearAuthGateError();
    const res = await loginAdmin(masterPassword, masterRemember, {
      portal: 'master_admin',
    });
    setMasterSubmitting(false);
    if (!res.success) {
      setMasterError(res.error || 'Incorrect Master Admin passphrase.');
    }
  };

  const handleMasterAdminResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!masterSecurityAnswer || masterNewPassword.length < 4) {
      setMasterError('Provide recovery answer and new passphrase (min 4 chars).');
      return;
    }
    setMasterSubmitting(true);
    setMasterError('');
    const res = await resetPasswordWithSecurity(masterSecurityAnswer, masterNewPassword);
    setMasterSubmitting(false);
    if (res.success) {
      setMasterSuccess('Master Admin passphrase updated. Sign in with your new passphrase.');
      setMasterMode('login');
      setMasterPassword('');
      setMasterSecurityAnswer('');
      setMasterNewPassword('');
    } else {
      setMasterError(res.error || 'Recovery failed.');
    }
  };

  return (
    <div className="pearl-aurora-shell relative min-h-screen bg-[#FAF8F3] dark:bg-[#071510] text-[#0F172A] dark:text-emerald-50 flex flex-col items-center justify-center p-4 overflow-hidden">
      <AuroraBackground />
      <div className="relative z-10 w-full max-w-md rounded-3xl aurora-glass-card shadow-2xl border border-[#E5E7EB] dark:border-emerald-800/60 overflow-hidden animate-modal-enter">
        {/* Pearl Aurora Luxury 5.0 Brand Header */}
        <div className="aurora-hero-gradient px-6 py-5 text-white flex items-center justify-between gap-3 border-b border-[#D4AF37]/45">
          <div className="flex items-center gap-3.5 min-w-0">
            <BrandLogo
              logoUrl={branding.logoUrl}
              cachedLogoDataUrl={cachedLogoDataUrl}
              appName={branding.appName || 'TM Cashbook'}
              sizeClassName="w-11 h-11"
              textSizeClassName="text-lg"
            />
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold font-display tracking-tight text-white truncate">
                {branding.appName || 'TM Cashbook'}
              </h1>
              <p className="text-xs text-teal-100/90 flex items-center gap-1.5 mt-0.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                <span className="truncate">{branding.loginSubtitle || WELCOME_SPLASH_TAGLINE}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            data-testid="signin-theme-toggle-btn"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="w-9 h-9 rounded-full flex items-center justify-center border border-white/25 bg-white/15 text-[#FDE68A] hover:bg-white/25 active:scale-95 transition shrink-0"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        {/* Optional Internal Switcher only when explicitly opened on ?admin=1 */}
        {isInternalAdminRoute && (
          <div className="grid grid-cols-2 border-b border-[#E5E7EB] dark:border-emerald-800/50 bg-[#FBF9F5] dark:bg-[#091813] p-1.5 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPortalTab('cloud');
                setErrorMsg('');
                setSuccessMsg('');
                clearAuthGateError();
                setOfferRedirectFallback(false);
              }}
              data-testid="tab-personal-cloud"
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                portalTab === 'cloud'
                  ? 'bg-white dark:bg-[#10261F] text-[#047857] dark:text-emerald-200 shadow-xs border border-[#E5E7EB] dark:border-emerald-700/60'
                  : 'text-[#064E3B]/70 dark:text-emerald-300/75 hover:text-[#064E3B] dark:hover:text-emerald-100'
              }`}
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Customer Account</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPortalTab('admin');
                setErrorMsg('');
                setSuccessMsg('');
                clearAuthGateError();
                setOfferRedirectFallback(false);
              }}
              data-testid="tab-workspace-admin"
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                portalTab === 'admin'
                  ? 'bg-white dark:bg-[#10261F] text-slate-900 dark:text-emerald-100 shadow-xs border border-[#E5E7EB] dark:border-emerald-700/60'
                  : 'text-slate-600 dark:text-emerald-300/75 hover:text-slate-900 dark:hover:text-emerald-100'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Workspace Console</span>
            </button>
          </div>
        )}

        <div className="p-5 sm:p-6">
          {!isOnline && (
            <div className="mb-4 rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs font-medium text-amber-800">
              {portalTab === 'cloud'
                ? 'You appear offline. Cloud sign-in requires an active internet connection on your first visit.'
                : 'You appear offline. Sign in with your cached credentials on this device.'}
            </div>
          )}

          {activeError && (
            <div
              ref={errorBannerRef}
              role="alert"
              data-testid="auth-error-banner"
              className="mb-4 flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-semibold text-red-700"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{activeError}</span>
            </div>
          )}

          {successMsg && (
            <div className="mb-4 flex items-start gap-2 rounded-xl bg-[#ECFDF5] border border-[#D1FAE5] p-3 text-xs font-semibold text-[#047857]">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {portalTab === 'cloud' ? (
            <div className="space-y-4">
              {firebaseUser && (
                <div
                  data-testid="firebase-session-recovery"
                  className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 space-y-2.5"
                >
                  <div>
                    <p className="font-bold">
                      Google account verified: {firebaseUser.email || firebaseUser.displayName || firebaseUser.uid}
                    </p>
                    <p className="text-amber-800 mt-0.5 leading-relaxed">
                      Your Google account is signed in, but your cloud workspace has not finished opening yet. Retry loading your dashboard or switch accounts below.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      onClick={handleRetryWorkspace}
                      disabled={submitting || !isOnline}
                      data-testid="retry-workspace-btn"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#047857] px-3 py-2 text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50 transition"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${submitting ? 'animate-spin' : ''}`} />
                      <span>{submitting ? 'Loading Workspace...' : 'Retry Loading Workspace'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSwitchAccount}
                      disabled={submitting}
                      data-testid="switch-account-btn"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100/60 disabled:opacity-50 transition"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Use Different Account</span>
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => handleGoogleSignIn(false)}
                disabled={googleAuthBusy || !isOnline}
                data-testid="google-signin-btn"
                className="w-full flex items-center justify-center gap-2.5 rounded-xl border border-[#E5E7EB] dark:border-emerald-800/60 bg-white dark:bg-[#10261F] px-4 py-2.5 text-sm font-bold text-[#111827] dark:text-emerald-50 shadow-xs hover:bg-[#FBF9F5] dark:hover:bg-emerald-900/50 active:scale-[0.99] disabled:opacity-50 transition"
              >
                {googleAuthBusy ? (
                  <Loader2 className="w-4 h-4 shrink-0 animate-spin text-[#047857] dark:text-emerald-400" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                )}
                <span>
                  {googleRedirectPending
                    ? 'Completing Google Sign-In...'
                    : submitting
                      ? 'Signing in with Google...'
                      : 'Continue with Google'}
                </span>
              </button>

              {!isEmbeddedIframe && !offerRedirectFallback && (
                <div className="flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => handleGoogleSignIn(true)}
                    disabled={googleAuthBusy || !isOnline}
                    data-testid="google-direct-redirect-btn"
                    className="text-[11px] font-semibold text-slate-500 dark:text-emerald-300/80 hover:text-[#047857] dark:hover:text-emerald-200 underline underline-offset-2 disabled:opacity-50 transition"
                  >
                    {preferMobileRedirectOption
                      ? 'Having popup trouble on mobile? Use Google Redirect Sign-In'
                      : 'Use Google Redirect Sign-In instead'}
                  </button>
                </div>
              )}

              {offerRedirectFallback && (
                <div className="rounded-xl bg-[#FBF9F5] border border-[#E5E7EB] p-3 text-xs text-slate-700 space-y-2">
                  {isEmbeddedIframe ? (
                    <>
                      <p className="font-medium leading-relaxed">
                        If your browser blocked the Google popup inside this preview, open the app in a full browser tab to sign in cleanly:
                      </p>
                      <a
                        href={typeof window !== 'undefined' ? window.location.href : '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="open-new-tab-signin"
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-bold text-[#111827] hover:bg-slate-50 transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open in New Browser Tab</span>
                      </a>
                    </>
                  ) : (
                    <>
                      <p className="font-medium leading-relaxed">
                        Popup blocked or closed early? Continue using full-page Google Redirect sign-in instead:
                      </p>
                      <button
                        type="button"
                        onClick={() => handleGoogleSignIn(true)}
                        disabled={googleAuthBusy || !isOnline}
                        data-testid="google-redirect-signin-btn"
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-bold text-[#111827] hover:bg-slate-50 disabled:opacity-50 transition"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>
                          {googleRedirectPending
                            ? 'Redirecting to Google...'
                            : 'Continue with Google Redirect'}
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}

              {pendingEmailVerification ? (
                <div
                  data-testid="email-verification-pending"
                  className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 space-y-3"
                >
                  <div className="space-y-1">
                    <p className="font-extrabold text-sm text-amber-950">
                      Please verify your email before continuing.
                    </p>
                    <p className="text-amber-900/90 leading-relaxed">
                      We sent a verification link to{' '}
                      <span className="font-bold break-all">
                        {pendingEmailVerification.email || cloudEmail}
                      </span>
                      . Open the link in your inbox, then click Continue below to open your workspace.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={handleCheckVerification}
                      disabled={submitting || !isOnline}
                      data-testid="check-verification-btn"
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#047857] px-3.5 py-2.5 text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50 transition"
                    >
                      <Check className="w-4 h-4" />
                      <span>{submitting ? 'Checking Verification...' : "I've Verified — Continue"}</span>
                    </button>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleResendVerificationEmail}
                        disabled={submitting || !isOnline}
                        data-testid="resend-verification-btn"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100/60 disabled:opacity-50 transition"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Resend Verification Email</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleSwitchAccount}
                        disabled={submitting}
                        data-testid="verification-signout-btn"
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Back to Sign In</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t border-[#E5E7EB]" />
                    <span className="shrink mx-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                      Or Email &amp; Password
                    </span>
                    <div className="flex-grow border-t border-[#E5E7EB]" />
                  </div>

                  {cloudSubMode === 'forgot' ? (
                    <form
                      onSubmit={handleForgotPasswordSubmit}
                      data-testid="cloud-forgot-password-form"
                      className="space-y-3"
                    >
                      <div className="rounded-xl bg-[#FBF9F5] border border-[#E5E7EB] p-3 text-xs text-slate-700">
                        Enter your registered email address and we will send a password reset link.
                      </div>

                      <div>
                        <label
                          htmlFor="cloud-reset-email"
                          className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1"
                        >
                          Registered Email Address
                        </label>
                        <div className="relative">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            id="cloud-reset-email"
                            type="email"
                            required
                            value={resetEmail}
                            onChange={(e) => setResetEmail(e.target.value)}
                            placeholder="you@example.com"
                            className="w-full rounded-xl border border-[#E5E7EB] pl-10 pr-3.5 py-2.5 text-sm focus:border-[#047857] focus:ring-2 focus:ring-[#D1FAE5] focus:outline-none"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={submitting || !isOnline}
                        data-testid="send-reset-email-btn"
                        className="w-full rounded-xl bg-[#047857] py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#064E3B] disabled:opacity-50 transition"
                      >
                        {submitting ? 'Sending Reset Link...' : 'Send Password Reset Link'}
                      </button>

                      <div className="text-center pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setCloudSubMode('signin');
                            setErrorMsg('');
                            setSuccessMsg('');
                          }}
                          data-testid="back-to-cloud-signin-btn"
                          className="text-xs font-semibold text-slate-500 hover:text-[#047857] underline underline-offset-2"
                        >
                          Back to Sign In
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 rounded-xl bg-[#FBF9F5] dark:bg-[#091813] border border-[#E5E7EB] dark:border-emerald-800/50 p-1 gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setCloudSubMode('signin');
                            setErrorMsg('');
                            setSuccessMsg('');
                          }}
                          data-testid="cloud-tab-signin"
                          className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition ${
                            cloudSubMode === 'signin'
                              ? 'bg-white dark:bg-[#10261F] text-[#064E3B] dark:text-emerald-100 shadow-xs border border-[#E5E7EB] dark:border-emerald-700/60'
                              : 'text-slate-600 dark:text-emerald-300/75'
                          }`}
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          <span>Sign In</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCloudSubMode('register');
                            setErrorMsg('');
                            setSuccessMsg('');
                          }}
                          data-testid="cloud-tab-register"
                          className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition ${
                            cloudSubMode === 'register'
                              ? 'bg-white dark:bg-[#10261F] text-[#064E3B] dark:text-emerald-100 shadow-xs border border-[#E5E7EB] dark:border-emerald-700/60'
                              : 'text-slate-600 dark:text-emerald-300/75'
                          }`}
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>Create Account</span>
                        </button>
                      </div>

                      <form onSubmit={handleEmailAuthSubmit} className="space-y-3">
                        {cloudSubMode === 'register' && (
                          <div>
                            <label
                              htmlFor="cloud-full-name"
                              className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1"
                            >
                              Full Name
                            </label>
                            <input
                              id="cloud-full-name"
                              type="text"
                              required
                              value={cloudName}
                              onChange={(e) => setCloudName(e.target.value)}
                              placeholder="e.g. Rajesh Kumar"
                              className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2.5 text-sm focus:border-[#047857] focus:ring-2 focus:ring-[#D1FAE5] focus:outline-none"
                            />
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor="cloud-email"
                            className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1"
                          >
                            Email Address
                          </label>
                          <div className="relative">
                            <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                            <input
                              id="cloud-email"
                              type="email"
                              required
                              value={cloudEmail}
                              onChange={(e) => setCloudEmail(e.target.value)}
                              placeholder="you@example.com"
                              className="w-full rounded-xl border border-[#E5E7EB] pl-10 pr-3.5 py-2.5 text-sm focus:border-[#047857] focus:ring-2 focus:ring-[#D1FAE5] focus:outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label
                              htmlFor="cloud-password"
                              className="block text-xs font-bold uppercase tracking-wider text-slate-500"
                            >
                              Password
                            </label>
                            {cloudSubMode === 'signin' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setResetEmail(cloudEmail);
                                  setCloudSubMode('forgot');
                                  setErrorMsg('');
                                  setSuccessMsg('');
                                }}
                                data-testid="cloud-forgot-password-btn"
                                className="text-[11px] font-semibold text-[#047857] hover:underline underline-offset-2"
                              >
                                Forgot Password?
                              </button>
                            )}
                          </div>
                          <div className="relative">
                            <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                            <input
                              id="cloud-password"
                              type={showCloudPassword ? 'text' : 'password'}
                              required
                              minLength={6}
                              value={cloudPassword}
                              onChange={(e) => setCloudPassword(e.target.value)}
                              placeholder={
                                cloudSubMode === 'register'
                                  ? 'Minimum 6 characters'
                                  : 'Enter your password'
                              }
                              className="w-full rounded-xl border border-[#E5E7EB] pl-10 pr-10 py-2.5 text-sm focus:border-[#047857] focus:ring-2 focus:ring-[#D1FAE5] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => setShowCloudPassword((prev) => !prev)}
                              aria-label={showCloudPassword ? 'Hide password' : 'Show password'}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                            >
                              {showCloudPassword ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        {cloudSubMode === 'register' && (
                          <div className="rounded-xl border border-[#E5E7EB] dark:border-emerald-800/50 bg-[#FBF9F5] dark:bg-[#0D201A]/75 p-3">
                            <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-emerald-100 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={acceptedRegisterTerms}
                                onChange={(e) => {
                                  setAcceptedRegisterTerms(e.target.checked);
                                  if (errorMsg.includes('Terms of Service')) setErrorMsg('');
                                }}
                                data-testid="register-terms-checkbox"
                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#047857] focus:ring-[#047857] shrink-0"
                              />
                              <span className="leading-relaxed">
                                I agree to the{' '}
                                <button
                                  type="button"
                                  onClick={() => setTermsViewOpen(true)}
                                  data-testid="register-view-terms-btn"
                                  className="font-bold text-[#047857] dark:text-emerald-300 underline underline-offset-2 hover:text-[#064E3B]"
                                >
                                  Terms of Service &amp; Privacy Policy
                                </button>
                                .
                              </span>
                            </label>
                          </div>
                        )}

                        <button
                          type="submit"
                          disabled={submitting || !isOnline}
                          data-testid="cloud-auth-submit-btn"
                          className="w-full rounded-xl bg-[#047857] py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#064E3B] disabled:opacity-50 transition"
                        >
                          {submitting
                            ? cloudSubMode === 'register'
                              ? 'Creating Account...'
                              : 'Signing In...'
                            : cloudSubMode === 'register'
                              ? 'Create Account & Verify Email'
                              : 'Sign In'}
                        </button>
                      </form>
                    </>
                  )}
                </>
              )}
            </div>
          ) : mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              {serverNeedsCloudHydration && (
                <div
                  data-testid="admin-cloud-recovery-card"
                  className="rounded-xl border border-[#D4AF37]/50 bg-[#FBF9F5] p-3.5 text-xs text-[#111827] space-y-2.5"
                >
                  <div className="space-y-1">
                    <p className="font-bold flex items-center gap-1.5 text-[#064E3B]">
                      <Cloud className="w-3.5 h-3.5 text-[#047857] shrink-0" />
                      <span>Cloud Sync Recovery</span>
                    </p>
                    <p className="text-slate-600 leading-relaxed">
                      {adminCloudSyncState === 'hydrating'
                        ? 'Restoring saved workspace state from Firestore...'
                        : 'Connect your authorized Google account to restore saved workspace state.'}
                    </p>
                  </div>
                  {adminCloudError && (
                    <p className="text-red-700 font-semibold leading-snug">{adminCloudError}</p>
                  )}
                  {adminCloudUser ? (
                    <div className="flex items-center justify-between gap-2 rounded-lg bg-white border border-[#E5E7EB] px-2.5 py-1.5 text-[11px] font-semibold text-[#064E3B]">
                      <span className="truncate">Connected: {adminCloudUser.email}</span>
                      {adminCloudSyncState === 'hydrating' && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#047857] shrink-0" />
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={submitting || !isOnline}
                      onClick={async () => {
                        setSubmitting(true);
                        setErrorMsg('');
                        setSuccessMsg('');
                        const res = await connectAdminCloudSync(false);
                        setSubmitting(false);
                        if (!res.success && res.error) {
                          setErrorMsg(res.error);
                        } else if (res.success && !res.redirectStarted) {
                          setSuccessMsg('Authorized Google connected.');
                        }
                      }}
                      data-testid="admin-restore-cloud-btn"
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#064E3B] px-3 py-2 text-xs font-bold text-white hover:bg-[#047857] disabled:opacity-50 transition"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          adminCloudSyncState === 'hydrating' ? 'animate-spin' : ''
                        }`}
                      />
                      <span>Restore via Authorized Google</span>
                    </button>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="kutumba-signin-password"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5"
                >
                  Workspace Passphrase
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="kutumba-signin-password"
                    type={showPassword ? 'text' : 'password'}
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter passphrase to unlock"
                    className="w-full rounded-xl border border-[#E5E7EB] pl-10 pr-10 py-2.5 text-sm focus:border-[#047857] focus:ring-2 focus:ring-[#D1FAE5] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#047857] focus:ring-[#047857]"
                />
                <span>Keep me signed in on this device (30 days)</span>
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#047857] py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#064E3B] disabled:opacity-50 transition"
              >
                {submitting ? 'Verifying...' : 'Unlock Finance Workspace'}
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setSuccessMsg('');
                    setMode('forgot');
                  }}
                  className="text-xs font-semibold text-slate-500 hover:text-[#047857] underline underline-offset-2"
                >
                  Recover Access
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleResetSubmit} className="space-y-4">
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                <span className="font-bold flex items-center gap-1.5 mb-1">
                  <KeyRound className="w-3.5 h-3.5" />
                  Recovery Question:
                </span>
                <p className="font-medium">{publicSecurityQuestion}</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Your Answer
                </label>
                <input
                  type="text"
                  autoFocus
                  value={securityAnswer}
                  onChange={(e) => setSecurityAnswer(e.target.value)}
                  placeholder="Enter recovery answer"
                  className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2.5 text-sm focus:border-amber-500 focus:ring-2 focus:ring-amber-200 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  New Passphrase
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimum 4 characters"
                  className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2.5 text-sm focus:border-amber-500 focus:ring-2 focus:ring-amber-200 focus:outline-none"
                />
              </div>

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrorMsg('');
                  }}
                  className="flex-1 rounded-xl border border-[#E5E7EB] py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 rounded-xl bg-amber-600 py-2.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {submitting ? 'Resetting...' : 'Reset Passphrase'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Clean Brand Footer with subtle Master Admin Portal M Entry */}
        <div className="px-6 py-3 bg-[#FAF8F3]/90 dark:bg-[#091813]/90 border-t border-[#E5E7EB] dark:border-emerald-800/50 flex items-center justify-between text-[11px] text-slate-500 dark:text-emerald-300">
          <span className="font-semibold text-[#064E3B] dark:text-emerald-200">TM Cashbook</span>
          <div className="flex items-center gap-2">
            <span className="font-medium text-slate-500 dark:text-emerald-300">Powered by TM Digital</span>
            <button
              type="button"
              onClick={() => {
                setMasterModalOpen(true);
                setMasterMode('login');
                setMasterError('');
                setMasterSuccess('');
                setMasterPassword('');
              }}
              title="Master Admin Portal"
              aria-label="Master Admin Portal"
              data-testid="master-admin-entry-btn"
              className="w-5 h-5 rounded-full border border-[#D4AF37]/75 bg-gradient-to-br from-[#064E3B] to-[#047857] text-[#FDE68A] text-[10px] font-black inline-flex items-center justify-center shadow-xs hover:scale-110 hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/60 transition"
            >
              M
            </button>
          </div>
        </div>
      </div>

      {termsViewOpen && (
        <Suspense fallback={null}>
          <TermsPrivacyModal
            isOpen={termsViewOpen}
            mode="view"
            onClose={() => setTermsViewOpen(false)}
          />
        </Suspense>
      )}

      {/* Master Admin Verification Modal */}
      {masterModalOpen && (
        <div
          className="fixed inset-0 z-[1200] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          data-testid="master-admin-verify-modal"
        >
          <div className="w-full max-w-sm rounded-3xl aurora-glass-card border border-[#D4AF37]/50 shadow-2xl overflow-hidden animate-modal-enter">
            <div className="aurora-hero-gradient px-5 py-4 text-white flex items-center justify-between gap-2 border-b border-[#D4AF37]/40">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-white/15 border border-[#D4AF37]/60 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4 text-[#FDE68A]" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold truncate">Master Admin Portal</h2>
                  <p className="text-[11px] text-teal-100/90 truncate">
                    Customer Monitoring &amp; Usage Control
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMasterModalOpen(false)}
                aria-label="Close Master Admin verification"
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {!isOnline && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">
                  Server connection required to verify Master Admin credentials.
                </div>
              )}

              {masterError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{masterError}</span>
                </div>
              )}

              {masterSuccess && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{masterSuccess}</span>
                </div>
              )}

              {masterMode === 'login' ? (
                <form onSubmit={handleMasterAdminSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="master-admin-passphrase"
                      className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5"
                    >
                      Master Admin Passphrase
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="master-admin-passphrase"
                        data-testid="master-admin-passphrase-input"
                        type={showMasterPassword ? 'text' : 'password'}
                        autoFocus
                        value={masterPassword}
                        onChange={(e) => setMasterPassword(e.target.value)}
                        placeholder="Enter Master Admin passphrase"
                        className="w-full rounded-xl border border-[#E5E7EB] pl-10 pr-10 py-2.5 text-sm focus:border-[#047857] focus:ring-2 focus:ring-[#D1FAE5] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowMasterPassword((prev) => !prev)}
                        aria-label={showMasterPassword ? 'Hide passphrase' : 'Show passphrase'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                      >
                        {showMasterPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={masterRemember}
                      onChange={(e) => setMasterRemember(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#047857] focus:ring-[#047857]"
                    />
                    <span>Keep session on this device</span>
                  </label>

                  <button
                    type="submit"
                    disabled={masterSubmitting}
                    data-testid="master-admin-verify-submit"
                    className="w-full rounded-xl bg-gradient-to-r from-[#064E3B] to-[#047857] py-2.5 text-xs sm:text-sm font-bold text-white shadow-sm hover:brightness-110 disabled:opacity-50 transition"
                  >
                    {masterSubmitting ? 'Verifying...' : 'Verify & Open Master Admin'}
                  </button>

                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setMasterError('');
                        setMasterSuccess('');
                        setMasterMode('forgot');
                      }}
                      className="text-xs font-semibold text-slate-500 hover:text-[#047857] underline underline-offset-2"
                    >
                      Recover Access
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleMasterAdminResetSubmit} className="space-y-3.5">
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                    <span className="font-bold flex items-center gap-1.5 mb-1">
                      <KeyRound className="w-3.5 h-3.5" />
                      Recovery Question:
                    </span>
                    <p className="font-medium">{publicSecurityQuestion}</p>
                  </div>
                  <input
                    type="text"
                    autoFocus
                    value={masterSecurityAnswer}
                    onChange={(e) => setMasterSecurityAnswer(e.target.value)}
                    placeholder="Enter recovery answer"
                    className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                  />
                  <input
                    type="password"
                    value={masterNewPassword}
                    onChange={(e) => setMasterNewPassword(e.target.value)}
                    placeholder="New passphrase (min 4 chars)"
                    className="w-full rounded-xl border border-[#E5E7EB] px-3.5 py-2.5 text-sm focus:border-amber-500 focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMasterMode('login');
                        setMasterError('');
                      }}
                      className="flex-1 rounded-xl border border-[#E5E7EB] py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={masterSubmitting}
                      className="flex-1 rounded-xl bg-amber-600 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      {masterSubmitting ? 'Resetting...' : 'Reset Passphrase'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AppContent() {
  const {
    loading,
    slowStartup,
    retryStartup,
    error,
    authRequired,
    accountMode,
    isAdmin,
    masterAdminActive,
    db,
    branding,
    cachedLogoDataUrl,
    toast,
    dismissToast,
    pendingInvitesForMe,
    acceptPendingInvite,
    canSection,
    firebaseUser,
    saveOnboardingState,
    logoutWorkspace,
  } = useFinance();
  const {
    currentTab,
    currentSubTab,
    navigateToTab,
    exitPromptOpen,
    exitFallbackNotice,
    dismissExitFallbackNotice,
    stayInApp,
    confirmExitApp,
  } = useBackNavigation();
  const [expensesSection, setExpensesSection] = useState<'all' | 'house_rent' | 'bescom'>('all');
  const [notifSettingsOpen, setNotifSettingsOpen] = useState(false);
  const [quickAddModal, setQuickAddModal] = useState<{
    isOpen: boolean;
    tab?: 'expense' | 'income' | 'transfer' | 'rent' | 'business';
  }>({ isOpen: false, tab: 'expense' });
  const [adminLoginOpen, setAdminLoginOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [acceptingInviteId, setAcceptingInviteId] = useState<string | null>(null);
  const [savingTerms, setSavingTerms] = useState(false);
  const mainContainerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (mainContainerRef.current) {
      mainContainerRef.current.scrollTop = 0;
    }
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [currentTab, currentSubTab]);

  const needsFirstLoginTerms =
    !authRequired &&
    Boolean(db) &&
    accountMode === 'firebase_user' &&
    !hasAcceptedTerms(db?.settings?.onboarding, firebaseUser?.uid);

  // Hydrate persisted per-account Theme & Background Scene on login when local user key is unset
  useEffect(() => {
    const onboarding = db?.settings?.onboarding;
    if (!onboarding) return;
    const identity = firebaseUser?.uid || accountMode;
    if (
      (onboarding.themePreference === 'light' || onboarding.themePreference === 'dark') &&
      !hasStoredThemeForUser(identity)
    ) {
      persistTheme(onboarding.themePreference, identity);
    }
    if (onboarding.backgroundScene && !hasStoredSceneForUser(identity)) {
      persistBackgroundScene(onboarding.backgroundScene, identity);
    }
  }, [db?.settings?.onboarding, firebaseUser?.uid, accountMode]);

  // Sync registration-time Terms acceptance once Firebase user signs in
  useEffect(() => {
    if (!needsFirstLoginTerms || !db || !firebaseUser?.email) return;
    const regKey = `kutumba_terms_reg_${firebaseUser.email.trim().toLowerCase()}`;
    let acceptedAtFromReg: string | null = null;
    try {
      acceptedAtFromReg = window.localStorage.getItem(regKey);
    } catch {
      acceptedAtFromReg = null;
    }
    if (!acceptedAtFromReg) return;
    markTermsAcceptedLocally(firebaseUser.uid, acceptedAtFromReg);
    void saveOnboardingState({
      ...(db.settings.onboarding || { completed: true }),
      termsAcceptedAt: acceptedAtFromReg,
      termsVersion: CURRENT_TERMS_VERSION,
      privacyPolicyVersion: CURRENT_TERMS_VERSION,
      termsStatus: 'accepted',
      termsUserId: firebaseUser.uid,
    }).then((ok) => {
      if (ok) {
        try {
          window.localStorage.removeItem(regKey);
        } catch {
          // Ignore storage cleanup error
        }
      }
    });
  }, [needsFirstLoginTerms, db, firebaseUser?.email, firebaseUser?.uid, saveOnboardingState]);

  useEffect(() => {
    if (authRequired || !db) {
      setExpensesSection('all');
      setQuickAddModal({ isOpen: false, tab: 'expense' });
      setAdminLoginOpen(false);
      setRemindersOpen(false);
      setSearchOpen(false);
      setNotifSettingsOpen(false);
      setWizardOpen(false);
    }
  }, [authRequired, db]);

  // Keyboard shortcut Ctrl+K / Cmd+K for Global Search
  useEffect(() => {
    if (authRequired || !db) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [authRequired, db]);

  // Redirect away cleanly if current tab becomes disabled by module toggle or RBAC
  useEffect(() => {
    if (!db) return;
    const mods = db.settings.modules || {};
    const tabSectionMap: Record<NavTab, { section: Parameters<typeof canSection>[0]; mod?: boolean }> = {
      dashboard: { section: 'dashboard' },
      expenses: { section: 'expenses' },
      credits: { section: 'income', mod: mods.credits !== false },
      bankAccounts: { section: 'bankAccounts', mod: mods.bankAccounts !== false },
      rentalHouses: { section: 'rentalHouses', mod: mods.rentalHouses !== false },
      business: { section: 'business', mod: mods.business !== false },
      vehicles: { section: 'vehicles', mod: mods.vehicles !== false },
      chitti: { section: 'chitti', mod: mods.chitti !== false },
      loans: { section: 'loans', mod: mods.loans !== false },
      savings: { section: 'savings', mod: mods.savings !== false },
      creditCards: { section: 'bankAccounts', mod: mods.creditCards !== false },
      budgets: { section: 'expenses', mod: mods.budgets !== false },
      moneyGiven: { section: 'moneyGiven', mod: mods.moneyGiven !== false },
      calendar: { section: 'calendar', mod: mods.calendar !== false },
      csvImport: { section: 'bankAccounts' },
      aiCoach: { section: 'dashboard', mod: mods.aiCoach !== false },
      reminders: { section: 'calendar' },
      reports: { section: 'reports', mod: mods.reports !== false },
      admin: { section: 'settings' },
    };
    const meta = tabSectionMap[currentTab];
    if (meta && (meta.mod === false || !canSection(meta.section, 'view'))) {
      navigateToTab('dashboard');
    }
  }, [db, currentTab, canSection, navigateToTab]);

  if (loading) {
    const initialBrand = readCachedBranding();
    const initialLogo =
      readCachedLogoDataUrl(initialBrand.logoUrl) ||
      initialBrand.logoUrl ||
      null;
    const splashTitle =
      initialBrand.appName && initialBrand.appName !== WELCOME_SPLASH_MESSAGE
        ? initialBrand.appName
        : 'TM CASHBOOK';
    return (
      <div
        className="pearl-aurora-shell relative flex flex-col items-center justify-center min-h-screen bg-[#FAF8F3] dark:bg-[#071510] text-[#0F172A] dark:text-emerald-50 p-6 text-center overflow-hidden"
        data-testid="kutumba-splash-screen"
      >
        <AuroraBackground />
        <div className="relative z-10 flex flex-col items-center animate-modal-enter">
          <div className="mb-4 p-1.5 rounded-2xl aurora-glass-card border border-[#D4AF37]/45 dark:border-emerald-700/60 shadow-xl">
            <BrandLogo
              logoUrl={initialLogo}
              appName={initialBrand.appName || WELCOME_SPLASH_MESSAGE}
              sizeClassName="w-[72px] h-[72px]"
              textSizeClassName="text-2xl"
            />
          </div>
          <h1 className="text-xl font-extrabold font-display tracking-[0.04em] text-[#064E3B] dark:text-emerald-100">
            {splashTitle}
          </h1>
          <p className="mt-1 mb-4 text-xs font-semibold tracking-wide text-[#047857] dark:text-[#FDE68A]">
            {WELCOME_SPLASH_TAGLINE}
          </p>
          <div className="w-36 h-1 rounded-full bg-emerald-900/12 dark:bg-emerald-400/15 overflow-hidden mb-2.5" aria-hidden="true">
            <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#047857] via-[#D4AF37] to-[#0D9488] animate-[tmBootSweep_1.25s_cubic-bezier(0.4,0,0.2,1)_infinite]" />
          </div>
          <p className="text-[11px] font-medium text-slate-600 dark:text-emerald-200/80">
            {SPLASH_STATUS_MESSAGE}
          </p>

          {slowStartup && (
            <div
              className="mt-6 max-w-xs w-full rounded-2xl aurora-glass-card border border-[#D4AF37]/45 p-4 shadow-xl space-y-3"
              data-testid="slow-server-notice"
            >
              <p className="text-xs font-medium text-slate-700 dark:text-emerald-100 leading-relaxed">
                {SLOW_SERVER_MESSAGE}
              </p>
              <button
                type="button"
                onClick={() => void retryStartup()}
                data-testid="startup-retry-btn"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] px-4 py-2 text-xs font-bold text-white shadow-md hover:brightness-110 active:scale-95 transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (error) {
    const initialBrand = readCachedBranding();
    const initialLogo =
      readCachedLogoDataUrl(initialBrand.logoUrl) ||
      initialBrand.logoUrl ||
      null;
    return (
      <div
        className="pearl-aurora-shell relative flex flex-col items-center justify-center min-h-screen bg-[#FAF8F3] dark:bg-[#071510] text-[#0F172A] dark:text-emerald-50 p-6 text-center overflow-hidden"
        data-testid="startup-error-screen"
      >
        <AuroraBackground />
        <div className="relative z-10 w-full max-w-sm rounded-3xl aurora-glass-card border border-[#E5E7EB] dark:border-emerald-800/60 p-6 shadow-2xl space-y-4">
          <div className="flex justify-center">
            <BrandLogo
              logoUrl={initialLogo}
              appName={initialBrand.appName || 'TM Cashbook'}
              sizeClassName="w-14 h-14"
              textSizeClassName="text-xl"
            />
          </div>
          <div>
            <h2 className="text-base font-extrabold font-display text-[#064E3B] dark:text-emerald-100">
              {initialBrand.appName || 'TM Cashbook'}
            </h2>
            <p className="text-[11px] font-semibold text-[#047857] dark:text-[#FDE68A] mt-0.5">
              {WELCOME_SPLASH_TAGLINE}
            </p>
            <p className="text-xs mt-2 text-slate-600 dark:text-emerald-200/80 leading-relaxed">{error}</p>
          </div>
          <button
            type="button"
            onClick={() => void retryStartup()}
            data-testid="error-retry-btn"
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] py-2.5 px-4 text-xs font-bold text-white hover:brightness-110 active:scale-95 transition"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    );
  }

  if (authRequired || !db) {
    return <SignInGate />;
  }

  if (accountMode === 'admin' && isAdmin && masterAdminActive) {
    return (
      <Suspense fallback={<ViewLoadingFallback />}>
        <MasterAdminShell />
      </Suspense>
    );
  }

  return (
    <div className="pearl-aurora-shell relative min-h-screen bg-[#FAF8F3] dark:bg-[#071510] text-[#0F172A] dark:text-emerald-50 flex flex-col font-sans">
      <AuroraBackground />
      {/* Sticky Top Chrome: Header + Sync Status + Pending Family Invites */}
      <div className="sticky top-0 z-30">
        <Header
          onOpenQuickAdd={() => setQuickAddModal({ isOpen: true, tab: 'expense' })}
          onOpenReminders={() => setRemindersOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenAdminLogin={() => setAdminLoginOpen(true)}
          onOpenSettings={() => navigateToTab('admin')}
        />
        <OfflineIndicator />

        {pendingInvitesForMe.length > 0 && (
          <div
            data-testid="pending-family-invites-banner"
            className="bg-[#ECFDF5] dark:bg-emerald-950/90 border-b border-[#D4AF37]/50 px-3 sm:px-6 py-2.5"
          >
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-xs text-[#064E3B] dark:text-emerald-100">
                <Users className="w-4 h-4 text-[#047857] dark:text-emerald-400 shrink-0" />
                <span>
                  <strong>{pendingInvitesForMe[0].ownerName || pendingInvitesForMe[0].ownerEmail}</strong>{' '}
                  invited you to share their Family Workspace ({pendingInvitesForMe[0].role}).
                </span>
              </div>
              <button
                type="button"
                disabled={acceptingInviteId === pendingInvitesForMe[0].id}
                onClick={async () => {
                  const inv = pendingInvitesForMe[0];
                  setAcceptingInviteId(inv.id);
                  await acceptPendingInvite(inv);
                  setAcceptingInviteId(null);
                }}
                data-testid="accept-family-invite-btn"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#047857] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50 transition shrink-0"
              >
                {acceptingInviteId === pendingInvitesForMe[0].id ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Joining...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Accept Invite</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Body with Sidebar + Content */}
      <div className="relative z-10 flex flex-1 max-w-7xl w-full mx-auto">
        <Navigation
          currentTab={currentTab}
          onSelectTab={navigateToTab}
          onOpenAdminLogin={() => setAdminLoginOpen(true)}
        />

        <main ref={mainContainerRef} className="flex-1 p-3 sm:p-6 lg:p-8 pb-24 lg:pb-8 overflow-y-auto">
          <div key={currentTab} className="animate-view-enter">
            <Suspense fallback={<ViewLoadingFallback />}>
              {currentTab === 'dashboard' && (
                <DashboardView
                  onOpenQuickAdd={(tab) => setQuickAddModal({ isOpen: true, tab: tab || 'expense' })}
                  onNavigateTo={navigateToTab}
                />
              )}

              {currentTab === 'calendar' && <CalendarView />}

              {currentTab === 'rentalHouses' && <RentalHousesView />}

              {currentTab === 'expenses' && (
                <ExpensesView
                  initialSection={
                    currentSubTab === 'house_rent' || currentSubTab === 'bescom'
                      ? currentSubTab
                      : expensesSection
                  }
                  onOpenQuickAdd={() => setQuickAddModal({ isOpen: true, tab: 'expense' })}
                />
              )}

              {currentTab === 'credits' && (
                <CreditsView onOpenQuickAdd={() => setQuickAddModal({ isOpen: true, tab: 'income' })} />
              )}

              {currentTab === 'bankAccounts' && (
                <BankAccountsView
                  initialFocus={
                    currentSubTab === 'cash' ? 'cash' : currentSubTab === 'banks' ? 'banks' : 'all'
                  }
                />
              )}

              {currentTab === 'creditCards' && <CreditCardsView />}

              {currentTab === 'budgets' && <BudgetsView />}

              {currentTab === 'csvImport' && <StatementImportView />}

              {currentTab === 'aiCoach' && <AiCoachView />}

              {currentTab === 'business' && (
                <BusinessFinanceView
                  onOpenQuickAdd={() => setQuickAddModal({ isOpen: true, tab: 'business' })}
                />
              )}

              {currentTab === 'vehicles' && <VehicleManagerView />}

              {currentTab === 'savings' && <SavingsTrackerView />}

              {currentTab === 'loans' && <LoanTrackerView />}

              {currentTab === 'chitti' && <ChittiView />}

              {currentTab === 'moneyGiven' && (
                <MoneyGivenView
                  initialDirection={
                    currentSubTab === 'given'
                      ? 'given'
                      : currentSubTab === 'borrowed'
                        ? 'borrowed'
                        : undefined
                  }
                />
              )}

              {currentTab === 'reminders' && <RemindersView />}

              {currentTab === 'reports' && <ReportsView />}

              {currentTab === 'admin' && (
                <AdminSettingsView
                  onOpenWizard={() => setWizardOpen(true)}
                  onOpenAdminLogin={() => setAdminLoginOpen(true)}
                />
              )}
            </Suspense>
          </div>

          <footer className="mt-8 pt-4 border-t border-[#E5E7EB] dark:border-emerald-800/45 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-emerald-300">
            <div className="flex items-center gap-2 min-w-0">
              <BrandLogo
                logoUrl={branding.logoUrl}
                cachedLogoDataUrl={cachedLogoDataUrl}
                appName={branding.appName}
                sizeClassName="h-5 w-5"
                textSizeClassName="text-[10px]"
              />
              <span className="font-bold text-[#064E3B] dark:text-emerald-200 truncate">{branding.appName}</span>
            </div>
            <p className="text-slate-500 dark:text-emerald-300/80 break-words">
              {branding.footerText || 'Powered by TM Digital'}
            </p>
          </footer>
        </main>
      </div>

      {/* Global Search Modal */}
      {searchOpen && (
        <Suspense fallback={null}>
          <GlobalSearchModal
            isOpen={searchOpen}
            onClose={() => setSearchOpen(false)}
            onNavigateTo={navigateToTab}
          />
        </Suspense>
      )}

      {/* Quick Add Modal */}
      {quickAddModal.isOpen && (
        <Suspense fallback={null}>
          <QuickAddModal
            isOpen={quickAddModal.isOpen}
            defaultTab={quickAddModal.tab || 'expense'}
            onClose={() => setQuickAddModal({ isOpen: false, tab: 'expense' })}
          />
        </Suspense>
      )}

      {/* Admin Login Modal */}
      {adminLoginOpen && (
        <Suspense fallback={null}>
          <AdminLoginModal
            isOpen={adminLoginOpen}
            onClose={() => setAdminLoginOpen(false)}
          />
        </Suspense>
      )}

      {/* Reminders Modal */}
      {remindersOpen && (
        <Suspense fallback={null}>
          <RemindersModal
            isOpen={remindersOpen}
            onClose={() => setRemindersOpen(false)}
          />
        </Suspense>
      )}

      {/* Smart Floating Alerts */}
      <Suspense fallback={null}>
        <SmartReminderBanner
          onOpenExpensesTracker={(section) => {
            setExpensesSection(section);
            navigateToTab('expenses', section);
          }}
          onOpenVehicleManager={() => navigateToTab('vehicles')}
          onOpenBudgets={() => navigateToTab('budgets')}
          onOpenSettings={() => setNotifSettingsOpen(true)}
        />
      </Suspense>

      {notifSettingsOpen && (
        <Suspense fallback={null}>
          <NotificationSettingsModal
            isOpen={notifSettingsOpen}
            onClose={() => setNotifSettingsOpen(false)}
          />
        </Suspense>
      )}

      {/* First-Login Terms & Privacy Acceptance (Non-destructive for existing accounts) */}
      {needsFirstLoginTerms && (
        <Suspense fallback={null}>
          <TermsPrivacyModal
            isOpen={needsFirstLoginTerms}
            mode="accept"
            language={db?.settings?.language || 'en'}
            isSaving={savingTerms}
            onAccept={async () => {
              if (!db || savingTerms) return;
              setSavingTerms(true);
              try {
                const ts = getISTTimestamp();
                markTermsAcceptedLocally(firebaseUser?.uid, ts);
                await saveOnboardingState({
                  ...(db.settings.onboarding || { completed: true }),
                  termsAcceptedAt: ts,
                  termsVersion: CURRENT_TERMS_VERSION,
                  privacyPolicyVersion: CURRENT_TERMS_VERSION,
                  termsStatus: 'accepted',
                  termsUserId: firebaseUser?.uid,
                });
              } finally {
                setSavingTerms(false);
              }
            }}
            onDecline={async () => {
              await logoutWorkspace();
            }}
          />
        </Suspense>
      )}

      {/* Overdraft / Shortfall Confirmation Guard */}
      <Suspense fallback={null}>
        <ShortfallGuardModal />
      </Suspense>

      {/* Non-destructive Setup Wizard */}
      <Suspense fallback={null}>
        <OnboardingWizard
          forceOpen={wizardOpen}
          onCloseForce={() => setWizardOpen(false)}
        />
      </Suspense>

      {/* Mobile Hardware Back / PWA Exit Confirmation Dialog */}
      <ExitConfirmModal
        isOpen={exitPromptOpen}
        onStay={stayInApp}
        onConfirmExit={confirmExitApp}
      />

      {/* Confirmed Save / Update / Error Toast */}
      {toast && (
        <div
          role="status"
          data-testid="confirmed-action-toast"
          className={`fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-[1160] max-w-sm rounded-2xl border px-4 py-3 shadow-xl flex items-center gap-3 text-xs animate-modal-enter ${
            toast.tone === 'error'
              ? 'bg-rose-950 border-rose-700 text-white'
              : toast.tone === 'offline'
                ? 'bg-[#064E3B] border-[#D4AF37]/60 text-white'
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

      {/* Browser-tab Exit Fallback Notice */}
      {exitFallbackNotice && (
        <div
          role="status"
          data-testid="exit-fallback-notice"
          className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 z-[1150] max-w-sm w-[calc(100%-2rem)] rounded-2xl border border-[#D4AF37]/60 bg-[#064E3B] text-white px-4 py-3 shadow-xl flex items-center justify-between gap-3 text-xs"
        >
          <span className="font-medium leading-snug">{exitFallbackNotice}</span>
          <button
            type="button"
            onClick={dismissExitFallbackNotice}
            className="shrink-0 rounded-lg bg-white/15 px-2.5 py-1 font-bold hover:bg-white/25 transition"
          >
            OK
          </button>
        </div>
      )}
    </div>
  );
}

function AppWorkspaceShell() {
  const { loading, error, authRequired, db } = useFinance();
  const isWorkspaceActive = !loading && !error && !authRequired && Boolean(db);

  return (
    <BackNavigationProvider isWorkspaceActive={isWorkspaceActive}>
      <AppContent />
    </BackNavigationProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FinanceProvider>
        <AppWorkspaceShell />
      </FinanceProvider>
    </ErrorBoundary>
  );
}
