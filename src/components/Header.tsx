import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { PWAInstallButton } from './PWAInstallButton';
import { BrandLogo } from './BrandLogo';
import { useTheme } from '../hooks/useTheme';

const CalendarDateModal = lazy(() =>
  import('./CalendarDateModal').then((m) => ({ default: m.CalendarDateModal }))
);
const ReferFriendModal = lazy(() =>
  import('./ReferFriendModal').then((m) => ({ default: m.ReferFriendModal }))
);
import {
  formatISTDateLabel,
  formatISTDigitalClockParts,
} from '../utils/dateIST';
import { SUPPORTED_LANGUAGES } from '../utils/i18n';
import { ClockStyle, LanguageCode } from '../types/finance';
import { resolveEffectiveHomePreferences } from '../utils/migrations';
import {
  Bell,
  Plus,
  Calendar,
  Clock,
  X,
  LogOut,
  Globe,
  Search,
  Check,
  Loader2,
  Users,
  UserCheck,
  Settings,
  Sun,
  Moon,
  Share2,
} from 'lucide-react';

interface HeaderProps {
  onOpenQuickAdd: () => void;
  onOpenReminders: () => void;
  onOpenSearch?: () => void;
  onOpenAdminLogin?: () => void;
  onOpenSettings?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenQuickAdd,
  onOpenReminders,
  onOpenSearch,
  onOpenSettings,
}) => {
  const {
    db,
    accountMode,
    isAdmin,
    firebaseUser,
    branding,
    cachedLogoDataUrl,
    selectedMonth,
    setSelectedMonth,
    selectedDate,
    setSelectedDate,
    language,
    setLanguage,
    saveOnboardingState,
    logoutWorkspace,
    pendingRemindersCount,
    userWorkspaceLink,
    activeWorkspaceOwnerUid,
    switchActiveWorkspace,
    canSection,
    activeWorkspaceMember,
  } = useFinance();

  const activeWorkspaceRole =
    activeWorkspaceMember?.role || (accountMode === 'admin' ? 'Admin' : 'Owner');

  const [calendarOpen, setCalendarOpen] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [referModalOpen, setReferModalOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [switchingWorkspace, setSwitchingWorkspace] = useState(false);
  const [clockParts, setClockParts] = useState(() => formatISTDigitalClockParts());
  const [homePrefsTick, setHomePrefsTick] = useState(0);
  const langMenuRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const { isDark, toggleTheme } = useTheme(firebaseUser?.uid || accountMode);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockParts(formatISTDigitalClockParts());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onPrefsUpdated = () => setHomePrefsTick((t) => t + 1);
    if (typeof window !== 'undefined') {
      window.addEventListener('kutumba-home-prefs-updated', onPrefsUpdated);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('kutumba-home-prefs-updated', onPrefsUpdated);
      }
    };
  }, []);

  const clockStyle: ClockStyle = useMemo(() => {
    const identity = firebaseUser?.uid || db?.settings?.activeMemberName || accountMode;
    return resolveEffectiveHomePreferences(db?.settings, identity).clockStyle || 'emerald_inr';
  }, [db?.settings, firebaseUser?.uid, accountMode, homePrefsTick]);

  useBackOverlay(langMenuOpen, () => setLangMenuOpen(false));
  useBackOverlay(profileMenuOpen, () => setProfileMenuOpen(false));
  useBackOverlay(referModalOpen, () => setReferModalOpen(false));
  useBackOverlay(logoutConfirmOpen, () => {
    if (!logoutBusy) setLogoutConfirmOpen(false);
  });

  useEffect(() => {
    if (!langMenuOpen && !profileMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLangMenuOpen(false);
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [langMenuOpen, profileMenuOpen]);

  useEffect(() => {
    if (!logoutConfirmOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !logoutBusy) {
        setLogoutConfirmOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [logoutConfirmOpen, logoutBusy]);

  const activityByDate = useMemo(() => {
    const map: Record<string, number> = {};
    if (!db) return map;
    const mark = (d?: string) => {
      if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
        map[d] = (map[d] || 0) + 1;
      }
    };
    (db.expenses || []).forEach((e) => mark(e.date));
    (db.incomes || []).forEach((i) => mark(i.date));
    (db.businessRecords || []).forEach((b) => mark(b.date));
    (db.rentLeaseEntries || []).forEach((r) => mark(r.date));
    return map;
  }, [db]);

  const applyMonthSelection = (ym: string) => {
    setSelectedMonth(ym);
    setSelectedDate(null);
    setCalendarOpen(false);
  };

  const handleSelectDay = (dateStr: string) => {
    setSelectedDate(dateStr);
    setCalendarOpen(false);
  };

  const handleSelectLanguage = (code: LanguageCode) => {
    void setLanguage(code);
    setLangMenuOpen(false);
  };

  const handleToggleHeaderTheme = () => {
    const nextTheme = isDark ? 'light' : 'dark';
    toggleTheme();
    if (db && (accountMode === 'firebase_user' || isAdmin)) {
      void saveOnboardingState({
        ...(db.settings?.onboarding || {}),
        completed: db.settings?.onboarding?.completed ?? true,
        themePreference: nextTheme,
      });
    }
  };

  const primaryLanguages = SUPPORTED_LANGUAGES.filter(
    (l) => l.code === 'en' || l.code === 'kn'
  );
  const extraLanguages = SUPPORTED_LANGUAGES.filter(
    (l) => l.code !== 'en' && l.code !== 'kn'
  );

  const handleConfirmLogout = async () => {
    if (logoutBusy) return;
    setLogoutBusy(true);
    try {
      await logoutWorkspace();
      setLogoutConfirmOpen(false);
    } finally {
      setLogoutBusy(false);
    }
  };

  const isCloudAccount = accountMode === 'firebase_user';
  const signedInAccountLabel = isCloudAccount
    ? firebaseUser?.email || firebaseUser?.displayName || 'Personal Account'
    : branding.appName || 'TM Cashbook';
  const profileDisplayName =
    firebaseUser?.displayName ||
    (firebaseUser?.email ? firebaseUser.email.split('@')[0] : '') ||
    'Account';
  const profileInitial = (profileDisplayName.trim()[0] || 'T').toUpperCase();

  const canQuickAdd =
    canSection('expenses', 'add') ||
    canSection('income', 'add') ||
    canSection('bankAccounts', 'add');

  const hasSharedWorkspaceOption =
    isCloudAccount &&
    Boolean(
      userWorkspaceLink?.activeWorkspaceOwnerUid ||
        (activeWorkspaceOwnerUid && firebaseUser && activeWorkspaceOwnerUid !== firebaseUser.uid)
    );

  const handleWorkspaceSwitch = async (ownerUid: string) => {
    if (switchingWorkspace || !ownerUid) return;
    setSwitchingWorkspace(true);
    try {
      await switchActiveWorkspace(ownerUid);
    } finally {
      setSwitchingWorkspace(false);
    }
  };

  return (
    <header className="aurora-topbar-surface border-b border-[#E5E7EB] px-3 sm:px-6 py-2.5 shadow-[0_6px_24px_-12px_rgba(6,78,59,0.14)] relative z-30">
      <div className="max-w-7xl mx-auto flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 sm:gap-3">
        {/* Left: Clean App Logo & Brand Lockup */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1 lg:flex-initial">
          <BrandLogo
            logoUrl={branding.logoUrl}
            cachedLogoDataUrl={cachedLogoDataUrl}
            appName={branding.appName}
            sizeClassName="h-9 w-9 sm:h-10 sm:w-10 shrink-0 ring-2 ring-[#D4AF37]/45 rounded-xl shadow-xs"
            textSizeClassName="text-lg"
          />
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base lg:text-lg font-extrabold font-display tracking-tight text-[#064E3B] dark:text-emerald-100 leading-tight truncate max-w-[175px] sm:max-w-[230px]">
              {branding.appName}
            </h1>
            <p className="hidden sm:block text-[10px] font-semibold tracking-wide text-[#047857] dark:text-emerald-300/90 leading-none mt-0.5 truncate max-w-[230px]">
              {branding.headerText || 'Powered by TM Digital'}
            </p>
          </div>
        </div>

        {/* Center: Compact Live Digital Clock (IST Time, Seconds & Today's Date + INR Mark) */}
        <div className="order-3 lg:order-2 w-full lg:w-auto flex items-center justify-center pt-1.5 lg:pt-0 border-t border-[#E5E7EB]/80 dark:border-emerald-800/45 lg:border-t-0">
          <div
            data-testid="header-digital-clock"
            data-clock-style={clockStyle}
            aria-label={`Current IST time ${clockParts.timeFormatted} ${clockParts.period}, ${clockParts.dateLabel}`}
            className={
              clockStyle === 'glass_pill'
                ? 'inline-flex items-center gap-2 rounded-full border border-amber-300/60 bg-white/95 px-3.5 py-1.5 shadow-sm dark:border-amber-500/40 dark:bg-[#0D201A]/95'
                : clockStyle === 'compact_minimal'
                  ? 'inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-[#FAF8F3] px-2.5 py-1 shadow-2xs dark:border-emerald-800/50 dark:bg-[#0A1914]'
                  : 'inline-flex items-center gap-2 rounded-xl border border-[#D4AF37]/45 bg-gradient-to-r from-emerald-50/90 via-white to-amber-50/70 px-3 py-1.5 shadow-xs dark:border-amber-500/35 dark:from-[#0C211A] dark:via-[#0D201A] dark:to-[#181D16]'
            }
          >
            <span
              className={`inline-flex items-center justify-center rounded-md px-1.5 py-0.5 text-[10px] font-black tracking-wide shrink-0 ${
                clockStyle === 'glass_pill'
                  ? 'bg-gradient-to-br from-[#D4AF37] to-amber-500 text-[#064E3B]'
                  : clockStyle === 'compact_minimal'
                    ? 'bg-emerald-100 text-[#064E3B] dark:bg-emerald-900/70 dark:text-emerald-200'
                    : 'bg-[#047857] text-[#FDE68A] dark:bg-emerald-800 dark:text-amber-300'
              }`}
              aria-hidden="true"
            >
              ₹
            </span>
            <Clock className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
            <div className="flex items-baseline gap-1 font-mono tabular-nums text-xs sm:text-sm font-extrabold tracking-tight text-[#064E3B] dark:text-emerald-100">
              <span>{clockParts.hours}</span>
              <span className="text-[#D4AF37]">:</span>
              <span>{clockParts.minutes}</span>
              {clockStyle !== 'compact_minimal' && (
                <>
                  <span className="text-[#D4AF37]">:</span>
                  <span className="text-[#047857] dark:text-emerald-300">{clockParts.seconds}</span>
                </>
              )}
              <span className="ml-0.5 text-[10px] font-bold uppercase tracking-wider text-[#926F1B] dark:text-amber-300">
                {clockParts.period}
              </span>
            </div>
            <span className="h-3.5 w-px bg-emerald-900/15 dark:bg-emerald-700/60" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setCalendarOpen(true)}
              data-testid="header-date-picker-btn"
              title={
                selectedDate
                  ? `Filtered date: ${formatISTDateLabel(selectedDate)} — Click to pick or reset date`
                  : 'Click to select Month, Year or Date (IST)'
              }
              aria-label={`Select date — current date ${selectedDate ? formatISTDateLabel(selectedDate) : clockParts.dateLabel}`}
              className={`inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                selectedDate
                  ? 'bg-[#D4AF37]/20 text-[#064E3B] dark:bg-amber-500/20 dark:text-amber-200 ring-1 ring-[#D4AF37]/50'
                  : 'text-slate-600 dark:text-emerald-200/90 hover:bg-emerald-900/10 dark:hover:bg-emerald-800/40 hover:text-[#047857] dark:hover:text-emerald-100'
              }`}
            >
              <span>{selectedDate ? formatISTDateLabel(selectedDate) : clockParts.dateLabel}</span>
            </button>
          </div>
        </div>

        {/* Right: Clean Icon-Only Utility Actions */}
        <div className="order-2 lg:order-3 flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Compact Calendar Trigger Icon */}
          <button
            type="button"
            onClick={() => setCalendarOpen(true)}
            data-testid="calendar-trigger"
            title={
              selectedDate
                ? `Filtered date: ${formatISTDateLabel(selectedDate)} — Click to change or clear`
                : 'Select Month, Year or Date (IST)'
            }
            aria-label="Open calendar date selector"
            className="relative inline-flex items-center justify-center w-9 h-9 rounded-xl border border-[#D4AF37]/45 bg-white/90 hover:bg-[#ECFDF5] text-[#047857] dark:border-amber-500/35 dark:bg-[#10261F] dark:text-emerald-300 dark:hover:bg-emerald-900/60 shadow-xs active:scale-95 transition shrink-0"
          >
            <Calendar className="w-4 h-4" />
            {selectedDate && (
              <span
                className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#D4AF37] ring-2 ring-white dark:ring-[#091813]"
                aria-hidden="true"
              />
            )}
          </button>

          {/* Search Icon */}
          {onOpenSearch && (
            <button
              type="button"
              onClick={onOpenSearch}
              data-testid="header-search-btn"
              title="Search & filter by date (Ctrl+K)"
              aria-label="Search workspace (Ctrl+K)"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-blue-200 bg-blue-50/90 hover:bg-blue-100 text-[#2563EB] dark:border-blue-800/55 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60 shadow-xs active:scale-95 transition shrink-0"
            >
              <Search className="w-4 h-4" />
            </button>
          )}

          {/* Shared Family Workspace Switcher (shown only for shared accounts) */}
          {hasSharedWorkspaceOption && firebaseUser && (
            <label
              className="hidden md:flex items-center gap-1.5 rounded-xl border border-[#D4AF37]/45 bg-white/90 dark:bg-[#10261F] dark:border-amber-500/35 px-2.5 h-9 text-xs font-semibold text-[#064E3B] dark:text-emerald-100 shadow-xs"
              title="Switch between Personal and Shared Workspace"
            >
              <Users className="w-3.5 h-3.5 text-[#047857] dark:text-emerald-300 shrink-0" />
              <select
                aria-label="Active Workspace"
                disabled={switchingWorkspace}
                value={activeWorkspaceOwnerUid || firebaseUser.uid}
                onChange={(e) => void handleWorkspaceSwitch(e.target.value)}
                data-testid="header-workspace-switcher"
                className="bg-transparent text-xs font-bold text-[#0F172A] dark:text-emerald-100 focus:outline-none max-w-[130px] truncate cursor-pointer border-none! shadow-none!"
              >
                <option value={firebaseUser.uid}>Personal Workspace</option>
                {userWorkspaceLink?.activeWorkspaceOwnerUid &&
                  userWorkspaceLink.activeWorkspaceOwnerUid !== firebaseUser.uid && (
                    <option value={userWorkspaceLink.activeWorkspaceOwnerUid}>
                      {userWorkspaceLink.workspaceName || 'Shared Family'}
                    </option>
                  )}
              </select>
            </label>
          )}

          {/* Language Globe Icon */}
          <div className="relative" ref={langMenuRef}>
            <button
              type="button"
              onClick={() => {
                setProfileMenuOpen(false);
                setLangMenuOpen((prev) => !prev);
              }}
              data-testid="language-globe-btn"
              aria-label="Select Language (English / Kannada)"
              aria-expanded={langMenuOpen}
              title={`Language: ${language.toUpperCase()}`}
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-violet-200 bg-violet-50/90 hover:bg-violet-100 text-[#7C3AED] dark:border-violet-700/55 dark:bg-violet-950/60 dark:text-violet-300 dark:hover:bg-violet-900/60 shadow-xs active:scale-95 transition shrink-0"
            >
              <Globe className="w-4 h-4" />
            </button>

            {langMenuOpen && (
              <div
                role="menu"
                aria-label="Language selection"
                data-testid="language-globe-menu"
                className="absolute right-0 mt-2 w-52 rounded-2xl aurora-glass-card border border-[#E5E7EB] dark:border-emerald-800/50 p-2 shadow-2xl z-50 space-y-1 animate-modal-enter"
              >
                <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#047857] dark:text-emerald-300">
                  Language / ಭಾಷೆ
                </p>
                {primaryLanguages.map((lang) => {
                  const selected = language === lang.code;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      data-testid={`lang-option-${lang.code}`}
                      onClick={() => handleSelectLanguage(lang.code)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition ${
                        selected
                          ? 'bg-[#ECFDF5] text-[#047857] border border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-200 dark:border-emerald-700'
                          : 'text-slate-700 hover:bg-slate-50 dark:text-emerald-100 dark:hover:bg-emerald-900/40'
                      }`}
                    >
                      <span>
                        {lang.label} ({lang.nativeLabel})
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 text-[#047857] dark:text-emerald-300" />}
                    </button>
                  );
                })}
                {extraLanguages.length > 0 && (
                  <div className="pt-1 mt-1 border-t border-[#E5E7EB] dark:border-emerald-800/45 grid grid-cols-2 gap-1">
                    {extraLanguages.map((lang) => {
                      const selected = language === lang.code;
                      return (
                        <button
                          key={lang.code}
                          type="button"
                          role="menuitemradio"
                          aria-checked={selected}
                          data-testid={`lang-option-${lang.code}`}
                          onClick={() => handleSelectLanguage(lang.code)}
                          className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold text-left truncate transition ${
                            selected
                              ? 'bg-[#ECFDF5] text-[#047857] font-bold dark:bg-emerald-950/80 dark:text-emerald-200'
                              : 'text-slate-600 hover:bg-slate-50 dark:text-emerald-200/80 dark:hover:bg-emerald-900/40'
                          }`}
                        >
                          {lang.nativeLabel}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Compact Circular Light / Dark Theme Toggle */}
          <button
            type="button"
            onClick={handleToggleHeaderTheme}
            data-testid="theme-toggle-btn"
            aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            title={isDark ? 'Light Mode' : 'Dark Mode'}
            className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-slate-200 bg-white/90 hover:bg-emerald-50 text-amber-600 dark:border-emerald-700/50 dark:bg-[#10261F] dark:text-amber-300 dark:hover:bg-emerald-900/60 shadow-xs active:scale-95 transition shrink-0"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4 text-[#064E3B]" />}
          </button>

          <PWAInstallButton />

          {/* Notification Bell Icon */}
          <button
            type="button"
            onClick={onOpenReminders}
            data-testid="header-notifications-btn"
            className="relative inline-flex items-center justify-center w-9 h-9 rounded-xl border border-amber-200 bg-amber-50/90 text-amber-600 hover:bg-amber-100 dark:border-amber-600/45 dark:bg-amber-950/55 dark:text-amber-300 dark:hover:bg-amber-900/60 shadow-xs active:scale-95 transition shrink-0"
            title="Notifications & Reminders"
            aria-label="Notifications"
          >
            <Bell
              className={`w-4 h-4 ${
                pendingRemindersCount > 0 ? 'aurora-bell-pulse' : ''
              }`}
            />
            {pendingRemindersCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-[#F43F5E] text-[10px] font-bold text-white tabular-nums shadow-xs">
                {pendingRemindersCount}
              </span>
            )}
          </button>

          {/* Plus (+) Quick Add Icon Button */}
          {canQuickAdd && (
            <button
              type="button"
              onClick={onOpenQuickAdd}
              data-testid="header-quick-add-btn"
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] text-white shadow-[0_6px_16px_-4px_rgba(13,148,136,0.45)] hover:brightness-110 active:scale-95 transition shrink-0"
              title="Quick add expense or income"
              aria-label="Quick add transaction"
            >
              <Plus className="w-4 h-4 stroke-[2.75]" />
            </button>
          )}

            {/* Profile Icon & Popover */}
          <div className="relative" ref={profileMenuRef}>
            <button
              type="button"
              onClick={() => {
                setLangMenuOpen(false);
                setProfileMenuOpen((prev) => !prev);
              }}
              data-testid="header-profile-btn"
              aria-expanded={profileMenuOpen}
              aria-label="Account profile menu"
              title={signedInAccountLabel}
              className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-[#D4AF37]/45 bg-white/95 hover:bg-[#ECFDF5] dark:border-amber-500/35 dark:bg-[#10261F] dark:hover:bg-emerald-900/60 shadow-xs active:scale-95 transition shrink-0"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-[#047857] via-[#0D9488] to-[#7C3AED] text-[11px] font-extrabold text-white shadow-xs">
                {profileInitial}
              </span>
            </button>

            {profileMenuOpen && (
              <div
                role="menu"
                aria-label="Profile options"
                data-testid="header-profile-menu"
                className="absolute right-0 mt-2 w-60 rounded-2xl aurora-glass-card border border-[#E5E7EB] dark:border-emerald-800/50 p-3 shadow-2xl z-50 space-y-2.5 animate-modal-enter"
              >
                <div className="flex items-center gap-2.5 pb-2.5 border-b border-[#E5E7EB] dark:border-emerald-800/45">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#047857] to-[#7C3AED] text-sm font-extrabold text-white">
                    {profileInitial}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-[#0F172A] dark:text-emerald-100 truncate">
                      {profileDisplayName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-emerald-300/75 truncate">
                      {signedInAccountLabel}
                    </p>
                    {activeWorkspaceRole && (
                      <span className="inline-flex items-center gap-1 mt-1 rounded-md bg-[#ECFDF5] border border-emerald-200 dark:bg-emerald-950/70 dark:border-emerald-700/60 px-1.5 py-0.5 text-[10px] font-bold text-[#047857] dark:text-emerald-300">
                        <UserCheck className="w-3 h-3" />
                        <span>{activeWorkspaceRole}</span>
                      </span>
                    )}
                  </div>
                </div>

                {onOpenSettings && canSection('settings', 'view') && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      onOpenSettings();
                    }}
                    data-testid="profile-menu-settings-btn"
                    className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 dark:text-emerald-100 hover:bg-[#ECFDF5] dark:hover:bg-emerald-900/40 hover:text-[#064E3B] transition"
                  >
                    <Settings className="w-3.5 h-3.5 text-[#047857] dark:text-emerald-400" />
                    <span>Workspace Settings</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    setReferModalOpen(true);
                  }}
                  data-testid="profile-menu-refer-btn"
                  className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 dark:text-emerald-100 hover:bg-[#ECFDF5] dark:hover:bg-emerald-900/40 hover:text-[#064E3B] transition"
                >
                  <Share2 className="w-3.5 h-3.5 text-[#047857] dark:text-emerald-400" />
                  <span>Refer a Friend</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen(false);
                    setLogoutConfirmOpen(true);
                  }}
                  data-testid="profile-menu-logout-btn"
                  className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Log Out</span>
                </button>
              </div>
            )}
          </div>

          {/* Logout Icon Button */}
          <button
            type="button"
            onClick={() => setLogoutConfirmOpen(true)}
            data-testid="header-logout-btn"
            className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-rose-200 bg-rose-50/90 text-rose-600 hover:bg-rose-100 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/50 active:scale-95 transition shrink-0"
            title={
              signedInAccountLabel
                ? `Signed in as ${signedInAccountLabel} — Log out`
                : 'Log out'
            }
            aria-label="Log out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Portaled Calendar / Date / Month-Year Picker Modal */}
      {calendarOpen && (
        <Suspense fallback={null}>
          <CalendarDateModal
            isOpen={calendarOpen}
            onClose={() => setCalendarOpen(false)}
            title="Select Month, Year or Date (IST)"
            selectedDate={selectedDate}
            initialYearMonth={selectedMonth}
            activityByDate={activityByDate}
            allowEntireMonth
            onSelectDate={handleSelectDay}
            onSelectEntireMonth={applyMonthSelection}
          />
        </Suspense>
      )}

      {/* Portaled Logout Confirmation Dialog */}
      {logoutConfirmOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/45 dark:bg-slate-950/75 p-4 backdrop-blur-xs"
            role="presentation"
            onClick={(e) => {
              if (e.target === e.currentTarget && !logoutBusy) {
                setLogoutConfirmOpen(false);
              }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="logout-confirm-title"
              data-testid="logout-confirm-modal"
              className="w-full max-w-sm rounded-3xl aurora-glass-card border border-[#E5E7EB] dark:border-emerald-800/55 p-5 sm:p-6 shadow-2xl space-y-4 text-[#0F172A] dark:text-emerald-50 animate-modal-enter"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#ECFDF5] border border-emerald-200 text-[#047857] dark:bg-emerald-950/70 dark:border-emerald-700/60 dark:text-emerald-300">
                    <LogOut className="w-5 h-5" />
                  </div>
                  <div>
                    <h2
                      id="logout-confirm-title"
                      className="text-base font-extrabold font-display tracking-tight text-[#064E3B] dark:text-emerald-100"
                    >
                      Log out of session?
                    </h2>
                    {signedInAccountLabel && (
                      <p className="text-xs font-semibold text-[#047857] dark:text-emerald-300 truncate max-w-[220px]">
                        {signedInAccountLabel}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={logoutBusy}
                  onClick={() => setLogoutConfirmOpen(false)}
                  aria-label="Close logout confirmation"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-900/50 disabled:opacity-50 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs sm:text-sm text-slate-600 dark:text-emerald-200/80 leading-relaxed">
                You will be signed out of your current session on this device and returned to the login screen. All your balances, transactions, and saved records remain safely preserved.
              </p>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={logoutBusy}
                  onClick={() => setLogoutConfirmOpen(false)}
                  data-testid="logout-cancel-btn"
                  className="flex-1 min-h-[44px] rounded-xl border border-[#E5E7EB] bg-white px-4 py-2 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 dark:border-emerald-800/55 dark:bg-[#10261F] dark:text-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-50 transition"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={logoutBusy}
                  onClick={() => void handleConfirmLogout()}
                  data-testid="logout-confirm-btn"
                  className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-md hover:brightness-110 disabled:opacity-60 transition"
                >
                  {logoutBusy ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Logging out...</span>
                    </>
                  ) : (
                    <>
                      <LogOut className="w-4 h-4" />
                      <span>Log Out</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      {/* Portaled Refer a Friend Modal */}
      {referModalOpen && (
        <Suspense fallback={null}>
          <ReferFriendModal
            isOpen={referModalOpen}
            onClose={() => setReferModalOpen(false)}
            appName={branding.appName}
            senderName={profileDisplayName}
          />
        </Suspense>
      )}
    </header>
  );
};
