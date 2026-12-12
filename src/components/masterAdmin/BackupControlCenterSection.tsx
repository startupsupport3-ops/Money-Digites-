import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AdminBackupControlCenterResponse,
  BackupCleanupPreviewResponse,
  CustomerBackupHealthStatus,
} from '../../types/finance';
import {
  AdminEmailBackupStatusResponse,
  fetchAdminEmailBackupStatus,
  restoreFromAdminEmailBackupArchive,
  runAdminEmailBackupNow,
  testAdminEmailBackupSmtp,
  updateAdminEmailBackupConfig,
} from '../../utils/activityTrackerClient';
import { formatISTDateTimeDisplay } from '../../utils/dateIST';
import { BackupServiceConsoleCard } from './BackupServiceConsoleCard';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  History,
  Lock,
  Mail,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';

interface BackupControlCenterSectionProps {
  data: AdminBackupControlCenterResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onRunCleanup?: (preview: BackupCleanupPreviewResponse) => Promise<void>;
  cleanupBusy?: boolean;
  adminToken?: string | null;
}

function formatBytesHuman(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const BackupControlCenterSection: React.FC<BackupControlCenterSectionProps> = ({
  data,
  loading,
  error,
  onRefresh,
  onRunCleanup,
  cleanupBusy = false,
  adminToken = null,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CustomerBackupHealthStatus | 'alerts'>('all');
  const [auditFilter, setAuditFilter] = useState<string>('all');
  const [cleanupConfirmArmed, setCleanupConfirmArmed] = useState(false);

  const [emailBackup, setEmailBackup] = useState<AdminEmailBackupStatusResponse | null>(null);
  const [emailInput, setEmailInput] = useState('');
  const [maxMbInput, setMaxMbInput] = useState(18);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [schedDaily, setSchedDaily] = useState(true);
  const [schedDailyTime, setSchedDailyTime] = useState('02:30');
  const [schedWeekly, setSchedWeekly] = useState(true);
  const [schedMonthly, setSchedMonthly] = useState(true);
  const [schedPreUpgrade, setSchedPreUpgrade] = useState(true);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [restoreConfirmId, setRestoreConfirmId] = useState<string | null>(null);

  const loadEmailBackup = useCallback(async () => {
    try {
      const status = await fetchAdminEmailBackupStatus({ adminToken });
      setEmailBackup(status);
      setEmailInput(status.adminEmail || '');
      setMaxMbInput(status.maxAttachmentMb || 18);
      setEmailEnabled(status.enabled);
      setSchedDaily(status.schedules.dailyAuto);
      setSchedDailyTime(status.schedules.dailyTimeIST || '02:30');
      setSchedWeekly(status.schedules.weeklyVerification);
      setSchedMonthly(status.schedules.monthlyFullArchive);
      setSchedPreUpgrade(status.schedules.preUpgradeTrigger);
    } catch {
      // ignore if endpoint unavailable offline
    }
  }, [adminToken]);

  useEffect(() => {
    void loadEmailBackup();
  }, [loadEmailBackup]);

  const handleSaveEmailConfig = async () => {
    if (emailBusy) return;
    setEmailBusy(true);
    setEmailFeedback(null);
    try {
      const next = await updateAdminEmailBackupConfig({
        adminToken,
        adminEmail: emailInput.trim(),
        enabled: emailEnabled,
        maxAttachmentMb: maxMbInput,
        schedules: {
          dailyAuto: schedDaily,
          dailyTimeIST: schedDailyTime,
          weeklyVerification: schedWeekly,
          monthlyFullArchive: schedMonthly,
          preUpgradeTrigger: schedPreUpgrade,
        },
      });
      setEmailBackup(next);
      setEmailFeedback({ tone: 'ok', text: 'Master Admin Email Backup settings saved.' });
    } catch (err: any) {
      setEmailFeedback({ tone: 'err', text: err?.message || 'Failed to save email backup configuration.' });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleTestSmtp = async () => {
    if (emailBusy) return;
    setEmailBusy(true);
    setEmailFeedback(null);
    try {
      const res = await testAdminEmailBackupSmtp({
        adminToken,
        adminEmail: emailInput.trim(),
        sendTestMail: Boolean(emailInput.trim()),
      });
      setEmailFeedback({ tone: res.ok ? 'ok' : 'warn', text: res.message });
    } finally {
      setEmailBusy(false);
    }
  };

  const handleRunEmailBackup = async (
    trigger: 'manual' | 'weekly_verification' | 'monthly_full_archive' | 'pre_upgrade' = 'manual'
  ) => {
    if (emailBusy) return;
    setEmailBusy(true);
    setEmailFeedback(null);
    try {
      const res = await runAdminEmailBackupNow({
        adminToken,
        trigger,
        adminEmail: emailInput.trim(),
      });
      if (res.status) setEmailBackup(res.status);
      setEmailFeedback({
        tone: res.ok ? 'ok' : 'warn',
        text: res.ok
          ? `Verified encrypted backup (${res.status?.lastFileName || 'archive'}) dispatched successfully.`
          : res.error || 'Email backup did not dispatch.',
      });
      onRefresh();
    } finally {
      setEmailBusy(false);
    }
  };

  const handleDownloadAdminBackup = async (backupId: string, fileName: string) => {
    try {
      const headers: Record<string, string> = {};
      if (adminToken && !adminToken.startsWith('offline-admin-')) {
        headers.Authorization = `Bearer ${adminToken}`;
      }
      const res = await fetch(`/api/admin/email-backup/download/${encodeURIComponent(backupId)}`, {
        method: 'GET',
        credentials: 'same-origin',
        headers,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setEmailFeedback({ tone: 'err', text: (err as any).error || 'Download failed.' });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName || 'kutumba_admin_backup.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      setEmailFeedback({ tone: 'err', text: err?.message || 'Unable to download backup archive.' });
    }
  };

  const handleRestoreAdminBackup = async (backupId: string) => {
    if (emailBusy) return;
    setEmailBusy(true);
    setEmailFeedback(null);
    try {
      const res = await restoreFromAdminEmailBackupArchive({ adminToken, backupId });
      setRestoreConfirmId(null);
      setEmailFeedback({
        tone: 'ok',
        text: `Restored from ${res.fileName}. Safety pre-restore snapshot saved as ${res.preRestoreFileName}.`,
      });
      onRefresh();
    } catch (err: any) {
      setEmailFeedback({ tone: 'err', text: err?.message || 'Restore failed.' });
    } finally {
      setEmailBusy(false);
    }
  };

  const filteredCustomers = useMemo(() => {
    const list = data?.customers || [];
    const needle = search.trim().toLowerCase();
    return list.filter((c) => {
      if (statusFilter === 'alerts') {
        if (c.status === 'healthy' && c.integrityStatus === 'verified') return false;
      } else if (statusFilter !== 'all' && c.status !== statusFilter) {
        return false;
      }
      if (!needle) return true;
      return (
        c.userName.toLowerCase().includes(needle) ||
        (c.email || '').toLowerCase().includes(needle) ||
        c.uid.toLowerCase().includes(needle) ||
        (c.lastBackupFileName || '').toLowerCase().includes(needle)
      );
    });
  }, [data?.customers, search, statusFilter]);

  const filteredAudit = useMemo(() => {
    const list = data?.auditHistory || [];
    if (auditFilter === 'all') return list;
    return list.filter((entry) => entry.eventType === auditFilter);
  }, [data?.auditHistory, auditFilter]);

  const summary = data?.summary;
  const masterKeyStatus = data?.serverBackupStatus?.backupMasterKeyStatus;
  const cleanupPreview = data?.serverCleanupPreview;

  const renderHealthBadge = (status: CustomerBackupHealthStatus) => {
    switch (status) {
      case 'healthy':
        return (
          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
            <CheckCircle2 className="w-3 h-3" />
            Healthy
          </span>
        );
      case 'failed':
        return (
          <span className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-extrabold text-rose-800">
            <ShieldAlert className="w-3 h-3" />
            Failed
          </span>
        );
      case 'delayed':
        return (
          <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
            <AlertTriangle className="w-3 h-3" />
            Delayed (&gt;48h)
          </span>
        );
      case 'warning':
        return (
          <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
            <AlertTriangle className="w-3 h-3" />
            Attention
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
            Never Run
          </span>
        );
    }
  };

  return (
    <div className="space-y-5" data-testid="backup-control-center">
      {/* Header & Strict Privacy Note */}
      <div className="rounded-3xl border border-[#E3EAE5] bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm sm:text-base font-extrabold font-display text-[#173B32] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#087F5B]" />
              <span>Workspace Backup Health &amp; Disaster Recovery Control Center</span>
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Read-only health metadata, integrity checksums, storage telemetry &amp; audit logs. Customer financial contents, keys &amp; passwords are never exposed.
            </p>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            data-testid="refresh-backup-control-center-btn"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:brightness-110 disabled:opacity-50 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Health</span>
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
            {error}
          </div>
        )}

        {/* Master Encryption Key Safety Status */}
        {masterKeyStatus && masterKeyStatus.severity !== 'ok' && masterKeyStatus.warning && (
          <div
            data-testid="backup-master-key-alert"
            className={`rounded-2xl border px-4 py-3 text-xs space-y-1 ${
              masterKeyStatus.severity === 'error'
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2 font-extrabold">
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                Encryption Key Status:{' '}
                {masterKeyStatus.mode === 'invalid_env'
                  ? 'Invalid BACKUP_MASTER_KEY Format'
                  : masterKeyStatus.mode === 'uninitialized'
                    ? 'Missing Master Key for Existing Archives'
                    : 'Disk Key Fallback (Configure Env Var)'}
              </span>
            </div>
            <p className="leading-relaxed">{masterKeyStatus.warning}</p>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5">
            <div className="flex items-center justify-between text-[#173B32]/75">
              <span className="text-[10px] font-bold uppercase tracking-wider">Customers</span>
              <Users className="w-4 h-4 text-[#087F5B]" />
            </div>
            <p className="text-xl font-black text-[#173B32] mt-1 tabular-nums">
              {summary?.totalRegisteredCustomers ?? 0}
            </p>
            <p className="text-[11px] text-slate-500">Tracked accounts</p>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5">
            <div className="flex items-center justify-between text-emerald-800">
              <span className="text-[10px] font-bold uppercase tracking-wider">Verified</span>
              <ShieldCheck className="w-4 h-4" />
            </div>
            <p className="text-xl font-black text-emerald-900 mt-1 tabular-nums">
              {summary?.customersWithVerifiedBackups ?? 0}
            </p>
            <p className="text-[11px] text-emerald-800/80">Healthy &amp; SHA-verified</p>
          </div>

          <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-3.5">
            <div className="flex items-center justify-between text-rose-800">
              <span className="text-[10px] font-bold uppercase tracking-wider">Failed / Issues</span>
              <ShieldAlert className="w-4 h-4" />
            </div>
            <p className="text-xl font-black text-rose-900 mt-1 tabular-nums">
              {summary?.customersWithFailures ?? 0}
            </p>
            <p className="text-[11px] text-rose-700">Failed or corrupt check</p>
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
            <div className="flex items-center justify-between text-amber-800">
              <span className="text-[10px] font-bold uppercase tracking-wider">Delayed / Never</span>
              <AlertTriangle className="w-4 h-4" />
            </div>
            <p className="text-xl font-black text-amber-900 mt-1 tabular-nums">
              {summary?.customersDelayedOrNever ?? 0}
            </p>
            <p className="text-[11px] text-amber-800/80">&gt;48h stale or no backup</p>
          </div>

          <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3.5">
            <div className="flex items-center justify-between text-indigo-800">
              <span className="text-[10px] font-bold uppercase tracking-wider">Chunked Accounts</span>
              <Database className="w-4 h-4" />
            </div>
            <p className="text-xl font-black text-indigo-900 mt-1 tabular-nums">
              {summary?.customersWithChunkedBackups ?? 0}
            </p>
            <p className="text-[11px] text-indigo-800/80">Large snapshot users</p>
          </div>

          <div className="rounded-2xl border border-[#D6B46A]/60 bg-[#FDF8EC] p-3.5">
            <div className="flex items-center justify-between text-[#8C6D23]">
              <span className="text-[10px] font-bold uppercase tracking-wider">Total Storage</span>
              <HardDrive className="w-4 h-4" />
            </div>
            <p className="text-lg font-black text-[#173B32] mt-1 tabular-nums truncate">
              {formatBytesHuman(summary?.totalStorageUsedBytes)}
            </p>
            <p className="text-[11px] text-[#8C6D23] tabular-nums">
              Server: {formatBytesHuman(summary?.serverStorageBytes)}
            </p>
          </div>
        </div>
      </div>

      {/* Independent Backup Service, Master Encryption Key & Verified Preview/Restore */}
      <BackupServiceConsoleCard adminToken={adminToken} onRefreshParent={onRefresh} />

      {/* Master Admin Server-Side Email Backup (Separate from Customer Drive Backups) */}
      <div
        className="rounded-3xl border border-[#D6B46A]/60 bg-white p-5 shadow-xs space-y-4"
        data-testid="admin-email-backup-panel"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h5 className="text-sm sm:text-base font-extrabold font-display text-[#173B32] flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#087F5B]" />
              <span>Master Admin Server-Side Email Backup</span>
              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-[#FDF8EC] text-[#8C6D23] border border-[#D6B46A]/50">
                Sanitized • Admin Only
              </span>
            </h5>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Separate from Customer Google Drive backups. Strips all password hashes, salts &amp; tokens, verifies SHA-256 checksums, and runs unattended on server schedules even when browser is closed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={emailBusy}
              onClick={() => void handleTestSmtp()}
              data-testid="test-admin-email-smtp-btn"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3 py-1.5 text-xs font-bold text-[#173B32] hover:bg-[#EEF3F0] disabled:opacity-50"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>Test SMTP</span>
            </button>
            <button
              type="button"
              disabled={emailBusy}
              onClick={() => void handleRunEmailBackup('manual')}
              data-testid="run-admin-email-backup-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:brightness-110 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{emailBusy ? 'Working...' : 'Run Email Backup Now'}</span>
            </button>
          </div>
        </div>

        {emailBackup && !emailBackup.smtp.configured && (
          <div
            data-testid="admin-email-smtp-warning"
            className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-extrabold">SMTP Email Transport Not Configured on Server</p>
              <p className="mt-0.5">
                Missing environment variable(s):{' '}
                <code className="font-mono font-bold">{emailBackup.smtp.missingVars.join(', ')}</code>. Manual runs still create verified AES-256-GCM archives locally, but unattended email dispatch requires SMTP configuration.
              </p>
            </div>
          </div>
        )}

        {emailFeedback && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
              emailFeedback.tone === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : emailFeedback.tone === 'warn'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            {emailFeedback.text}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="space-y-1">
            <label htmlFor="admin-backup-email-input" className="font-bold text-[#173B32]">
              Master Admin Recipient Email
            </label>
            <input
              id="admin-backup-email-input"
              type="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="admin@domain.com"
              className="w-full rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3 py-2 text-xs font-semibold text-[#173B32] focus:border-[#087F5B] focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="admin-backup-max-mb" className="font-bold text-[#173B32]">
              Attachment Limit (MB) — Link Fallback Above
            </label>
            <input
              id="admin-backup-max-mb"
              type="number"
              min={1}
              max={25}
              value={maxMbInput}
              onChange={(e) => setMaxMbInput(Number(e.target.value) || 18)}
              className="w-full rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3 py-2 text-xs font-semibold text-[#173B32] focus:border-[#087F5B] focus:outline-none"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="admin-backup-time-ist" className="font-bold text-[#173B32]">
              Server Schedule Time (IST)
            </label>
            <input
              id="admin-backup-time-ist"
              type="time"
              value={schedDailyTime}
              onChange={(e) => setSchedDailyTime(e.target.value || '02:30')}
              className="w-full rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3 py-2 text-xs font-semibold text-[#173B32] focus:border-[#087F5B] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 font-bold text-[#173B32] cursor-pointer">
              <input
                type="checkbox"
                checked={emailEnabled}
                onChange={(e) => setEmailEnabled(e.target.checked)}
                className="rounded text-[#087F5B]"
              />
              <span>Auto-Schedule Enabled</span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={schedDaily}
                onChange={(e) => setSchedDaily(e.target.checked)}
              />
              <span>Daily Auto</span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={schedWeekly}
                onChange={(e) => setSchedWeekly(e.target.checked)}
              />
              <span>Weekly Verification (Sun)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={schedMonthly}
                onChange={(e) => setSchedMonthly(e.target.checked)}
              />
              <span>Monthly Archive (1st)</span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={schedPreUpgrade}
                onChange={(e) => setSchedPreUpgrade(e.target.checked)}
              />
              <span>Pre-Upgrade Snapshot</span>
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={emailBusy}
              onClick={() => void handleRunEmailBackup('pre_upgrade')}
              className="inline-flex items-center gap-1 rounded-xl border border-[#D6B46A] bg-[#FDF8EC] px-3 py-1.5 font-bold text-[#8C6D23] hover:bg-[#F9EFD4] disabled:opacity-50"
            >
              <span>Pre-Upgrade Backup</span>
            </button>
            <button
              type="button"
              disabled={emailBusy}
              onClick={() => void handleSaveEmailConfig()}
              data-testid="save-admin-email-config-btn"
              className="inline-flex items-center gap-1 rounded-xl bg-[#173B32] px-3 py-1.5 font-bold text-white hover:bg-[#064E3B] disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Email Policy</span>
            </button>
          </div>
        </div>

        {emailBackup && emailBackup.history.length > 0 && (
          <div className="rounded-2xl border border-[#E3EAE5] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#F8FAF8] border-b border-[#E3EAE5] flex items-center justify-between text-xs">
              <span className="font-extrabold text-[#173B32]">
                Admin Email Backup Dispatch History ({emailBackup.history.length})
              </span>
              <span className="text-[11px] text-slate-500">
                Last Success:{' '}
                <strong>
                  {emailBackup.lastSuccessAt
                    ? formatISTDateTimeDisplay(emailBackup.lastSuccessAt)
                    : 'Not dispatched yet'}
                </strong>
              </span>
            </div>
            <div className="divide-y divide-[#E3EAE5]/70 max-h-56 overflow-y-auto">
              {emailBackup.history.slice(0, 20).map((entry) => (
                <div
                  key={entry.id}
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-[#F8FAF8]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                          entry.status === 'sent' || entry.status === 'link_sent'
                            ? 'bg-emerald-100 text-emerald-800'
                            : entry.status === 'smtp_unconfigured'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {entry.status.replace(/_/g, ' ')}
                      </span>
                      <span className="font-bold text-[#173B32] truncate">
                        {entry.fileName || entry.trigger}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        ({entry.trigger.replace(/_/g, ' ')}) • {formatBytesHuman(entry.sizeBytes)} •{' '}
                        {entry.recordTotalCount} records
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      To: {entry.recipientEmail} • Mode: {entry.deliveryMode.replace(/_/g, ' ')} •{' '}
                      {formatISTDateTimeDisplay(entry.createdAt)}
                      {entry.error ? ` • ${entry.error}` : ''}
                    </p>
                  </div>
                  {entry.verified && entry.fileName && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleDownloadAdminBackup(entry.id, entry.fileName)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E3EAE5] bg-white px-2.5 py-1 text-[11px] font-bold text-[#173B32] hover:bg-[#EEF3F0]"
                      >
                        <Download className="w-3 h-3 text-[#087F5B]" />
                        <span>Download</span>
                      </button>
                      {restoreConfirmId === entry.id ? (
                        <>
                          <button
                            type="button"
                            disabled={emailBusy}
                            onClick={() => void handleRestoreAdminBackup(entry.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
                          >
                            Confirm Restore
                          </button>
                          <button
                            type="button"
                            onClick={() => setRestoreConfirmId(null)}
                            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-600"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setRestoreConfirmId(entry.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#D6B46A] bg-[#FDF8EC] px-2.5 py-1 text-[11px] font-bold text-[#8C6D23] hover:bg-[#F9EFD4]"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Restore</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Customer Backup Health Table */}
      <div className="rounded-3xl border border-[#E3EAE5] bg-white overflow-hidden shadow-xs">
        <div className="px-5 py-4 bg-[#F8FAF8] border-b border-[#E3EAE5] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h5 className="text-sm font-extrabold text-[#173B32]">
              Per-Customer Backup Health Monitor ({filteredCustomers.length})
            </h5>
            <p className="text-[11px] text-slate-500">
              Tracks latest verified snapshot, checksum integrity, chunk health, storage usage &amp; recovery guidance
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer or UID..."
                aria-label="Search customer backup health"
                className="rounded-xl border border-[#E3EAE5] bg-white pl-8 pr-3 py-1.5 text-xs text-[#173B32] focus:border-[#087F5B] focus:outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              aria-label="Filter backup health status"
              className="rounded-xl border border-[#E3EAE5] bg-white px-3 py-1.5 text-xs font-bold text-[#173B32]"
            >
              <option value="all">All Customers</option>
              <option value="alerts">Needs Attention</option>
              <option value="healthy">Healthy Only</option>
              <option value="failed">Failed Only</option>
              <option value="delayed">Delayed (&gt;48h)</option>
              <option value="never">Never Backed Up</option>
            </select>
          </div>
        </div>

        {filteredCustomers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No customer backup health records match your filter yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[#F8FAF8] border-b border-[#E3EAE5] text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Health</th>
                  <th className="py-3 px-4">Integrity &amp; Encryption</th>
                  <th className="py-3 px-4">Last Verified</th>
                  <th className="py-3 px-4 text-right">Storage / Count</th>
                  <th className="py-3 px-4">Recommended Recovery Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3EAE5]/70">
                {filteredCustomers.map((c) => (
                  <tr key={c.uid} className="hover:bg-[#F8FAF8] align-top">
                    <td className="py-3 px-4">
                      <p className="font-extrabold text-[#173B32]">{c.userName}</p>
                      {c.email && <p className="text-[11px] text-slate-500">{c.email}</p>}
                      <p className="text-[10px] font-mono text-slate-400 mt-0.5">{c.uid}</p>
                    </td>
                    <td className="py-3 px-4 space-y-1">
                      {renderHealthBadge(c.status)}
                      {c.restoreInProgress && (
                        <span className="block text-[10px] font-bold text-indigo-700">
                          Restore Active
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 space-y-1">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          c.integrityStatus === 'verified'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : c.integrityStatus === 'unverified'
                              ? 'bg-slate-100 text-slate-600 border border-slate-200'
                              : 'bg-rose-50 text-rose-800 border border-rose-200'
                        }`}
                      >
                        {c.integrityStatus}
                      </span>
                      <p className="text-[10px] text-slate-600 font-semibold">{c.encryptionStatus}</p>
                      {(c.missingChunksCount > 0 || c.checksumMismatchCount > 0) && (
                        <p className="text-[10px] text-rose-700 font-bold">
                          Missing chunks: {c.missingChunksCount} • Hash mismatch: {c.checksumMismatchCount}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-[11px] text-slate-600 tabular-nums">
                      {c.lastVerifiedBackupAt
                        ? formatISTDateTimeDisplay(c.lastVerifiedBackupAt)
                        : c.lastSuccessfulBackupAt
                          ? formatISTDateTimeDisplay(c.lastSuccessfulBackupAt)
                          : 'Never'}
                      {c.lastError && (
                        <p className="text-[10px] text-rose-600 mt-1 max-w-[200px] whitespace-normal">
                          {c.lastError}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap tabular-nums">
                      <p className="font-extrabold text-[#173B32]">{formatBytesHuman(c.totalStorageBytes)}</p>
                      <p className="text-[10px] text-slate-500">
                        {c.backupCount} backups • {c.chunkedBackupsCount} chunked
                      </p>
                    </td>
                    <td className="py-3 px-4 text-[11px] text-slate-700 max-w-xs">
                      {c.recommendedAction}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Server Retention Cleanup Preview & Protection */}
      {cleanupPreview && (
        <div className="rounded-3xl border border-[#E3EAE5] bg-white p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h5 className="text-sm font-extrabold text-[#173B32] flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-amber-700" />
                <span>Server Backup Retention &amp; Orphaned Artifact Monitor</span>
              </h5>
              <p className="text-[11px] text-slate-500">
                Latest verified archive protected: <strong>{cleanupPreview.protectedLatestBackupName || 'None yet'}</strong> •{' '}
                {cleanupPreview.totalBackupsCount} archive(s) totaling {formatBytesHuman(cleanupPreview.totalStorageBytes)}
              </p>
            </div>
            {onRunCleanup && cleanupPreview.candidates.length > 0 && (
              <div className="flex items-center gap-2">
                {!cleanupConfirmArmed ? (
                  <button
                    type="button"
                    disabled={cleanupBusy || cleanupPreview.restoreInProgress}
                    onClick={() => setCleanupConfirmArmed(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      Review Cleanup ({cleanupPreview.candidates.length} • {formatBytesHuman(cleanupPreview.recoverableBytes)})
                    </span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={cleanupBusy || cleanupPreview.restoreInProgress}
                      onClick={async () => {
                        await onRunCleanup(cleanupPreview);
                        setCleanupConfirmArmed(false);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      <span>{cleanupBusy ? 'Cleaning...' : 'Confirm Safe Cleanup'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCleanupConfirmArmed(false)}
                      className="rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-600"
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {cleanupPreview.restoreInProgress && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-800">
              Cleanup paused automatically while a restore operation is running.
            </div>
          )}

          {cleanupPreview.candidates.length === 0 ? (
            <p className="text-xs text-emerald-700 font-semibold">
              Storage clean: no stale archives beyond retention ({cleanupPreview.retentionKeepCount}) or orphaned temp files detected.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl max-h-48 overflow-y-auto">
              {cleanupPreview.candidates.map((cand) => (
                <div key={cand.id} className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800 truncate">{cand.name}</p>
                    <p className="text-[10px] text-slate-500">
                      Reason: {cand.reason.replace(/_/g, ' ')} • Modified {formatISTDateTimeDisplay(cand.modifiedAt)}
                    </p>
                  </div>
                  <span className="font-bold text-slate-700 tabular-nums shrink-0">
                    {formatBytesHuman(cand.sizeBytes)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Permanent Backup & Recovery Audit History */}
      <div className="rounded-3xl border border-[#E3EAE5] bg-white overflow-hidden shadow-xs" data-testid="backup-recovery-audit-log">
        <div className="px-5 py-3.5 bg-[#F8FAF8] border-b border-[#E3EAE5] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h5 className="text-sm font-extrabold text-[#173B32] flex items-center gap-1.5">
              <History className="w-4 h-4 text-[#087F5B]" />
              <span>Permanent Backup &amp; Recovery Audit History ({filteredAudit.length})</span>
            </h5>
            <p className="text-[11px] text-slate-500">
              Sanitized permanent trail of backup creation, verification, failures, restores, retention cleanups &amp; security blocks
            </p>
          </div>
          <select
            value={auditFilter}
            onChange={(e) => setAuditFilter(e.target.value)}
            aria-label="Filter backup audit event type"
            className="rounded-xl border border-[#E3EAE5] bg-white px-3 py-1.5 text-xs font-bold text-[#173B32]"
          >
            <option value="all">All Event Types</option>
            <option value="backup_created">Backup Created</option>
            <option value="backup_verified">Backup Verified</option>
            <option value="backup_failed">Backup Failed</option>
            <option value="restore_initiated">Restore Initiated</option>
            <option value="restore_completed">Restore Completed</option>
            <option value="restore_failed">Restore Failed</option>
            <option value="retention_cleanup">Retention Cleanup</option>
            <option value="security_validation_failed">Security Blocks</option>
          </select>
        </div>

        {filteredAudit.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            No backup or recovery audit events recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-[#E3EAE5]/70 max-h-[360px] overflow-y-auto">
            {filteredAudit.map((entry) => (
              <div key={entry.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs hover:bg-[#F8FAF8]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${
                        entry.status === 'blocked' || entry.eventType === 'security_validation_failed'
                          ? 'bg-rose-100 text-rose-800 border border-rose-200'
                          : entry.status === 'failed'
                            ? 'bg-amber-100 text-amber-800 border border-amber-200'
                            : entry.eventType === 'restore_completed' || entry.eventType === 'backup_verified'
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              : 'bg-slate-100 text-slate-700 border border-slate-200'
                      }`}
                    >
                      {entry.eventType.replace(/_/g, ' ')}
                    </span>
                    <span className="font-bold text-[#173B32]">{entry.details}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Actor: {entry.actor}
                    {entry.targetUid ? ` • Target UID: ${entry.targetUid}` : ''}
                    {entry.fileName ? ` • File: ${entry.fileName}` : ''}
                    {entry.encryptionStatus ? ` • ${entry.encryptionStatus}` : ''}
                  </p>
                </div>
                <span className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                  {formatISTDateTimeDisplay(entry.timestamp)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
