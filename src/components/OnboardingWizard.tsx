import React, { useEffect, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { useBackgroundScene, useTheme } from '../hooks/useTheme';
import { LanguageCode, ModuleVisibility } from '../types/finance';
import { formatINR } from '../utils/finance';
import {
  BellRing,
  Briefcase,
  Building2,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CreditCard,
  Globe,
  Home,
  Layers,
  Palette,
  PiggyBank,
  Receipt,
  Sparkles,
  Sun,
  Moon,
  TrendingUp,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';

interface OnboardingWizardProps {
  forceOpen?: boolean;
  onCloseForce?: () => void;
}

type ProfileChoice = 'individual' | 'family' | 'business' | 'both';

const TOTAL_ONBOARDING_STEPS = 12;

export const ONBOARDING_STEP_SUMMARIES = [
  { id: 1, key: 'home', title: 'Home Dashboard Overview' },
  { id: 2, key: 'bankSetup', title: 'Bank Account Setup' },
  { id: 3, key: 'openingBalance', title: 'Opening Bank Balance' },
  { id: 4, key: 'cashBalance', title: 'Cash Balance' },
  { id: 5, key: 'income', title: 'Income Tracking' },
  { id: 6, key: 'expenses', title: 'Expenses Tracking' },
  { id: 7, key: 'chitty', title: 'Chitty Funds' },
  { id: 8, key: 'cardsLoans', title: 'Credit Cards & Loans' },
  { id: 9, key: 'calendar', title: 'Calendar & Reminders' },
  { id: 10, key: 'themes', title: 'Light / Dark / Aurora Themes' },
  { id: 11, key: 'language', title: 'Language Selection' },
  { id: 12, key: 'driveBackup', title: 'Google Drive Backup' },
] as const;

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  forceOpen = false,
  onCloseForce,
}) => {
  const {
    db,
    firebaseUser,
    saveOnboardingState,
    updateSettings,
    saveBankAccount,
    setLanguage,
    translate,
  } = useFinance();
  const { theme, setTheme } = useTheme(firebaseUser?.uid);
  const { scene, setScene, scenes } = useBackgroundScene(firebaseUser?.uid);

  const [step, setStep] = useState(1);
  const [completedSteps, setCompletedSteps] = useState<number[]>([1]);
  const [dismissedThisSession, setDismissedThisSession] = useState(false);
  const [profileType, setProfileType] = useState<ProfileChoice>('both');
  const [newBankName, setNewBankName] = useState('');
  const [newBankOpening, setNewBankOpening] = useState('');
  const [bankAddedNotice, setBankAddedNotice] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (forceOpen) {
      setStep(1);
      setBankAddedNotice('');
    }
  }, [forceOpen]);

  // Strict guard: only brand-new workspaces with zero records and zero balances qualify for auto-open
  const isBrandNewWorkspace =
    Boolean(db) &&
    (db?.incomes || []).length === 0 &&
    (db?.expenses || []).length === 0 &&
    (db?.businessRecords || []).length === 0 &&
    (db?.creditCards || []).length === 0 &&
    (db?.loans || []).length === 0 &&
    (db?.chittis || []).length === 0 &&
    (db?.savingsGoals || []).length === 0 &&
    (db?.rentalHouses || []).length === 0 &&
    (db?.bankAccounts || []).every((acc) => Number(acc.currentBalance || 0) === 0);

  const shouldAutoOpen =
    Boolean(db) &&
    !db?.settings?.onboarding?.completed &&
    !db?.settings?.onboarding?.skipped &&
    isBrandNewWorkspace &&
    !dismissedThisSession;

  const isOpen = Boolean(db) && (forceOpen || shouldAutoOpen);

  const closeWizard = () => {
    setDismissedThisSession(true);
    onCloseForce?.();
  };

  useBackOverlay(isOpen, closeWizard);

  if (!db || !isOpen) return null;

  const mapProfileToUserType = (
    choice: ProfileChoice
  ): 'individual' | 'family' | 'business' | 'family_and_business' =>
    choice === 'both' ? 'family_and_business' : choice;

  const markStepVisited = (nextStep: number) => {
    setStep(nextStep);
    setCompletedSteps((prev) => (prev.includes(nextStep) ? prev : [...prev, nextStep]));
  };

  const handleSkip = async () => {
    setSaving(true);
    try {
      await saveOnboardingState({
        ...(db.settings.onboarding || {}),
        completed: false,
        skipped: true,
        userType: mapProfileToUserType(profileType),
        completedSteps,
      });
    } finally {
      setSaving(false);
    }
    closeWizard();
  };

  const handleAddQuickAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBankName.trim()) return;
    setSaving(true);
    try {
      const opening = Number(newBankOpening || 0);
      const validOpening = Number.isFinite(opening) ? opening : 0;
      await saveBankAccount({
        name: newBankName.trim(),
        accountType: 'bank',
        openingBalance: validOpening,
        currentBalance: validOpening,
      });
      setBankAddedNotice(`Added "${newBankName.trim()}" cleanly without touching existing records.`);
      setNewBankName('');
      setNewBankOpening('');
    } finally {
      setSaving(false);
    }
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      const currentModules = db.settings.modules;
      const nextModules: ModuleVisibility = {
        ...currentModules,
        credits: true,
        bankAccounts: true,
        reports: true,
        calendar: true,
        budgets: true,
        creditCards: true,
        aiCoach: true,
        chitti: true,
        business: profileType === 'business' || profileType === 'both',
        rentalHouses: profileType === 'family' || profileType === 'both',
        savings: true,
        loans: true,
        moneyGiven: profileType !== 'individual',
      };
      const allSteps = Array.from(new Set([...completedSteps, step, 12]));
      await updateSettings({
        modules: nextModules,
        onboarding: {
          ...(db.settings.onboarding || {}),
          completed: true,
          skipped: false,
          userType: mapProfileToUserType(profileType),
          completedAt: new Date().toISOString(),
          completedSteps: allSteps,
          themePreference: theme,
          backgroundScene: scene,
        },
      });
    } finally {
      setSaving(false);
    }
    closeWizard();
  };

  const profileChoices: Array<{
    id: ProfileChoice;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'individual',
      title: 'Individual Finance',
      subtitle: 'Personal expenses, income, bank accounts, budgets & cards.',
      icon: User,
    },
    {
      id: 'family',
      title: 'Family Household',
      subtitle: 'Multi-member expenses, Chitty, rental houses, savings & gold.',
      icon: Users,
    },
    {
      id: 'business',
      title: 'Business Operations',
      subtitle: 'Business ledger, customers, suppliers, inventory & bank settlements.',
      icon: Briefcase,
    },
    {
      id: 'both',
      title: 'Family + Business Complete',
      subtitle: 'All household and business modules enabled cleanly together.',
      icon: Layers,
    },
  ];

  const onboardingLanguages: Array<{ code: LanguageCode; label: string; native: string }> = [
    { code: 'en', label: 'English', native: 'English' },
    { code: 'kn', label: 'Kannada', native: 'ಕನ್ನಡ' },
    { code: 'te', label: 'Telugu', native: 'తెలుగు' },
    { code: 'ta', label: 'Tamil', native: 'தமிழ்' },
  ];

  const cashAccounts = (db.bankAccounts || []).filter(
    (a) => a.id === 'acc-cash' || a.accountType === 'cash'
  );
  const bankOnlyAccounts = (db.bankAccounts || []).filter(
    (a) => a.id !== 'acc-cash' && a.accountType !== 'cash'
  );

  const stepIconMap: Record<number, React.ComponentType<{ className?: string }>> = {
    1: Home,
    2: Building2,
    3: Wallet,
    4: Wallet,
    5: TrendingUp,
    6: Receipt,
    7: PiggyBank,
    8: CreditCard,
    9: CalendarClock,
    10: Palette,
    11: Globe,
    12: Cloud,
  };
  const ActiveStepIcon = stepIconMap[step] || Sparkles;
  const activeStepMeta = ONBOARDING_STEP_SUMMARIES[step - 1] || ONBOARDING_STEP_SUMMARIES[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 dark:bg-slate-950/75 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Kutumba Guided Onboarding"
      data-testid="onboarding-wizard-modal"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[#FAF8F3] dark:bg-[#0D201A] border border-emerald-900/15 dark:border-emerald-700/45 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] animate-modal-enter">
        {/* Header */}
        <div className="shrink-0 aurora-hero-gradient px-5 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
              <ActiveStepIcon className="w-5 h-5 text-[#FDE68A]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                {translate('onboarding.title', 'Kutumba Finance Guided Setup')}
              </h2>
              <p className="text-xs text-emerald-100 truncate">
                Step {step} of {TOTAL_ONBOARDING_STEPS} • {activeStepMeta.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeWizard}
            className="rounded-lg p-1.5 text-emerald-100 hover:bg-white/15 hover:text-white transition shrink-0"
            aria-label="Close onboarding wizard"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Progress Bar */}
        <div className="shrink-0 h-1.5 bg-slate-200 dark:bg-[#081511]">
          <div
            className="h-full bg-gradient-to-r from-[#047857] to-[#D4AF37] transition-all duration-200"
            style={{ width: `${(step / TOTAL_ONBOARDING_STEPS) * 100}%` }}
          />
        </div>

        {/* Interactive Step Pills */}
        <div className="shrink-0 px-5 pt-3 pb-2 border-b border-emerald-900/10 dark:border-emerald-800/40 bg-white/70 dark:bg-[#091813] flex items-center gap-1.5 overflow-x-auto">
          {ONBOARDING_STEP_SUMMARIES.map((item) => {
            const isActive = step === item.id;
            const isVisited = completedSteps.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => markStepVisited(item.id)}
                title={`${item.id}. ${item.title}`}
                data-testid={`onboarding-step-pill-${item.id}`}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#047857] text-white shadow-xs'
                    : isVisited
                      ? 'bg-emerald-100/80 dark:bg-emerald-900/50 text-[#064E3B] dark:text-emerald-200'
                      : 'bg-slate-100 dark:bg-[#10261F] text-slate-600 dark:text-emerald-300/75 hover:bg-emerald-50 dark:hover:bg-emerald-900/35'
                }`}
              >
                {item.id}
              </button>
            );
          })}
        </div>

        {/* Scrollable Step Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-slate-800 dark:text-emerald-100">
          {step === 1 && (
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                  1. Home Dashboard Overview
                </h3>
                <p className="text-xs text-slate-600 dark:text-emerald-200/80 mt-1 leading-relaxed">
                  Your Home Dashboard displays Total Available Balance, Total Bank Balance, Cash in Hand, Monthly Expenses, Income, Chitty, Loans, Business Summary, and Smart Insights. Choose your preferred focus below without touching any existing records:
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {profileChoices.map((choice) => {
                  const Icon = choice.icon;
                  const active = profileType === choice.id;
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      onClick={() => setProfileType(choice.id)}
                      className={`text-left rounded-xl border p-3.5 transition ${
                        active
                          ? 'border-emerald-600 bg-emerald-50/85 dark:border-emerald-500 dark:bg-emerald-950/60'
                          : 'border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] hover:bg-slate-50 dark:hover:bg-emerald-900/30'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <Icon className={`w-4 h-4 ${active ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-emerald-300/70'}`} />
                        {active && <Check className="w-4 h-4 text-emerald-700 dark:text-emerald-300" />}
                      </div>
                      <p className="text-xs font-extrabold text-slate-900 dark:text-emerald-100">{choice.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-emerald-200/75 mt-1 leading-relaxed">{choice.subtitle}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3.5">
              <div>
                <h3 className="text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                  2. Bank Account Setup (Optional)
                </h3>
                <p className="text-xs text-slate-600 dark:text-emerald-200/80 mt-1">
                  Review your existing bank accounts below or optionally add a new bank account. Nothing is created automatically unless you press &quot;+ Add Account&quot;.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] divide-y divide-slate-100 dark:divide-emerald-800/40 max-h-40 overflow-y-auto">
                {bankOnlyAccounts.length === 0 ? (
                  <p className="p-3 text-xs text-slate-500 dark:text-emerald-200/70">
                    No bank accounts added yet. You can add one below or later in Banks &amp; Cash.
                  </p>
                ) : (
                  bankOnlyAccounts.map((acc) => (
                    <div key={acc.id} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                      <span className="font-bold truncate">{acc.name}</span>
                      <span className="font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                        {formatINR(acc.currentBalance)}
                      </span>
                    </div>
                  ))
                )}
              </div>
              {bankAddedNotice && (
                <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  {bankAddedNotice}
                </p>
              )}
              <form onSubmit={handleAddQuickAccount} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={newBankName}
                  onChange={(e) => setNewBankName(e.target.value)}
                  placeholder="Bank name (e.g. SBI / HDFC)"
                  className="rounded-xl border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#10261F] px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                />
                <input
                  type="number"
                  step="any"
                  value={newBankOpening}
                  onChange={(e) => setNewBankOpening(e.target.value)}
                  placeholder="Opening balance ₹"
                  className="rounded-xl border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#10261F] px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={saving || !newBankName.trim()}
                  className="rounded-xl bg-[#047857] px-3 py-2 text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50 transition"
                >
                  + Add Account
                </button>
              </form>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] p-4">
              <h3 className="text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                3. Opening Bank Balance
              </h3>
              <p className="text-xs text-slate-600 dark:text-emerald-200/80 leading-relaxed">
                Each bank account tracks an <strong>Opening Balance</strong> plus recorded credits minus expenses and transfers. You can reconcile or adjust an account&apos;s statement balance anytime from <strong>Banks &amp; Cash</strong> without overwriting historical dates.
              </p>
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                Total Bank Balance right now:{' '}
                <span className="tabular-nums font-extrabold">
                  {formatINR(bankOnlyAccounts.reduce((s, a) => s + Number(a.currentBalance || 0), 0))}
                </span>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] p-4">
              <h3 className="text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                4. Cash Balance (Cash in Hand)
              </h3>
              <p className="text-xs text-slate-600 dark:text-emerald-200/80 leading-relaxed">
                Physical cash is kept separate from UPI/Bank transactions inside your <strong>Cash in Hand</strong> wallet. When you withdraw cash from an ATM or spend Cash at a shop, only your Cash wallet changes.
              </p>
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                Current Cash in Hand:{' '}
                <span className="tabular-nums font-extrabold">
                  {formatINR(cashAccounts.reduce((s, a) => s + Number(a.currentBalance || 0), 0))}
                </span>
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] p-4">
              <h3 className="text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                5. Income Tracking
              </h3>
              <p className="text-xs text-slate-600 dark:text-emerald-200/80 leading-relaxed">
                Record Salary, Rental Receipts, Freelance Earnings, or Business Settlements under <strong>Family Income</strong> or the quick <strong>+ Income</strong> action. Received income automatically credits your chosen bank or cash account.
              </p>
            </div>
          )}

          {step === 6 && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] p-4">
              <h3 className="text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                6. Expenses Tracking &amp; Category Grid
              </h3>
              <p className="text-xs text-slate-600 dark:text-emerald-200/80 leading-relaxed">
                Log daily groceries, vegetables, medical, electricity, or custom categories using the visual icon grid and built-in quick calculator. Paid expenses deduct automatically from the chosen Cash, UPI, Bank, or Credit Card account, with overdraft protection.
              </p>
            </div>
          )}

          {step === 7 && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] p-4">
              <h3 className="text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                7. Chitty Funds Management
              </h3>
              <p className="text-xs text-slate-600 dark:text-emerald-200/80 leading-relaxed">
                Track new or already-running Chitty funds, monthly installments, single/double bidding, prize amounts received, and pending slots in one dedicated place — with clean historical entry support so past installments never alter today&apos;s bank balance.
              </p>
            </div>
          )}

          {step === 8 && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] p-4">
              <h3 className="text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                8. Credit Cards &amp; Loans
              </h3>
              <p className="text-xs text-slate-600 dark:text-emerald-200/80 leading-relaxed">
                Track Credit Card credit limits, utilization, billing dates (storing only the last 4 digits — never full numbers or CVV), and Home/Personal/Vehicle Loan EMIs with clear remaining balances and interest tracking.
              </p>
            </div>
          )}

          {step === 9 && (
            <div className="space-y-2.5 rounded-xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] p-4">
              <div className="flex items-center gap-2">
                <BellRing className="w-4 h-4 text-amber-600 dark:text-amber-300 shrink-0" />
                <h3 className="text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                  9. Calendar &amp; Smart Bill Reminders
                </h3>
              </div>
              <p className="text-xs text-slate-600 dark:text-emerald-200/80 leading-relaxed">
                Click any date in the Calendar or Header Clock to see exact inflows/outflows for that IST date, schedule recurring bill alerts, and stay ahead of Chitty, EMI, rent, and electricity due dates.
              </p>
            </div>
          )}

          {step === 10 && (
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                  10. Light / Dark &amp; Aurora Themes
                </h3>
                <p className="text-xs text-slate-600 dark:text-emerald-200/80 mt-1">
                  Pick your preferred lighting and Aurora Luxury palette right now:
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  data-testid="onboarding-theme-light-btn"
                  className={`flex-1 inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                    theme === 'light'
                      ? 'border-[#047857] bg-emerald-50 text-[#064E3B]'
                      : 'border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F]'
                  }`}
                >
                  <Sun className="w-4 h-4 text-amber-500" />
                  <span>Light Mode</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  data-testid="onboarding-theme-dark-btn"
                  className={`flex-1 inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                    theme === 'dark'
                      ? 'border-emerald-400 bg-emerald-950 text-emerald-100'
                      : 'border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F]'
                  }`}
                >
                  <Moon className="w-4 h-4 text-emerald-400" />
                  <span>Dark Mode</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {scenes.map((sc) => {
                  const active = scene === sc.id;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => setScene(sc.id)}
                      className={`text-left rounded-xl border p-2.5 transition ${
                        active
                          ? 'border-[#047857] bg-emerald-50/75 dark:border-emerald-400 dark:bg-emerald-950/60'
                          : 'border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F]'
                      }`}
                    >
                      <div
                        className="h-5 w-full rounded-md border border-black/10 mb-1.5"
                        style={{ background: theme === 'dark' ? sc.darkSwatch : sc.lightSwatch }}
                      />
                      <p className="text-xs font-extrabold">{sc.label}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 11 && (
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                  11. Choose Your Preferred Language
                </h3>
                <p className="text-xs text-slate-600 dark:text-emerald-200/80 mt-1">
                  Switch Kutumba Finance cleanly across English, Kannada, Telugu, and Tamil while keeping all numbers and your custom category names intact:
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {onboardingLanguages.map((lang) => {
                  const active = (db.settings.language || 'en') === lang.code;
                  return (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => void setLanguage(lang.code)}
                      data-testid={`onboarding-lang-${lang.code}`}
                      className={`rounded-xl border p-3 text-left transition ${
                        active
                          ? 'border-[#047857] bg-emerald-50/85 dark:border-emerald-400 dark:bg-emerald-950/60'
                          : 'border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F]'
                      }`}
                    >
                      <p className="text-sm font-extrabold">{lang.native}</p>
                      <p className="text-[11px] text-slate-500 dark:text-emerald-300/75">{lang.label}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 12 && (
            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] p-4">
              <div className="flex items-center gap-2">
                <Cloud className="w-5 h-5 text-[#047857] dark:text-emerald-400 shrink-0" />
                <h3 className="text-sm font-extrabold text-[#064E3B] dark:text-emerald-100">
                  12. Google Drive Backup &amp; Finish
                </h3>
              </div>
              <p className="text-xs text-slate-600 dark:text-emerald-200/80 leading-relaxed">
                Visit <strong>Settings → Google Drive Backup</strong> after setup to connect your personal Google Drive folder and keep verified snapshots safe under your own control. Click <strong>Finish &amp; Start</strong> below to save your preferences without altering any balances or records.
              </p>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="shrink-0 px-5 py-3.5 bg-white dark:bg-[#091813] border-t border-emerald-900/10 dark:border-emerald-800/45 flex flex-wrap items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => void handleSkip()}
            disabled={saving}
            data-testid="onboarding-skip-btn"
            className="text-xs font-semibold text-slate-500 dark:text-emerald-300/80 hover:text-slate-800 dark:hover:text-emerald-100 whitespace-nowrap"
          >
            {translate('onboarding.skip', 'Skip Optional Steps')}
          </button>

          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => markStepVisited(Math.max(1, step - 1))}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#10261F] px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-emerald-100 hover:bg-slate-50 dark:hover:bg-emerald-900/40 whitespace-nowrap"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
            )}
            {step < TOTAL_ONBOARDING_STEPS ? (
              <button
                type="button"
                onClick={() => markStepVisited(Math.min(TOTAL_ONBOARDING_STEPS, step + 1))}
                data-testid="onboarding-next-btn"
                className="inline-flex items-center gap-1 rounded-xl bg-[#047857] px-4 py-2 text-xs font-bold text-white hover:bg-[#064E3B] whitespace-nowrap"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleFinish()}
                disabled={saving}
                data-testid="onboarding-finish-btn"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#047857] px-4 py-2 text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50 whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{saving ? 'Applying...' : translate('onboarding.finish', 'Finish & Start')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
