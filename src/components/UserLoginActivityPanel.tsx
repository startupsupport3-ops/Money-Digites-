import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import {
  AdminUsageDailyActivePoint,
  AdminUsageLiveSummaryResponse,
  executeAdminBackupRetentionCleanup,
  fetchAdminBackupControlCenter,
  fetchAdminUsageTrackingSummary,
  fetchAdminUserActivityReport,
  mergeAdminCloudActivityToServer,
  restoreAdminUsageTrackingFromDrive,
  syncAdminUsageTrackingToDrive,
  updateAdminActivityConfig,
} from '../utils/activityTrackerClient';
import { loadCustomerActivitySessionsFromFirestore } from '../services/adminFirestoreDb';
import {
  CustomerActivitySortBy,
  HistoryDatePreset,
  LoginHistoryRow,
  UsageCalendarMode,
  UserActivityDashboardResponse,
  UserLoginDetailsRow,
  createDefaultUsageLimitConfig,
  formatDurationHuman,
} from '../utils/userActivity';
import {
  formatISTDateLabel,
  formatISTDateTimeDisplay,
  getISTDateString,
  getISTYearMonth,
} from '../utils/dateIST';
import { getISTWeekRange, shiftISTDate } from '../utils/dashboardFilters';
import {
  buildExcelWorkbookXml,
  buildSafeCsvContent,
  exportMasterAdminActivityPdf,
  triggerTextFileDownload,
} from '../utils/exportHelpers';
import { CalendarDateModal } from './CalendarDateModal';
import { UsageLimitModal } from './masterAdmin/UsageLimitModal';
import { UsageCalendarSection } from './masterAdmin/UsageCalendarSection';
import { UsageChartsSection } from './masterAdmin/UsageChartsSection';
import { CustomerUsageProfileModal } from './masterAdmin/CustomerUsageProfileModal';
import { BackupControlCenterSection } from './masterAdmin/BackupControlCenterSection';
import type {
  AdminBackupControlCenterResponse,
  BackupCleanupPreviewResponse,
} from '../types/finance';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowUpDown,
  BarChart3,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Cloud,
  CloudOff,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  Laptop,
  Loader2,
  LogIn,
  Monitor,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sliders,
  SlidersHorizontal,
  Smartphone,
  Tablet,
  Timer,
  Upload,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from 'lucide-react';

interface UserLoginActivityPanelProps {
  isMasterAdminView?: boolean;
}

type PanelViewTab = 'overview' | 'calendar' | 'analytics' | 'backups';
type CustomerStatusFilter =
  | 'all'
  | 'active_now'
  | 'not_recent'
  | 'Within limit'
  | 'Near limit'
  | 'Limit reached';

const DATE_PRESETS: Array<{ id: HistoryDatePreset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'this_week', label: 'This Week' },
  { id: 'last_7_days', label: 'Last 7 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_30_days', label: 'Last 30 Days' },
  { id: 'custom', label: 'Custom Range' },
  { id: 'all', label: 'All' },
];

const SORT_OPTIONS: Array<{ id: CustomerActivitySortBy; label: string }> = [
  { id: 'status', label: 'Active / Online First' },
  { id: 'latest_login', label: 'Latest Login' },
  { id: 'name', label: 'Customer Name (A–Z)' },
  { id: 'highest_usage', label: 'Highest Usage' },
  { id: 'lowest_usage', label: 'Lowest Usage' },
  { id: 'active_days', label: 'Most Active Days' },
];

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return getISTYearMonth();
  const year = parseInt(match[1], 10);
  const monthIdx = parseInt(match[2], 10) - 1;
  const d = new Date(Date.UTC(year, monthIdx + deltaMonths, 1));
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export const UserLoginActivityPanel: React.FC<UserLoginActivityPanelProps> = ({
  isMasterAdminView = false,
}) => {
  const { accountMode, isAdmin, getAdminAuthToken, adminCloudUser } = useFinance();

  const todayIST = getISTDateString();
  const currentMonthIST = getISTYearMonth();
  const currentYearIST = currentMonthIST.slice(0, 4);
  const currentWeekStart = getISTWeekRange(todayIST).fromDate;

  const [panelTab, setPanelTab] = useState<PanelViewTab>('overview');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState<CustomerActivitySortBy>('status');
  const [statusFilter, setStatusFilter] = useState<CustomerStatusFilter>('all');

  const [weekStart, setWeekStart] = useState<string>(currentWeekStart);
  const [monthKey, setMonthKey] = useState<string>(currentMonthIST);
  const [yearKey, setYearKey] = useState<string>(currentYearIST);
  const [calendarMode, setCalendarMode] = useState<UsageCalendarMode>('month');

  const [selectedUid, setSelectedUid] = useState<string>('');
  const [dailyFilterMonth, setDailyFilterMonth] = useState<string>('all');

  const [datePreset, setDatePreset] = useState<HistoryDatePreset>('last_7_days');
  const [fromDate, setFromDate] = useState(() => shiftISTDate(todayIST, -6));
  const [toDate, setToDate] = useState(() => todayIST);
  const [calendarTarget, setCalendarTarget] = useState<'from' | 'to' | null>(null);

  const [userPage, setUserPage] = useState<number>(1);
  const [userPageSize, setUserPageSize] = useState<number>(25);
  const [page, setPage] = useState<number>(1);
  const pageSize = 25;

  const [report, setReport] = useState<UserActivityDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingTimeout, setSavingTimeout] = useState(false);

  const [limitModalState, setLimitModalState] = useState<{
    mode: 'global' | 'customer';
    customer?: UserLoginDetailsRow | null;
  } | null>(null);

  const [profileUid, setProfileUid] = useState<string | null>(null);
  const [profileCustomerOverride, setProfileCustomerOverride] =
    useState<UserLoginDetailsRow | null>(null);
  const [profileSessions, setProfileSessions] = useState<LoginHistoryRow[]>([]);
  const [profileLoading, setProfileLoading] = useState(false);

  const [backupControl, setBackupControl] = useState<AdminBackupControlCenterResponse | null>(null);
  const [backupControlLoading, setBackupControlLoading] = useState(false);
  const [backupControlError, setBackupControlError] = useState<string | null>(null);
  const [backupCleanupBusy, setBackupCleanupBusy] = useState(false);

  const [usageSummary, setUsageSummary] = useState<AdminUsageLiveSummaryResponse | null>(null);
  const [usageSyncing, setUsageSyncing] = useState(false);
  const [usageRestoring, setUsageRestoring] = useState(false);
  const [usageActionNotice, setUsageActionNotice] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [hoveredDauPoint, setHoveredDauPoint] = useState<AdminUsageDailyActivePoint | null>(null);
  const [recentLoginsLimit, setRecentLoginsLimit] = useState<15 | 50 | 100>(15);

  // Strict client guard: never mount or fetch for regular users
  const authorized = accountMode === 'admin' && isAdmin;

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
      setUserPage(1);
    }, 220);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadActivity = useCallback(
    async (options?: { syncCloudFirst?: boolean; silent?: boolean }) => {
      if (!authorized) return;
      if (!options?.silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const adminToken = getAdminAuthToken();
        if (options?.syncCloudFirst && adminCloudUser && navigator.onLine) {
          const cloudStore = await loadCustomerActivitySessionsFromFirestore().catch(() => null);
          if (cloudStore && cloudStore.sessions.length > 0) {
            await mergeAdminCloudActivityToServer({ adminToken, cloudStore });
          }
        }

        const [data, liveUsage] = await Promise.all([
          fetchAdminUserActivityReport({
            adminToken,
            search: debouncedSearch,
            datePreset,
            fromDate: datePreset === 'custom' ? fromDate : undefined,
            toDate: datePreset === 'custom' ? toDate : undefined,
            weekStart,
            monthKey,
            yearKey,
            calendarMode,
            sortBy,
            uid: selectedUid || undefined,
            page,
            pageSize,
            userPage,
            userPageSize,
          }),
          fetchAdminUsageTrackingSummary({ adminToken, limit: 100 }).catch(() => null),
        ]);
        setReport(data);
        if (liveUsage) {
          setUsageSummary(liveUsage);
        }
      } catch (err: any) {
        if (!options?.silent) {
          setError(err?.message || 'Unable to load User Login Activity right now.');
        }
      } finally {
        if (!options?.silent) {
          setLoading(false);
        }
      }
    },
    [
      authorized,
      getAdminAuthToken,
      adminCloudUser,
      debouncedSearch,
      datePreset,
      fromDate,
      toDate,
      weekStart,
      monthKey,
      yearKey,
      calendarMode,
      sortBy,
      selectedUid,
      page,
      userPage,
      userPageSize,
    ]
  );

  useEffect(() => {
    void loadActivity({ syncCloudFirst: Boolean(adminCloudUser) });
  }, [loadActivity, adminCloudUser]);

  // 30-second live auto-refresh while panel is visible in Workspace / Master Admin
  useEffect(() => {
    if (!authorized) return;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void loadActivity({ syncCloudFirst: false, silent: true });
    }, 30_000);
    return () => clearInterval(timer);
  }, [authorized, loadActivity]);

  const loadBackupControlCenter = useCallback(async () => {
    if (!authorized) return;
    setBackupControlLoading(true);
    setBackupControlError(null);
    try {
      const res = await fetchAdminBackupControlCenter({
        adminToken: getAdminAuthToken(),
      });
      setBackupControl(res);
    } catch (err: any) {
      setBackupControlError(err?.message || 'Unable to load Backup Control Center.');
    } finally {
      setBackupControlLoading(false);
    }
  }, [authorized, getAdminAuthToken]);

  useEffect(() => {
    if (authorized && panelTab === 'backups') {
      void loadBackupControlCenter();
    }
  }, [authorized, panelTab, loadBackupControlCenter]);

  const handleRunBackupCleanup = useCallback(
    async (preview: BackupCleanupPreviewResponse) => {
      if (!authorized || backupCleanupBusy) return;
      setBackupCleanupBusy(true);
      setBackupControlError(null);
      try {
        await executeAdminBackupRetentionCleanup({
          adminToken: getAdminAuthToken(),
          keepCount: preview.retentionKeepCount,
          fileNames: preview.candidates.map((c) => c.name),
        });
        await loadBackupControlCenter();
      } catch (err: any) {
        setBackupControlError(err?.message || 'Failed to clean stale local backup artifacts.');
      } finally {
        setBackupCleanupBusy(false);
      }
    },
    [authorized, backupCleanupBusy, getAdminAuthToken, loadBackupControlCenter]
  );

  const handleSyncUsageToDrive = useCallback(async () => {
    if (!authorized || usageSyncing) return;
    setUsageSyncing(true);
    setUsageActionNotice(null);
    try {
      const res = await syncAdminUsageTrackingToDrive({
        adminToken: getAdminAuthToken(),
      });
      if (res.summary) {
        setUsageSummary(res.summary);
      }
      if (res.ok) {
        setUsageActionNotice({
          tone: 'success',
          text: `Saved usage_log.json to Google Drive (${res.status?.folderName || 'TM Cash Flow Admin'}).`,
        });
      } else {
        setUsageActionNotice({
          tone: 'error',
          text: res.error || 'Could not save usage_log.json to Google Drive.',
        });
      }
    } catch (err: any) {
      setUsageActionNotice({
        tone: 'error',
        text: err?.message || 'Could not save usage_log.json to Google Drive.',
      });
    } finally {
      setUsageSyncing(false);
    }
  }, [authorized, usageSyncing, getAdminAuthToken]);

  const handleRestoreUsageFromDrive = useCallback(async () => {
    if (!authorized || usageRestoring) return;
    setUsageRestoring(true);
    setUsageActionNotice(null);
    try {
      const res = await restoreAdminUsageTrackingFromDrive({
        adminToken: getAdminAuthToken(),
      });
      if (res.summary) {
        setUsageSummary(res.summary);
      }
      if (res.restored) {
        setUsageActionNotice({
          tone: 'success',
          text:
            res.summary?.driveSync?.startupRestoreMessage ||
            'Restored latest usage_log.json totals from Google Drive.',
        });
        await loadActivity({ syncCloudFirst: false, silent: true });
      } else {
        setUsageActionNotice({
          tone: 'error',
          text: res.error || 'Could not restore usage_log.json from Google Drive.',
        });
      }
    } catch (err: any) {
      setUsageActionNotice({
        tone: 'error',
        text: err?.message || 'Could not restore usage_log.json from Google Drive.',
      });
    } finally {
      setUsageRestoring(false);
    }
  }, [authorized, usageRestoring, getAdminAuthToken, loadActivity]);

  const openCustomerProfile = useCallback(
    async (uid: string) => {
      if (!authorized || !uid) return;
      setProfileUid(uid);
      const localMatch = report?.users.find((u) => u.uid === uid) || null;
      setProfileCustomerOverride(localMatch);
      setProfileLoading(true);
      try {
        const res = await fetchAdminUserActivityReport({
          adminToken: getAdminAuthToken(),
          uid,
          datePreset: 'all',
          weekStart,
          monthKey,
          yearKey,
          page: 1,
          pageSize: 100,
          userPage: 1,
          userPageSize: 100,
        });
        const matched = res.users.find((u) => u.uid === uid) || localMatch;
        setProfileCustomerOverride(matched);
        setProfileSessions(res.history || []);
      } catch {
        setProfileSessions([]);
      } finally {
        setProfileLoading(false);
      }
    },
    [authorized, getAdminAuthToken, report?.users, weekStart, monthKey, yearKey]
  );

  const handleIdleTimeoutChange = async (minutes: number) => {
    if (!authorized || savingTimeout) return;
    setSavingTimeout(true);
    setError(null);
    try {
      const res = await updateAdminActivityConfig({
        adminToken: getAdminAuthToken(),
        idleTimeoutMinutes: minutes,
      });
      if (!res.ok) {
        setError(res.error || 'Unable to update inactivity timeout.');
        return;
      }
      await loadActivity({ syncCloudFirst: false });
    } finally {
      setSavingTimeout(false);
    }
  };

  const filteredUsers = useMemo(() => {
    const list = report?.users || [];
    if (statusFilter === 'all') return list;
    if (statusFilter === 'active_now') return list.filter((u) => u.status === 'Active');
    if (statusFilter === 'not_recent') return list.filter((u) => u.notLoggedInRecently);
    return list.filter((u) => u.limitInfo?.limitStatus === statusFilter);
  }, [report?.users, statusFilter]);

  const handleExportCsv = () => {
    if (!report || !authorized) return;
    const headers = [
      'Customer Name',
      'Email',
      'Verified',
      'Login Method',
      'Registered Date (IST)',
      'Status',
      'Limit Status',
      'Daily Limit (mins)',
      'Weekly Limit (mins)',
      'Monthly Limit (mins)',
      'Today Usage',
      'Week Usage',
      'Month Usage',
      'Total Usage',
      'Total Sessions',
      'Active Days',
      'Devices Count',
      'Devices Used',
      'DB Records',
      'Backup Status',
      'Last Active (IST)',
    ];
    const rows = filteredUsers.map((u) => [
      u.userName,
      u.email || '',
      u.emailVerified ? 'Verified' : 'Unverified',
      u.loginMethod,
      u.registeredDateIST,
      u.status,
      u.limitInfo.limitStatus,
      u.limitInfo.effectiveDailyMinutes ?? 'None',
      u.limitInfo.effectiveWeeklyMinutes ?? 'None',
      u.limitInfo.effectiveMonthlyMinutes ?? 'None',
      formatDurationHuman(u.todayUsageSeconds),
      formatDurationHuman(u.weekUsageSeconds),
      formatDurationHuman(u.monthUsageSeconds),
      formatDurationHuman(u.totalUsageSeconds),
      u.totalLogins,
      u.totalActiveDays,
      u.deviceCount,
      (u.usedDevices || []).join(' | '),
      u.dbRecordCount ?? '—',
      u.backupStatusLabel,
      u.lastActiveAt ? formatISTDateTimeDisplay(u.lastActiveAt) : 'Never',
    ]);
    const csv = buildSafeCsvContent(headers, rows);
    triggerTextFileDownload(
      csv,
      `kutumba-customer-usage-${todayIST}.csv`,
      'text/csv;charset=utf-8;'
    );
  };

  const handleExportExcel = () => {
    if (!report || !authorized) return;
    const xls = buildExcelWorkbookXml([
      {
        name: 'Registrations Summary',
        headers: ['Metric', 'Value'],
        rows: [
          ['Total Registered Customers', report.summary.totalRegisteredUsers],
          ['Registered Today (IST)', report.summary.newRegistrationsToday],
          ['Registered This Week (IST)', report.summary.newRegistrationsThisWeek],
          ['Registered This Month (IST)', report.summary.newRegistrationsThisMonth],
          ['Verified Accounts', report.summary.verifiedUsersCount],
          ['Unverified Accounts', report.summary.unverifiedUsersCount],
          ['Total Unique Devices', report.summary.totalUniqueDevices],
          ['Currently Active Devices', report.summary.currentlyActiveDevices],
        ],
      },
      {
        name: 'Customers Usage',
        headers: [
          'Customer Name',
          'Email',
          'Verified',
          'Method',
          'Registered IST',
          'Status',
          'Limit Status',
          'Daily Limit (m)',
          'Weekly Limit (m)',
          'Monthly Limit (m)',
          'Today (mins)',
          'Week (mins)',
          'Month (mins)',
          'Lifetime (mins)',
          'Sessions',
          'Active Days',
          'Device Count',
          'Devices Used',
          'DB Records',
          'Backup Status',
        ],
        rows: filteredUsers.map((u) => [
          u.userName,
          u.email || '',
          u.emailVerified ? 'Verified' : 'Unverified',
          u.loginMethod,
          u.registeredDateIST,
          u.status,
          u.limitInfo.limitStatus,
          u.limitInfo.effectiveDailyMinutes ?? '',
          u.limitInfo.effectiveWeeklyMinutes ?? '',
          u.limitInfo.effectiveMonthlyMinutes ?? '',
          Math.round(u.todayUsageSeconds / 60),
          Math.round(u.weekUsageSeconds / 60),
          Math.round(u.monthUsageSeconds / 60),
          Math.round(u.totalUsageSeconds / 60),
          u.totalLogins,
          u.totalActiveDays,
          u.deviceCount,
          (u.usedDevices || []).join(', '),
          u.dbRecordCount ?? '',
          u.backupStatusLabel,
        ]),
      },
      {
        name: 'Device Monitoring',
        headers: [
          'Device / Browser',
          'Type',
          'Browser',
          'OS',
          'Unique Users',
          'Total Sessions',
          'Active Sessions',
          'Total Minutes',
          'Last Seen (IST)',
        ],
        rows: (report.deviceMonitoring || []).map((d) => [
          d.deviceLabel,
          d.deviceType,
          d.browserName || '—',
          d.osName || '—',
          d.uniqueUsersCount,
          d.totalSessions,
          d.activeSessions,
          Math.round(d.totalUsageSeconds / 60),
          formatISTDateTimeDisplay(d.lastSeenAt),
        ]),
      },
      {
        name: 'Calendar Daily',
        headers: ['Date (IST)', 'Weekday', 'Unique Customers', 'Sessions', 'Total Minutes'],
        rows: report.calendarData.monthDays.map((d) => [
          d.dateIST,
          d.weekdayShort,
          d.uniqueActiveUsersCount,
          d.totalSessions,
          Math.round(d.totalUsageSeconds / 60),
        ]),
      },
      {
        name: 'Session Logs',
        headers: [
          'Customer',
          'Email',
          'Date (IST)',
          'Login Time',
          'Logout Time',
          'Duration',
          'Source',
          'Device',
          'Method',
          'Status',
        ],
        rows: report.history.map((h) => [
          h.userName,
          h.email || '',
          h.loginDateIST,
          formatISTDateTimeDisplay(h.loginAt),
          h.logoutAt ? formatISTDateTimeDisplay(h.logoutAt) : h.sessionStatus,
          formatDurationHuman(h.durationSeconds),
          h.durationSource,
          h.deviceLabel || h.deviceType,
          h.loginMethod,
          h.sessionStatus,
        ]),
      },
    ]);
    triggerTextFileDownload(
      xls,
      `tm-cashbook-master-admin-usage-${todayIST}.xls`,
      'application/vnd.ms-excel'
    );
  };

  const handleExportPdf = () => {
    if (!report || !authorized) return;
    exportMasterAdminActivityPdf({
      title: 'TM Cashbook – Master Admin Activity & Usage Report',
      generatedAtLabel: formatISTDateTimeDisplay(report.generatedAt),
      filterLabel: `${report.appliedFilters.fromDate} to ${report.appliedFilters.toDate}`,
      summaryLines: [
        `Registered Users: ${report.summary.totalRegisteredUsers} (Today: ${report.summary.newRegistrationsToday}, This Week: ${report.summary.newRegistrationsThisWeek}, This Month: ${report.summary.newRegistrationsThisMonth})`,
        `Verification Breakdown: ${report.summary.verifiedUsersCount} Verified, ${report.summary.unverifiedUsersCount} Unverified`,
        `Online Status: ${report.summary.currentlyActiveUsers} Active Now, ${report.summary.offlineUsers} Offline (${report.summary.notLoggedInRecentlyUsers} inactive 7d+)`,
        `Devices Monitored: ${report.summary.totalUniqueDevices} Total Devices (${report.summary.currentlyActiveDevices} Active Now)`,
        `Total Sessions: ${report.summary.totalLoginSessions} | Usage Today: ${formatDurationHuman(report.summary.totalTodayUsageSeconds)} | Month: ${formatDurationHuman(report.summary.totalMonthUsageSeconds)}`,
      ],
      customerRows: filteredUsers.map((u) => ({
        name: u.userName,
        email: u.email || '—',
        verified: u.emailVerified ? 'Verified' : 'Unverified',
        method: u.loginMethod,
        status: `${u.status} (${u.totalLogins} logins)`,
        usageSummary: `${formatDurationHuman(u.todayUsageSeconds)} today / ${formatDurationHuman(u.totalUsageSeconds)} total`,
        devicesSummary: `${u.deviceCount} device(s)`,
        backupStatus: u.backupStatusLabel,
      })),
      deviceRows: (report.deviceMonitoring || []).map((d) => ({
        deviceLabel: d.deviceLabel,
        type: d.deviceType,
        usersCount: d.uniqueUsersCount,
        sessionsCount: d.totalSessions,
        activeSessions: d.activeSessions,
        lastSeen: formatISTDateTimeDisplay(d.lastSeenAt),
      })),
      fileName: `kutumba-master-admin-report-${todayIST}.pdf`,
    });
  };

  if (!authorized) {
    return null;
  }

  const summary = report?.summary || {
    totalRegisteredUsers: 0,
    newRegistrationsToday: 0,
    newRegistrationsThisWeek: 0,
    newRegistrationsThisMonth: 0,
    verifiedUsersCount: 0,
    unverifiedUsersCount: 0,
    totalLoginUsers: 0,
    currentlyActiveUsers: 0,
    offlineUsers: 0,
    notLoggedInRecentlyUsers: 0,
    todaysActiveCustomers: 0,
    todaysLogins: 0,
    totalLoginSessions: 0,
    averageUsageSeconds: 0,
    totalTodayUsageSeconds: 0,
    totalYesterdayUsageSeconds: 0,
    totalWeekUsageSeconds: 0,
    totalWeekSessions: 0,
    totalMonthUsageSeconds: 0,
    totalMonthSessions: 0,
    limitReachedUsersCount: 0,
    nearLimitUsersCount: 0,
    totalUniqueDevices: 0,
    currentlyActiveDevices: 0,
  };

  const selectedCustomer: UserLoginDetailsRow | null = selectedUid
    ? report?.users.find((u) => u.uid === selectedUid) || null
    : null;

  const activeProfileCustomer =
    profileUid
      ? report?.users.find((u) => u.uid === profileUid) || profileCustomerOverride
      : null;

  const renderMethodBadge = (method: string) => {
    if (method === 'Google') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#EEF3F0] text-[#087F5B] border border-[#087F5B]/20">
          Google
        </span>
      );
    }
    if (method === 'Admin') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#FDF8EC] text-[#8C6D23] border border-[#D6B46A]/50">
          Admin
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-100 text-[#173B32] border border-[#E3EAE5]">
        Email
      </span>
    );
  };

  const renderLimitBadge = (u: UserLoginDetailsRow) => {
    const status = u.limitInfo?.limitStatus || 'No limit';
    if (status === 'Limit reached') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-rose-100 text-rose-800 border border-rose-200">
          <AlertTriangle className="w-2.5 h-2.5" />
          Limit reached
        </span>
      );
    }
    if (status === 'Near limit') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-200">
          Near limit ({u.limitInfo.mostConstrainedPercent ?? 0}%)
        </span>
      );
    }
    if (status === 'Within limit') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
          Within limit ({u.limitInfo.mostConstrainedPercent ?? 0}%)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-50 text-slate-500 border border-slate-200">
        No limit
      </span>
    );
  };

  const renderDeviceIcon = (deviceType?: string) => {
    if (deviceType === 'Mobile') return <Smartphone className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />;
    if (deviceType === 'Tablet') return <Tablet className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />;
    if (deviceType === 'Desktop') return <Laptop className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />;
    return <Monitor className="w-3.5 h-3.5 text-slate-400 shrink-0" />;
  };

  return (
    <div className="space-y-6" data-testid="user-login-activity-panel">
      {/* Header + 8 Dashboard Summary Cards + Action Controls */}
      <div className="rounded-3xl border border-[#E3EAE5] bg-white/95 backdrop-blur-xs p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="p-1.5 rounded-xl bg-[#EEF3F0] text-[#087F5B]">
                <ShieldCheck className="w-4 h-4" />
              </span>
              <h3 className="font-extrabold font-display text-[#173B32] text-base sm:text-lg">
                {isMasterAdminView
                  ? 'Customer Usage Monitoring & Quota Controls'
                  : 'User Login Activity & Usage History'}
              </h3>
              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-[#FDF8EC] text-[#8C6D23] border border-[#D6B46A]/60">
                Master Admin Only
              </span>
            </div>
            <p className="text-xs text-slate-600 mt-1">
              Real-time IST customer login history, usage limits, Monday–Sunday calendar analytics &amp; exports. Idle timeout:{' '}
              <strong className="text-[#173B32]">{report?.idleTimeoutMinutes ?? 3} mins</strong> • Avg per user:{' '}
              <strong className="text-[#087F5B] tabular-nums" data-testid="stat-avg-usage">
                {formatDurationHuman(summary.averageUsageSeconds)}
              </strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3 py-1.5 text-xs">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />
              <label htmlFor="idle-timeout-select" className="text-[11px] font-bold text-slate-600">
                Idle Timeout
              </label>
              <select
                id="idle-timeout-select"
                data-testid="idle-timeout-select"
                value={report?.idleTimeoutMinutes ?? 3}
                disabled={savingTimeout}
                onChange={(e) => void handleIdleTimeoutChange(Number(e.target.value))}
                className="bg-transparent font-extrabold text-[#173B32] focus:outline-none cursor-pointer"
              >
                {[1, 2, 3, 5, 10, 15, 30].map((mins) => (
                  <option key={mins} value={mins}>
                    {mins} min{mins === 1 ? '' : 's'}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setLimitModalState({ mode: 'global', customer: null })}
              data-testid="open-global-limits-btn"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6B46A] bg-[#FDF8EC] px-3.5 py-2 text-xs font-bold text-[#8C6D23] hover:bg-[#F9EFD4] transition"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Usage Limits</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!report}
              data-testid="export-activity-csv-btn"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3 py-2 text-xs font-bold text-[#173B32] hover:bg-[#EEF3F0] disabled:opacity-50 transition"
            >
              <Download className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={!report}
              data-testid="export-activity-excel-btn"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3 py-2 text-xs font-bold text-[#173B32] hover:bg-[#EEF3F0] disabled:opacity-50 transition"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={handleExportPdf}
              disabled={!report}
              data-testid="export-activity-pdf-btn"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3 py-2 text-xs font-bold text-[#173B32] hover:bg-[#EEF3F0] disabled:opacity-50 transition"
            >
              <FileText className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>PDF</span>
            </button>

            <button
              type="button"
              onClick={() => void loadActivity({ syncCloudFirst: true })}
              disabled={loading}
              data-testid="refresh-activity-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:brightness-110 disabled:opacity-50 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Live Data</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* 8 Real-Data KPI Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {/* 1. Total Registered Customers + Breakdown */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5">
            <div className="flex items-center justify-between gap-2 text-[#173B32]/75">
              <span className="text-[11px] font-bold uppercase tracking-wider">Registered</span>
              <Users className="w-4 h-4 text-[#087F5B] shrink-0" />
            </div>
            <p
              className="text-xl sm:text-2xl font-black text-[#173B32] mt-1 tabular-nums"
              data-testid="stat-registered-users"
            >
              {summary.totalRegisteredUsers}
            </p>
            <p className="text-[10.5px] text-slate-600 mt-0.5 tabular-nums">
              +{summary.newRegistrationsToday} today • +{summary.newRegistrationsThisWeek} wk • +{summary.newRegistrationsThisMonth} mo
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
              {summary.verifiedUsersCount} verified • {summary.unverifiedUsersCount} unverified
            </p>
          </div>

          {/* 2. Customers Who Logged In */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5">
            <div className="flex items-center justify-between gap-2 text-[#173B32]/75">
              <span className="text-[11px] font-bold uppercase tracking-wider">Signed In</span>
              <UserCheck className="w-4 h-4 text-[#087F5B] shrink-0" />
            </div>
            <p
              className="text-xl sm:text-2xl font-black text-[#173B32] mt-1 tabular-nums"
              data-testid="stat-login-users"
            >
              {summary.totalLoginUsers}
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
              <span data-testid="stat-total-sessions">{summary.totalLoginSessions}</span> lifetime logins
            </p>
          </div>

          {/* 3. Currently Active Customers */}
          <div className="rounded-2xl border border-[#087F5B]/30 bg-[#EEF3F0]/75 p-3.5">
            <div className="flex items-center justify-between gap-2 text-[#087F5B]">
              <span className="text-[11px] font-bold uppercase tracking-wider">Active Now</span>
              <Activity className="w-4 h-4 shrink-0" />
            </div>
            <p
              className="text-xl sm:text-2xl font-black text-[#173B32] mt-1 flex items-center gap-2 tabular-nums"
              data-testid="stat-active-users"
            >
              <span>{summary.currentlyActiveUsers}</span>
              {summary.currentlyActiveUsers > 0 && (
                <span className="w-2 h-2 rounded-full bg-[#087F5B] animate-pulse" />
              )}
            </p>
            <p className="text-[11px] text-[#173B32]/75 mt-0.5 tabular-nums">
              {summary.offlineUsers} currently offline
            </p>
          </div>

          {/* 4. Not Logged In Recently */}
          <div className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-3.5">
            <div className="flex items-center justify-between gap-2 text-amber-800">
              <span className="text-[11px] font-bold uppercase tracking-wider">Not Recent (7d+)</span>
              <UserX className="w-4 h-4 shrink-0" />
            </div>
            <p
              className="text-xl sm:text-2xl font-black text-amber-900 mt-1 tabular-nums"
              data-testid="stat-not-recent-users"
            >
              {summary.notLoggedInRecentlyUsers}
            </p>
            <p className="text-[11px] text-amber-800/80 mt-0.5 tabular-nums">
              Inactive 7+ days or never logged in
            </p>
          </div>

          {/* 5. Today's Active Customers & Logins */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5">
            <div className="flex items-center justify-between gap-2 text-[#173B32]/75">
              <span className="text-[11px] font-bold uppercase tracking-wider">Active Today</span>
              <LogIn className="w-4 h-4 text-[#087F5B] shrink-0" />
            </div>
            <p
              className="text-xl sm:text-2xl font-black text-[#173B32] mt-1 tabular-nums"
              data-testid="stat-todays-active-customers"
            >
              {summary.todaysActiveCustomers}
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
              <span data-testid="stat-todays-logins">{summary.todaysLogins}</span> sessions today
            </p>
          </div>

          {/* 6. Total Active Usage Today */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5">
            <div className="flex items-center justify-between gap-2 text-[#173B32]/75">
              <span className="text-[11px] font-bold uppercase tracking-wider">Usage Today</span>
              <Timer className="w-4 h-4 text-[#087F5B] shrink-0" />
            </div>
            <p
              className="text-xl sm:text-2xl font-black text-[#087F5B] mt-1 tabular-nums"
              data-testid="stat-today-usage"
            >
              {formatDurationHuman(summary.totalTodayUsageSeconds)}
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
              Yesterday: {formatDurationHuman(summary.totalYesterdayUsageSeconds)}
            </p>
          </div>

          {/* 7. Week & Month Totals */}
          <div className="rounded-2xl border border-[#D6B46A]/50 bg-[#FDF8EC]/70 p-3.5">
            <div className="flex items-center justify-between gap-2 text-[#8C6D23]">
              <span className="text-[11px] font-bold uppercase tracking-wider">Week / Month</span>
              <CalendarDays className="w-4 h-4 shrink-0" />
            </div>
            <p
              className="text-base sm:text-lg font-black text-[#173B32] mt-1 tabular-nums truncate"
              data-testid="stat-week-usage"
            >
              {formatDurationHuman(summary.totalWeekUsageSeconds)}
            </p>
            <p className="text-[11px] text-[#8C6D23] mt-0.5 tabular-nums truncate">
              Month:{' '}
              <strong data-testid="stat-month-usage">
                {formatDurationHuman(summary.totalMonthUsageSeconds)}
              </strong>
            </p>
          </div>

          {/* 8. Usage Limit Alerts & Devices */}
          <div className="rounded-2xl border border-rose-200/80 bg-rose-50/55 p-3.5">
            <div className="flex items-center justify-between gap-2 text-rose-800">
              <span className="text-[11px] font-bold uppercase tracking-wider">Devices &amp; Limits</span>
              <Monitor className="w-4 h-4 shrink-0" />
            </div>
            <p
              className="text-xl sm:text-2xl font-black text-rose-900 mt-1 tabular-nums"
              data-testid="stat-limit-reached"
            >
              {summary.totalUniqueDevices} dev
            </p>
            <p className="text-[10.5px] text-rose-700 mt-0.5 tabular-nums">
              {summary.currentlyActiveDevices} active • {summary.limitReachedUsersCount} limit hit ({summary.nearLimitUsersCount} near)
            </p>
          </div>
        </div>

        {/* Navigation Sub-Tabs */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#E3EAE5]">
          {[
            { id: 'overview' as const, label: 'Customers, Limits & Sessions', icon: Users },
            { id: 'calendar' as const, label: 'Usage Calendar (Mon–Sun)', icon: CalendarDays },
            { id: 'analytics' as const, label: 'Charts & Audit Logs', icon: BarChart3 },
            { id: 'backups' as const, label: 'Backup Control Center', icon: ShieldCheck },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = panelTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPanelTab(tab.id)}
                data-testid={`master-admin-tab-${tab.id}`}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold border transition ${
                  active
                    ? 'bg-[#064E3B] text-white border-[#064E3B] shadow-xs'
                    : 'bg-[#F8FAF8] text-[#173B32] border-[#E3EAE5] hover:bg-[#EEF3F0]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Interactive Weekly & Monthly Period Selectors */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setWeekStart((prev) => shiftISTDate(prev, -7))}
              data-testid="prev-week-btn"
              className="inline-flex items-center gap-1 rounded-xl border border-[#E3EAE5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#173B32] hover:bg-[#EEF3F0] transition"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev Week</span>
            </button>
            <div className="text-center min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Selected Week (Mon–Sun IST)
              </p>
              <p className="text-xs sm:text-sm font-extrabold text-[#173B32] truncate" data-testid="selected-week-label">
                {report?.periodContext?.selectedWeek.label || weekStart}
              </p>
            </div>
            <button
              type="button"
              disabled={weekStart >= currentWeekStart}
              onClick={() =>
                setWeekStart((prev) => {
                  const next = shiftISTDate(prev, 7);
                  return next > currentWeekStart ? currentWeekStart : next;
                })
              }
              data-testid="next-week-btn"
              className="inline-flex items-center gap-1 rounded-xl border border-[#E3EAE5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#173B32] hover:bg-[#EEF3F0] disabled:opacity-40 transition"
            >
              <span>Next Week</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setMonthKey((prev) => shiftMonthKey(prev, -1))}
              data-testid="prev-month-btn"
              className="inline-flex items-center gap-1 rounded-xl border border-[#E3EAE5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#173B32] hover:bg-[#EEF3F0] transition"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev Month</span>
            </button>
            <div className="text-center min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Selected Month (IST)
              </p>
              <p className="text-xs sm:text-sm font-extrabold text-[#173B32] truncate" data-testid="selected-month-label">
                {report?.periodContext?.selectedMonth.label || monthKey}
              </p>
            </div>
            <button
              type="button"
              disabled={monthKey >= currentMonthIST}
              onClick={() =>
                setMonthKey((prev) => {
                  const next = shiftMonthKey(prev, 1);
                  return next > currentMonthIST ? currentMonthIST : next;
                })
              }
              data-testid="next-month-btn"
              className="inline-flex items-center gap-1 rounded-xl border border-[#E3EAE5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#173B32] hover:bg-[#EEF3F0] disabled:opacity-40 transition"
            >
              <span>Next Month</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Search, Sort & History Preset Controls (Overview Tab) */}
        {panelTab === 'overview' && (
          <>
            <div className="pt-2 border-t border-[#E3EAE5] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search customer by name, email, or device..."
                    aria-label="Search customers by name, email, or device"
                    data-testid="activity-search-input"
                    className="w-full rounded-xl border border-[#E3EAE5] bg-white pl-10 pr-3.5 py-2 text-xs sm:text-sm font-medium text-[#173B32] focus:border-[#087F5B] focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-2 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3 py-1.5">
                  <ArrowUpDown className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />
                  <label htmlFor="customer-sort-select" className="text-[11px] font-bold text-slate-500">
                    Sort
                  </label>
                  <select
                    id="customer-sort-select"
                    value={sortBy}
                    onChange={(e) => {
                      setSortBy(e.target.value as CustomerActivitySortBy);
                      setUserPage(1);
                    }}
                    data-testid="customer-sort-select"
                    className="bg-transparent text-xs font-bold text-[#173B32] focus:outline-none"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {DATE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setDatePreset(preset.id);
                      setPage(1);
                    }}
                    data-testid={`history-preset-${preset.id}`}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                      datePreset === preset.id
                        ? 'bg-[#087F5B] text-white border-[#087F5B] shadow-2xs'
                        : 'bg-[#F8FAF8] text-[#173B32] border-[#E3EAE5] hover:bg-[#EEF3F0]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Status & Limit Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Customers' },
                  { id: 'active_now', label: 'Active Now' },
                  { id: 'not_recent', label: 'Not Logged In (7d+)' },
                  { id: 'Within limit', label: 'Within Limit' },
                  { id: 'Near limit', label: 'Near Limit' },
                  { id: 'Limit reached', label: 'Limit Reached' },
                ] as const
              ).map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  data-testid={`customer-filter-${pill.id}`}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                    statusFilter === pill.id
                      ? 'bg-[#173B32] text-white border-[#173B32]'
                      : 'bg-white text-slate-600 border-[#E3EAE5] hover:bg-[#F8FAF8]'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            {datePreset === 'custom' && (
              <div className="rounded-2xl border border-[#087F5B]/30 bg-[#EEF3F0]/50 p-3 flex flex-wrap items-center gap-3">
                <span className="text-xs font-bold text-[#173B32]">Custom Session History Range:</span>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#173B32]">
                    <label htmlFor="activity-from-date">From</label>
                    <div className="flex items-center gap-1 rounded-lg border border-[#E3EAE5] bg-white px-2 py-1">
                      <input
                        id="activity-from-date"
                        type="date"
                        value={fromDate}
                        onChange={(e) => {
                          if (e.target.value) {
                            setFromDate(e.target.value);
                            setPage(1);
                          }
                        }}
                        className="bg-transparent text-xs font-bold text-[#173B32] focus:outline-none [&::-webkit-calendar-picker-indicator]:hidden"
                      />
                      <button
                        type="button"
                        onClick={() => setCalendarTarget('from')}
                        aria-label="Open From Date calendar"
                        className="p-0.5 rounded text-[#087F5B] hover:bg-[#EEF3F0]"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#173B32]">
                    <label htmlFor="activity-to-date">To</label>
                    <div className="flex items-center gap-1 rounded-lg border border-[#E3EAE5] bg-white px-2 py-1">
                      <input
                        id="activity-to-date"
                        type="date"
                        value={toDate}
                        onChange={(e) => {
                          if (e.target.value) {
                            setToDate(e.target.value);
                            setPage(1);
                          }
                        }}
                        className="bg-transparent text-xs font-bold text-[#173B32] focus:outline-none [&::-webkit-calendar-picker-indicator]:hidden"
                      />
                      <button
                        type="button"
                        onClick={() => setCalendarTarget('to')}
                        aria-label="Open To Date calendar"
                        className="p-0.5 rounded text-[#087F5B] hover:bg-[#EEF3F0]"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* TAB 1: CUSTOMERS & SESSIONS */}
      {panelTab === 'overview' && (
        <>
          {/* LIVE APP USAGE SUMMARY + 30-DAY DAU + GOOGLE DRIVE LOG */}
          {usageSummary && (
            <section
              data-testid="admin-usage-live-summary"
              className="rounded-3xl border border-[#D6B46A]/65 bg-white/95 backdrop-blur-xs p-5 sm:p-6 shadow-xs space-y-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="p-1.5 rounded-xl bg-[#064E3B] text-[#FDE68A]">
                      <Activity className="w-4 h-4" />
                    </span>
                    <h4 className="font-extrabold font-display text-[#173B32] text-sm sm:text-base">
                      Live App Usage Summary &amp; Google Drive Persistence
                    </h4>
                    {usageSummary.driveSync.configured ? (
                      <span
                        data-testid="usage-drive-status-badge"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-[#064E3B] border border-emerald-200"
                      >
                        <Cloud className="w-3 h-3 text-[#087F5B]" />
                        Drive Active ({usageSummary.driveSync.folderName} / {usageSummary.driveSync.fileName})
                      </span>
                    ) : (
                      <span
                        data-testid="usage-drive-status-badge"
                        className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200"
                      >
                        <CloudOff className="w-3 h-3" />
                        Drive Env Setup Pending
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>
                      Auto-saves after every login &amp; every{' '}
                      <strong className="text-[#173B32]">
                        {usageSummary.driveSync.intervalMinutes} mins
                      </strong>
                    </span>
                    {(usageSummary.driveSync.verifiedDriveEmail || usageSummary.driveSync.adminEmail) && (
                      <span>
                        • Drive:{' '}
                        <strong className="text-[#087F5B]">
                          {usageSummary.driveSync.verifiedDriveEmail ||
                            usageSummary.driveSync.adminEmail}
                        </strong>
                      </span>
                    )}
                    {usageSummary.driveSync.lastSavedAt && (
                      <span>
                        • Last saved:{' '}
                        <strong className="text-[#173B32]">
                          {formatISTDateTimeDisplay(usageSummary.driveSync.lastSavedAt)}
                        </strong>{' '}
                        ({usageSummary.driveSync.saveCount} saves)
                      </span>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRestoreUsageFromDrive()}
                    disabled={usageRestoring || usageSyncing || !usageSummary.driveSync.configured}
                    data-testid="restore-usage-drive-btn"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3 py-1.5 text-xs font-bold text-[#173B32] hover:bg-[#EEF3F0] disabled:opacity-50 transition"
                  >
                    <RotateCcw className={`w-3.5 h-3.5 text-[#087F5B] ${usageRestoring ? 'animate-spin' : ''}`} />
                    <span>{usageRestoring ? 'Restoring...' : 'Restore from Drive'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSyncUsageToDrive()}
                    disabled={usageSyncing || usageRestoring || !usageSummary.driveSync.configured}
                    data-testid="sync-usage-drive-btn"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#064E3B] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#087F5B] disabled:opacity-50 transition shadow-2xs"
                  >
                    <Upload className={`w-3.5 h-3.5 text-[#FDE68A] ${usageSyncing ? 'animate-pulse' : ''}`} />
                    <span>{usageSyncing ? 'Saving...' : 'Save usage_log.json'}</span>
                  </button>
                </div>
              </div>

              {usageActionNotice && (
                <div
                  className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold ${
                    usageActionNotice.tone === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-rose-200 bg-rose-50 text-rose-700'
                  }`}
                >
                  {usageActionNotice.tone === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-[#087F5B]" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{usageActionNotice.text}</span>
                </div>
              )}

              {!usageSummary.driveSync.configured && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/75 px-3.5 py-2.5 text-[11px] text-amber-900 leading-relaxed">
                  <strong>Persistent Render Free Storage:</strong> Add{' '}
                  <code className="font-mono font-bold">ADMIN_USAGE_DRIVE_EMAIL</code> and either{' '}
                  <code className="font-mono font-bold">ADMIN_DRIVE_REFRESH_TOKEN</code> (with OAuth
                  client ID/secret) or{' '}
                  <code className="font-mono font-bold">ADMIN_DRIVE_SERVICE_ACCOUNT_JSON</code> in
                  Render Environment Variables so{' '}
                  <code className="font-mono font-bold">
                    {usageSummary.driveSync.folderName}/{usageSummary.driveSync.fileName}
                  </code>{' '}
                  persists across Render restarts.
                </div>
              )}

              {usageSummary.driveSync.configured && usageSummary.driveSync.lastError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-[11px] font-semibold text-rose-700 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Drive sync notice: {usageSummary.driveSync.lastError}</span>
                </div>
              )}

              {/* 4 Headline Live Usage KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5">
                  <div className="flex items-center justify-between gap-2 text-[#173B32]/75">
                    <span className="text-[11px] font-bold uppercase tracking-wider">
                      Total Logins (All-Time)
                    </span>
                    <LogIn className="w-4 h-4 text-[#087F5B] shrink-0" />
                  </div>
                  <p
                    className="text-xl sm:text-2xl font-black text-[#173B32] mt-1 tabular-nums"
                    data-testid="usage-total-logins-since-start"
                  >
                    {usageSummary.totalLoginsSinceStart}
                  </p>
                  <p className="text-[10.5px] text-slate-600 mt-0.5">
                    {usageSummary.driveSync.startupRestored
                      ? 'Continuously restored from Drive'
                      : 'Lifetime tracked logins'}
                  </p>
                </div>

                <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5">
                  <div className="flex items-center justify-between gap-2 text-[#173B32]/75">
                    <span className="text-[11px] font-bold uppercase tracking-wider">
                      Total Unique Users
                    </span>
                    <Users className="w-4 h-4 text-[#087F5B] shrink-0" />
                  </div>
                  <p
                    className="text-xl sm:text-2xl font-black text-[#173B32] mt-1 tabular-nums"
                    data-testid="usage-total-unique-users"
                  >
                    {usageSummary.totalUniqueUsers}
                  </p>
                  <p className="text-[10.5px] text-slate-600 mt-0.5">
                    Distinct user emails &amp; accounts
                  </p>
                </div>

                <div className="rounded-2xl border border-[#087F5B]/30 bg-[#EEF3F0]/75 p-3.5">
                  <div className="flex items-center justify-between gap-2 text-[#087F5B]">
                    <span className="text-[11px] font-bold uppercase tracking-wider">
                      Logins Today (IST)
                    </span>
                    <UserPlus className="w-4 h-4 shrink-0" />
                  </div>
                  <p
                    className="text-xl sm:text-2xl font-black text-[#064E3B] mt-1 tabular-nums"
                    data-testid="usage-logins-today"
                  >
                    {usageSummary.loginsToday}
                  </p>
                  <p className="text-[10.5px] text-[#173B32]/80 mt-0.5 tabular-nums">
                    {usageSummary.uniqueUsersToday} active users • {usageSummary.newUsersToday} new •{' '}
                    {usageSummary.returningLoginsToday} returning
                  </p>
                </div>

                <div className="rounded-2xl border border-[#D6B46A]/50 bg-[#FDF8EC]/75 p-3.5">
                  <div className="flex items-center justify-between gap-2 text-[#8C6D23]">
                    <span className="text-[11px] font-bold uppercase tracking-wider">
                      30-Day Active Peak
                    </span>
                    <BarChart3 className="w-4 h-4 shrink-0" />
                  </div>
                  {(() => {
                    const days = usageSummary.last30DaysDailyActiveUsers || [];
                    const peakDau = days.reduce((mx, d) => Math.max(mx, d.activeUsers), 0);
                    const totalDauSum = days.reduce((sum, d) => sum + d.activeUsers, 0);
                    const avgDau = days.length > 0 ? (totalDauSum / days.length).toFixed(1) : '0.0';
                    return (
                      <>
                        <p
                          className="text-xl sm:text-2xl font-black text-[#173B32] mt-1 tabular-nums"
                          data-testid="usage-30d-peak-dau"
                        >
                          {peakDau}
                        </p>
                        <p className="text-[10.5px] text-[#8C6D23] mt-0.5 tabular-nums">
                          Avg {avgDau} daily active users / day
                        </p>
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* 30-Day Daily Active Users Chart */}
              <div
                data-testid="dau-30-days-chart"
                className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h5 className="text-xs sm:text-sm font-extrabold font-display text-[#173B32]">
                      Daily Active Users — Last 30 Days (IST)
                    </h5>
                    <p className="text-[11px] text-slate-500">
                      Unique active users logged in per day over the trailing 30-day window
                    </p>
                  </div>
                  {(() => {
                    const days = usageSummary.last30DaysDailyActiveUsers || [];
                    const activePoint = hoveredDauPoint || days[days.length - 1] || null;
                    if (!activePoint) return null;
                    return (
                      <div className="rounded-xl border border-[#E3EAE5] bg-white px-3 py-1.5 text-[11px] text-[#173B32] tabular-nums">
                        <strong className="text-[#064E3B]">{activePoint.dateIST}</strong>:{' '}
                        <strong>{activePoint.activeUsers}</strong> active user(s),{' '}
                        <strong>{activePoint.totalLogins}</strong> login(s) ({activePoint.newUsers}{' '}
                        new / {activePoint.returningLogins} returning)
                      </div>
                    );
                  })()}
                </div>

                {(() => {
                  const days = usageSummary.last30DaysDailyActiveUsers || [];
                  const maxActive = Math.max(1, ...days.map((d) => d.activeUsers));
                  return (
                    <div>
                      <div className="h-28 flex items-end gap-1 sm:gap-1.5 pt-2">
                        {days.map((pt) => {
                          const heightPct =
                            pt.activeUsers > 0
                              ? Math.max(12, Math.round((pt.activeUsers / maxActive) * 100))
                              : 5;
                          const isToday = pt.dateIST === usageSummary.todayDateIST;
                          const isHovered = hoveredDauPoint?.dateIST === pt.dateIST;
                          return (
                            <button
                              key={pt.dateIST}
                              type="button"
                              onMouseEnter={() => setHoveredDauPoint(pt)}
                              onFocus={() => setHoveredDauPoint(pt)}
                              title={`${pt.dateIST}: ${pt.activeUsers} active user(s), ${pt.totalLogins} login(s)`}
                              aria-label={`${pt.dateIST}: ${pt.activeUsers} daily active users, ${pt.totalLogins} logins`}
                              className="flex-1 h-full flex flex-col justify-end items-center group focus:outline-none"
                            >
                              <span
                                style={{ height: `${heightPct}%` }}
                                className={`w-full rounded-t-md transition-all ${
                                  pt.activeUsers === 0
                                    ? 'bg-slate-200/80 group-hover:bg-slate-300'
                                    : isToday
                                      ? 'bg-[#064E3B] ring-1 ring-[#D6B46A] group-hover:bg-[#087F5B]'
                                      : isHovered
                                        ? 'bg-[#087F5B]'
                                        : 'bg-[#087F5B]/75 group-hover:bg-[#064E3B]'
                                }`}
                              />
                            </button>
                          );
                        })}
                      </div>
                      {days.length > 0 && (
                        <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500 mt-1.5 tabular-nums">
                          <span>{days[0].label}</span>
                          <span>{days[Math.floor(days.length / 2)]?.label}</span>
                          <span className="font-bold text-[#064E3B]">
                            Today ({days[days.length - 1].label})
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Recent Logins Table */}
              <div className="rounded-2xl border border-[#E3EAE5] overflow-hidden bg-white">
                <div className="px-4 py-3 bg-[#F8FAF8] border-b border-[#E3EAE5] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h5 className="text-xs sm:text-sm font-extrabold font-display text-[#173B32]">
                      Recent Logins Log (Email, Date &amp; Time, New vs Returning)
                    </h5>
                    <p className="text-[11px] text-slate-500">
                      Synchronized continuously to{' '}
                      <code className="font-mono">
                        {usageSummary.driveSync.folderName}/{usageSummary.driveSync.fileName}
                      </code>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {([15, 50, 100] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setRecentLoginsLimit(cnt)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                          recentLoginsLimit === cnt
                            ? 'bg-[#064E3B] text-white border-[#064E3B]'
                            : 'bg-white text-[#173B32] border-[#E3EAE5] hover:bg-[#EEF3F0]'
                        }`}
                      >
                        Last {cnt}
                      </button>
                    ))}
                  </div>
                </div>

                {usageSummary.recentLogins.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No logins recorded yet. Each user login will appear here and save automatically
                    to Google Drive.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table
                      data-testid="recent-logins-tracking-table"
                      className="w-full text-left border-collapse text-xs"
                    >
                      <thead>
                        <tr className="border-b border-[#E3EAE5] bg-[#FAF8F3] text-[10.5px] font-bold uppercase tracking-wider text-[#173B32]/75">
                          <th className="py-2.5 px-3.5">Email / User</th>
                          <th className="py-2.5 px-3.5">Date &amp; Time (IST)</th>
                          <th className="py-2.5 px-3.5">Status</th>
                          <th className="py-2.5 px-3.5">Method</th>
                          <th className="py-2.5 px-3.5 hidden sm:table-cell">Device</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E3EAE5]">
                        {usageSummary.recentLogins.slice(0, recentLoginsLimit).map((ev) => (
                          <tr key={ev.id} className="hover:bg-[#F8FAF8]/80 transition">
                            <td className="py-2.5 px-3.5">
                              <p className="font-bold text-[#173B32] break-all">
                                {ev.email || ev.userName || ev.uid}
                              </p>
                              {ev.userName && ev.email && ev.userName !== ev.email && (
                                <p className="text-[10.5px] text-slate-500">{ev.userName}</p>
                              )}
                            </td>
                            <td className="py-2.5 px-3.5 whitespace-nowrap tabular-nums text-[#173B32]">
                              <span className="font-semibold">
                                {formatISTDateTimeDisplay(ev.timestamp)}
                              </span>
                            </td>
                            <td className="py-2.5 px-3.5 whitespace-nowrap">
                              {ev.userType === 'new' || ev.isNewUser ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-extrabold bg-emerald-50 text-[#064E3B] border border-emerald-200">
                                  New User
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-[#FDF8EC] text-[#8C6D23] border border-[#D6B46A]/55">
                                  Returning
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3.5 whitespace-nowrap">
                              {renderMethodBadge(ev.loginMethod)}
                            </td>
                            <td className="py-2.5 px-3.5 hidden sm:table-cell text-slate-600 max-w-[200px] truncate">
                              {ev.deviceLabel || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* CUSTOMER-WISE USAGE SUMMARY TABLE */}
          <div className="rounded-3xl border border-[#E3EAE5] bg-white overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 bg-[#F8FAF8] border-b border-[#E3EAE5] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold font-display text-[#173B32]">
                  Customer-Wise Activity, Usage &amp; Limit Status
                </h4>
                <p className="text-[11px] text-slate-500">
                  Open customer profile, set individual usage limits, or expand daily IST usage inline
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs font-bold text-[#173B32] tabular-nums">
                <span>
                  Showing {filteredUsers.length} of{' '}
                  {report?.userPagination?.totalUsersCount ?? report?.users.length ?? 0}
                </span>
                <select
                  aria-label="Customers per page"
                  value={userPageSize}
                  onChange={(e) => {
                    setUserPageSize(Number(e.target.value));
                    setUserPage(1);
                  }}
                  className="rounded-lg border border-[#E3EAE5] bg-white px-2 py-1 text-[11px] font-bold text-[#173B32]"
                >
                  <option value={10}>10 / page</option>
                  <option value={25}>25 / page</option>
                  <option value={50}>50 / page</option>
                </select>
              </div>
            </div>

            {loading && !report ? (
              <div className="p-8 flex items-center justify-center text-slate-500 text-xs">
                <Loader2 className="w-4 h-4 animate-spin text-[#087F5B] mr-2" />
                <span>Loading customer login activity...</span>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No customer login activity matches your current filter.
              </div>
            ) : (
              <>
                {/* Desktop Table (strictly 9 columns so colSpan={9} remains exact) */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#E3EAE5] bg-[#F8FAF8]/80 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                        <th className="py-3 px-4">Customer</th>
                        <th className="py-3 px-4">Status / Limit</th>
                        <th className="py-3 px-4 text-right">Sessions</th>
                        <th className="py-3 px-4">Today / Yesterday</th>
                        <th className="py-3 px-4">Selected Week</th>
                        <th className="py-3 px-4">Selected Month</th>
                        <th className="py-3 px-4">Lifetime &amp; Active Days</th>
                        <th className="py-3 px-4">Last Active</th>
                        <th className="py-3 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E3EAE5]/70">
                      {filteredUsers.map((u) => {
                        const isSelected = selectedUid === u.uid;
                        const customerDaily = u.dailyHistory.filter(
                          (d) => dailyFilterMonth === 'all' || d.dateIST.startsWith(dailyFilterMonth)
                        );
                        return (
                          <React.Fragment key={u.uid}>
                            <tr
                              className={`transition ${
                                isSelected ? 'bg-[#EEF3F0]/60' : 'hover:bg-[#F8FAF8]'
                              }`}
                            >
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => void openCustomerProfile(u.uid)}
                                    className="font-bold text-[#173B32] hover:text-[#087F5B] hover:underline text-left"
                                  >
                                    {u.userName}
                                  </button>
                                  {renderMethodBadge(u.loginMethod)}
                                </div>
                                <p className="text-[11px] text-slate-500 mt-0.5">{u.email || '—'}</p>
                                <p className="text-[10px] text-slate-400">
                                  Reg: {formatISTDateLabel(u.registeredDateIST)}
                                </p>
                              </td>
                              <td className="py-3 px-4 space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                      u.status === 'Active'
                                        ? 'bg-[#EEF3F0] text-[#087F5B] border border-[#087F5B]/30'
                                        : 'bg-slate-100 text-slate-600 border border-[#E3EAE5]'
                                    }`}
                                  >
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${
                                        u.status === 'Active' ? 'bg-[#087F5B]' : 'bg-slate-400'
                                      }`}
                                    />
                                    {u.status === 'Active' ? 'Online' : 'Offline'}
                                  </span>
                                  {u.notLoggedInRecently && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                      {u.daysSinceLastLogin === null
                                        ? 'Never signed in'
                                        : `${u.daysSinceLastLogin}d ago`}
                                    </span>
                                  )}
                                </div>
                                <div>{renderLimitBadge(u)}</div>
                                <p className="text-[10px] text-slate-500 truncate max-w-[160px]">
                                  {u.activeDevices[0] || u.lastDeviceLabel || 'Unknown device'}
                                </p>
                              </td>
                              <td className="py-3 px-4 text-right font-extrabold text-[#173B32] tabular-nums">
                                {u.totalLogins}
                              </td>
                              <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                                <p className="font-extrabold text-[#087F5B]">
                                  {formatDurationHuman(u.todayUsageSeconds)}
                                </p>
                                <p className="text-[10px] text-slate-500">
                                  Yest: {formatDurationHuman(u.yesterdayUsageSeconds)}
                                </p>
                              </td>
                              <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                                <p className="font-extrabold text-[#173B32]">
                                  {formatDurationHuman(u.weekUsageSeconds)}
                                </p>
                                <p className="text-[10px] text-slate-500">
                                  {u.weekSessions} sess • {u.weekActiveDays}d
                                </p>
                              </td>
                              <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                                <p className="font-extrabold text-[#173B32]">
                                  {formatDurationHuman(u.monthUsageSeconds)}
                                </p>
                                <p className="text-[10px] text-slate-500">
                                  {u.monthSessions} sess • {u.monthActiveDays}d
                                </p>
                              </td>
                              <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                                <p className="font-extrabold text-[#173B32]">
                                  {formatDurationHuman(u.totalUsageSeconds)}
                                </p>
                                <p className="text-[10px] text-slate-500">
                                  {u.totalActiveDays} active days
                                </p>
                              </td>
                              <td className="py-3 px-4 text-slate-600 whitespace-nowrap text-[11px]">
                                {u.lastActiveAt ? formatISTDateTimeDisplay(u.lastActiveAt) : '—'}
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void openCustomerProfile(u.uid)}
                                    data-testid={`profile-user-${u.uid}`}
                                    title="Open Customer Profile"
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold border border-[#E3EAE5] bg-white text-[#173B32] hover:bg-[#EEF3F0] transition"
                                  >
                                    <Eye className="w-3 h-3 text-[#087F5B]" />
                                    <span>Profile</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setLimitModalState({ mode: 'customer', customer: u })}
                                    data-testid={`limit-user-${u.uid}`}
                                    title="Set Customer Usage Limit"
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold border border-[#D6B46A]/60 bg-[#FDF8EC] text-[#8C6D23] hover:bg-[#F9EFD4] transition"
                                  >
                                    <Sliders className="w-3 h-3" />
                                    <span>Limit</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedUid(isSelected ? '' : u.uid);
                                      setDailyFilterMonth('all');
                                      setPage(1);
                                    }}
                                    data-testid={`inspect-user-${u.uid}`}
                                    aria-expanded={isSelected}
                                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-bold border transition ${
                                      isSelected
                                        ? 'bg-[#087F5B] text-white border-[#087F5B]'
                                        : 'bg-[#F8FAF8] text-[#173B32] border-[#E3EAE5] hover:bg-[#EEF3F0]'
                                    }`}
                                  >
                                    {isSelected ? (
                                      <ChevronUp className="w-3 h-3" />
                                    ) : (
                                      <ChevronDown className="w-3 h-3" />
                                    )}
                                    <span>{isSelected ? 'Hide' : 'Expand'}</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                            {isSelected && (
                              <tr className="bg-[#F8FAF8]/90">
                                <td colSpan={9} className="p-4 sm:p-5 border-t border-[#D6B46A]/40">
                                  <div className="space-y-4" data-testid="customer-detail-panel">
                                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E3EAE5] pb-3">
                                      <div>
                                        <p className="text-xs text-slate-600">
                                          Customer UID:{' '}
                                          <code className="text-[11px] bg-white px-1.5 py-0.5 rounded border border-[#E3EAE5]">
                                            {u.uid}
                                          </code>
                                          {u.status === 'Active' && (
                                            <span className="ml-2 text-[#087F5B] font-bold">
                                              • Live session: {formatDurationHuman(u.currentSessionDurationSeconds)}
                                            </span>
                                          )}
                                          <span className="ml-2 text-slate-500">
                                            • Longest: {formatDurationHuman(u.longestSessionSeconds)}
                                          </span>
                                        </p>
                                        {u.activeDevices.length > 0 && (
                                          <p className="text-[11px] text-[#087F5B] font-semibold mt-1">
                                            Active Devices ({u.activeSessionsCount}): {u.activeDevices.join(', ')}
                                          </p>
                                        )}
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedUid('');
                                          setDailyFilterMonth('all');
                                          setPage(1);
                                        }}
                                        data-testid="close-customer-detail-btn"
                                        className="inline-flex items-center gap-1 rounded-xl border border-[#E3EAE5] bg-white px-2.5 py-1 text-[11px] font-bold text-[#173B32] hover:bg-[#EEF3F0] transition"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                        <span>Collapse</span>
                                      </button>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                      <div className="rounded-2xl border border-[#E3EAE5] bg-white p-3.5 space-y-2">
                                        <h5 className="text-[11px] font-extrabold uppercase tracking-wider text-[#087F5B]">
                                          Weekly Analytics ({report?.periodContext?.selectedWeek.label})
                                        </h5>
                                        <div className="grid grid-cols-2 gap-2 text-xs">
                                          <div>
                                            <span className="text-slate-500 block text-[11px]">Week Total</span>
                                            <strong className="text-[#173B32] tabular-nums">
                                              {formatDurationHuman(u.weekUsageSeconds)}
                                            </strong>
                                          </div>
                                          <div>
                                            <span className="text-slate-500 block text-[11px]">Avg Daily Usage</span>
                                            <strong className="text-[#173B32] tabular-nums">
                                              {formatDurationHuman(u.weekAvgDailySeconds)}
                                            </strong>
                                          </div>
                                          <div>
                                            <span className="text-slate-500 block text-[11px]">Sessions / Active Days</span>
                                            <strong className="text-[#173B32] tabular-nums">
                                              {u.weekSessions} sess • {u.weekActiveDays}/7 days
                                            </strong>
                                          </div>
                                          <div>
                                            <span className="text-slate-500 block text-[11px]">Latest in Week</span>
                                            <strong className="text-[#173B32]">
                                              {u.weekLastLoginAt ? formatISTDateTimeDisplay(u.weekLastLoginAt) : '—'}
                                            </strong>
                                          </div>
                                        </div>
                                      </div>

                                      <div className="rounded-2xl border border-[#D6B46A]/50 bg-[#FDF8EC]/50 p-3.5 space-y-2">
                                        <h5 className="text-[11px] font-extrabold uppercase tracking-wider text-[#8C6D23]">
                                          Monthly Analytics ({report?.periodContext?.selectedMonth.label})
                                        </h5>
                                        <div className="grid grid-cols-2 gap-2 text-xs">
                                          <div>
                                            <span className="text-slate-500 block text-[11px]">Month Total</span>
                                            <strong className="text-[#173B32] tabular-nums">
                                              {formatDurationHuman(u.monthUsageSeconds)}
                                            </strong>
                                          </div>
                                          <div>
                                            <span className="text-slate-500 block text-[11px]">Avg Daily / Longest</span>
                                            <strong className="text-[#173B32] tabular-nums">
                                              {formatDurationHuman(u.monthAvgDailySeconds)} •{' '}
                                              {formatDurationHuman(u.monthLongestSessionSeconds)}
                                            </strong>
                                          </div>
                                          <div>
                                            <span className="text-slate-500 block text-[11px]">Sessions / Active Days</span>
                                            <strong className="text-[#173B32] tabular-nums">
                                              {u.monthSessions} sess • {u.monthActiveDays} days
                                            </strong>
                                          </div>
                                          <div>
                                            <span className="text-slate-500 block text-[11px]">Last Login in Month</span>
                                            <strong className="text-[#173B32]">
                                              {u.monthLastLoginAt ? formatISTDateTimeDisplay(u.monthLastLoginAt) : '—'}
                                            </strong>
                                          </div>
                                        </div>
                                      </div>
                                    </div>

                                    <div className="rounded-2xl border border-[#E3EAE5] bg-white overflow-hidden">
                                      <div className="px-4 py-2.5 bg-[#F8FAF8] border-b border-[#E3EAE5] flex flex-wrap items-center justify-between gap-2">
                                        <div>
                                          <h5 className="text-xs font-extrabold text-[#173B32]">
                                            Daily Login History ({customerDaily.length} days)
                                          </h5>
                                          <p className="text-[11px] text-slate-500">
                                            Deduplicated across concurrent devices &amp; split accurately at IST midnight
                                          </p>
                                        </div>
                                        <select
                                          value={dailyFilterMonth}
                                          onChange={(e) => setDailyFilterMonth(e.target.value)}
                                          aria-label="Filter daily history by month"
                                          className="rounded-lg border border-[#E3EAE5] bg-white px-2.5 py-1 text-xs font-bold text-[#173B32]"
                                        >
                                          <option value="all">All Months</option>
                                          {(report?.periodContext?.availableMonths || []).map((m) => (
                                            <option key={m} value={m}>
                                              {m}
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                      {customerDaily.length === 0 ? (
                                        <div className="p-4 text-center text-xs text-slate-400">
                                          No daily usage records in this period.
                                        </div>
                                      ) : (
                                        <div className="overflow-x-auto max-h-[260px] overflow-y-auto">
                                          <table className="w-full text-left border-collapse text-xs">
                                            <thead className="sticky top-0 bg-[#F8FAF8] border-b border-[#E3EAE5] text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                                              <tr>
                                                <th className="py-2 px-4">Date (IST)</th>
                                                <th className="py-2 px-4">First Login</th>
                                                <th className="py-2 px-4 text-right">Sessions</th>
                                                <th className="py-2 px-4">Usage Duration</th>
                                                <th className="py-2 px-4">Devices Used</th>
                                              </tr>
                                            </thead>
                                            <tbody className="divide-y divide-[#E3EAE5]/70">
                                              {customerDaily.map((d) => (
                                                <tr key={d.dateIST} className="hover:bg-[#F8FAF8]">
                                                  <td className="py-2 px-4 font-bold text-[#173B32] whitespace-nowrap">
                                                    {formatISTDateLabel(d.dateIST)}
                                                  </td>
                                                  <td className="py-2 px-4 text-slate-600 whitespace-nowrap">
                                                    {formatISTDateTimeDisplay(d.firstLoginAt)}
                                                  </td>
                                                  <td className="py-2 px-4 text-right font-extrabold text-[#173B32] tabular-nums">
                                                    {d.sessionCount}
                                                  </td>
                                                  <td className="py-2 px-4 font-extrabold text-[#087F5B] tabular-nums whitespace-nowrap">
                                                    {formatDurationHuman(d.durationSeconds)}
                                                  </td>
                                                  <td className="py-2 px-4 text-slate-600">
                                                    {d.devices.length > 0 ? d.devices.join(', ') : '—'}
                                                  </td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile & Tablet Cards */}
                <div className="lg:hidden divide-y divide-[#E3EAE5]">
                  {filteredUsers.map((u) => {
                    const isSelected = selectedUid === u.uid;
                    const customerDaily = u.dailyHistory.filter(
                      (d) => dailyFilterMonth === 'all' || d.dateIST.startsWith(dailyFilterMonth)
                    );
                    return (
                      <div key={u.uid} className="p-4 space-y-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-extrabold text-[#173B32] text-sm truncate">
                                {u.userName}
                              </span>
                              {renderMethodBadge(u.loginMethod)}
                              {renderLimitBadge(u)}
                            </div>
                            <p className="text-slate-500 truncate mt-0.5">{u.email || '—'}</p>
                            <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                              {u.activeDevices[0] || u.lastDeviceLabel || 'Unknown device'}
                            </p>
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${
                              u.status === 'Active'
                                ? 'bg-[#EEF3F0] text-[#087F5B]'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {u.status === 'Active' ? 'Online' : 'Offline'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#F8FAF8] border border-[#E3EAE5] p-3 text-[11px] tabular-nums">
                          <div>
                            <span className="text-slate-500 block">Today / Yesterday</span>
                            <strong className="text-[#173B32]">
                              {formatDurationHuman(u.todayUsageSeconds)} /{' '}
                              {formatDurationHuman(u.yesterdayUsageSeconds)}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Week / Month</span>
                            <strong className="text-[#173B32]">
                              {formatDurationHuman(u.weekUsageSeconds)} /{' '}
                              {formatDurationHuman(u.monthUsageSeconds)}
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Lifetime ({u.totalLogins} logins)</span>
                            <strong className="text-[#173B32]">
                              {formatDurationHuman(u.totalUsageSeconds)} • {u.totalActiveDays}d
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Last Active</span>
                            <strong className="text-slate-700">
                              {u.lastActiveAt ? formatISTDateTimeDisplay(u.lastActiveAt) : '—'}
                            </strong>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => void openCustomerProfile(u.uid)}
                            className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#E3EAE5] bg-white px-2.5 py-2 text-xs font-bold text-[#173B32]"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#087F5B]" />
                            <span>Profile</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setLimitModalState({ mode: 'customer', customer: u })}
                            className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#D6B46A]/60 bg-[#FDF8EC] px-2.5 py-2 text-xs font-bold text-[#8C6D23]"
                          >
                            <Sliders className="w-3.5 h-3.5" />
                            <span>Limit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedUid(isSelected ? '' : u.uid);
                              setDailyFilterMonth('all');
                              setPage(1);
                            }}
                            className={`inline-flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-xs font-bold border transition ${
                              isSelected
                                ? 'bg-[#087F5B] text-white border-[#087F5B]'
                                : 'bg-[#F8FAF8] text-[#173B32] border-[#E3EAE5]'
                            }`}
                          >
                            <span>{isSelected ? 'Hide' : 'Daily'}</span>
                          </button>
                        </div>

                        {isSelected && (
                          <div
                            className="rounded-2xl border border-[#D6B46A]/50 bg-[#F8FAF8] p-3.5 space-y-3"
                            data-testid="customer-detail-panel"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-extrabold text-[#173B32]">
                                Daily History ({customerDaily.length}d)
                              </span>
                              <select
                                value={dailyFilterMonth}
                                onChange={(e) => setDailyFilterMonth(e.target.value)}
                                aria-label="Filter daily history by month mobile"
                                className="rounded-lg border border-[#E3EAE5] bg-white px-2 py-1 text-[11px] font-bold text-[#173B32]"
                              >
                                <option value="all">All Months</option>
                                {(report?.periodContext?.availableMonths || []).map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))}
                              </select>
                            </div>
                            {customerDaily.length === 0 ? (
                              <p className="text-[11px] text-slate-400">No daily usage records in this period.</p>
                            ) : (
                              <div className="divide-y divide-[#E3EAE5]">
                                {customerDaily.map((d) => (
                                  <div key={d.dateIST} className="py-2 flex items-center justify-between gap-2">
                                    <div>
                                      <p className="font-bold text-[#173B32]">{formatISTDateLabel(d.dateIST)}</p>
                                      <p className="text-[10px] text-slate-500">
                                        {d.sessionCount} sess • {d.devices.join(', ') || '—'}
                                      </p>
                                    </div>
                                    <strong className="text-[#087F5B] tabular-nums">
                                      {formatDurationHuman(d.durationSeconds)}
                                    </strong>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Customer Pagination Footer */}
                {report && report.userPagination && report.userPagination.totalPages > 1 && (
                  <div className="px-5 py-3 bg-[#F8FAF8] border-t border-[#E3EAE5] flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="text-slate-600 tabular-nums">
                      Customers Page <strong>{report.userPagination.page}</strong> of{' '}
                      <strong>{report.userPagination.totalPages}</strong> •{' '}
                      {report.userPagination.totalUsersCount} total customers
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={report.userPagination.page <= 1 || loading}
                        onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                        data-testid="customers-prev-page-btn"
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E3EAE5] bg-white px-3 py-1.5 font-bold text-[#173B32] hover:bg-[#EEF3F0] disabled:opacity-40 transition"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                        <span>Previous</span>
                      </button>
                      <button
                        type="button"
                        disabled={
                          report.userPagination.page >= report.userPagination.totalPages || loading
                        }
                        onClick={() => setUserPage((p) => p + 1)}
                        data-testid="customers-next-page-btn"
                        className="inline-flex items-center gap-1 rounded-xl border border-[#E3EAE5] bg-white px-3 py-1.5 font-bold text-[#173B32] hover:bg-[#EEF3F0] disabled:opacity-40 transition"
                      >
                        <span>Next</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* PERMANENT DETAILED SESSION HISTORY WITH PAGINATION */}
          <div className="rounded-3xl border border-[#E3EAE5] bg-white overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 bg-[#F8FAF8] border-b border-[#E3EAE5] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold font-display text-[#173B32] flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#087F5B]" />
                  <span>Detailed Session History</span>
                  {selectedCustomer && (
                    <span className="ml-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#EEF3F0] text-[#087F5B]">
                      Filtered: {selectedCustomer.userName}
                    </span>
                  )}
                </h4>
                <p className="text-[11px] text-slate-500">
                  Showing {report?.history.length ?? 0} of {report?.pagination.totalHistoryCount ?? 0} permanent sessions ({report?.appliedFilters.fromDate} to{' '}
                  {report?.appliedFilters.toDate}) • Measured = confirmed logout; Estimated = tab close / timeout
                </p>
              </div>

              {selectedCustomer && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedUid('');
                    setPage(1);
                  }}
                  className="text-xs font-bold text-[#087F5B] hover:underline"
                >
                  Show All Customers
                </button>
              )}
            </div>

            {!report || report.history.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No login sessions recorded in this date range.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-[#F8FAF8] border-b border-[#E3EAE5] z-10">
                      <tr className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 px-4">Customer</th>
                        <th className="py-2.5 px-4">Login Date</th>
                        <th className="py-2.5 px-4">Login Time</th>
                        <th className="py-2.5 px-4">Logout Time</th>
                        <th className="py-2.5 px-4">Duration</th>
                        <th className="py-2.5 px-4">Device / Browser</th>
                        <th className="py-2.5 px-4">Method</th>
                        <th className="py-2.5 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E3EAE5]/70">
                      {report.history.map((h) => (
                        <tr key={h.sessionId} className="hover:bg-[#F8FAF8]">
                          <td className="py-2.5 px-4">
                            <p className="font-bold text-[#173B32]">{h.userName}</p>
                            {h.email && <p className="text-[10px] text-slate-500">{h.email}</p>}
                          </td>
                          <td className="py-2.5 px-4 font-semibold text-slate-700 whitespace-nowrap">
                            {formatISTDateLabel(h.loginDateIST)}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                            {formatISTDateTimeDisplay(h.loginAt)}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap tabular-nums">
                            {h.logoutAt
                              ? formatISTDateTimeDisplay(h.logoutAt)
                              : h.sessionStatus === 'Active'
                                ? 'Active now'
                                : '—'}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap tabular-nums">
                            <div className="flex items-center gap-1.5">
                              <span className="font-extrabold text-[#173B32]">
                                {formatDurationHuman(h.durationSeconds)}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  h.durationSource === 'measured'
                                    ? 'bg-[#EEF3F0] text-[#087F5B] border border-[#087F5B]/25'
                                    : 'bg-slate-100 text-slate-600 border border-[#E3EAE5]'
                                }`}
                              >
                                {h.durationSource === 'measured' ? 'Measured' : 'Estimated'}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <div className="flex items-center gap-1.5 text-slate-700">
                              {renderDeviceIcon(h.deviceType)}
                              <span className="truncate max-w-[180px]">
                                {h.deviceLabel || `${h.deviceType || 'Unknown'} Browser`}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-4">{renderMethodBadge(h.loginMethod)}</td>
                          <td className="py-2.5 px-4">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                h.sessionStatus === 'Active'
                                  ? 'bg-[#EEF3F0] text-[#087F5B]'
                                  : h.sessionStatus === 'Timed Out'
                                    ? 'bg-[#FDF8EC] text-[#8C6D23]'
                                    : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {h.sessionStatus}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Footer */}
                <div className="px-5 py-3 bg-[#F8FAF8] border-t border-[#E3EAE5] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="text-slate-600 tabular-nums">
                    Page <strong>{report.pagination.page}</strong> of{' '}
                    <strong>{report.pagination.totalPages}</strong> •{' '}
                    {report.pagination.totalHistoryCount} total sessions
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={report.pagination.page <= 1 || loading}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      data-testid="history-prev-page-btn"
                      className="inline-flex items-center gap-1 rounded-xl border border-[#E3EAE5] bg-white px-3 py-1.5 font-bold text-[#173B32] hover:bg-[#EEF3F0] disabled:opacity-40 transition"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Previous</span>
                    </button>
                    <button
                      type="button"
                      disabled={report.pagination.page >= report.pagination.totalPages || loading}
                      onClick={() => setPage((p) => p + 1)}
                      data-testid="history-next-page-btn"
                      className="inline-flex items-center gap-1 rounded-xl border border-[#E3EAE5] bg-white px-3 py-1.5 font-bold text-[#173B32] hover:bg-[#EEF3F0] disabled:opacity-40 transition"
                    >
                      <span>Next</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* DEVICE MONITORING BREAKDOWN */}
          <div
            className="rounded-3xl border border-[#E3EAE5] bg-white overflow-hidden shadow-xs"
            data-testid="device-monitoring-panel"
          >
            <div className="px-5 py-3.5 bg-[#F8FAF8] border-b border-[#E3EAE5] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold font-display text-[#173B32] flex items-center gap-1.5">
                  <Monitor className="w-4 h-4 text-[#087F5B]" />
                  <span>Device &amp; Browser Monitoring ({report?.deviceMonitoring?.length ?? 0})</span>
                </h4>
                <p className="text-[11px] text-slate-500">
                  {summary.totalUniqueDevices} distinct device profile(s) recorded • {summary.currentlyActiveDevices} active right now
                </p>
              </div>
            </div>
            {!report?.deviceMonitoring || report.deviceMonitoring.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No device sessions recorded yet.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[280px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[#F8FAF8] border-b border-[#E3EAE5] text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="py-2.5 px-4">Device / Browser</th>
                      <th className="py-2.5 px-4">Type</th>
                      <th className="py-2.5 px-4 text-right">Users</th>
                      <th className="py-2.5 px-4 text-right">Sessions (Active)</th>
                      <th className="py-2.5 px-4">Total Usage</th>
                      <th className="py-2.5 px-4">Last Seen (IST)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3EAE5]/70">
                    {report.deviceMonitoring.map((d) => (
                      <tr key={d.deviceLabel} className="hover:bg-[#F8FAF8]">
                        <td className="py-2.5 px-4 font-bold text-[#173B32] flex items-center gap-2">
                          {renderDeviceIcon(d.deviceType)}
                          <span>{d.deviceLabel}</span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-600">{d.deviceType}</td>
                        <td className="py-2.5 px-4 text-right font-bold tabular-nums text-[#173B32]">
                          {d.uniqueUsersCount}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums">
                          <span className="font-bold text-[#173B32]">{d.totalSessions}</span>
                          {d.activeSessions > 0 && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              {d.activeSessions} live
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-bold text-[#087F5B] tabular-nums">
                          {formatDurationHuman(d.totalUsageSeconds)}
                        </td>
                        <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap tabular-nums">
                          {formatISTDateTimeDisplay(d.lastSeenAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* TAB 2: USAGE CALENDAR (MON–SUN WEEKLY / MONTHLY / YEARLY) */}
      {panelTab === 'calendar' && report && (
        <UsageCalendarSection
          data={report}
          calendarMode={calendarMode}
          onChangeCalendarMode={(m) => setCalendarMode(m)}
          onShiftWeek={(delta) =>
            setWeekStart((prev) => {
              const next = shiftISTDate(prev, delta * 7);
              return next > currentWeekStart ? currentWeekStart : next;
            })
          }
          onShiftMonth={(delta) =>
            setMonthKey((prev) => {
              const next = shiftMonthKey(prev, delta);
              return next > currentMonthIST ? currentMonthIST : next;
            })
          }
          onShiftYear={(delta) =>
            setYearKey((prev) => {
              const y = Math.min(Number(currentYearIST), Math.max(2020, Number(prev) + delta));
              return String(y);
            })
          }
          onSelectCustomerProfile={(uid) => void openCustomerProfile(uid)}
        />
      )}

      {/* TAB 3: CHARTS & MONITORING AUDIT LOGS */}
      {panelTab === 'analytics' && report && (
        <div className="space-y-6">
          <UsageChartsSection
            data={report}
            onSelectCustomerProfile={(uid) => void openCustomerProfile(uid)}
          />

          <div
            className="rounded-3xl border border-[#E3EAE5] bg-white overflow-hidden shadow-xs"
            data-testid="monitoring-audit-logs-panel"
          >
            <div className="px-5 py-3.5 bg-[#F8FAF8] border-b border-[#E3EAE5] flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold font-display text-[#173B32] flex items-center gap-1.5">
                  <History className="w-4 h-4 text-[#087F5B]" />
                  <span>Master Admin Monitoring Audit Log</span>
                </h4>
                <p className="text-[11px] text-slate-500">
                  Tracks Master Admin portal access, failed attempts, timeout updates &amp; customer usage limit changes
                </p>
              </div>
              <span className="text-xs font-bold text-slate-500 tabular-nums">
                {report.monitoringAuditLogs.length} events
              </span>
            </div>

            {report.monitoringAuditLogs.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No Master Admin monitoring audit events recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-[#E3EAE5]/70 max-h-[340px] overflow-y-auto">
                {report.monitoringAuditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-[#F8FAF8]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                            log.action === 'failed_master_admin_login'
                              ? 'bg-rose-100 text-rose-800 border border-rose-200'
                              : log.action === 'master_admin_login'
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                : 'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {log.action.replace(/_/g, ' ')}
                        </span>
                        <span className="font-bold text-[#173B32]">{log.details}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Actor: {log.actor}
                        {log.targetUid ? ` • Target UID: ${log.targetUid}` : ''}
                      </p>
                    </div>
                    <span className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                      {formatISTDateTimeDisplay(log.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: BACKUP HEALTH & DISASTER RECOVERY CONTROL CENTER */}
      {panelTab === 'backups' && (
        <BackupControlCenterSection
          data={backupControl}
          loading={backupControlLoading}
          error={backupControlError}
          onRefresh={() => void loadBackupControlCenter()}
          onRunCleanup={handleRunBackupCleanup}
          cleanupBusy={backupCleanupBusy}
          adminToken={getAdminAuthToken()}
        />
      )}

      {/* Usage Limit Configuration Modal (Global & Individual Customer) */}
      <UsageLimitModal
        isOpen={limitModalState !== null}
        mode={limitModalState?.mode || 'global'}
        customer={limitModalState?.customer || null}
        usageLimits={report?.usageLimits || createDefaultUsageLimitConfig()}
        adminToken={getAdminAuthToken()}
        onClose={() => setLimitModalState(null)}
        onSaved={() => void loadActivity({ syncCloudFirst: false })}
      />

      {/* Dedicated Customer Usage Profile Modal (Privacy-Isolated) */}
      <CustomerUsageProfileModal
        customer={activeProfileCustomer || null}
        customerSessions={profileSessions}
        loadingSessions={profileLoading}
        onClose={() => {
          setProfileUid(null);
          setProfileCustomerOverride(null);
          setProfileSessions([]);
        }}
        onEditLimit={(cust) => setLimitModalState({ mode: 'customer', customer: cust })}
      />

      {/* Portaled Calendar Date Picker for Custom History Filter */}
      <CalendarDateModal
        isOpen={calendarTarget !== null}
        onClose={() => setCalendarTarget(null)}
        title={calendarTarget === 'from' ? 'Select From Date (IST)' : 'Select To Date (IST)'}
        selectedDate={calendarTarget === 'from' ? fromDate : toDate}
        onSelectDate={(dateStr) => {
          if (calendarTarget === 'from') setFromDate(dateStr);
          else if (calendarTarget === 'to') setToDate(dateStr);
          setPage(1);
        }}
      />
    </div>
  );
};
