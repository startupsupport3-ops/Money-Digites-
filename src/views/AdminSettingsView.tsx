import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { useBackNavigationOptional } from '../context/BackNavigationContext';
import { formatISTDateTimeDisplay, formatISTDigitalClockParts } from '../utils/dateIST';
import {
  Settings,
  Shield,
  Check,
  AlertCircle,
  Eye,
  EyeOff,
  Clock,
  Lock,
  Trash2,
  Plus,
  Cloud,
  CloudOff,
  Loader2,
  LogOut,
  ShieldCheck,
  Users,
  Globe,
  RefreshCw,
  UploadCloud,
  DownloadCloud,
  CheckCircle2,
  Edit3,
  X,
  UserPlus,
  MailCheck,
  ArrowRightLeft,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Moon,
  Gift,
  Briefcase,
  Sparkles,
} from 'lucide-react';
import { BACKGROUND_SCENES, useBackgroundScene, useTheme } from '../hooks/useTheme';
import { ReferFriendModal } from '../components/ReferFriendModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../components/AdminDeleteModal';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { getCurrentGoogleUser, getInMemoryDriveToken } from '../services/googleDriveAuth';
import {
  AppSectionId,
  ClockStyle,
  DashboardCardStyle,
  DashboardHomeSectionId,
  FamilyMemberPermissions,
  FamilyMemberProfile,
  FamilyWorkspaceRole,
  LanguageCode,
  PermissionAction,
  SectionPermissionsMatrix,
} from '../types/finance';
import {
  APP_SECTIONS,
  PERMISSION_ACTIONS,
  createRolePresetMatrix,
  DEFAULT_OWNER_PERMISSIONS,
  normalizePermissionsMatrix,
  ROLE_PERMISSION_PRESETS,
  resolveMemberPermissions,
} from '../utils/rbac';
import { SUPPORTED_LANGUAGES } from '../utils/i18n';
import {
  HOME_CUSTOMIZATION_SECTIONS,
  MAIN_DASHBOARD_SECTION_IDS,
  OPTIONAL_DASHBOARD_SECTION_IDS,
  createDefaultHomePreferencesState,
  mergeUserHomePreferences,
  normalizeDashboardSectionOrder,
  resolveEffectiveHomePreferences,
  writeLocalUserHomePreferences,
} from '../utils/migrations';

const BrandingSettingsPanel = lazy(() =>
  import('../components/BrandingSettingsPanel').then((m) => ({
    default: m.BrandingSettingsPanel,
  }))
);
const NotificationSoundSettingsPanel = lazy(() =>
  import('../components/NotificationSoundSettingsPanel').then((m) => ({
    default: m.NotificationSoundSettingsPanel,
  }))
);
const DriveBackupSyncPanel = lazy(() =>
  import('../components/DriveBackupSyncPanel').then((m) => ({
    default: m.DriveBackupSyncPanel,
  }))
);
const UserLoginActivityPanel = lazy(() =>
  import('../components/UserLoginActivityPanel').then((m) => ({
    default: m.UserLoginActivityPanel,
  }))
);

const AdminPanelFallback: React.FC = () => (
  <div className="flex items-center justify-center py-12 text-slate-500 rounded-2xl aurora-glass-card">
    <Loader2 className="w-5 h-5 animate-spin text-emerald-600 mr-2" />
    <span className="text-xs font-medium">Loading panel...</span>
  </div>
);

interface AdminSettingsViewProps {
  onOpenWizard?: () => void;
  onOpenAdminLogin?: () => void;
}

export const AdminSettingsView: React.FC<AdminSettingsViewProps> = ({
  onOpenWizard,
  onOpenAdminLogin,
}) => {
  const {
    db,
    accountMode,
    firebaseUser,
    isAdmin,
    language,
    setLanguage,
    updateSettings,
    changePassword,
    saveCategory,
    deleteCategory,
    logoutAdmin,
    logoutWorkspace,
    adminCloudUser,
    adminCloudSyncState,
    adminCloudLastSyncedAt,
    adminCloudSyncRevision,
    adminCloudInitialized,
    adminCloudError,
    adminCloudSkippedFiles,
    serverNeedsCloudHydration,
    actionError,
    lastSyncError,
    connectAdminCloudSync,
    disconnectAdminCloudSync,
    syncAdminWorkspaceToCloudNow,
    restoreAdminWorkspaceFromCloud,
    canSection,
    activeWorkspaceOwnerUid,
    userWorkspaceLink,
    workspaceMembers,
    workspaceInvites,
    pendingInvitesForMe,
    activeWorkspaceMember,
    inviteFamilyMember,
    acceptPendingInvite,
    revokeWorkspaceInviteById,
    updateWorkspaceMemberAccess,
    removeWorkspaceMemberByUid,
    switchActiveWorkspace,
    saveOnboardingState,
    userCloudBackupStatus,
  } = useFinance();

  const { theme, setTheme, toggleTheme } = useTheme(firebaseUser?.uid || accountMode);
  const { scene: backgroundScene, setScene: setBackgroundScene } = useBackgroundScene(
    firebaseUser?.uid || accountMode
  );
  const [referModalOpen, setReferModalOpen] = useState(false);
  const [languageModalOpen, setLanguageModalOpen] = useState(false);
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [clockModalOpen, setClockModalOpen] = useState(false);
  const [drivePanelExpanded, setDrivePanelExpanded] = useState(false);
  const [homeCustomizerExpanded, setHomeCustomizerExpanded] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [customerLogoutConfirmOpen, setCustomerLogoutConfirmOpen] = useState(false);
  const [customerLogoutBusy, setCustomerLogoutBusy] = useState(false);
  const [separateBusinessFromFamily, setSeparateBusinessFromFamily] = useState<boolean>(() => {
    const dbVal = db?.settings?.onboarding?.separateBusinessFromFamily;
    if (typeof dbVal === 'boolean') return dbVal;
    if (typeof window !== 'undefined') {
      try {
        return window.localStorage.getItem('kutumba_separate_business') === 'true';
      } catch {
        return false;
      }
    }
    return false;
  });

  type AdminSettingsTab =
    | 'modules'
    | 'cards'
    | 'branding'
    | 'categories'
    | 'familyLanguage'
    | 'security'
    | 'backup'
    | 'audit'
    | 'userActivity';

  const VALID_ADMIN_TABS: readonly AdminSettingsTab[] = [
    'modules',
    'cards',
    'branding',
    'categories',
    'familyLanguage',
    'security',
    'backup',
    'audit',
    'userActivity',
  ];

  const backNav = useBackNavigationOptional();
  const [localActiveTab, setLocalActiveTab] = useState<AdminSettingsTab>('modules');

  const activeTab: AdminSettingsTab =
    backNav &&
    backNav.currentTab === 'admin' &&
    backNav.currentSubTab &&
    VALID_ADMIN_TABS.includes(backNav.currentSubTab as AdminSettingsTab)
      ? (backNav.currentSubTab as AdminSettingsTab)
      : backNav && backNav.currentTab === 'admin'
        ? 'modules'
        : localActiveTab;

  const setActiveTab = (next: AdminSettingsTab) => {
    setLocalActiveTab(next);
    if (backNav && backNav.currentTab === 'admin') {
      backNav.navigateToSubTab(next, 'modules');
    }
  };

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdMsg, setPwdMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Category state (Add & Edit)
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#10B981');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatColor, setEditCatColor] = useState('#10B981');
  const [editCatEnabled, setEditCatEnabled] = useState(true);

  // Family member form state
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('Family Member');

  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);
  const [adminCloudBusy, setAdminCloudBusy] = useState<'connect' | 'sync' | 'restore' | null>(null);
  const [confirmCloudRestore, setConfirmCloudRestore] = useState(false);
  const [adminCloudBanner, setAdminCloudBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [panelSaveFeedback, setPanelSaveFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [savingAdminChange, setSavingAdminChange] = useState(false);

  // Multi-user Family Workspace RBAC state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<FamilyWorkspaceRole, 'Owner'>>('Family Member');
  const [inviteExpiresDays, setInviteExpiresDays] = useState<number>(7);
  const [collabBusy, setCollabBusy] = useState(false);
  const [expandedMatrixUid, setExpandedMatrixUid] = useState<string | null>(null);
  const [homePrefsTick, setHomePrefsTick] = useState(0);

  useEffect(() => {
    const onHomePrefsUpdated = () => setHomePrefsTick((t) => t + 1);
    if (typeof window !== 'undefined') {
      window.addEventListener('kutumba-home-prefs-updated', onHomePrefsUpdated);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('kutumba-home-prefs-updated', onHomePrefsUpdated);
      }
    };
  }, []);

  const homeUserIdentity =
    firebaseUser?.uid || db?.settings?.activeMemberName || accountMode;

  const effectiveHomePrefs = useMemo(
    () => resolveEffectiveHomePreferences(db?.settings, homeUserIdentity),
    [db?.settings, homeUserIdentity, homePrefsTick]
  );

  if (!db) return null;

  const modules = db.settings.modules;

  const runAdminSave = async (actionLabel: string, op: () => Promise<boolean>): Promise<boolean> => {
    setSavingAdminChange(true);
    setPanelSaveFeedback(null);
    try {
      const ok = await op();
      if (!ok) {
        setPanelSaveFeedback({
          type: 'error',
          text: `${actionLabel} failed: ${actionError || lastSyncError || 'Unable to persist changes. Please verify connection and permissions.'}`,
        });
        return false;
      }

      if (accountMode === 'firebase_user') {
        setPanelSaveFeedback({
          type: 'success',
          text: `${actionLabel} saved permanently to Firebase Cloud Firestore.`,
        });
        return true;
      }

      if (adminCloudUser && !serverNeedsCloudHydration) {
        const cloudRes = await syncAdminWorkspaceToCloudNow({ force: false });
        if (cloudRes.success) {
          setPanelSaveFeedback({
            type: 'success',
            text: `${actionLabel} saved permanently to server database & synced to Firebase Cloud.`,
          });
        } else {
          setPanelSaveFeedback({
            type: 'error',
            text: `${actionLabel} saved to server database, but Firebase Cloud sync failed: ${cloudRes.error || 'Sync failed'}`,
          });
        }
      } else if (adminCloudUser && serverNeedsCloudHydration) {
        setPanelSaveFeedback({
          type: 'warning',
          text: `${actionLabel} saved locally, while server awaits cloud hydration — restore or sync in Backup tab.`,
        });
      } else {
        setPanelSaveFeedback({
          type: 'warning',
          text: `${actionLabel} saved permanently to server database. Connect Authorized Admin Google in Backup tab to enable Firebase Cloud sync.`,
        });
      }
      return true;
    } catch (err: any) {
      setPanelSaveFeedback({
        type: 'error',
        text: `${actionLabel} failed: ${err?.message || 'Unexpected error saving configuration.'}`,
      });
      return false;
    } finally {
      setSavingAdminChange(false);
    }
  };

  const toggleModule = async (key: keyof typeof modules) => {
    const updated = {
      ...modules,
      [key]: !modules[key],
    };
    await runAdminSave('Module visibility', () => updateSettings({ modules: updated }));
  };

  const handleToggleSeparateBusiness = async () => {
    const nextVal = !separateBusinessFromFamily;
    setSeparateBusinessFromFamily(nextVal);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('kutumba_separate_business', String(nextVal));
        window.dispatchEvent(new Event('kutumba-home-prefs-updated'));
      } catch {
        // Ignore storage error
      }
    }
    await runAdminSave('Family & Business separation', () =>
      saveOnboardingState({
        ...(db.settings.onboarding || { completed: true }),
        separateBusinessFromFamily: nextVal,
      })
    );
  };

  const renderQuickCustomerControlsCard = () => (
    <div
      data-testid="settings-customer-quick-controls"
      className="rounded-2xl aurora-glass-card p-4 sm:p-5 shadow-2xs space-y-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-extrabold text-[#064E3B] dark:text-emerald-100 text-sm sm:text-base">
            Quick Workspace Preferences
          </h3>
          <p className="text-xs text-slate-500 dark:text-emerald-200/75">
            Personalize appearance, separate business from family totals, and invite friends.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <button
          type="button"
          onClick={() => {
            const nextTheme = theme === 'dark' ? 'light' : 'dark';
            toggleTheme();
            if (accountMode === 'firebase_user' || isAdmin) {
              void saveOnboardingState({
                ...(db.settings.onboarding || { completed: true }),
                themePreference: nextTheme,
              });
            }
          }}
          data-testid="settings-theme-toggle-btn"
          className="flex items-center justify-between gap-2.5 p-3.5 rounded-2xl border border-indigo-200/70 dark:border-indigo-700/45 bg-gradient-to-br from-indigo-50/85 via-white to-violet-50/80 dark:from-[#171F3A] dark:via-[#122429] dark:to-[#181B33] hover:shadow-md text-left min-h-[60px] transition"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-xs flex items-center justify-center shrink-0">
              {theme === 'dark' ? <Sun className="w-4.5 h-4.5" /> : <Moon className="w-4.5 h-4.5" />}
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-extrabold text-[#064E3B] dark:text-emerald-100 truncate">
                Appearance
              </p>
              <p className="text-[11px] text-slate-500 dark:text-emerald-300/75 truncate">
                {theme === 'dark' ? 'Dark Luxury' : 'Pearl Ivory'}
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold shrink-0">
            {theme === 'dark' ? 'Dark' : 'Light'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => void handleToggleSeparateBusiness()}
          data-testid="settings-separate-business-toggle"
          aria-pressed={separateBusinessFromFamily}
          className="flex items-center justify-between gap-2.5 p-3.5 rounded-2xl border border-teal-200/70 dark:border-emerald-700/50 bg-gradient-to-br from-emerald-50/85 via-white to-teal-50/80 dark:from-[#10261F] dark:via-[#0F2A22] dark:to-[#132C23] hover:shadow-md text-left min-h-[60px] transition"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#047857] to-[#0D9488] text-white shadow-xs flex items-center justify-center shrink-0">
              <Briefcase className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-extrabold text-[#064E3B] dark:text-emerald-100 truncate">
                Family Only Home
              </p>
              <p className="text-[11px] text-slate-500 dark:text-emerald-300/75 truncate">
                {separateBusinessFromFamily ? 'Business separated' : 'Showing combined'}
              </p>
            </div>
          </div>
          <span
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
              separateBusinessFromFamily
                ? 'bg-[#047857] text-white'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            {separateBusinessFromFamily ? 'ON' : 'OFF'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setReferModalOpen(true)}
          data-testid="settings-refer-friend-btn"
          className="flex items-center justify-between gap-2.5 p-3.5 rounded-2xl border border-amber-200/80 dark:border-amber-700/45 bg-gradient-to-br from-amber-50/85 via-white to-rose-50/75 dark:from-[#261E10] dark:via-[#1A241B] dark:to-[#24161D] hover:shadow-md text-left min-h-[60px] transition"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#D4AF37] to-[#F59E0B] text-[#064E3B] shadow-xs flex items-center justify-center shrink-0">
              <Gift className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-extrabold text-[#064E3B] dark:text-emerald-100 truncate">
                Refer a Friend
              </p>
              <p className="text-[11px] text-slate-500 dark:text-emerald-300/75 truncate">
                Share invite link
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-[#D4AF37] text-[#064E3B] text-[11px] font-extrabold shrink-0">
            Share
          </span>
        </button>
      </div>
    </div>
  );

  const persistHomeSectionCustomization = async (nextCustom: {
    cards?: Partial<Record<DashboardHomeSectionId, boolean>>;
    sectionOrder?: DashboardHomeSectionId[];
    cardStyle?: DashboardCardStyle;
    clockStyle?: ClockStyle;
    showSmartInsights?: boolean;
  }) => {
    writeLocalUserHomePreferences(homeUserIdentity, nextCustom);
    setHomePrefsTick((t) => t + 1);
    if (accountMode === 'firebase_user' || isAdmin) {
      const mergedDashboardCards = mergeUserHomePreferences(
        db.settings.dashboardCards,
        homeUserIdentity,
        nextCustom
      );
      await runAdminSave('Customize Home layout', () =>
        updateSettings({ dashboardCards: mergedDashboardCards })
      );
    }
  };

  const handleToggleHomeSection = async (sectionId: DashboardHomeSectionId) => {
    const nextCards: Partial<Record<DashboardHomeSectionId, boolean>> = {};
    for (const sec of HOME_CUSTOMIZATION_SECTIONS) {
      nextCards[sec.id] = effectiveHomePrefs.cards[sec.id] !== false;
    }
    nextCards[sectionId] = !(effectiveHomePrefs.cards[sectionId] !== false);
    await persistHomeSectionCustomization({
      cards: nextCards,
      sectionOrder: effectiveHomePrefs.sectionOrder,
    });
  };

  const handleMoveHomeSectionWithinGroup = async (
    sectionId: DashboardHomeSectionId,
    direction: 'up' | 'down',
    group: 'main' | 'optional'
  ) => {
    const order = normalizeDashboardSectionOrder(effectiveHomePrefs.sectionOrder);
    const groupSet = new Set<DashboardHomeSectionId>(
      group === 'main' ? MAIN_DASHBOARD_SECTION_IDS : OPTIONAL_DASHBOARD_SECTION_IDS
    );
    const groupIndices: number[] = [];
    order.forEach((id, i) => {
      if (groupSet.has(id)) groupIndices.push(i);
    });
    const posInGroup = groupIndices.findIndex((i) => order[i] === sectionId);
    if (posInGroup < 0) return;
    const targetPos = direction === 'up' ? posInGroup - 1 : posInGroup + 1;
    if (targetPos < 0 || targetPos >= groupIndices.length) return;

    const nextOrder = [...order];
    const fromIdx = groupIndices[posInGroup];
    const toIdx = groupIndices[targetPos];
    const tmp = nextOrder[fromIdx];
    nextOrder[fromIdx] = nextOrder[toIdx];
    nextOrder[toIdx] = tmp;

    const currentCards: Partial<Record<DashboardHomeSectionId, boolean>> = {};
    for (const sec of HOME_CUSTOMIZATION_SECTIONS) {
      currentCards[sec.id] = effectiveHomePrefs.cards[sec.id] !== false;
    }
    await persistHomeSectionCustomization({
      cards: currentCards,
      sectionOrder: nextOrder,
    });
  };

  const handleResetHomeLayout = async () => {
    const defaults = createDefaultHomePreferencesState();
    await persistHomeSectionCustomization({
      cards: defaults.cards,
      sectionOrder: defaults.sectionOrder,
    });
  };

  const renderCustomizeHomeCard = () => {
    const mainSet = new Set<DashboardHomeSectionId>(MAIN_DASHBOARD_SECTION_IDS);
    const optionalSet = new Set<DashboardHomeSectionId>(OPTIONAL_DASHBOARD_SECTION_IDS);

    const orderedMainSections = effectiveHomePrefs.sectionOrder
      .filter((id) => mainSet.has(id))
      .map((id) => HOME_CUSTOMIZATION_SECTIONS.find((s) => s.id === id))
      .filter((s): s is (typeof HOME_CUSTOMIZATION_SECTIONS)[number] => Boolean(s));

    const orderedOptionalSections = effectiveHomePrefs.sectionOrder
      .filter((id) => optionalSet.has(id))
      .map((id) => HOME_CUSTOMIZATION_SECTIONS.find((s) => s.id === id))
      .filter((s): s is (typeof HOME_CUSTOMIZATION_SECTIONS)[number] => Boolean(s));

    const renderGroupList = (
      title: string,
      badgeClass: string,
      list: typeof orderedMainSections,
      group: 'main' | 'optional'
    ) => (
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className={`text-xs font-extrabold uppercase tracking-wider ${badgeClass}`}>
            {title}
          </h4>
          <span className="text-[11px] font-semibold text-slate-500">
            {list.filter((s) => effectiveHomePrefs.cards[s.id] !== false).length} of {list.length} active
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {list.map((sec, idx) => {
            const isShown = effectiveHomePrefs.cards[sec.id] !== false;
            return (
              <div
                key={sec.id}
                data-testid={`customize-home-row-${sec.id}`}
                className="flex items-center justify-between gap-2.5 p-3.5 rounded-xl border border-emerald-900/12 dark:border-emerald-800/45 bg-[#FAF8F3] dark:bg-[#10261F] hover:bg-white/90 dark:hover:bg-emerald-950/60 transition"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-extrabold text-slate-400 dark:text-emerald-400/70 tabular-nums w-4">
                      {idx + 1}.
                    </span>
                    <h4 className="font-bold text-[#0F172A] dark:text-emerald-100 text-xs sm:text-sm truncate">{sec.label}</h4>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-emerald-300/75 truncate pl-5">{sec.description}</p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void handleMoveHomeSectionWithinGroup(sec.id, 'up', group)}
                    aria-label={`Move ${sec.label} up`}
                    className="p-1.5 rounded-lg border border-emerald-900/12 dark:border-emerald-800/50 bg-white dark:bg-[#0D201A] text-slate-600 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-900/50 hover:text-[#064E3B] disabled:opacity-35 disabled:cursor-not-allowed transition"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === list.length - 1}
                    onClick={() => void handleMoveHomeSectionWithinGroup(sec.id, 'down', group)}
                    aria-label={`Move ${sec.label} down`}
                    className="p-1.5 rounded-lg border border-emerald-900/12 dark:border-emerald-800/50 bg-white dark:bg-[#0D201A] text-slate-600 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-900/50 hover:text-[#064E3B] disabled:opacity-35 disabled:cursor-not-allowed transition"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    data-testid={`customize-home-toggle-${sec.id}`}
                    onClick={() => void handleToggleHomeSection(sec.id)}
                    className={`ml-1 px-2.5 py-1.5 rounded-xl text-xs font-bold transition ${
                      isShown
                        ? 'bg-[#047857] text-white'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-300'
                    }`}
                  >
                    {isShown ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );

    return (
      <div
        data-testid="settings-customize-home-card"
        className="rounded-2xl aurora-glass-card p-5 sm:p-6 shadow-2xs space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-extrabold text-[#064E3B] dark:text-emerald-100 text-base flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#047857] dark:text-emerald-400" />
              <span>Customize Home (Per-User Layout)</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-emerald-200/75 mt-0.5">
              Choose which banking summary cards and optional sections appear on your Home screen and set their order without affecting other family members.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleResetHomeLayout()}
            data-testid="settings-customize-home-restore-default-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-900/15 dark:border-emerald-700/50 bg-white/85 dark:bg-[#10261F] px-3 py-1.5 text-xs font-bold text-[#064E3B] dark:text-emerald-100 hover:bg-emerald-50 dark:hover:bg-emerald-900/50 transition"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#047857] dark:text-emerald-300" />
            <span>Restore Default</span>
          </button>
        </div>

        {renderGroupList('MAIN FINANCIAL CARDS', 'text-[#047857] dark:text-emerald-300', orderedMainSections, 'main')}

        <div className="pt-3 border-t border-emerald-900/10 dark:border-emerald-800/40">
          {renderGroupList('OPTIONAL SECTIONS', 'text-[#926F1B] dark:text-amber-300', orderedOptionalSections, 'optional')}
        </div>
      </div>
    );
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);
    if (newPassword !== confirmPassword) {
      setPwdMsg({ type: 'error', text: 'New passwords do not match' });
      return;
    }
    const res = await changePassword(currentPassword, newPassword);
    if (res.success) {
      setPwdMsg({ type: 'success', text: 'Password successfully updated!' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (adminCloudUser && !serverNeedsCloudHydration) {
        await syncAdminWorkspaceToCloudNow({ force: false });
      }
    } else {
      setPwdMsg({ type: 'error', text: res.error || 'Failed to update password' });
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newCatName.trim();
    if (!cleaned) return;
    const duplicate = (db.categories || []).find(
      (c) => c.name.trim().toLowerCase() === cleaned.toLowerCase()
    );
    if (duplicate) {
      setPanelSaveFeedback({
        type: 'error',
        text: `Category "${cleaned}" already exists. Use Edit to update its color or status.`,
      });
      return;
    }
    const ok = await runAdminSave(`Category "${cleaned}"`, () =>
      saveCategory({
        name: cleaned,
        color: newCatColor,
        isHouseholdExpense: true,
        isEnabled: true,
      })
    );
    if (ok) {
      setNewCatName('');
    }
  };

  const startEditCategory = (cat: (typeof db.categories)[number]) => {
    setEditingCatId(cat.id);
    setEditCatName(cat.name);
    setEditCatColor(cat.color || '#10B981');
    setEditCatEnabled(cat.isEnabled !== false);
  };

  const handleSaveEditedCategory = async (cat: (typeof db.categories)[number]) => {
    const cleaned = editCatName.trim();
    if (!cleaned) {
      setPanelSaveFeedback({ type: 'error', text: 'Category name cannot be empty.' });
      return;
    }
    const conflict = (db.categories || []).find(
      (c) => c.id !== cat.id && c.name.trim().toLowerCase() === cleaned.toLowerCase()
    );
    if (conflict) {
      setPanelSaveFeedback({
        type: 'error',
        text: `Another category named "${cleaned}" already exists.`,
      });
      return;
    }
    const ok = await runAdminSave(`Category "${cleaned}"`, () =>
      saveCategory({
        ...cat,
        name: cleaned,
        color: editCatColor,
        isEnabled: editCatEnabled,
      })
    );
    if (ok) {
      setEditingCatId(null);
    }
  };

  const handleAutoLockChange = async (minutes: number) => {
    await runAdminSave('Auto-lock timeout', () => updateSettings({ autoLockMinutes: minutes }));
  };

  const familyMembers: FamilyMemberProfile[] =
    db.settings.familyMembers && db.settings.familyMembers.length > 0
      ? db.settings.familyMembers
      : [{ id: 'member-primary', name: 'Family Admin', role: 'Admin' }];

  const handleAddFamilyMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newMemberName.trim();
    if (!cleaned) return;
    if (familyMembers.some((m) => m.name.toLowerCase() === cleaned.toLowerCase())) {
      setPanelSaveFeedback({
        type: 'error',
        text: `Family member "${cleaned}" already exists.`,
      });
      setNewMemberName('');
      return;
    }
    const nextMembers: FamilyMemberProfile[] = [
      ...familyMembers,
      {
        id: `member-${Date.now()}`,
        name: cleaned,
        role: newMemberRole.trim() || 'Family Member',
      },
    ];
    const ok = await runAdminSave(`Family member "${cleaned}"`, () =>
      updateSettings({ familyMembers: nextMembers })
    );
    if (ok) setNewMemberName('');
  };

  const handleRemoveFamilyMember = async (member: FamilyMemberProfile) => {
    if (familyMembers.length <= 1) return;
    const nextMembers = familyMembers.filter((m) => m.id !== member.id);
    const nextActive =
      db.settings.activeMemberName === member.name
        ? nextMembers[0]?.name || 'Family Admin'
        : db.settings.activeMemberName;
    await runAdminSave(`Remove member "${member.name}"`, () =>
      updateSettings({ familyMembers: nextMembers, activeMemberName: nextActive })
    );
  };

  const handleApplyRolePreset = async (memberId: string, presetKey: string) => {
    const preset = ROLE_PERMISSION_PRESETS[presetKey] || DEFAULT_OWNER_PERMISSIONS;
    const roleLabel =
      presetKey === 'admin'
        ? 'Admin'
        : presetKey === 'spouse'
          ? 'Spouse'
          : presetKey === 'accountant'
            ? 'Accountant'
            : presetKey === 'viewer'
              ? 'Viewer'
              : 'Family Member';
    const nextMembers = familyMembers.map((m) =>
      m.id === memberId
        ? { ...m, role: roleLabel, permissions: { ...preset } }
        : m
    );
    await runAdminSave('Member role permissions', () =>
      updateSettings({ familyMembers: nextMembers })
    );
  };

  const handleToggleMemberPermission = async (
    memberId: string,
    permKey: keyof FamilyMemberPermissions
  ) => {
    const nextMembers = familyMembers.map((m) => {
      if (m.id !== memberId) return m;
      const current = resolveMemberPermissions(m);
      return {
        ...m,
        permissions: {
          ...current,
          [permKey]: !current[permKey],
        },
      };
    });
    await runAdminSave('Member permissions', () => updateSettings({ familyMembers: nextMembers }));
  };

  const handleLanguageChange = async (lang: LanguageCode) => {
    await runAdminSave('Workspace language', () => updateSettings({ language: lang }));
  };

  const canManageWorkspaceAccess =
    canSection('settings', 'manageAccess') ||
    !firebaseUser ||
    activeWorkspaceMember?.role === 'Owner';

  const handleInviteWorkspaceMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || collabBusy) return;
    setCollabBusy(true);
    setPanelSaveFeedback(null);
    try {
      const res = await inviteFamilyMember({
        email: inviteEmail.trim(),
        invitedName: inviteName.trim() || undefined,
        role: inviteRole,
        permissions: createRolePresetMatrix(inviteRole),
        expiresDays: inviteExpiresDays,
      });
      if (res.success) {
        setInviteEmail('');
        setInviteName('');
        setPanelSaveFeedback({
          type: 'success',
          text: `Family invite sent to ${res.invite?.invitedEmail || 'member'}.`,
        });
      } else {
        setPanelSaveFeedback({
          type: 'error',
          text: res.error || 'Could not create family invite.',
        });
      }
    } finally {
      setCollabBusy(false);
    }
  };

  const handleToggleWorkspaceCell = async (
    memberUid: string,
    currentRole: FamilyWorkspaceRole,
    currentMatrix: SectionPermissionsMatrix | undefined,
    sectionId: AppSectionId,
    actionId: PermissionAction
  ) => {
    const normalized = normalizePermissionsMatrix(currentMatrix, currentRole);
    const updated: SectionPermissionsMatrix = {
      ...normalized,
      [sectionId]: {
        ...normalized[sectionId],
        [actionId]: !normalized[sectionId][actionId],
      },
    };
    const res = await updateWorkspaceMemberAccess(memberUid, { permissions: updated });
    setPanelSaveFeedback(
      res.success
        ? { type: 'success', text: 'Updated family member section permissions.' }
        : { type: 'error', text: res.error || 'Failed to update member permissions.' }
    );
  };

  if (accountMode === 'admin' && !isAdmin) {
    return (
      <div className="space-y-6">
        <div className="luxury-hero-emerald rounded-3xl p-5 sm:p-7 text-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                Workspace Preferences &amp; Administration
              </span>
              <h2 className="text-xl sm:text-2xl font-extrabold font-display text-white mt-1">
                Settings &amp; Family Admin
              </h2>
              <p className="text-xs sm:text-sm text-emerald-100/90 mt-1">
                Customize language preferences or unlock Family Admin controls.
              </p>
            </div>
          </div>
        </div>

        {/* Dedicated Family Admin Access Inside Settings */}
        <div
          data-testid="settings-family-admin-card"
          className="rounded-2xl aurora-glass-card aurora-interactive border-[#D6B46A]/60 p-5 sm:p-6 shadow-xs flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3.5 max-w-xl">
            <div className="p-3 rounded-2xl bg-[#EEF3F0] text-[#087F5B] shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold font-display text-[#173B32]">
                Family Admin Controls
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Unlock Family Admin with your admin password to manage modules, dashboard cards, custom categories, branding, backups, security, and user login activity &amp; usage history.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenAdminLogin?.()}
            data-testid="settings-unlock-family-admin-btn"
            className="inline-flex items-center gap-2 rounded-xl bg-[#087F5B] hover:bg-[#06684A] text-white font-bold px-5 py-2.5 text-xs sm:text-sm shadow-xs active:scale-[0.98] transition"
          >
            <Lock className="w-4 h-4" />
            <span>Unlock Family Admin</span>
          </button>
        </div>

        {/* General Preferences (Accessible Without Admin Unlock) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl aurora-glass-card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#087F5B]" />
              <h3 className="text-sm font-extrabold font-display text-[#173B32]">
                App Language
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Switch display language between English, ಕನ್ನಡ (Kannada), and other supported languages.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {SUPPORTED_LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => void setLanguage(lang.code)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                    language === lang.code
                      ? 'bg-[#087F5B] text-white border-[#087F5B]'
                      : 'bg-[#F8FAF8] text-[#173B32] border-[#E3EAE5] hover:bg-[#EEF3F0]'
                  }`}
                >
                  {lang.nativeLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl aurora-glass-card p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Settings className="w-4 h-4 text-[#047857]" />
              <h3 className="text-sm font-extrabold font-display text-[#064E3B]">
                Workspace Setup Tool
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Reopen the guided setup wizard to review your accounts, categories, and modules.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {onOpenWizard && (
                <button
                  type="button"
                  onClick={onOpenWizard}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E7EB] bg-[#FBF9F5] text-[#064E3B] text-xs font-bold hover:bg-emerald-50 transition"
                >
                  <Settings className="w-3.5 h-3.5 text-[#047857]" />
                  <span>Setup Wizard</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Quick Appearance, Family/Business Separation & Referral */}
        {renderQuickCustomerControlsCard()}

        {/* Per-User Customize Home Controls */}
        {renderCustomizeHomeCard()}

        <ReferFriendModal isOpen={referModalOpen} onClose={() => setReferModalOpen(false)} />
      </div>
    );
  }

  if ((accountMode as string) === 'firebase_user') {
    const customerEmailLabel =
      firebaseUser?.email || firebaseUser?.displayName || 'Personal Account';
    const customerDisplayName =
      firebaseUser?.displayName ||
      (firebaseUser?.email ? firebaseUser.email.split('@')[0] : '') ||
      'Family Member';

    const activeSceneMeta =
      BACKGROUND_SCENES.find((sc) => sc.id === backgroundScene) || BACKGROUND_SCENES[0];
    const activeSceneSwatch =
      theme === 'dark' ? activeSceneMeta.darkSwatch : activeSceneMeta.lightSwatch;
    const activeLanguageMeta =
      SUPPORTED_LANGUAGES.find((l) => l.code === language) || SUPPORTED_LANGUAGES[0];

    const hasDriveToken = Boolean(getInMemoryDriveToken());
    const driveAccountEmail =
      userCloudBackupStatus?.driveConnectedAccount || getCurrentGoogleUser().email || null;
    const driveLastSuccessAt = userCloudBackupStatus?.lastDriveBackupAt || null;

    const handleCustomerThemeSelect = (nextTheme: 'light' | 'dark') => {
      setTheme(nextTheme);
      void saveOnboardingState({
        ...(db.settings.onboarding || { completed: true }),
        themePreference: nextTheme,
      });
    };

    const handleCustomerThemeToggle = () => {
      const nextTheme = theme === 'dark' ? 'light' : 'dark';
      toggleTheme();
      void saveOnboardingState({
        ...(db.settings.onboarding || { completed: true }),
        themePreference: nextTheme,
      });
    };

    const handleCustomerSceneSelect = (sceneId: (typeof BACKGROUND_SCENES)[number]['id']) => {
      setBackgroundScene(sceneId);
      void saveOnboardingState({
        ...(db.settings.onboarding || { completed: true }),
        backgroundScene: sceneId,
      });
    };

    const handleSelectCardStyle = (cardStyle: DashboardCardStyle) => {
      void persistHomeSectionCustomization({ cardStyle });
    };

    const handleSelectClockStyle = (clockStyle: ClockStyle) => {
      void persistHomeSectionCustomization({ clockStyle });
    };

    const handleToggleCustomerSmartInsights = () => {
      void persistHomeSectionCustomization({
        showSmartInsights: !effectiveHomePrefs.showSmartInsights,
      });
    };

    const handleConfirmCustomerLogout = async () => {
      if (customerLogoutBusy) return;
      setCustomerLogoutBusy(true);
      try {
        await logoutWorkspace();
        setCustomerLogoutConfirmOpen(false);
      } finally {
        setCustomerLogoutBusy(false);
      }
    };

    const cardStyleOptions: { id: DashboardCardStyle; label: string; desc: string }[] = [
      { id: 'aurora_glass', label: 'Aurora Glass', desc: 'Translucent pearl blur' },
      { id: 'minimal_emerald', label: 'Minimal Emerald', desc: 'Crisp emerald frame' },
      { id: 'royal_gold', label: 'Royal Gold', desc: 'Champagne accent trim' },
    ];

    const clockStyleOptions: { id: ClockStyle; label: string; desc: string }[] = [
      { id: 'emerald_inr', label: 'Emerald + ₹', desc: 'Signature IST + seconds' },
      { id: 'glass_pill', label: 'Aurora Pill', desc: 'Gold capsule design' },
      { id: 'compact_minimal', label: 'Compact Minimal', desc: 'Clean HH:MM + ₹' },
    ];

    const activeClockMeta =
      clockStyleOptions.find((c) => c.id === effectiveHomePrefs.clockStyle) || clockStyleOptions[0];
    const previewClockParts = formatISTDigitalClockParts();

    return (
      <div className="space-y-4" data-testid="customer-settings-view">
        {/* 1. Compact Profile Banner */}
        <div className="luxury-hero-emerald rounded-2xl p-4 sm:p-5 text-white shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#D4AF37]">
                {db.settings.workspaceMode === 'family' ? 'Family Workspace' : 'Personal Account'}
              </span>
              <h2 className="text-lg sm:text-xl font-extrabold font-display text-white mt-0.5 truncate">
                {customerDisplayName}
              </h2>
              <p className="text-xs text-emerald-100/85 truncate">{customerEmailLabel}</p>
            </div>
            {onOpenWizard && (
              <button
                type="button"
                onClick={onOpenWizard}
                data-testid="settings-relaunch-onboarding-btn"
                title="Guided Setup"
                aria-label="Guided Setup"
                className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-[#FDE68A] transition shrink-0"
              >
                <Sparkles className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* 2. Compact Icon-Only Settings Grid */}
        <div
          className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5 sm:gap-3"
          data-testid="customer-settings-icon-grid"
        >
          {/* Language */}
          <button
            type="button"
            onClick={() => setLanguageModalOpen(true)}
            data-testid="settings-language-popup-btn"
            aria-label={`Language (${activeLanguageMeta.nativeLabel})`}
            title={`Language (${activeLanguageMeta.nativeLabel})`}
            className="min-h-[86px] rounded-2xl aurora-glass-card aurora-interactive p-3 flex flex-col items-center justify-center gap-2 text-center hover:border-violet-400/60"
          >
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white flex items-center justify-center shadow-sm">
              <Globe className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-extrabold text-[#064E3B] dark:text-emerald-100 leading-tight truncate max-w-full">
              Language
            </span>
          </button>

          {/* Theme (Light / Dark & Scene) */}
          <button
            type="button"
            onClick={() => setThemeModalOpen(true)}
            data-testid="settings-theme-popup-btn"
            aria-label={`Dark or Light Theme (${theme === 'dark' ? 'Dark' : 'Light'})`}
            title={`Theme (${theme === 'dark' ? 'Dark Luxury' : 'Pearl Ivory'})`}
            className="min-h-[86px] rounded-2xl aurora-glass-card aurora-interactive p-3 flex flex-col items-center justify-center gap-2 text-center hover:border-indigo-400/60"
          >
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-600 via-violet-600 to-amber-500 text-white flex items-center justify-center shadow-sm">
              {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </div>
            <span className="text-[11px] font-extrabold text-[#064E3B] dark:text-emerald-100 leading-tight truncate max-w-full">
              Theme
            </span>
          </button>

          {/* Clock Design */}
          <button
            type="button"
            onClick={() => setClockModalOpen(true)}
            data-testid="settings-clock-popup-btn"
            aria-label={`Clock Design (${activeClockMeta.label})`}
            title={`Clock Design (${activeClockMeta.label})`}
            className="min-h-[86px] rounded-2xl aurora-glass-card aurora-interactive p-3 flex flex-col items-center justify-center gap-2 text-center hover:border-emerald-400/60"
          >
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#047857] to-[#D4AF37] text-white flex items-center justify-center shadow-sm">
              <Clock className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-extrabold text-[#064E3B] dark:text-emerald-100 leading-tight truncate max-w-full">
              Clock
            </span>
          </button>

          {/* Google Drive Backup */}
          <button
            type="button"
            onClick={() => setDrivePanelExpanded(true)}
            data-testid="settings-drive-expand-btn"
            aria-label="Google Drive Backup"
            title={
              hasDriveToken
                ? `Google Drive Connected${driveAccountEmail ? ` (${driveAccountEmail})` : ''}`
                : 'Google Drive Backup'
            }
            className="relative min-h-[86px] rounded-2xl aurora-glass-card aurora-interactive p-3 flex flex-col items-center justify-center gap-2 text-center hover:border-teal-400/60"
          >
            <span
              className={`absolute top-2.5 right-2.5 w-2 h-2 rounded-full ${
                hasDriveToken ? 'bg-emerald-500' : 'bg-amber-400'
              }`}
              aria-hidden="true"
            />
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#047857] to-[#0D9488] text-white flex items-center justify-center shadow-sm">
              {hasDriveToken ? <Cloud className="w-5 h-5" /> : <CloudOff className="w-5 h-5" />}
            </div>
            <span className="text-[11px] font-extrabold text-[#064E3B] dark:text-emerald-100 leading-tight truncate max-w-full">
              Drive Backup
            </span>
          </button>

          {/* Customize Home Layout */}
          <button
            type="button"
            onClick={() => setHomeCustomizerExpanded(true)}
            data-testid="settings-home-layout-expand-btn"
            aria-label="Home Layout"
            title="Customize Home Cards & Order"
            className="min-h-[86px] rounded-2xl aurora-glass-card aurora-interactive p-3 flex flex-col items-center justify-center gap-2 text-center hover:border-amber-400/60"
          >
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#064E3B] to-[#047857] text-[#FDE68A] flex items-center justify-center shadow-sm">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-extrabold text-[#064E3B] dark:text-emerald-100 leading-tight truncate max-w-full">
              Home Layout
            </span>
          </button>

          {/* Family Only Toggle */}
          <button
            type="button"
            onClick={() => void handleToggleSeparateBusiness()}
            data-testid="settings-separate-business-toggle"
            aria-pressed={separateBusinessFromFamily}
            aria-label="Family Only Home View"
            title={
              separateBusinessFromFamily
                ? 'Family Only Home View: ON'
                : 'Family Only Home View: OFF'
            }
            className={`relative min-h-[86px] rounded-2xl aurora-glass-card aurora-interactive p-3 flex flex-col items-center justify-center gap-2 text-center ${
              separateBusinessFromFamily
                ? 'border-[#047857] ring-2 ring-[#047857]/30 dark:border-emerald-400'
                : ''
            }`}
          >
            <span
              className={`absolute top-2.5 right-2.5 w-2 h-2 rounded-full ${
                separateBusinessFromFamily ? 'bg-[#047857] dark:bg-emerald-400' : 'bg-slate-300 dark:bg-slate-600'
              }`}
              aria-hidden="true"
            />
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-600 text-white flex items-center justify-center shadow-sm">
              <Briefcase className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-extrabold text-[#064E3B] dark:text-emerald-100 leading-tight truncate max-w-full">
              Family Only
            </span>
          </button>

          {/* Privacy & Security */}
          <button
            type="button"
            onClick={() => setPrivacyModalOpen(true)}
            data-testid="settings-privacy-popup-btn"
            aria-label="Privacy & Security"
            title="Privacy & Security"
            className="min-h-[86px] rounded-2xl aurora-glass-card aurora-interactive p-3 flex flex-col items-center justify-center gap-2 text-center hover:border-emerald-400/60"
          >
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#064E3B] to-[#0D9488] text-[#FDE68A] flex items-center justify-center shadow-sm">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-extrabold text-[#064E3B] dark:text-emerald-100 leading-tight truncate max-w-full">
              Privacy
            </span>
          </button>

          {/* Refer a Friend */}
          <button
            type="button"
            onClick={() => setReferModalOpen(true)}
            data-testid="settings-refer-friend-btn"
            aria-label="Refer a Friend"
            title="Refer a Friend"
            className="min-h-[86px] rounded-2xl aurora-glass-card aurora-interactive p-3 flex flex-col items-center justify-center gap-2 text-center hover:border-amber-400/60"
          >
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#D4AF37] to-[#F59E0B] text-[#064E3B] flex items-center justify-center shadow-sm">
              <Gift className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-extrabold text-[#064E3B] dark:text-emerald-100 leading-tight truncate max-w-full">
              Refer
            </span>
          </button>

          {/* Logout */}
          <button
            type="button"
            onClick={() => setCustomerLogoutConfirmOpen(true)}
            data-testid="settings-logout-btn"
            aria-label="Logout"
            title="Logout"
            className="min-h-[86px] rounded-2xl aurora-glass-card aurora-interactive p-3 flex flex-col items-center justify-center gap-2 text-center hover:border-rose-400/60"
          >
            <div className="w-11 h-11 rounded-2xl bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800/60 text-rose-600 dark:text-rose-300 flex items-center justify-center shadow-sm">
              <LogOut className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-extrabold text-rose-700 dark:text-rose-300 leading-tight truncate max-w-full">
              Logout
            </span>
          </button>
        </div>

        {/* Google Drive Backup Popup */}
        <ResponsiveModal
          isOpen={drivePanelExpanded}
          onClose={() => setDrivePanelExpanded(false)}
          title="Google Drive Backup"
          subtitle={
            hasDriveToken
              ? `Connected${driveAccountEmail ? `: ${driveAccountEmail}` : ''}${driveLastSuccessAt ? ` · ${formatISTDateTimeDisplay(driveLastSuccessAt)}` : ''}`
              : 'Back up and restore your private records directly with Google Drive'
          }
          maxWidthClass="max-w-lg"
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setDrivePanelExpanded(false)}
                className="rounded-xl bg-[#047857] px-5 py-2 text-xs font-bold text-white hover:bg-[#065F46] transition"
              >
                Done
              </button>
            </div>
          }
        >
          <div data-testid="customer-drive-expandable-content">
            <Suspense fallback={<AdminPanelFallback />}>
              <DriveBackupSyncPanel customerSimplified />
            </Suspense>
          </div>
        </ResponsiveModal>

        {/* Home Layout & Smart Insights Popup */}
        <ResponsiveModal
          isOpen={homeCustomizerExpanded}
          onClose={() => setHomeCustomizerExpanded(false)}
          title="Home Layout & Insights"
          subtitle="Toggle Home cards, reorder sections, and control Smart Financial Insights"
          maxWidthClass="max-w-2xl"
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setHomeCustomizerExpanded(false)}
                className="rounded-xl bg-[#047857] px-5 py-2 text-xs font-bold text-white hover:bg-[#065F46] transition"
              >
                Done
              </button>
            </div>
          }
        >
          <div className="space-y-4" data-testid="customer-settings-home-display-card">
            <button
              type="button"
              onClick={handleToggleCustomerSmartInsights}
              data-testid="settings-smart-insights-toggle"
              aria-pressed={effectiveHomePrefs.showSmartInsights}
              className="w-full flex items-center justify-between gap-2 rounded-xl border border-emerald-900/12 dark:border-emerald-800/45 bg-white/85 dark:bg-[#10261F] p-3.5 text-left transition"
            >
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#064E3B] dark:text-emerald-100">
                  Smart Financial Insights Widget
                </p>
                <p className="text-[11px] text-slate-500 dark:text-emerald-300/75">
                  Show live balance guidance &amp; monthly spend alerts on Home
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                  effectiveHomePrefs.showSmartInsights
                    ? 'bg-[#047857] text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {effectiveHomePrefs.showSmartInsights ? 'ON' : 'OFF'}
              </span>
            </button>

            {renderCustomizeHomeCard()}
          </div>
        </ResponsiveModal>

        {/* Privacy & Security Popup */}
        <ResponsiveModal
          isOpen={privacyModalOpen}
          onClose={() => setPrivacyModalOpen(false)}
          title="Privacy & Security"
          subtitle="Account isolation and encryption remain active automatically"
          maxWidthClass="max-w-md"
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setPrivacyModalOpen(false)}
                className="rounded-xl bg-[#047857] px-5 py-2 text-xs font-bold text-white hover:bg-[#065F46] transition"
              >
                Done
              </button>
            </div>
          }
        >
          <div className="space-y-3" data-testid="customer-settings-privacy-card">
            <div className="rounded-xl border border-emerald-900/12 dark:border-emerald-800/45 bg-[#FAF8F3] dark:bg-[#10261F] p-3.5 space-y-1">
              <p className="text-xs font-extrabold text-[#064E3B] dark:text-emerald-100 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-[#047857] dark:text-emerald-400" />
                <span>Private Account Protection Active</span>
              </p>
              <p className="text-[11px] text-slate-600 dark:text-emerald-200/75 leading-relaxed">
                All financial entries, bank ledgers, and Drive backups stay strictly isolated under your private credentials with background encryption enabled.
              </p>
            </div>

            {onOpenWizard && (
              <button
                type="button"
                onClick={() => {
                  setPrivacyModalOpen(false);
                  onOpenWizard();
                }}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-emerald-900/15 dark:border-emerald-700/50 bg-white dark:bg-[#10261F] px-3.5 py-2.5 text-xs font-bold text-[#064E3B] dark:text-emerald-100 hover:bg-emerald-50 dark:hover:bg-emerald-900/50 transition"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#047857] dark:text-emerald-300" />
                <span>Open Guided Setup Wizard</span>
              </button>
            )}
          </div>
        </ResponsiveModal>

        {/* Language Selection Popup */}
        <ResponsiveModal
          isOpen={languageModalOpen}
          onClose={() => setLanguageModalOpen(false)}
          title="Select App Language"
          subtitle="Instant multi-language interface across English, Kannada, Telugu, Tamil & more"
          maxWidthClass="max-w-md"
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setLanguageModalOpen(false)}
                className="rounded-xl bg-[#047857] px-5 py-2 text-xs font-bold text-white hover:bg-[#065F46] transition"
              >
                Done
              </button>
            </div>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5" data-testid="language-selection-popup">
            {SUPPORTED_LANGUAGES.map((lang) => {
              const selected = language === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => {
                    void setLanguage(lang.code);
                    setLanguageModalOpen(false);
                  }}
                  data-testid={`settings-lang-option-${lang.code}`}
                  aria-pressed={selected}
                  className={`flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-3 text-left transition ${
                    selected
                      ? 'border-[#047857] bg-[#ECFDF5] text-[#064E3B] ring-2 ring-[#D4AF37]/40 dark:border-emerald-400 dark:bg-emerald-950/75 dark:text-emerald-100'
                      : 'border-slate-200 dark:border-emerald-800/50 bg-white/85 dark:bg-[#10261F] text-slate-700 dark:text-emerald-200 hover:border-emerald-400/60'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold truncate">{lang.nativeLabel}</p>
                    <p className="text-[11px] text-slate-500 dark:text-emerald-300/75 truncate">{lang.label}</p>
                  </div>
                  {selected && (
                    <span className="w-6 h-6 rounded-full bg-[#047857] text-white flex items-center justify-center shrink-0">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </ResponsiveModal>

        {/* Dark / Light Theme Selection Popup */}
        <ResponsiveModal
          isOpen={themeModalOpen}
          onClose={() => setThemeModalOpen(false)}
          title="Theme & Appearance"
          subtitle="Choose Light or Dark theme, ambient background scene, and card style"
          maxWidthClass="max-w-lg"
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setThemeModalOpen(false)}
                className="rounded-xl bg-[#047857] px-5 py-2 text-xs font-bold text-white hover:bg-[#065F46] transition"
              >
                Done
              </button>
            </div>
          }
        >
          <div className="space-y-5" data-testid="theme-selection-popup">
            {/* Explicit Light / Dark Selection */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/80">
                  Color Mode
                </p>
                <button
                  type="button"
                  onClick={handleCustomerThemeToggle}
                  data-testid="settings-theme-toggle-btn"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3 py-1 text-[11px] font-bold text-white transition"
                >
                  {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                  <span>Switch to {theme === 'dark' ? 'Light' : 'Dark'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleCustomerThemeSelect('light')}
                  data-testid="settings-theme-light-btn"
                  aria-pressed={theme === 'light'}
                  className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition ${
                    theme === 'light'
                      ? 'border-[#047857] bg-[#ECFDF5] ring-2 ring-[#D4AF37]/45'
                      : 'border-slate-200 dark:border-emerald-800/50 bg-[#FAF8F3] dark:bg-[#10261F] hover:border-emerald-400/60'
                  }`}
                >
                  <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                    <Sun className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-[#064E3B] dark:text-emerald-100">Light Mode</p>
                    <p className="text-[10px] text-slate-500 dark:text-emerald-300/75">Pearl Ivory</p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleCustomerThemeSelect('dark')}
                  data-testid="settings-theme-dark-btn"
                  aria-pressed={theme === 'dark'}
                  className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition ${
                    theme === 'dark'
                      ? 'border-emerald-400 bg-emerald-950/80 ring-2 ring-[#D4AF37]/45'
                      : 'border-slate-200 dark:border-emerald-800/50 bg-slate-900 text-white hover:border-indigo-400/60'
                  }`}
                >
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/25 text-indigo-200 flex items-center justify-center shrink-0">
                    <Moon className="w-4.5 h-4.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-white">Dark Mode</p>
                    <p className="text-[10px] text-emerald-200/80">Dark Luxury</p>
                  </div>
                </button>
              </div>
            </div>

            {/* Ambient Background Scene */}
            <div className="space-y-2" data-testid="settings-scene-selector">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/80">
                  Background Scene
                </p>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#047857] dark:text-emerald-300">
                  <span
                    className="h-3.5 w-3.5 rounded-full border border-[#D4AF37]/60 inline-block"
                    style={{ background: activeSceneSwatch }}
                    aria-hidden="true"
                  />
                  {activeSceneMeta.label}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5" data-testid="background-scene-popup-grid">
                {BACKGROUND_SCENES.map((sc) => {
                  const isActive = backgroundScene === sc.id;
                  const swatchGradient = theme === 'dark' ? sc.darkSwatch : sc.lightSwatch;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => handleCustomerSceneSelect(sc.id)}
                      data-testid={`settings-scene-option-${sc.id}`}
                      aria-pressed={isActive}
                      className={`flex flex-col gap-2 rounded-2xl border p-2.5 text-left transition ${
                        isActive
                          ? 'border-[#047857] bg-[#ECFDF5]/90 ring-2 ring-[#D4AF37]/50 dark:border-emerald-400 dark:bg-emerald-950/75'
                          : 'border-slate-200 dark:border-emerald-800/50 bg-white/85 dark:bg-[#10261F] hover:border-emerald-400/60'
                      }`}
                    >
                      <div
                        className="h-14 w-full rounded-xl border border-[#D4AF37]/45 shadow-inner relative overflow-hidden"
                        style={{ background: swatchGradient }}
                      >
                        {isActive && (
                          <span className="absolute top-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-[#047857] px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
                            <Check className="w-2.5 h-2.5" /> Active
                          </span>
                        )}
                      </div>
                      <div>
                        <p className="text-xs font-extrabold text-[#0F172A] dark:text-emerald-100 truncate">
                          {sc.label}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-emerald-300/75 truncate">
                          {sc.subtitle}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dashboard Card Style */}
            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/80">
                Dashboard Card Style
              </p>
              <div className="grid grid-cols-3 gap-2">
                {cardStyleOptions.map((opt) => {
                  const selected = effectiveHomePrefs.cardStyle === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectCardStyle(opt.id)}
                      data-testid={`settings-card-style-${opt.id}`}
                      aria-pressed={selected}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        selected
                          ? 'border-[#047857] bg-[#ECFDF5] dark:border-emerald-400 dark:bg-emerald-950/75'
                          : 'border-slate-200 dark:border-emerald-800/50 bg-white/80 dark:bg-[#10261F] hover:border-emerald-400/60'
                      }`}
                    >
                      <p className="text-xs font-extrabold text-[#064E3B] dark:text-emerald-100 truncate">
                        {opt.label}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-emerald-300/75 truncate">
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </ResponsiveModal>

        {/* Clock Design Settings Popup */}
        <ResponsiveModal
          isOpen={clockModalOpen}
          onClose={() => setClockModalOpen(false)}
          title="Clock Design Settings"
          subtitle="Select your live IST header clock appearance"
          maxWidthClass="max-w-md"
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setClockModalOpen(false)}
                className="rounded-xl bg-[#047857] px-5 py-2 text-xs font-bold text-white hover:bg-[#065F46] transition"
              >
                Done
              </button>
            </div>
          }
        >
          <div className="space-y-4" data-testid="clock-design-popup">
            {/* Live Preview */}
            <div className="rounded-2xl border border-emerald-900/12 dark:border-emerald-800/45 bg-[#FAF8F3] dark:bg-[#091813] p-4 flex flex-col items-center justify-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-emerald-300/80">
                Header Clock Preview (IST)
              </span>
              <div
                className={
                  effectiveHomePrefs.clockStyle === 'glass_pill'
                    ? 'inline-flex items-center gap-2 rounded-full border border-amber-300/60 bg-white/95 px-3.5 py-1.5 shadow-sm dark:border-amber-500/40 dark:bg-[#0D201A]/95'
                    : effectiveHomePrefs.clockStyle === 'compact_minimal'
                      ? 'inline-flex items-center gap-1.5 rounded-xl border border-slate-200/80 bg-[#FAF8F3] px-2.5 py-1 shadow-2xs dark:border-emerald-800/50 dark:bg-[#0A1914]'
                      : 'inline-flex items-center gap-2 rounded-xl border border-[#D4AF37]/45 bg-gradient-to-r from-emerald-50/90 via-white to-amber-50/70 px-3 py-1.5 shadow-xs dark:border-amber-500/35 dark:from-[#0C211A] dark:via-[#0D201A] dark:to-[#181D16]'
                }
              >
                <span
                  className={`inline-flex items-center justify-center rounded-md px-1.5 py-0.5 text-[10px] font-black shrink-0 ${
                    effectiveHomePrefs.clockStyle === 'glass_pill'
                      ? 'bg-gradient-to-br from-[#D4AF37] to-amber-500 text-[#064E3B]'
                      : effectiveHomePrefs.clockStyle === 'compact_minimal'
                        ? 'bg-emerald-100 text-[#064E3B] dark:bg-emerald-900/70 dark:text-emerald-200'
                        : 'bg-[#047857] text-[#FDE68A] dark:bg-emerald-800 dark:text-amber-300'
                  }`}
                >
                  ₹
                </span>
                <Clock className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                <span className="font-mono tabular-nums text-xs font-extrabold text-[#064E3B] dark:text-emerald-100">
                  {previewClockParts.hours}:{previewClockParts.minutes}
                  {effectiveHomePrefs.clockStyle !== 'compact_minimal' ? `:${previewClockParts.seconds}` : ''}{' '}
                  {previewClockParts.period}
                </span>
                <span className="h-3 w-px bg-emerald-900/15 dark:bg-emerald-700/60" />
                <span className="text-[11px] font-bold text-slate-600 dark:text-emerald-200/85">
                  {previewClockParts.dateLabel}
                </span>
              </div>
            </div>

            {/* Clock Style Options */}
            <div className="space-y-2.5">
              {clockStyleOptions.map((opt) => {
                const selected = effectiveHomePrefs.clockStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectClockStyle(opt.id)}
                    data-testid={`settings-clock-style-${opt.id}`}
                    aria-pressed={selected}
                    className={`w-full flex items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition ${
                      selected
                        ? 'border-[#047857] bg-[#ECFDF5] ring-2 ring-[#D4AF37]/40 dark:border-emerald-400 dark:bg-emerald-950/75'
                        : 'border-slate-200 dark:border-emerald-800/50 bg-white/85 dark:bg-[#10261F] hover:border-emerald-400/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-extrabold text-[#064E3B] dark:text-emerald-100 truncate">
                        {opt.label}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-emerald-300/75 truncate">
                        {opt.desc}
                      </p>
                    </div>
                    {selected && (
                      <span className="w-6 h-6 rounded-full bg-[#047857] text-white flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </ResponsiveModal>

        <ReferFriendModal isOpen={referModalOpen} onClose={() => setReferModalOpen(false)} />

        <ResponsiveModal
          isOpen={customerLogoutConfirmOpen}
          onClose={() => !customerLogoutBusy && setCustomerLogoutConfirmOpen(false)}
          title="Log out of session?"
          subtitle={customerEmailLabel}
          maxWidthClass="max-w-sm"
          footer={
            <div className="flex items-center gap-2.5 w-full">
              <button
                type="button"
                disabled={customerLogoutBusy}
                onClick={() => setCustomerLogoutConfirmOpen(false)}
                className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-emerald-800/55 bg-white dark:bg-[#10261F] text-xs font-bold text-slate-700 dark:text-emerald-100 hover:bg-slate-50 dark:hover:bg-emerald-900/50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={customerLogoutBusy}
                onClick={() => void handleConfirmCustomerLogout()}
                className="flex-1 min-h-[42px] rounded-xl bg-rose-600 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {customerLogoutBusy ? 'Logging out...' : 'Log Out'}
              </button>
            </div>
          }
        >
          <p
            data-testid="settings-logout-confirm-modal"
            className="text-xs text-slate-600 dark:text-emerald-200/80 leading-relaxed"
          >
            All your balances, transactions, and Drive settings stay safely preserved.
          </p>
        </ResponsiveModal>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Banner — Emerald Luxury 2.0 Surface */}
      <div className="luxury-hero-emerald rounded-3xl p-5 sm:p-7 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-white/15 text-[#D4AF37]">
                <Shield className="w-4 h-4" />
              </span>
              <span className="text-xs font-bold text-[#D4AF37] uppercase tracking-wider">
                {accountMode === 'firebase_user'
                  ? db.settings.workspaceMode === 'family'
                    ? 'Family Workspace Cloud'
                    : 'Personal Cloud Account'
                  : 'Family Admin Unlocked'}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold font-display text-white mt-1">
              {accountMode === 'firebase_user'
                ? 'Settings, Family Access & Backups'
                : 'Settings & Family Admin Controls'}
            </h2>
            <p className="text-xs sm:text-sm text-emerald-100/90 mt-1">
              {accountMode === 'firebase_user'
                ? `Signed in as ${firebaseUser?.email || firebaseUser?.displayName || 'Account'} · Encrypted cloud storage with automatic backups`
                : 'Toggle modules, customize dashboard cards, manage categories, family access, backups & security'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenWizard && (
              <button
                type="button"
                onClick={onOpenWizard}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white border border-white/20 font-bold rounded-xl text-xs transition"
              >
                <Settings className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Setup Wizard</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('backup')}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] hover:bg-[#c59f2c] text-[#064E3B] font-bold rounded-xl text-xs transition shadow-xs"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>{accountMode === 'firebase_user' ? 'Cloud Backups & Restore' : 'Firebase & Backups'}</span>
            </button>
            {accountMode === 'firebase_user' ? (
              <button
                type="button"
                onClick={() => void logoutWorkspace()}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white/10 hover:bg-rose-600 text-white border border-white/20 font-bold rounded-xl text-xs transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                onClick={logoutAdmin}
                data-testid="settings-lock-family-admin-btn"
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white/10 hover:bg-rose-600 text-white border border-white/20 font-bold rounded-xl text-xs transition"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock Family Admin</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Explicit Permanent Save & Firebase Sync Status Banner */}
      {(savingAdminChange || panelSaveFeedback || (accountMode === 'admin' && adminCloudError)) && (
        <div
          data-testid="admin-save-status-banner"
          className={`rounded-2xl border px-4 py-3 text-xs font-semibold flex items-center justify-between gap-3 ${
            savingAdminChange
              ? 'bg-indigo-50 border-indigo-200 text-indigo-800'
              : panelSaveFeedback?.type === 'error' || (accountMode === 'admin' && adminCloudError)
                ? 'bg-red-50 border-red-200 text-red-800'
                : panelSaveFeedback?.type === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {savingAdminChange ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : panelSaveFeedback?.type === 'error' || (accountMode === 'admin' && adminCloudError) ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">
              {savingAdminChange
                ? 'Saving change permanently and verifying cloud sync...'
                : panelSaveFeedback?.text || `Firebase Cloud Sync Error: ${adminCloudError}`}
            </span>
          </div>
          {panelSaveFeedback && !savingAdminChange && (
            <button
              type="button"
              onClick={() => setPanelSaveFeedback(null)}
              className="p-1 rounded-lg hover:bg-black/5 shrink-0"
              aria-label="Dismiss save status"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Quick Customer Controls Card (Theme, Family/Business Home Separation, Referral) */}
      {renderQuickCustomerControlsCard()}

      {/* Clean Colorful Settings Tabs */}
      <div className="flex items-center rounded-2xl aurora-glass-card p-1.5 overflow-x-auto no-scrollbar gap-1.5">
        {[
          { id: 'modules' as const, label: 'Modules', activeClass: 'bg-gradient-to-r from-[#047857] to-[#0D9488] text-white shadow-xs' },
          { id: 'cards' as const, label: 'Customize Home', activeClass: 'bg-gradient-to-r from-[#0D9488] to-[#06B6D4] text-white shadow-xs' },
          { id: 'branding' as const, label: 'Branding', activeClass: 'bg-gradient-to-r from-[#7C3AED] to-[#6366F1] text-white shadow-xs' },
          { id: 'categories' as const, label: 'Categories', activeClass: 'bg-gradient-to-r from-[#D97706] to-[#F59E0B] text-white shadow-xs' },
          { id: 'familyLanguage' as const, label: 'Family & Language', activeClass: 'bg-gradient-to-r from-[#2563EB] to-[#0284C7] text-white shadow-xs' },
          {
            id: 'security' as const,
            label: accountMode === 'firebase_user' ? 'Account' : 'Security & Password',
            activeClass: 'bg-gradient-to-r from-[#064E3B] to-[#047857] text-white shadow-xs',
          },
          {
            id: 'backup' as const,
            label: accountMode === 'firebase_user' ? 'Cloud Backups' : 'Google Drive & Backup',
            activeClass: 'bg-gradient-to-r from-[#047857] to-[#10B981] text-white shadow-xs',
          },
          { id: 'audit' as const, label: 'Audit Trail', activeClass: 'bg-gradient-to-r from-[#475569] to-[#334155] text-white shadow-xs' },
          ...(accountMode === 'admin' && isAdmin
            ? [{ id: 'userActivity' as const, label: 'User Login Activity & Usage History', activeClass: 'bg-gradient-to-r from-[#BE123C] to-[#E11D48] text-white shadow-xs' }]
            : []),
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition ${
              activeTab === tab.id
                ? tab.activeClass
                : 'text-[#064E3B]/80 dark:text-emerald-200/85 hover:bg-emerald-50 dark:hover:bg-emerald-900/40 hover:text-[#064E3B] dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: MODULE VISIBILITY (Section 15) */}
      {activeTab === 'modules' && (
        <div className="rounded-2xl aurora-glass-card p-6 shadow-2xs space-y-4">
          <div>
            <h3 className="font-extrabold text-[#064E3B] text-base">
              Application Module Controls
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Enable or disable entire sections of the application. Hiding a module never deletes its saved records.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            {[
              { key: 'calendar' as const, label: 'Financial Calendar Module', desc: 'Monthly, weekly & daily agenda of all bills & events' },
              { key: 'rentalHouses' as const, label: 'Rent & Lease Module (ON / OFF)', desc: 'Rent & Lease ledger, rental houses, tenants & BESCOM' },
              { key: 'bankAccounts' as const, label: 'Bank Accounts Module', desc: 'Bank ledger balances, IFSC & UPI tracking' },
              { key: 'credits' as const, label: 'Family Income & Credits', desc: 'Salaries and household credits' },
              { key: 'creditCards' as const, label: 'Credit Cards Module', desc: 'Card utilization, spends & bill settlements' },
              { key: 'budgets' as const, label: 'Monthly Budgets Module', desc: 'Category spending limits & threshold alerts' },
              { key: 'business' as const, label: 'Business Income & Profit', desc: 'Personal Business, custom business categories, parties & payouts' },
              { key: 'vehicles' as const, label: 'Vehicle Manager Module', desc: 'Vehicles, KM & GPS logs, fuel mileage, service schedules & docs' },
              { key: 'savings' as const, label: 'Savings Tracker Module', desc: 'Goal targets, progress and deposits' },
              { key: 'loans' as const, label: 'Loan Tracker Module', desc: 'Liabilities, EMIs and repayments' },
              { key: 'chitti' as const, label: 'Chitty Management Module', desc: 'Chit funds, single/double bidding & payment ledger' },
              { key: 'moneyGiven' as const, label: 'Money Given / To Collect', desc: 'Lent money, bill splitting & installments' },
              { key: 'reports' as const, label: 'Financial Reports Module', desc: 'Comprehensive analytics, Net Worth & CSV export' },
              { key: 'aiCoach' as const, label: 'AI Finance Coach', desc: 'Safe-to-spend insights & Q&A coach' },
            ].map((mod) => {
              const isVisible = modules[mod.key] !== false;
              return (
              <div
                key={mod.key}
                className="flex items-center justify-between p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 transition"
              >
                <div>
                  <h4 className="font-bold text-slate-800 text-sm">{mod.label}</h4>
                  <p className="text-xs text-slate-400">{mod.desc}</p>
                </div>
                <button
                  onClick={() => toggleModule(mod.key)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    isVisible
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                  }`}
                >
                  {isVisible ? (
                    <>
                      <Eye className="w-3.5 h-3.5" /> Visible
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3.5 h-3.5" /> Hidden
                    </>
                  )}
                </button>
              </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: CUSTOMIZE HOME */}
      {activeTab === 'cards' && (
        <div className="space-y-5">
          {renderCustomizeHomeCard()}
        </div>
      )}

      {/* TAB 3: BRANDING */}
      {activeTab === 'branding' && (
        <Suspense fallback={<AdminPanelFallback />}>
          <div className="space-y-6">
            <BrandingSettingsPanel />
            <NotificationSoundSettingsPanel />
          </div>
        </Suspense>
      )}

      {/* TAB 4: EXPENSE CATEGORIES (Section 8) */}
      {activeTab === 'categories' && (
        <div className="rounded-2xl aurora-glass-card p-6 shadow-2xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-extrabold text-slate-800 text-base">
                Household Expense Categories
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Add, rename, color-code, or disable household categories
              </p>
            </div>
          </div>

          {/* Add Category Form */}
          <form
            onSubmit={handleAddCategory}
            className="flex flex-wrap items-center gap-3 p-4 bg-slate-50 rounded-xl border border-slate-200"
          >
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="New category name (e.g. Medicine, Gas Cylinder)"
              className="flex-1 min-w-[200px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:border-emerald-500 bg-white"
            />
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={newCatColor}
                onChange={(e) => setNewCatColor(e.target.value)}
                className="w-10 h-10 rounded-xl border border-slate-300 p-0.5 cursor-pointer bg-white"
                title="Select category color"
              />
              <button
                type="submit"
                className="flex items-center gap-1 px-4 py-2 bg-emerald-600 text-white text-xs font-bold rounded-xl hover:bg-emerald-700 transition"
              >
                <Plus className="w-4 h-4" /> Add Category
              </button>
            </div>
          </form>

          {/* Existing Categories List (Add, Edit, Enable/Disable, Delete) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {db.categories.map((cat) => {
              const isEditing = editingCatId === cat.id;
              if (isEditing) {
                return (
                  <div
                    key={cat.id}
                    className="p-3.5 rounded-xl border border-emerald-400 bg-emerald-50/40 space-y-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={editCatColor}
                        onChange={(e) => setEditCatColor(e.target.value)}
                        className="w-8 h-8 rounded-lg border border-slate-300 p-0.5 cursor-pointer bg-white shrink-0"
                        aria-label={`Color for ${cat.name}`}
                      />
                      <input
                        type="text"
                        value={editCatName}
                        onChange={(e) => setEditCatName(e.target.value)}
                        aria-label={`Edit category name ${cat.name}`}
                        className="flex-1 min-w-0 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold bg-white focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editCatEnabled}
                          onChange={(e) => setEditCatEnabled(e.target.checked)}
                          className="rounded border-slate-300 text-emerald-600"
                        />
                        <span>{editCatEnabled ? 'Enabled' : 'Disabled'}</span>
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSaveEditedCategory(cat)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                        >
                          <Check className="w-3 h-3" /> Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCatId(null)}
                          className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-slate-600 text-xs font-bold hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }
              return (
                <div
                  key={cat.id}
                  className={`flex items-center justify-between p-3.5 rounded-xl border ${
                    cat.isEnabled === false
                      ? 'border-slate-200 bg-slate-50 opacity-70'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-4 h-4 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <div className="min-w-0">
                      <span className="font-bold text-slate-800 text-sm truncate block">
                        {cat.name}
                      </span>
                      {cat.isEnabled === false && (
                        <span className="text-[10px] font-semibold text-slate-500">Disabled</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditCategory(cat)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"
                      title="Edit category"
                      aria-label={`Edit category ${cat.name}`}
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({
                          id: cat.id,
                          entityType: 'Expense Category',
                          recordName: cat.name,
                          balanceImpactNote:
                            'Deleting a category removes it from future selection. Existing historical expenses retain their recorded names.',
                        })
                      }
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                      title="Delete category"
                      aria-label={`Delete category ${cat.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB: FAMILY WORKSPACE, ACCESS CONTROL (RBAC) & DEFAULT LANGUAGE */}
      {activeTab === 'familyLanguage' && (
        <div className="space-y-6">
          {/* Multi-User Family Workspace & 16-Section RBAC Matrix */}
          <div className="rounded-2xl aurora-glass-card p-5 sm:p-6 space-y-5 shadow-2xs">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#047857]" />
                  <h3 className="font-extrabold text-[#064E3B] text-base">
                    Family Workspace Mode &amp; Multi-User Access (RBAC)
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Keep finances private in Personal Mode, or switch to Family Mode to invite members and control view, add, edit, delete, settings &amp; access permissions across every section.
                </p>
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-[#E5E7EB] bg-[#FBF9F5] p-1">
                {(['personal', 'family'] as const).map((mode) => {
                  const activeMode = (db.settings.workspaceMode || 'personal') === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      disabled={!canManageWorkspaceAccess}
                      onClick={() =>
                        void runAdminSave(`Workspace mode (${mode})`, () =>
                          updateSettings({ workspaceMode: mode })
                        )
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition disabled:opacity-50 ${
                        activeMode
                          ? 'bg-[#047857] text-white shadow-2xs'
                          : 'text-[#064E3B] hover:bg-emerald-50'
                      }`}
                    >
                      {mode === 'personal' ? 'Personal Mode' : 'Family Mode'}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Workspace Switcher & Pending Invites For Signed-In User */}
            {accountMode === 'firebase_user' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-[#E5E7EB] bg-[#FBF9F5] p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#064E3B] flex items-center gap-1.5">
                      <ArrowRightLeft className="w-3.5 h-3.5 text-[#047857]" />
                      Active Workspace Context
                    </span>
                    <span className="text-[11px] font-bold text-[#047857]">
                      {activeWorkspaceOwnerUid && activeWorkspaceOwnerUid !== firebaseUser?.uid
                        ? userWorkspaceLink?.workspaceName || 'Shared Family Workspace'
                        : 'My Own Workspace'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void switchActiveWorkspace(null)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                        !activeWorkspaceOwnerUid || activeWorkspaceOwnerUid === firebaseUser?.uid
                          ? 'bg-[#064E3B] text-white border-[#064E3B]'
                          : 'bg-white text-[#064E3B] border-[#E5E7EB] hover:bg-emerald-50'
                      }`}
                    >
                      My Workspace
                    </button>
                    {userWorkspaceLink?.activeWorkspaceOwnerUid &&
                      userWorkspaceLink.activeWorkspaceOwnerUid !== firebaseUser?.uid && (
                        <button
                          type="button"
                          onClick={() =>
                            void switchActiveWorkspace(
                              userWorkspaceLink.activeWorkspaceOwnerUid!,
                              userWorkspaceLink.workspaceName,
                              userWorkspaceLink.role
                            )
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                            activeWorkspaceOwnerUid === userWorkspaceLink.activeWorkspaceOwnerUid
                              ? 'bg-[#064E3B] text-white border-[#064E3B]'
                              : 'bg-white text-[#064E3B] border-[#E5E7EB] hover:bg-emerald-50'
                          }`}
                        >
                          {userWorkspaceLink.workspaceName || 'Shared Family'} ({userWorkspaceLink.role || 'Member'})
                        </button>
                      )}
                  </div>
                </div>

                <div className="rounded-xl border border-[#E5E7EB] bg-[#FBF9F5] p-4 space-y-2">
                  <span className="text-xs font-extrabold text-[#064E3B] flex items-center gap-1.5">
                    <MailCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
                    Invitations For You ({pendingInvitesForMe.length})
                  </span>
                  {pendingInvitesForMe.length === 0 ? (
                    <p className="text-xs text-slate-500">No pending family workspace invitations.</p>
                  ) : (
                    <div className="space-y-2">
                      {pendingInvitesForMe.map((inv) => (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-[#064E3B] truncate">
                              {inv.ownerName ? `${inv.ownerName}'s Workspace` : 'Family Workspace'}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Role: {inv.role} · From {inv.ownerEmail || inv.ownerName}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await acceptPendingInvite(inv);
                              setPanelSaveFeedback(
                                res.success
                                  ? {
                                      type: 'success',
                                      text: `Joined ${inv.ownerName ? `${inv.ownerName}'s` : 'family'} workspace.`,
                                    }
                                  : { type: 'error', text: res.error || 'Could not accept invitation.' }
                              );
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#047857] text-white font-bold hover:bg-[#064E3B] shrink-0"
                          >
                            Accept &amp; Join
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Invite New Family Member */}
            {accountMode === 'firebase_user' && canManageWorkspaceAccess && (
              <form
                onSubmit={handleInviteWorkspaceMember}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-4 rounded-xl border border-[#E5E7EB] bg-[#FBF9F5]"
              >
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="Family member Google email"
                  className="sm:col-span-4 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs sm:text-sm focus:outline-none focus:border-[#047857]"
                />
                <input
                  type="text"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="Display name (optional)"
                  className="sm:col-span-3 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs sm:text-sm focus:outline-none focus:border-[#047857]"
                />
                <select
                  value={inviteRole}
                  onChange={(e) =>
                    setInviteRole(e.target.value as Exclude<FamilyWorkspaceRole, 'Owner'>)
                  }
                  aria-label="Invited family member role"
                  className="sm:col-span-2 rounded-xl border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-bold text-[#064E3B]"
                >
                  <option value="Family Admin">Family Admin</option>
                  <option value="Family Member">Family Member</option>
                  <option value="View Only">View Only</option>
                </select>
                <select
                  value={inviteExpiresDays}
                  onChange={(e) => setInviteExpiresDays(Number(e.target.value) || 7)}
                  aria-label="Invite expiry days"
                  className="sm:col-span-1 rounded-xl border border-[#E5E7EB] bg-white px-2 py-2 text-xs font-bold text-slate-700"
                >
                  <option value={7}>7d</option>
                  <option value={30}>30d</option>
                </select>
                <button
                  type="submit"
                  disabled={collabBusy}
                  className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#047857] hover:bg-[#064E3B] text-white text-xs font-bold disabled:opacity-50 transition"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{collabBusy ? 'Sending...' : 'Invite'}</span>
                </button>
              </form>
            )}

            {/* Sent Invites List */}
            {workspaceInvites.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-extrabold text-[#064E3B]">Sent Invitations</p>
                <div className="divide-y divide-[#E5E7EB] border border-[#E5E7EB] rounded-xl overflow-hidden">
                  {workspaceInvites.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs bg-white"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#111827] truncate">
                          {inv.invitedName ? `${inv.invitedName} (${inv.invitedEmail})` : inv.invitedEmail}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Role: {inv.role} · Status: {inv.status}
                        </p>
                      </div>
                      {canManageWorkspaceAccess && inv.status === 'pending' && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await revokeWorkspaceInviteById(inv.id);
                            setPanelSaveFeedback(
                              res.success
                                ? { type: 'success', text: `Revoked invite for ${inv.invitedEmail}.` }
                                : { type: 'error', text: res.error || 'Could not revoke invite.' }
                            );
                          }}
                          className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-bold hover:bg-rose-100"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Workspace Members & 16-Section × 6-Action Matrix */}
            {workspaceMembers.length > 0 && (
              <div className="space-y-3">
                <p className="text-xs font-extrabold text-[#064E3B]">
                  Workspace Members &amp; Granular Section Permissions ({workspaceMembers.length})
                </p>
                <div className="space-y-2.5">
                  {workspaceMembers.map((wm) => {
                    const isOwnerRow = wm.role === 'Owner';
                    const isExpanded = expandedMatrixUid === wm.uid;
                    const matrix = normalizePermissionsMatrix(wm.permissions, wm.role);
                    return (
                      <div
                        key={wm.uid}
                        className="rounded-xl border border-[#E5E7EB] bg-white overflow-hidden"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 bg-[#FBF9F5]">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#064E3B] truncate">
                              {wm.displayName || wm.email}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {wm.email} · {wm.role} {!wm.active ? '(Paused)' : ''}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {!isOwnerRow && canManageWorkspaceAccess && (
                              <>
                                <select
                                  value={wm.role}
                                  onChange={async (e) => {
                                    const nextRole = e.target.value as FamilyWorkspaceRole;
                                    const res = await updateWorkspaceMemberAccess(wm.uid, {
                                      role: nextRole,
                                      permissions: createRolePresetMatrix(nextRole),
                                    });
                                    setPanelSaveFeedback(
                                      res.success
                                        ? { type: 'success', text: `Applied ${nextRole} preset.` }
                                        : { type: 'error', text: res.error || 'Update failed.' }
                                    );
                                  }}
                                  aria-label={`Workspace role for ${wm.email}`}
                                  className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs font-bold text-[#064E3B]"
                                >
                                  <option value="Family Admin">Family Admin</option>
                                  <option value="Family Member">Family Member</option>
                                  <option value="View Only">View Only</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await updateWorkspaceMemberAccess(wm.uid, {
                                      active: !wm.active,
                                    });
                                    setPanelSaveFeedback(
                                      res.success
                                        ? { type: 'success', text: wm.active ? 'Member paused.' : 'Member reactivated.' }
                                        : { type: 'error', text: res.error || 'Update failed.' }
                                    );
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                    wm.active
                                      ? 'border-emerald-200 bg-emerald-50 text-[#047857]'
                                      : 'border-amber-200 bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  {wm.active ? 'Active' : 'Paused'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpandedMatrixUid(isExpanded ? null : wm.uid)}
                                  className="px-2.5 py-1 rounded-lg border border-[#E5E7EB] bg-white text-xs font-bold text-[#064E3B] hover:bg-emerald-50"
                                >
                                  {isExpanded ? 'Hide Matrix' : 'Section Matrix'}
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await removeWorkspaceMemberByUid(wm.uid);
                                    setPanelSaveFeedback(
                                      res.success
                                        ? { type: 'success', text: `Removed ${wm.email} from workspace.` }
                                        : { type: 'error', text: res.error || 'Remove failed.' }
                                    );
                                  }}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                  title="Remove member"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            {isOwnerRow && (
                              <span className="px-2.5 py-1 rounded-lg bg-[#064E3B] text-[#D4AF37] text-[11px] font-bold">
                                Workspace Owner (Full Access)
                              </span>
                            )}
                          </div>
                        </div>

                        {isExpanded && !isOwnerRow && (
                          <div className="overflow-x-auto border-t border-[#E5E7EB] p-3">
                            <table className="w-full text-left text-[11px]">
                              <thead>
                                <tr className="border-b border-[#E5E7EB] text-[#064E3B]">
                                  <th className="py-1.5 pr-3 font-extrabold">Section</th>
                                  {PERMISSION_ACTIONS.map((act) => (
                                    <th key={act.id} className="py-1.5 px-2 text-center font-extrabold">
                                      {act.label}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#E5E7EB]/60">
                                {APP_SECTIONS.map((sec) => (
                                  <tr key={sec.id} className="hover:bg-[#FBF9F5]">
                                    <td className="py-1.5 pr-3 font-semibold text-[#111827]">
                                      {sec.label}
                                    </td>
                                    {PERMISSION_ACTIONS.map((act) => (
                                      <td key={act.id} className="py-1.5 px-2 text-center">
                                        <input
                                          type="checkbox"
                                          checked={Boolean(matrix[sec.id]?.[act.id])}
                                          disabled={!canManageWorkspaceAccess}
                                          onChange={() =>
                                            void handleToggleWorkspaceCell(
                                              wm.uid,
                                              wm.role,
                                              wm.permissions,
                                              sec.id,
                                              act.id
                                            )
                                          }
                                          className="h-3.5 w-3.5 rounded border-[#E5E7EB] text-[#047857]"
                                          aria-label={`${wm.email} ${sec.label} ${act.label}`}
                                        />
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl aurora-glass-card p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-[#047857]" />
              <div>
                <h3 className="font-extrabold text-[#064E3B] text-base">
                  Family Member Profiles
                </h3>
                <p className="text-xs text-slate-500">
                  Tag who recorded each expense or income. Removing a profile keeps historical transaction names intact.
                </p>
              </div>
            </div>

            <form
              onSubmit={handleAddFamilyMember}
              className="flex flex-wrap items-center gap-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200"
            >
              <input
                type="text"
                value={newMemberName}
                onChange={(e) => setNewMemberName(e.target.value)}
                placeholder="Member name (e.g. Father, Mother)"
                required
                className="flex-1 min-w-[150px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm"
              />
              <input
                type="text"
                value={newMemberRole}
                onChange={(e) => setNewMemberRole(e.target.value)}
                placeholder="Role"
                className="w-32 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm"
              />
              <button
                type="submit"
                className="flex items-center gap-1 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" /> Add Member
              </button>
            </form>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {familyMembers.map((member) => {
                const isActive = (db.settings.activeMemberName || 'Family Admin') === member.name;
                const perms = resolveMemberPermissions(member);
                return (
                  <div
                    key={member.id}
                    className="p-3.5 space-y-2.5 bg-white hover:bg-slate-50/70"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-bold text-sm text-slate-800">{member.name}</p>
                        <p className="text-xs text-slate-500">{member.role || 'Family Member'}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <select
                          aria-label={`Role preset for ${member.name}`}
                          value={
                            String(member.role || '').toLowerCase().includes('viewer')
                              ? 'viewer'
                              : String(member.role || '').toLowerCase().includes('spouse')
                                ? 'spouse'
                                : String(member.role || '').toLowerCase().includes('account')
                                  ? 'accountant'
                                  : String(member.role || '').toLowerCase().includes('admin') || member.isPrimaryOwner
                                    ? 'admin'
                                    : 'member'
                          }
                          onChange={(e) => void handleApplyRolePreset(member.id, e.target.value)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700"
                        >
                          <option value="admin">Admin (Full)</option>
                          <option value="spouse">Spouse / Partner</option>
                          <option value="accountant">Accountant</option>
                          <option value="member">Member (Add Only)</option>
                          <option value="viewer">Viewer (Read Only)</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            void runAdminSave(`Active member "${member.name}"`, () =>
                              updateSettings({ activeMemberName: member.name })
                            )
                          }
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                            isActive
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {isActive ? 'Active Member' : 'Set Active'}
                        </button>
                        {familyMembers.length > 1 && (
                          <button
                            type="button"
                            onClick={() => void handleRemoveFamilyMember(member)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                            title={`Remove ${member.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-x-3 gap-y-1.5 pt-1 text-[11px] text-slate-600">
                      {(
                        [
                          { key: 'canAddRecords', label: 'Add' },
                          { key: 'canEditRecords', label: 'Edit' },
                          { key: 'canDeleteRecords', label: 'Delete' },
                          { key: 'canManageBankAccounts', label: 'Banks' },
                          { key: 'canManageBusiness', label: 'Business' },
                          { key: 'canViewReports', label: 'Reports' },
                          { key: 'canManageSettings', label: 'Settings' },
                          { key: 'canExportBackup', label: 'Backups' },
                        ] as Array<{ key: keyof FamilyMemberPermissions; label: string }>
                      ).map((p) => (
                        <label key={p.key} className="inline-flex items-center gap-1 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={Boolean(perms[p.key])}
                            onChange={() => void handleToggleMemberPermission(member.id, p.key)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                          />
                          <span>{p.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl aurora-glass-card p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Globe className="w-5 h-5 text-indigo-600" />
              <div>
                <h3 className="font-extrabold text-slate-800 text-base">
                  Default Workspace Language
                </h3>
                <p className="text-xs text-slate-500">
                  Choose the default language for navigation labels, dashboard KPIs, and filters.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {SUPPORTED_LANGUAGES.map((lang) => {
                const selected = (db.settings.language || 'en') === lang.code;
                return (
                  <label
                    key={lang.code}
                    className={`flex items-center justify-between p-3.5 rounded-xl border cursor-pointer transition ${
                      selected
                        ? 'border-indigo-500 bg-indigo-50/50'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-800">{lang.nativeLabel}</p>
                      <p className="text-xs text-slate-500">{lang.label}</p>
                    </div>
                    <input
                      type="radio"
                      name="defaultAppLanguage"
                      checked={selected}
                      onChange={() => void handleLanguageChange(lang.code)}
                      className="text-indigo-600"
                    />
                  </label>
                );
              })}
            </div>
          </div>
          </div>
        </div>
      )}

      {/* TAB: SIGNED-IN ACCOUNT (Background privacy & isolation remain active invisibly) */}
      {activeTab === 'security' && accountMode === 'firebase_user' && (
        <div className="rounded-2xl aurora-glass-card p-6 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#047857] to-[#0D9488] text-white flex items-center justify-center shadow-xs">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-900 text-base">
                  {firebaseUser?.displayName || firebaseUser?.email || 'TM Cashbook Account'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {firebaseUser?.email || 'Cloud Workspace'} · {db.settings.workspaceMode === 'family' ? 'Family Mode' : 'Personal Mode'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void logoutWorkspace()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-red-700 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out of This Device</span>
            </button>
          </div>
        </div>
      )}
      {activeTab === 'security' && accountMode !== 'firebase_user' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Change Password Card */}
          <div className="rounded-2xl aurora-glass-card p-6 shadow-2xs space-y-4">
            <div>
              <h3 className="font-extrabold text-slate-800 text-base">Change Admin Password</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Passwords are securely encrypted with salt and cryptographic scrypt hashing.
              </p>
            </div>

            {pwdMsg && (
              <div
                className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                  pwdMsg.type === 'success'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-red-50 text-red-800 border border-red-200'
                }`}
              >
                {pwdMsg.type === 'success' ? <Check className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
                <span>{pwdMsg.text}</span>
              </div>
            )}

            <form onSubmit={handlePasswordChange} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  New Password
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 4 characters"
                  minLength={4}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-type new password"
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow transition mt-2"
              >
                Update Password
              </button>
            </form>
          </div>

          {/* Auto-Lock Settings */}
          <div className="rounded-2xl aurora-glass-card p-6 shadow-2xs space-y-4">
            <div>
              <h3 className="font-extrabold text-slate-800 text-base">Automatic Lock Timeout</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Automatically lock the Admin controls after a period of device inactivity.
              </p>
            </div>

            <div className="space-y-2">
              {[
                { min: 5, label: '5 Minutes of inactivity' },
                { min: 15, label: '15 Minutes of inactivity (Default)' },
                { min: 30, label: '30 Minutes of inactivity' },
                { min: 0, label: 'Never auto-lock (Keep unlocked on this device)' },
              ].map((opt) => (
                <label
                  key={opt.min}
                  className="flex items-center justify-between p-3 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer transition"
                >
                  <span className="text-xs font-bold text-slate-700">{opt.label}</span>
                  <input
                    type="radio"
                    name="autolock"
                    checked={db.settings.autoLockMinutes === opt.min}
                    onChange={() => handleAutoLockChange(opt.min)}
                    className="text-emerald-600"
                  />
                </label>
              ))}
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-100 text-xs text-slate-500 space-y-1">
              <p className="font-bold text-slate-700">Security Keyword Recovery:</p>
              <p>
                Password recovery uses your private family security keyword hash stored securely on the server. Keep your keyword private and never share it with unauthorized users.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: GOOGLE DRIVE BACKUP, OFFLINE SYNC & VERIFIED RESTORE */}
      {activeTab === 'backup' && (
        <div className="space-y-6">
          {accountMode === 'admin' && isAdmin && (
            <div
              data-testid="admin-cloud-persistence-panel"
              className="rounded-2xl aurora-glass-card border-indigo-200 p-5 sm:p-6 shadow-2xs space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 rounded-lg bg-indigo-50 text-indigo-600">
                      <Cloud className="w-4 h-4" />
                    </span>
                    <h3 className="font-extrabold text-slate-900 text-base">
                      Admin Cloud Persistence (Free Firestore Sync)
                    </h3>
                  </div>
                  <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
                    Preserves Workspace Admin financial records, credentials, user login activity, branding, and receipt attachments in isolated Firestore storage (<code className="text-[11px] bg-slate-100 px-1 rounded">/adminWorkspaces/&#123;uid&#125;/</code>) across Render Free restarts without affecting customer <code className="text-[11px] bg-slate-100 px-1 rounded">/users/</code> data.
                  </p>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                    adminCloudSyncState === 'synced'
                      ? 'bg-emerald-100 text-emerald-800'
                      : adminCloudSyncState === 'syncing' || adminCloudSyncState === 'hydrating'
                        ? 'bg-indigo-100 text-indigo-800'
                        : adminCloudSyncState === 'error' || adminCloudSyncState === 'conflict'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {(adminCloudSyncState === 'syncing' || adminCloudSyncState === 'hydrating') && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  {adminCloudSyncState === 'synced' && <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>
                    {adminCloudSyncState === 'synced'
                      ? 'Cloud Synced'
                      : adminCloudSyncState === 'syncing'
                        ? 'Syncing to Firestore...'
                        : adminCloudSyncState === 'hydrating'
                          ? 'Restoring from Firestore...'
                          : adminCloudSyncState === 'conflict'
                            ? 'Revision Conflict'
                            : adminCloudSyncState === 'error'
                              ? 'Sync Error'
                              : adminCloudUser
                                ? adminCloudInitialized
                                  ? 'Connected'
                                  : 'Ready for Initial Migration'
                                : 'Not Connected'}
                  </span>
                </span>
              </div>

              {(adminCloudBanner || adminCloudError) && (
                <div
                  className={`p-3 rounded-xl text-xs font-semibold flex items-start gap-2 ${
                    adminCloudBanner?.type === 'success' && !adminCloudError
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-red-50 text-red-800 border border-red-200'
                  }`}
                >
                  {adminCloudBanner?.type === 'success' && !adminCloudError ? (
                    <Check className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <span>{adminCloudError || adminCloudBanner?.text}</span>
                </div>
              )}

              {serverNeedsCloudHydration && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-medium text-amber-900">
                  Server detected an uninitialized disk container. Restoring from Firestore is recommended before overwriting cloud data.
                </div>
              )}

              {!adminCloudUser ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="text-xs text-slate-600 space-y-0.5">
                    <p className="font-bold text-slate-800">Link Authorized Admin Google Account</p>
                    <p>Only the whitelisted Admin Google account can access isolated Admin Firestore collections.</p>
                  </div>
                  <button
                    type="button"
                    disabled={adminCloudBusy !== null}
                    onClick={async () => {
                      setAdminCloudBusy('connect');
                      setAdminCloudBanner(null);
                      const res = await connectAdminCloudSync(false);
                      setAdminCloudBusy(null);
                      if (res.success && !res.redirectStarted) {
                        setAdminCloudBanner({
                          type: 'success',
                          text: 'Authorized Admin Google account connected. Review status below before running initial migration if needed.',
                        });
                      } else if (!res.success) {
                        setAdminCloudBanner({
                          type: 'error',
                          text: res.error || 'Failed to connect authorized Google account.',
                        });
                      }
                    }}
                    data-testid="connect-admin-cloud-btn"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50 transition"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    <span>
                      {adminCloudBusy === 'connect'
                        ? 'Connecting Google...'
                        : 'Connect Authorized Admin Google'}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-0.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Linked Admin Account
                      </p>
                      <p className="font-bold text-slate-800 truncate">{adminCloudUser.email}</p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-0.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Last Synced (IST)
                      </p>
                      <p className="font-bold text-slate-800">
                        {adminCloudLastSyncedAt
                          ? formatISTDateTimeDisplay(adminCloudLastSyncedAt)
                          : 'Not yet synced'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-0.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Cloud Revision
                      </p>
                      <p className="font-bold text-slate-800">
                        {adminCloudInitialized && adminCloudSyncRevision
                          ? `Rev #${adminCloudSyncRevision}`
                          : 'Not initialized in Firestore'}
                      </p>
                    </div>
                  </div>

                  {adminCloudSkippedFiles.length > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-1">
                      <p className="font-bold">
                        {adminCloudSkippedFiles.length} attachment(s) exceed Firestore 400 KB doc limit:
                      </p>
                      <p className="text-[11px] break-all">
                        {adminCloudSkippedFiles.join(', ')} (keep these backed up via Google Drive ZIP above).
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={adminCloudBusy !== null || adminCloudSyncState === 'syncing'}
                      onClick={async () => {
                        setAdminCloudBusy('sync');
                        setAdminCloudBanner(null);
                        const res = await syncAdminWorkspaceToCloudNow({
                          force: adminCloudSyncState === 'conflict',
                        });
                        setAdminCloudBusy(null);
                        if (res.success) {
                          setAdminCloudBanner({
                            type: 'success',
                            text: 'Workspace Admin snapshot synced cleanly to Firestore.',
                          });
                        } else {
                          setAdminCloudBanner({
                            type: 'error',
                            text: res.error || 'Sync to Firestore failed.',
                          });
                        }
                      }}
                      data-testid="sync-admin-cloud-now-btn"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50 transition"
                    >
                      <UploadCloud className="w-3.5 h-3.5" />
                      <span>
                        {adminCloudBusy === 'sync'
                          ? 'Syncing...'
                          : adminCloudInitialized
                            ? 'Sync Admin Data to Firestore Now'
                            : 'Sync Existing Admin Data to Firestore Now'}
                      </span>
                    </button>

                    {!confirmCloudRestore ? (
                      <button
                        type="button"
                        disabled={adminCloudBusy !== null || !adminCloudInitialized}
                        onClick={() => setConfirmCloudRestore(true)}
                        data-testid="request-restore-admin-cloud-btn"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white hover:bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-700 disabled:opacity-50 transition"
                      >
                        <DownloadCloud className="w-3.5 h-3.5" />
                        <span>Restore Admin Workspace from Firestore</span>
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5">
                        <span className="text-[11px] font-bold text-amber-950">
                          Replace current server state with Firestore snapshot?
                        </span>
                        <button
                          type="button"
                          disabled={adminCloudBusy !== null}
                          onClick={async () => {
                            setAdminCloudBusy('restore');
                            setAdminCloudBanner(null);
                            const res = await restoreAdminWorkspaceFromCloud({ force: true });
                            setAdminCloudBusy(null);
                            setConfirmCloudRestore(false);
                            if (res.success) {
                              setAdminCloudBanner({
                                type: 'success',
                                text: 'Server state restored from Firestore (a pre-restore local backup was created first).',
                              });
                            } else {
                              setAdminCloudBanner({
                                type: 'error',
                                text: res.error || 'Failed to restore from Firestore.',
                              });
                            }
                          }}
                          data-testid="confirm-restore-admin-cloud-btn"
                          className="rounded-lg bg-amber-600 hover:bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white"
                        >
                          {adminCloudBusy === 'restore' ? 'Restoring...' : 'Confirm Restore'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCloudRestore(false)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={adminCloudBusy !== null}
                      onClick={() => void disconnectAdminCloudSync()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3.5 py-2 text-xs font-bold text-slate-600 ml-auto transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Disconnect Cloud Sync</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <Suspense fallback={<AdminPanelFallback />}>
            <DriveBackupSyncPanel />
          </Suspense>
        </div>
      )}

      {/* TAB 6: AUDIT TRAIL (Section 18) */}
      {activeTab === 'audit' && (
        <div className="rounded-2xl aurora-glass-card p-6 shadow-2xs space-y-4">
          <div>
            <h3 className="font-extrabold text-slate-800 text-base">System Audit Trail</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Chronological log of changes, logins, updates, and financial actions.
            </p>
          </div>

          <div className="border border-slate-100 rounded-xl divide-y divide-slate-100 max-h-[500px] overflow-y-auto">
            {(db.auditLogs || []).map((log) => (
              <div key={log.id} className="p-3 text-xs flex items-start justify-between gap-3 hover:bg-slate-50">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                        log.action === 'create'
                          ? 'bg-emerald-100 text-emerald-700'
                          : log.action === 'delete'
                          ? 'bg-red-100 text-red-700'
                          : log.action === 'auth'
                          ? 'bg-blue-100 text-blue-700'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {log.action}
                    </span>
                    <strong className="text-slate-800">{log.entity}</strong>
                  </div>
                  <p className="text-slate-600 mt-0.5">{log.details}</p>
                </div>
                <div className="text-right shrink-0 text-[10px] text-slate-400">
                  <p>{formatISTDateTimeDisplay(log.timestamp)}</p>
                  <p className="font-semibold text-slate-500">by {log.user}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 7: ADMIN-ONLY USER LOGIN ACTIVITY */}
      {activeTab === 'userActivity' && accountMode === 'admin' && isAdmin && (
        <Suspense fallback={<AdminPanelFallback />}>
          <UserLoginActivityPanel />
        </Suspense>
      )}

      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={async (id, pwd) => {
          const res = await deleteCategory(id, pwd);
          if (res.success) {
            setPanelSaveFeedback({
              type: 'success',
              text:
                accountMode === 'firebase_user'
                  ? 'Category deleted permanently from Firebase Cloud Firestore.'
                  : adminCloudUser && !serverNeedsCloudHydration
                    ? 'Category deleted from server database & synced to Firebase Cloud.'
                    : 'Category deleted from server database.',
            });
          } else if (res.error) {
            setPanelSaveFeedback({ type: 'error', text: res.error });
          }
          return res;
        }}
      />

      <ReferFriendModal isOpen={referModalOpen} onClose={() => setReferModalOpen(false)} />
    </div>
  );
};
