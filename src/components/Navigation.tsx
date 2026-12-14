import React, { useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { BrandLogo } from './BrandLogo';
import { translate } from '../utils/i18n';
import {
  LayoutDashboard,
  Home,
  Receipt,
  Wallet,
  Building2,
  Briefcase,
  PiggyBank,
  Landmark,
  HandCoins,
  Bell,
  BarChart3,
  Settings,
  MoreHorizontal,
  X,
  CalendarDays,
  Target,
  CreditCard,
  FileSpreadsheet,
  Sparkles,
  Shield,
  ChevronDown,
  ChevronRight,
  Car,
  Coins,
} from 'lucide-react';

export type NavTab =
  | 'dashboard'
  | 'calendar'
  | 'rentalHouses'
  | 'expenses'
  | 'credits'
  | 'bankAccounts'
  | 'creditCards'
  | 'budgets'
  | 'business'
  | 'vehicles'
  | 'savings'
  | 'loans'
  | 'chitti'
  | 'moneyGiven'
  | 'csvImport'
  | 'aiCoach'
  | 'reminders'
  | 'reports'
  | 'admin';

interface NavigationProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenAdminLogin: () => void;
}

interface NavItemDef {
  id: NavTab;
  key: string;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  visible: boolean;
  badge?: number;
  iconAccentClass: string;
  badgeBgClass: string;
}

export const Navigation: React.FC<NavigationProps> = ({
  currentTab,
  onSelectTab,
}) => {
  const {
    db,
    branding,
    cachedLogoDataUrl,
    accountMode,
    isAdmin,
    pendingRemindersCount,
    vehicleAlertsCount,
    language,
    canSection,
  } = useFinance();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopMoreOpen, setDesktopMoreOpen] = useState(true);

  useBackOverlay(mobileMenuOpen, () => setMobileMenuOpen(false));

  const modules = db?.settings.modules || {
    credits: true,
    business: true,
    vehicles: true,
    savings: true,
    loans: true,
    chitti: true,
    moneyGiven: true,
    rentalHouses: true,
    bankAccounts: true,
    reports: true,
    calendar: true,
    budgets: true,
    creditCards: true,
    aiCoach: true,
  };

  // Exactly 4 primary tabs + 1 'More' button = 5 main navigation buttons on mobile
  const rawPrimaryItems: NavItemDef[] = [
    {
      id: 'dashboard',
      key: 'primary-dashboard',
      label: language === 'en' ? 'Home' : translate(language, 'nav.dashboard', 'Home'),
      shortLabel: language === 'en' ? 'Home' : translate(language, 'nav.dashboard', 'Home'),
      icon: LayoutDashboard,
      visible: canSection('dashboard', 'view'),
      iconAccentClass: 'text-[#047857]',
      badgeBgClass: 'bg-emerald-100 text-[#047857]',
    },
    {
      id: 'expenses',
      key: 'primary-expenses',
      label: translate(language, 'nav.expenses', 'Expenses'),
      shortLabel: language === 'en' ? 'Expenses' : translate(language, 'nav.expenses', 'Expenses'),
      icon: Receipt,
      visible: canSection('expenses', 'view'),
      iconAccentClass: 'text-rose-600',
      badgeBgClass: 'bg-rose-100 text-rose-700',
    },
    {
      id: 'credits',
      key: 'primary-credits',
      label: language === 'en' ? 'Income' : translate(language, 'nav.credits', 'Income'),
      shortLabel: language === 'en' ? 'Income' : translate(language, 'nav.credits', 'Income'),
      icon: Wallet,
      visible: modules.credits !== false && canSection('income', 'view'),
      iconAccentClass: 'text-[#0D9488]',
      badgeBgClass: 'bg-teal-100 text-[#0D9488]',
    },
    {
      id: 'bankAccounts',
      key: 'primary-bankAccounts',
      label:
        language === 'en' ? 'Bank & Cash' : translate(language, 'nav.bankAccounts', 'Bank & Cash'),
      shortLabel:
        language === 'en' ? 'Bank & Cash' : translate(language, 'nav.bankAccounts', 'Bank & Cash'),
      icon: Building2,
      visible: modules.bankAccounts !== false && canSection('bankAccounts', 'view'),
      iconAccentClass: 'text-[#2563EB]',
      badgeBgClass: 'bg-blue-100 text-[#2563EB]',
    },
  ];
  const primaryItems: NavItemDef[] = rawPrimaryItems.filter((item) => item.visible);

  // Secondary / More items (Strictly gated by BOTH module toggle AND section RBAC view permission)
  const rawMoreItems: NavItemDef[] = [
    {
      id: 'reports',
      key: 'more-reports',
      label: translate(language, 'nav.reports', 'Reports'),
      shortLabel: 'Reports',
      icon: BarChart3,
      visible: modules.reports !== false && canSection('reports', 'view'),
      iconAccentClass: 'text-[#7C3AED]',
      badgeBgClass: 'bg-violet-50 text-[#7C3AED] border-violet-200',
    },
    {
      id: 'chitti',
      key: 'more-chitti',
      label: translate(language, 'nav.chitti', 'Chitty'),
      shortLabel: 'Chitty',
      icon: Coins,
      visible: modules.chitti !== false && canSection('chitti', 'view'),
      iconAccentClass: 'text-[#B45309]',
      badgeBgClass: 'bg-amber-50 text-[#B45309] border-amber-200',
    },
    {
      id: 'loans',
      key: 'more-loans',
      label: translate(language, 'nav.loans', 'Loans'),
      shortLabel: 'Loans',
      icon: Landmark,
      visible: modules.loans !== false && canSection('loans', 'view'),
      iconAccentClass: 'text-rose-600',
      badgeBgClass: 'bg-rose-50 text-rose-600 border-rose-200',
    },
    {
      id: 'creditCards',
      key: 'more-creditCards',
      label: translate(language, 'nav.creditCards', 'Credit Cards'),
      shortLabel: 'Credit Cards',
      icon: CreditCard,
      visible: modules.creditCards !== false && canSection('bankAccounts', 'view'),
      iconAccentClass: 'text-indigo-600',
      badgeBgClass: 'bg-indigo-50 text-indigo-600 border-indigo-200',
    },
    {
      id: 'budgets',
      key: 'more-budgets',
      label: translate(language, 'nav.budgets', 'Budgets'),
      shortLabel: 'Budgets',
      icon: Target,
      visible: modules.budgets !== false && canSection('expenses', 'view'),
      iconAccentClass: 'text-emerald-600',
      badgeBgClass: 'bg-emerald-50 text-emerald-600 border-emerald-200',
    },
    {
      id: 'savings',
      key: 'more-savings',
      label: translate(language, 'nav.savings', 'Savings'),
      shortLabel: 'Savings',
      icon: PiggyBank,
      visible: modules.savings !== false && canSection('savings', 'view'),
      iconAccentClass: 'text-[#0D9488]',
      badgeBgClass: 'bg-teal-50 text-[#0D9488] border-teal-200',
    },
    {
      id: 'rentalHouses',
      key: 'more-rentalHouses',
      label:
        language === 'en' ? 'Rent & Lease' : translate(language, 'nav.rentalHouses', 'Rent & Lease'),
      shortLabel: 'Rent & Lease',
      icon: Home,
      visible: modules.rentalHouses !== false && canSection('rentalHouses', 'view'),
      iconAccentClass: 'text-[#2563EB]',
      badgeBgClass: 'bg-blue-50 text-[#2563EB] border-blue-200',
    },
    {
      id: 'business',
      key: 'more-business',
      label: translate(language, 'nav.business', 'Business Finance'),
      shortLabel: 'Business',
      icon: Briefcase,
      visible: modules.business !== false && canSection('business', 'view'),
      iconAccentClass: 'text-cyan-700',
      badgeBgClass: 'bg-cyan-50 text-cyan-700 border-cyan-200',
    },
    {
      id: 'moneyGiven',
      key: 'more-moneyGiven',
      label: translate(language, 'nav.moneyGiven', 'Given & Borrowed'),
      shortLabel: 'Given/Lent',
      icon: HandCoins,
      visible: modules.moneyGiven !== false && canSection('moneyGiven', 'view'),
      iconAccentClass: 'text-amber-600',
      badgeBgClass: 'bg-amber-50 text-amber-700 border-amber-200',
    },
    {
      id: 'calendar',
      key: 'more-calendar',
      label: translate(language, 'nav.calendar', 'Calendar & Agenda'),
      shortLabel: 'Calendar',
      icon: CalendarDays,
      visible: modules.calendar !== false && canSection('calendar', 'view'),
      iconAccentClass: 'text-sky-600',
      badgeBgClass: 'bg-sky-50 text-sky-600 border-sky-200',
    },
    {
      id: 'csvImport',
      key: 'more-csvImport',
      label: translate(language, 'nav.csvImport', 'CSV Import'),
      shortLabel: 'CSV Import',
      icon: FileSpreadsheet,
      visible: canSection('bankAccounts', 'view') && canSection('expenses', 'add'),
      iconAccentClass: 'text-teal-600',
      badgeBgClass: 'bg-teal-50 text-teal-600 border-teal-200',
    },
    {
      id: 'aiCoach',
      key: 'more-aiCoach',
      label: translate(language, 'nav.aiCoach', 'AI Coach'),
      shortLabel: 'AI Coach',
      icon: Sparkles,
      visible: modules.aiCoach !== false && canSection('dashboard', 'view'),
      iconAccentClass: 'text-[#7C3AED]',
      badgeBgClass: 'bg-purple-50 text-[#7C3AED] border-purple-200',
    },
    {
      id: 'vehicles',
      key: 'more-vehicles',
      label: translate(language, 'nav.vehicleManager', 'Vehicle Manager'),
      shortLabel: 'Vehicles',
      icon: Car,
      visible: modules.vehicles !== false && canSection('vehicles', 'view'),
      badge: vehicleAlertsCount > 0 ? vehicleAlertsCount : undefined,
      iconAccentClass: 'text-[#047857]',
      badgeBgClass: 'bg-emerald-50 text-[#047857] border-emerald-200',
    },
    {
      id: 'reminders',
      key: 'more-reminders',
      label: translate(language, 'nav.reminders', 'Reminders'),
      shortLabel: 'Reminders',
      icon: Bell,
      visible: canSection('calendar', 'view'),
      badge: pendingRemindersCount,
      iconAccentClass: 'text-rose-600',
      badgeBgClass: 'bg-rose-50 text-rose-600 border-rose-200',
    },
    {
      id: 'admin',
      key: 'more-settings',
      label: translate(language, 'nav.settings', 'Settings'),
      shortLabel: language === 'en' ? 'Settings' : translate(language, 'nav.settings', 'Settings'),
      icon: Settings,
      visible: canSection('settings', 'view'),
      iconAccentClass: 'text-[#064E3B] dark:text-emerald-300',
      badgeBgClass: 'bg-slate-50 text-[#064E3B] border-slate-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800/50',
    },
    ...(accountMode === 'admin'
      ? [
          {
            id: 'admin' as NavTab,
            key: 'more-family-admin',
            label: isAdmin ? 'Family Admin (Unlocked)' : 'Family Admin',
            shortLabel: 'Family Admin',
            icon: Shield,
            visible: true,
            iconAccentClass: 'text-[#B45309]',
            badgeBgClass: 'bg-amber-50 text-[#B45309] border-amber-200',
          },
        ]
      : []),
  ];
  const moreItems: NavItemDef[] = rawMoreItems.filter((item) => item.visible);

  const isSecondaryTabActive = !primaryItems.some((p) => p.id === currentTab);

  const handleSelectItem = (tab: NavTab) => {
    onSelectTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <>
      {/* DESKTOP SIDEBAR */}
      <aside className="hidden lg:flex flex-col w-64 border-r border-[#E5E7EB] dark:border-emerald-800/50 aurora-sidebar-surface min-h-[calc(100vh-65px)] p-4 shrink-0 relative z-10">
        <div className="space-y-1.5">
          {primaryItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectItem(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold active:scale-95 transition whitespace-nowrap ${
                  isActive
                    ? 'bg-[#064E3B] bg-gradient-to-r from-[#064E3B] via-[#047857] to-[#0D9488] text-white shadow-[0_8px_20px_-6px_rgba(4,120,87,0.4)] ring-1 ring-[#D4AF37]/45'
                    : 'text-slate-700 dark:text-emerald-100 hover:bg-[#ECFDF5] dark:hover:bg-emerald-900/45 hover:text-[#064E3B] dark:hover:text-emerald-50'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`flex h-7 w-7 items-center justify-center rounded-lg shrink-0 transition ${
                      isActive
                        ? 'bg-white/15 shadow-inner'
                        : `${item.badgeBgClass} border border-white/80`
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-[#FDE68A]' : item.iconAccentClass
                      }`}
                    />
                  </span>
                  <span className="truncate">{item.label}</span>
                </div>
              </button>
            );
          })}

          {modules.vehicles !== false && canSection('vehicles', 'view') && (
            <button
              type="button"
              onClick={() => handleSelectItem('vehicles')}
              data-testid="desktop-nav-vehicles"
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold active:scale-95 transition whitespace-nowrap ${
                currentTab === 'vehicles'
                  ? 'bg-[#064E3B] bg-gradient-to-r from-[#064E3B] via-[#047857] to-[#0D9488] text-white shadow-[0_8px_20px_-6px_rgba(4,120,87,0.4)] ring-1 ring-[#D4AF37]/45'
                  : 'text-slate-700 dark:text-emerald-100/90 hover:bg-[#ECFDF5] dark:hover:bg-emerald-900/45 hover:text-[#064E3B] dark:hover:text-white'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-lg shrink-0 ${
                    currentTab === 'vehicles'
                      ? 'bg-white/15 shadow-inner'
                      : 'bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800/60'
                  }`}
                >
                  <Car
                    className={`w-4 h-4 shrink-0 ${
                      currentTab === 'vehicles' ? 'text-[#FDE68A]' : 'text-[#047857] dark:text-emerald-300'
                    }`}
                  />
                </span>
                <span className="truncate">
                  {translate(language, 'nav.vehicleManager', 'Vehicle Manager')}
                </span>
              </div>
              {vehicleAlertsCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full shrink-0 tabular-nums ${
                    currentTab === 'vehicles'
                      ? 'bg-white text-[#064E3B]'
                      : 'bg-amber-500 text-white'
                  }`}
                >
                  {vehicleAlertsCount}
                </span>
              )}
            </button>
          )}

          {/* Expandable More Menu */}
          <button
            type="button"
            onClick={() => setDesktopMoreOpen((prev) => !prev)}
            data-testid="desktop-more-toggle"
            aria-expanded={desktopMoreOpen}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-semibold active:scale-95 transition whitespace-nowrap ${
              isSecondaryTabActive
                ? 'bg-[#ECFDF5] dark:bg-emerald-900/50 text-[#064E3B] dark:text-emerald-100 border border-[#D4AF37]/45 shadow-xs'
                : 'text-slate-700 dark:text-emerald-100/90 hover:bg-[#ECFDF5] dark:hover:bg-emerald-900/45 hover:text-[#064E3B] dark:hover:text-white'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-100 dark:bg-violet-950/70 border border-violet-200 dark:border-violet-800/50 shrink-0">
                <MoreHorizontal className="w-4 h-4 shrink-0 text-[#7C3AED] dark:text-violet-300" />
              </span>
              <span>{language === 'en' ? 'More' : translate(language, 'nav.more', 'More')}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {pendingRemindersCount + vehicleAlertsCount > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-[#F43F5E] text-white tabular-nums">
                  {pendingRemindersCount + vehicleAlertsCount}
                </span>
              )}
              {desktopMoreOpen ? (
                <ChevronDown className="w-4 h-4 text-slate-500 dark:text-emerald-300 transition-transform" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-500 dark:text-emerald-300 transition-transform" />
              )}
            </div>
          </button>

          {desktopMoreOpen && (
            <div
              data-testid="desktop-more-menu"
              className="mt-1 pl-2 border-l-2 border-emerald-200 dark:border-emerald-800/60 space-y-0.5 pt-1 animate-view-enter"
            >
              {moreItems.map((item) => {
                const Icon = item.icon;
                const isActive =
                  currentTab === item.id &&
                  !(item.key === 'more-family-admin' && currentTab === 'admin');
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectItem(item.id)}
                    data-testid={`nav-${item.key}`}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold active:scale-95 transition whitespace-nowrap ${
                      isActive
                        ? 'bg-gradient-to-r from-[#047857] to-[#0D9488] text-white shadow-sm ring-1 ring-[#D4AF37]/35'
                        : 'text-slate-700 dark:text-emerald-100/90 hover:bg-[#ECFDF5] dark:hover:bg-emerald-900/45 hover:text-[#064E3B] dark:hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-[#FDE68A]' : item.iconAccentClass
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>
                    {item.badge && item.badge > 0 ? (
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full shrink-0 tabular-nums ${
                          isActive
                            ? 'bg-white text-[#064E3B]'
                            : 'bg-[#F43F5E] text-white'
                        }`}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop Footer Branding */}
        <div className="mt-auto pt-6 border-t border-[#E5E7EB] dark:border-emerald-800/45 text-xs text-slate-500 dark:text-emerald-300 flex items-center gap-2.5">
          <BrandLogo
            logoUrl={branding.logoUrl}
            cachedLogoDataUrl={cachedLogoDataUrl}
            appName={branding.appName}
            sizeClassName="w-8 h-8"
          />
          <div className="min-w-0 space-y-0.5">
            <p className="font-bold text-[#064E3B] dark:text-emerald-200 truncate">{branding.appName}</p>
            <p className="break-words text-[11px] leading-tight">{branding.footerText || 'Powered by TM Digital'}</p>
          </div>
        </div>
      </aside>

      {/* MOBILE BOTTOM NAVIGATION BAR */}
      <nav
        aria-label="Primary Bottom Navigation"
        data-testid="mobile-bottom-nav"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 aurora-topbar-surface border-t border-[#E5E7EB] dark:border-emerald-800/50 px-2 py-1.5 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] safe-bottom"
      >
        <div className="grid grid-cols-5 items-center gap-1 max-w-md mx-auto">
          {primaryItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectItem(item.id)}
                data-testid={`bottom-nav-${item.id}`}
                className={`flex flex-col items-center justify-center min-h-[48px] px-1 py-1 rounded-xl active:scale-95 transition ${
                  isActive
                    ? 'bg-[#ECFDF5] dark:bg-emerald-900/50 text-[#064E3B] dark:text-emerald-100 font-bold ring-1 ring-emerald-200 dark:ring-emerald-700/60 shadow-xs'
                    : 'text-slate-500 dark:text-emerald-200/75 hover:text-[#047857] dark:hover:text-emerald-100'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive ? item.iconAccentClass : 'text-slate-500 dark:text-emerald-300/75'
                  }`}
                />
                <span className="text-[10px] mt-1 tracking-tight leading-none whitespace-nowrap truncate max-w-full px-0.5">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}

          {/* 5th Button: More */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            data-testid="bottom-nav-more"
            className={`relative flex flex-col items-center justify-center min-h-[48px] px-1 py-1 rounded-xl active:scale-95 transition ${
              mobileMenuOpen || isSecondaryTabActive
                ? 'bg-violet-50 dark:bg-violet-950/60 text-[#7C3AED] dark:text-violet-300 font-bold ring-1 ring-violet-200 dark:ring-violet-700/50'
                : 'text-slate-500 dark:text-emerald-200/75 hover:text-[#047857] dark:hover:text-emerald-100'
            }`}
          >
            <div className="relative">
              <MoreHorizontal
                className={`w-4 h-4 shrink-0 ${
                  mobileMenuOpen || isSecondaryTabActive ? 'text-[#7C3AED] dark:text-violet-300' : ''
                }`}
              />
              {pendingRemindersCount + vehicleAlertsCount > 0 && (
                <span className="absolute -top-1 -right-2 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#F43F5E] text-[9px] font-bold text-white tabular-nums">
                  {pendingRemindersCount + vehicleAlertsCount}
                </span>
              )}
            </div>
            <span className="text-[10px] mt-1 tracking-tight leading-none whitespace-nowrap truncate max-w-full px-0.5">
              {language === 'en' ? 'More' : translate(language, 'nav.more', 'More')}
            </span>
          </button>
        </div>
      </nav>

      {/* MOBILE 'MORE' DRAWER */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex flex-col justify-end bg-slate-900/45"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            data-testid="mobile-more-drawer"
            onClick={(e) => e.stopPropagation()}
            className="aurora-glass-card rounded-t-3xl border-t border-[#E5E7EB] dark:border-emerald-800/60 max-h-[82vh] overflow-y-auto p-5 shadow-2xl animate-modal-enter"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E5E7EB] dark:border-emerald-800/50 mb-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <BrandLogo
                  logoUrl={branding.logoUrl}
                  cachedLogoDataUrl={cachedLogoDataUrl}
                  appName={branding.appName}
                  sizeClassName="w-9 h-9"
                />
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold font-display text-[#064E3B] dark:text-emerald-100 truncate">
                    {language === 'en'
                      ? 'More & Settings'
                      : `${translate(language, 'nav.more', 'More')} & ${translate(language, 'nav.settings', 'Settings')}`}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-emerald-300/75 truncate">
                    {branding.appName} • {branding.headerText || 'Powered by TM Digital'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close More menu"
                className="p-2 rounded-xl text-slate-500 dark:text-emerald-200 hover:bg-slate-100 dark:hover:bg-emerald-900/50 hover:text-slate-900 dark:hover:text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {moreItems.map((item) => {
                const Icon = item.icon;
                const isActive =
                  currentTab === item.id &&
                  !(item.key === 'more-family-admin' && currentTab === 'admin');
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectItem(item.id)}
                    data-testid={`mobile-${item.key}`}
                    className={`flex items-center gap-2.5 p-3 rounded-2xl text-left border min-h-[52px] active:scale-95 transition ${
                      isActive
                        ? 'border-emerald-300 dark:border-emerald-600 bg-[#ECFDF5] dark:bg-emerald-900/50 text-[#064E3B] dark:text-emerald-100 font-bold shadow-xs'
                        : 'border-[#E5E7EB] dark:border-emerald-800/50 bg-white/90 dark:bg-[#0D201A] text-slate-700 dark:text-emerald-100 hover:bg-[#FAF8F3] dark:hover:bg-[#10261F]'
                    }`}
                  >
                    <div
                      className={`p-2 rounded-xl shrink-0 border ${
                        isActive
                          ? 'bg-[#064E3B] text-[#FDE68A] border-[#064E3B]'
                          : item.badgeBgClass
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{item.shortLabel}</p>
                      {item.badge && item.badge > 0 ? (
                        <p className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold tabular-nums">
                          {item.badge} pending
                        </p>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
