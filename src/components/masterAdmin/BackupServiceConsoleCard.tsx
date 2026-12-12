import React, { useCallback, useEffect, useState } from 'react';
import {
  BackupServiceStatusResponse,
  RestoreVerificationReport,
} from '../../types/finance';
import {
  configureBackupMasterKey,
  deleteBackupServiceArchive,
  executeBackupServiceRestore,
  exportBackupMasterKeyRecovery,
  fetchBackupServiceStatus,
  quarantineLegacyBackups,
  resolveBackupServiceErrorApi,
  runBackupServiceBackupNow,
  verifyBackupServiceArchive,
} from '../../utils/activityTrackerClient';
import { formatISTDateTimeDisplay } from '../../utils/dateIST';
import {
  Archive,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Download,
  FileArchive,
  HardDrive,
  History,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';

interface BackupServiceConsoleCardProps {
  adminToken: string | null;
  onRefreshParent: () => void;
}

function formatBytesHuman(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const BackupServiceConsoleCard: React.FC<BackupServiceConsoleCardProps> = ({
  adminToken,
  onRefreshParent,
}) => {
  const [svc, setSvc] = useState<BackupServiceStatusResponse | null>(null);
  const [svcLoading, setSvcLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // Password-gated Key Recovery & Key Configuration states
  const [panelMode, setPanelMode] = useState<'none' | 'recovery' | 'rotate_key' | 'quarantine'>('none');
  const [keyPassword, setKeyPassword] = useState('');
  const [keyConfirmChecked, setKeyConfirmChecked] = useState(false);
  const [keyInputMode, setKeyInputMode] = useState<'generate' | 'custom_hex'>('generate');
  const [customHexInput, setCustomHexInput] = useState('');
  const [quarantineOnRotate, setQuarantineOnRotate] = useState(true);
  const [recoveryBundle, setRecoveryBundle] = useState<{
    keyHex: string;
    fingerprintSha256: string;
    mode: 'env' | 'disk_file';
    exportedAtIST: string;
    renderInstructions: string[];
  } | null>(null);
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  // Verify / Preview / Restore states
  const [previewTarget, setPreviewTarget] = useState<{
    source: 'local_file' | 'upload';
    localFileName?: string;
    base64Data?: string;
    fileName: string;
    report: RestoreVerificationReport;
  } | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);

  // Archive deletion confirmation
  const [deleteTargetName, setDeleteTargetName] = useState<string | null>(null);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);

  // Quarantine drawer
  const [showQuarantineList, setShowQuarantineList] = useState(false);

  const loadStatus = useCallback(async () => {
    setSvcLoading(true);
    try {
      const next = await fetchBackupServiceStatus({ adminToken });
      setSvc(next);
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || 'Unable to load Backup Service status.' });
    } finally {
      setSvcLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const clearPanelInputs = () => {
    setKeyPassword('');
    setKeyConfirmChecked(false);
    setCustomHexInput('');
    setRecoveryBundle(null);
    setCopiedRecovery(false);
  };

  const handleRunBackup = async (uploadToDrive: boolean) => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await runBackupServiceBackupNow({ adminToken, uploadToDrive });
      setSvc(res.status);
      setFeedback({
        tone: 'ok',
        text: `Verified AES-256-GCM encrypted backup created: ${res.fileName || 'archive'}.`,
      });
      onRefreshParent();
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || 'Backup creation failed.' });
      await loadStatus();
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyLocalArchive = async (fileName: string) => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    setRestorePassword('');
    setRestoreConfirmed(false);
    try {
      const res = await verifyBackupServiceArchive({
        adminToken,
        source: 'local_file',
        localFileName: fileName,
      });
      if (res.status) setSvc(res.status);
      setPreviewTarget({
        source: 'local_file',
        localFileName: fileName,
        fileName,
        report: res.report,
      });
      setFeedback({
        tone: res.valid ? 'ok' : 'err',
        text: res.valid
          ? `Integrity check passed for ${fileName}. Review counts below before confirming restore.`
          : `Integrity check failed for ${fileName}: ${res.report.errors.join('; ')}`,
      });
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || 'Failed to verify archive.' });
    } finally {
      setBusy(false);
    }
  };

  const handleUploadBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busy) return;
    setBusy(true);
    setFeedback(null);
    setRestorePassword('');
    setRestoreConfirmed(false);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Unable to read selected backup file.'));
        reader.readAsDataURL(file);
      });
      const res = await verifyBackupServiceArchive({
        adminToken,
        source: 'upload',
        base64Data,
        fileName: file.name,
      });
      if (res.status) setSvc(res.status);
      setPreviewTarget({
        source: 'upload',
        base64Data,
        fileName: file.name,
        report: res.report,
      });
      setFeedback({
        tone: res.valid ? 'ok' : 'err',
        text: res.valid
          ? `Uploaded backup "${file.name}" verified cleanly. Confirm below to restore.`
          : `Uploaded backup failed verification: ${res.report.errors.join('; ')}`,
      });
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || 'Unable to inspect uploaded file.' });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!previewTarget || !previewTarget.report.valid || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await executeBackupServiceRestore({
        adminToken,
        adminPassword: restorePassword,
        confirmed: restoreConfirmed,
        source: previewTarget.source,
        localFileName: previewTarget.localFileName,
        base64Data: previewTarget.base64Data,
        fileName: previewTarget.fileName,
      });
      setSvc(res.status);
      setPreviewTarget(null);
      setRestorePassword('');
      setRestoreConfirmed(false);
      setFeedback({
        tone: 'ok',
        text: `Workspace restored cleanly from ${res.report.fileName}. Safety checkpoint saved as ${res.preRestoreFileName}.`,
      });
      onRefreshParent();
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || 'Restore failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadArchive = async (fileName: string) => {
    try {
      const headers: Record<string, string> = {};
      if (adminToken && !adminToken.startsWith('offline-admin-')) {
        headers.Authorization = `Bearer ${adminToken}`;
      }
      const res = await fetch(`/api/backup-service/archives/${encodeURIComponent(fileName)}/download`, {
        method: 'GET',
        credentials: 'same-origin',
        headers,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setFeedback({ tone: 'err', text: (err as any).error || 'Download failed.' });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || 'Archive download failed.' });
    }
  };

  const handleDeleteArchive = async () => {
    if (!deleteTargetName || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await deleteBackupServiceArchive({
        adminToken,
        fileName: deleteTargetName,
        adminPassword: deletePassword,
        confirmed: deleteConfirmed,
      });
      setSvc(res.status);
      setDeleteTargetName(null);
      setDeletePassword('');
      setDeleteConfirmed(false);
      setFeedback({
        tone: 'ok',
        text: `Deleted archive ${res.deletedFileName} (${formatBytesHuman(res.freedBytes)} freed).`,
      });
      onRefreshParent();
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || 'Archive deletion cancelled.' });
    } finally {
      setBusy(false);
    }
  };

  const handleExportRecoveryKey = async () => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const bundle = await exportBackupMasterKeyRecovery({
        adminToken,
        adminPassword: keyPassword,
      });
      setRecoveryBundle(bundle);
      setKeyPassword('');
      setFeedback({
        tone: 'ok',
        text: `Recovery bundle unlocked (Fingerprint: ${bundle.fingerprintSha256}). Save this key in a secure offline vault.`,
      });
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || 'Failed to unlock recovery bundle.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadRecoverySheet = () => {
    if (!recoveryBundle) return;
    const text = [
      'KUTUMBA FINANCE - ENCRYPTED BACKUP MASTER KEY RECOVERY SHEET',
      `Exported At (IST): ${recoveryBundle.exportedAtIST}`,
      `Key SHA-256 Fingerprint: ${recoveryBundle.fingerprintSha256}`,
      `Source Mode: ${recoveryBundle.mode}`,
      '',
      `BACKUP_MASTER_KEY=${recoveryBundle.keyHex}`,
      '',
      'Notes:',
      ...recoveryBundle.renderInstructions.map((line) => `- ${line}`),
      '',
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kutumba_backup_key_recovery_${recoveryBundle.fingerprintSha256}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyRecoveryKey = async () => {
    if (!recoveryBundle) return;
    try {
      await navigator.clipboard.writeText(recoveryBundle.keyHex);
      setCopiedRecovery(true);
      setTimeout(() => setCopiedRecovery(false), 2500);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleRotateOrConfigureKey = async () => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await configureBackupMasterKey({
        adminToken,
        adminPassword: keyPassword,
        confirmed: keyConfirmChecked,
        mode: keyInputMode,
        customKeyHex: keyInputMode === 'custom_hex' ? customHexInput.trim() : undefined,
        quarantineExisting: quarantineOnRotate,
        createImmediateBackup: true,
      });
      setSvc(res.status);
      clearPanelInputs();
      setPanelMode('none');
      setFeedback({
        tone: 'ok',
        text: `Master encryption key configured (Fingerprint: ${res.fingerprintSha256}). Verified snapshot created: ${res.createdBackupFileName || 'ready'}.${res.envOverrideNote ? ` ${res.envOverrideNote}` : ''}`,
      });
      onRefreshParent();
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || 'Failed to configure encryption key.' });
    } finally {
      setBusy(false);
    }
  };

  const handleQuarantineLegacy = async () => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await quarantineLegacyBackups({
        adminToken,
        adminPassword: keyPassword,
        confirmed: keyConfirmChecked,
      });
      setSvc(res.status);
      clearPanelInputs();
      setPanelMode('none');
      setFeedback({
        tone: 'ok',
        text: `Safely quarantined ${res.quarantinedCount} undecryptable legacy ZIP archive(s) without deleting any customer or backup data.`,
      });
      onRefreshParent();
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || 'Quarantine operation failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleResolveError = async (errorId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const next = await resolveBackupServiceErrorApi({ adminToken, errorId });
      setSvc(next);
    } catch (err: any) {
      setFeedback({ tone: 'err', text: err?.message || 'Unable to dismiss alert.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="rounded-3xl border border-[#087F5B]/25 bg-white p-5 shadow-xs space-y-5"
      data-testid="backup-service-console"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h5 className="text-sm sm:text-base font-extrabold font-display text-[#173B32] flex items-center gap-2 flex-wrap">
            <HardDrive className="w-4 h-4 text-[#087F5B]" />
            <span>Independent Backup Service &amp; Encrypted Vault</span>
            {svc && (
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase border ${
                  svc.status === 'operational'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : svc.status === 'warning'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-rose-50 text-rose-800 border-rose-200'
                }`}
              >
                {svc.status}
              </span>
            )}
          </h5>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Dedicated AES-256-GCM encryption engine, fingerprint verification, legacy archive quarantine, and Admin-password-gated preview/restore.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={svcLoading || busy}
            onClick={() => void loadStatus()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3 py-1.5 text-xs font-bold text-[#173B32] hover:bg-[#EEF3F0] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${svcLoading ? 'animate-spin' : ''}`} />
            <span>Refresh Service</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRunBackup(false)}
            data-testid="backup-service-run-now-btn"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:brightness-110 disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{busy ? 'Working...' : 'Create Encrypted Backup'}</span>
          </button>

          {svc?.googleDrive.connected && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunBackup(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Backup + Upload to Drive</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-2xl border px-4 py-2.5 text-xs font-semibold ${
            feedback.tone === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : feedback.tone === 'warn'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* 11-Indicator Backup Operations Matrix */}
      {svc && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {/* 1. Service & Persistent Disk */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 font-bold text-[10px] uppercase">
              <span>Service &amp; Storage</span>
              <HardDrive className="w-3.5 h-3.5 text-[#087F5B]" />
            </div>
            <p className="font-extrabold text-[#173B32] capitalize">
              {svc.status} • {svc.persistentStorageWritable ? 'Writable' : 'Read-only Error'}
            </p>
            <p className="text-[11px] text-slate-500">
              Persistent disk: {svc.persistentDiskConfigured ? 'Mounted (DATA_DIR)' : 'Local ./data fallback'}
            </p>
          </div>

          {/* 2 & 3. Last Successful Backup + Size/Type */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 font-bold text-[10px] uppercase">
              <span>Last Verified Backup</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
            </div>
            <p className="font-extrabold text-[#173B32] truncate">
              {svc.lastSuccessfulBackup.fileName || 'No verified backup yet'}
            </p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {svc.lastSuccessfulBackup.timestamp
                ? formatISTDateTimeDisplay(svc.lastSuccessfulBackup.timestamp)
                : 'Never'}{' '}
              • {formatBytesHuman(svc.lastSuccessfulBackup.sizeBytes)} •{' '}
              {svc.lastSuccessfulBackup.backupType || '—'}
            </p>
          </div>

          {/* 4. Next Scheduled Backup */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 font-bold text-[10px] uppercase">
              <span>Next Scheduled Run (IST)</span>
              <Clock className="w-3.5 h-3.5 text-[#087F5B]" />
            </div>
            <p className="font-extrabold text-[#173B32]">{svc.nextScheduledBackup.slotLabel}</p>
            <p className="text-[11px] text-slate-500 tabular-nums">
              {formatISTDateTimeDisplay(svc.nextScheduledBackup.timestampIST)} • Email:{' '}
              {svc.nextScheduledBackup.emailScheduleIST} IST
            </p>
          </div>

          {/* 5. Encryption Status & Fingerprint */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 font-bold text-[10px] uppercase">
              <span>Encryption &amp; Key ID</span>
              <Lock className="w-3.5 h-3.5 text-[#087F5B]" />
            </div>
            <p className="font-extrabold text-[#173B32]">
              {svc.encryption.algorithm} • {svc.encryption.mode === 'env' ? 'Env Var' : svc.encryption.mode}
            </p>
            <p className="text-[11px] text-slate-500 font-mono truncate">
              FP: {svc.encryption.fingerprintSha256 || 'Not Configured'}
            </p>
          </div>

          {/* 6. Integrity Summary */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 font-bold text-[10px] uppercase">
              <span>Archive Integrity</span>
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
            </div>
            <p className="font-extrabold text-[#173B32] capitalize">
              {svc.integritySummary.overallStatus.replace(/_/g, ' ')}
            </p>
            <p className="text-[11px] text-slate-500">
              {svc.integritySummary.verifiedZipCount} Encrypted ZIP • {svc.integritySummary.verifiedJsonCount} JSON •{' '}
              {svc.integritySummary.quarantinedCount} Quarantined
            </p>
          </div>

          {/* 7. Google Drive Connection */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 font-bold text-[10px] uppercase">
              <span>Google Drive Offsite</span>
              <Cloud className="w-3.5 h-3.5 text-indigo-700" />
            </div>
            <p className="font-extrabold text-[#173B32] truncate">
              {svc.googleDrive.connected ? svc.googleDrive.accountEmail || 'Connected' : 'Not Connected'}
            </p>
            <p className="text-[11px] text-slate-500">
              Folder: {svc.googleDrive.folderName} • Queued: {svc.googleDrive.pendingUploadCount}
            </p>
          </div>

          {/* 8. Email Backup Status */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 font-bold text-[10px] uppercase">
              <span>Email Backup (2:30 IST)</span>
              <Mail className="w-3.5 h-3.5 text-[#087F5B]" />
            </div>
            <p className="font-extrabold text-[#173B32]">
              {svc.emailBackup.smtpConfigured ? 'SMTP Ready' : 'SMTP Unconfigured'} •{' '}
              {svc.emailBackup.enabled ? 'Enabled' : 'Paused'}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {svc.emailBackup.recipientEmail || 'Set recipient below'} ({svc.emailBackup.lastStatus})
            </p>
          </div>

          {/* 9 & 10. Restore History & Error Recovery */}
          <div className="rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] p-3.5 space-y-1">
            <div className="flex items-center justify-between text-slate-600 font-bold text-[10px] uppercase">
              <span>Restore Trail &amp; Alerts</span>
              <History className="w-3.5 h-3.5 text-[#087F5B]" />
            </div>
            <p className="font-extrabold text-[#173B32]">
              {svc.restoreHistory.length} Verify/Restore Event(s)
            </p>
            <p
              className={`text-[11px] font-bold ${
                svc.unresolvedErrorCount > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {svc.unresolvedErrorCount > 0
                ? `${svc.unresolvedErrorCount} unresolved service alert(s)`
                : '0 unresolved backup alerts'}
            </p>
          </div>
        </div>
      )}

      {/* Key Recovery, Rotation & Legacy Quarantine Action Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-[#173B32]">
          <KeyRound className="w-4 h-4 text-[#8C6D23]" />
          <span className="font-bold">Admin Encryption Key &amp; Archive Governance</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              clearPanelInputs();
              setPanelMode(panelMode === 'recovery' ? 'none' : 'recovery');
            }}
            data-testid="toggle-key-recovery-panel-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6B46A]/60 bg-[#FDF8EC] px-3 py-1.5 text-xs font-bold text-[#8C6D23] hover:bg-[#F9EED2]"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Export Recovery Key</span>
          </button>

          <button
            type="button"
            onClick={() => {
              clearPanelInputs();
              setPanelMode(panelMode === 'rotate_key' ? 'none' : 'rotate_key');
            }}
            data-testid="toggle-key-rotate-panel-btn"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-[#173B32] hover:bg-slate-100"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Configure / Rotate Key</span>
          </button>

          <button
            type="button"
            onClick={() => {
              clearPanelInputs();
              setPanelMode(panelMode === 'quarantine' ? 'none' : 'quarantine');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>Quarantine Undecryptable ZIPs</span>
          </button>

          {svc && svc.quarantinedArchives.length > 0 && (
            <button
              type="button"
              onClick={() => setShowQuarantineList((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
            >
              <span>Quarantined ({svc.quarantinedArchives.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Password-Gated Key Recovery Panel */}
      {panelMode === 'recovery' && (
        <div
          className="rounded-2xl border border-[#D6B46A]/60 bg-[#FDF8EC] p-4 space-y-3"
          data-testid="key-recovery-export-panel"
        >
          <div className="flex items-center justify-between gap-2">
            <h6 className="text-xs font-extrabold text-[#173B32] flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-[#8C6D23]" />
              <span>Admin-Verified Offline Key Recovery Export</span>
            </h6>
            <button
              type="button"
              onClick={() => {
                clearPanelInputs();
                setPanelMode('none');
              }}
              className="text-xs font-bold text-slate-600 hover:text-slate-900"
            >
              Close
            </button>
          </div>
          <p className="text-[11px] text-[#8C6D23]">
            Enter your Admin password to unlock the current AES-256-GCM master key for safe offline vault backup or Render deployment configuration.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="password"
              value={keyPassword}
              onChange={(e) => setKeyPassword(e.target.value)}
              placeholder="Enter Master Admin password"
              data-testid="key-recovery-password-input"
              className="rounded-xl border border-[#D6B46A]/70 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 w-64"
            />
            <button
              type="button"
              disabled={busy || !keyPassword}
              onClick={() => void handleExportRecoveryKey()}
              data-testid="unlock-key-recovery-btn"
              className="rounded-xl bg-[#8C6D23] px-3.5 py-1.5 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50"
            >
              Unlock Recovery Key
            </button>
          </div>

          {recoveryBundle && (
            <div className="rounded-xl border border-emerald-300 bg-white p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-extrabold text-[#173B32]">
                  Fingerprint: <span className="font-mono">{recoveryBundle.fingerprintSha256}</span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyRecoveryKey()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="w-3 h-3" />
                    <span>{copiedRecovery ? 'Copied!' : 'Copy Hex'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadRecoverySheet}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#087F5B] px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    <Download className="w-3 h-3" />
                    <span>Download .txt Sheet</span>
                  </button>
                </div>
              </div>
              <p className="font-mono text-[11px] bg-slate-900 text-emerald-300 rounded-lg p-2 break-all select-all">
                {recoveryBundle.keyHex}
              </p>
              <ul className="list-disc pl-4 text-[11px] text-slate-600 space-y-0.5">
                {recoveryBundle.renderInstructions.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Password-Gated Key Configure / Rotate Panel */}
      {panelMode === 'rotate_key' && (
        <div
          className="rounded-2xl border border-slate-300 bg-slate-50 p-4 space-y-3"
          data-testid="key-rotate-panel"
        >
          <div className="flex items-center justify-between gap-2">
            <h6 className="text-xs font-extrabold text-[#173B32]">
              Configure or Rotate AES-256-GCM Master Key
            </h6>
            <button
              type="button"
              onClick={() => {
                clearPanelInputs();
                setPanelMode('none');
              }}
              className="text-xs font-bold text-slate-600"
            >
              Cancel
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <label className="flex items-center gap-1.5 font-bold text-slate-700">
              <input
                type="radio"
                checked={keyInputMode === 'generate'}
                onChange={() => setKeyInputMode('generate')}
              />
              <span>Generate Cryptographic 256-bit Key</span>
            </label>
            <label className="flex items-center gap-1.5 font-bold text-slate-700">
              <input
                type="radio"
                checked={keyInputMode === 'custom_hex'}
                onChange={() => setKeyInputMode('custom_hex')}
              />
              <span>Supply Existing 64-Hex Key</span>
            </label>
          </div>
          {keyInputMode === 'custom_hex' && (
            <input
              type="password"
              value={customHexInput}
              onChange={(e) => setCustomHexInput(e.target.value)}
              placeholder="Paste exact 64 hexadecimal characters"
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono"
            />
          )}
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={quarantineOnRotate}
              onChange={(e) => setQuarantineOnRotate(e.target.checked)}
            />
            <span>
              Quarantine existing encrypted ZIPs encrypted with older key (never deleted) &amp; create a fresh verified ZIP immediately
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="password"
              value={keyPassword}
              onChange={(e) => setKeyPassword(e.target.value)}
              placeholder="Enter Master Admin password"
              className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold w-64"
            />
            <label className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <input
                type="checkbox"
                checked={keyConfirmChecked}
                onChange={(e) => setKeyConfirmChecked(e.target.checked)}
              />
              <span>Confirm Master Key change</span>
            </label>
            <button
              type="button"
              disabled={busy || !keyPassword || !keyConfirmChecked}
              onClick={() => void handleRotateOrConfigureKey()}
              className="rounded-xl bg-[#173B32] px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
            >
              Apply Key &amp; Verify Backup
            </button>
          </div>
        </div>
      )}

      {/* Quarantine Panel */}
      {panelMode === 'quarantine' && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h6 className="font-extrabold text-amber-900">
              Safely Quarantine Undecryptable Legacy ZIP Backups
            </h6>
            <button
              type="button"
              onClick={() => {
                clearPanelInputs();
                setPanelMode('none');
              }}
              className="font-bold text-amber-900"
            >
              Cancel
            </button>
          </div>
          <p className="text-[11px] text-amber-900/90">
            Moves only undecryptable encrypted ZIPs into protected quarantine storage with SHA-256 manifest. Verified JSON backups and active customer records are never touched.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="password"
              value={keyPassword}
              onChange={(e) => setKeyPassword(e.target.value)}
              placeholder="Enter Master Admin password"
              className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold w-64"
            />
            <label className="flex items-center gap-1.5 font-bold text-amber-950">
              <input
                type="checkbox"
                checked={keyConfirmChecked}
                onChange={(e) => setKeyConfirmChecked(e.target.checked)}
              />
              <span>Confirm quarantine</span>
            </label>
            <button
              type="button"
              disabled={busy || !keyPassword || !keyConfirmChecked}
              onClick={() => void handleQuarantineLegacy()}
              className="rounded-xl bg-amber-700 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
            >
              Quarantine Undecryptable ZIPs
            </button>
          </div>
        </div>
      )}

      {/* Quarantined Legacy Manifest List */}
      {showQuarantineList && svc && svc.quarantinedArchives.length > 0 && (
        <div
          className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 space-y-2"
          data-testid="quarantined-archives-drawer"
        >
          <h6 className="text-xs font-extrabold text-[#173B32]">
            Quarantined Legacy Encrypted Archives (Preserved — Never Deleted)
          </h6>
          <div className="divide-y divide-amber-200/70">
            {svc.quarantinedArchives.map((item) => (
              <div key={`${item.fileName}-${item.quarantinedAt}`} className="py-2 text-xs space-y-0.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#173B32]">{item.fileName}</span>
                  <span className="text-[11px] text-slate-600 tabular-nums">
                    {formatBytesHuman(item.sizeBytes)} • Quarantined {formatISTDateTimeDisplay(item.quarantinedAt)}
                  </span>
                </div>
                <p className="text-[11px] text-amber-900">{item.reason}</p>
                <p className="text-[10px] font-mono text-slate-500">SHA-256: {item.sha256}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Unresolved Backup Service Errors */}
      {svc && svc.errorLogs.some((e) => !e.resolved) && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4 space-y-2">
          <h6 className="text-xs font-extrabold text-rose-900 flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4" />
            <span>Active Backup Service Error Recovery Alerts</span>
          </h6>
          <div className="space-y-1.5">
            {svc.errorLogs
              .filter((e) => !e.resolved)
              .slice(0, 5)
              .map((errItem) => (
                <div
                  key={errItem.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs"
                >
                  <div>
                    <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-extrabold uppercase mr-2">
                      {errItem.source}
                    </span>
                    <span className="font-semibold text-slate-800">{errItem.message}</span>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      {formatISTDateTimeDisplay(errItem.timestamp)}
                      {errItem.fileName ? ` • ${errItem.fileName}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResolveError(errItem.id)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Mark Resolved
                  </button>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Upload & Preview Verification Box */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E3EAE5] bg-[#F8FAF8] px-4 py-3">
        <div>
          <p className="text-xs font-extrabold text-[#173B32]">
            Verify &amp; Restore Backup File (.json or AES-256-GCM .zip)
          </p>
          <p className="text-[11px] text-slate-500">
            Select an archive below or upload a backup file. Every restore verifies integrity &amp; counts first and creates an automatic pre-restore checkpoint.
          </p>
        </div>
        <label className="inline-flex items-center gap-1.5 cursor-pointer rounded-xl border border-[#087F5B]/40 bg-white px-3.5 py-2 text-xs font-bold text-[#173B32] hover:bg-[#EEF3F0]">
          <Upload className="w-3.5 h-3.5 text-[#087F5B]" />
          <span>Upload Archive to Preview</span>
          <input
            type="file"
            accept=".json,.zip,application/json,application/zip"
            onChange={(e) => void handleUploadBackupFile(e)}
            className="hidden"
          />
        </label>
      </div>

      {/* Preview Before Confirm & Restore */}
      {previewTarget && (
        <div
          className="rounded-2xl border-2 border-[#087F5B]/40 bg-emerald-50/40 p-4 space-y-3"
          data-testid="backup-restore-preview-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h6 className="text-xs sm:text-sm font-extrabold text-[#173B32] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#087F5B]" />
                <span>Restore Preview: {previewTarget.fileName}</span>
              </h6>
              <p className="text-[11px] text-slate-600">
                Format: {previewTarget.report.format} • Encrypted:{' '}
                {previewTarget.report.encrypted ? 'AES-256-GCM' : 'JSON'} • Checksum:{' '}
                {previewTarget.report.checksumVerified ? 'Verified' : 'Failed'} • Uploads:{' '}
                {previewTarget.report.uploadFileCount}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPreviewTarget(null);
                setRestorePassword('');
                setRestoreConfirmed(false);
              }}
              className="text-xs font-bold text-slate-600 hover:text-slate-900"
            >
              Close Preview
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
            <div className="rounded-xl bg-white border border-slate-200 px-3 py-2">
              <span className="text-slate-500">Bank Accounts</span>
              <p className="font-black text-[#173B32] text-sm">{previewTarget.report.recordCounts.bankAccounts}</p>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 px-3 py-2">
              <span className="text-slate-500">Rental Houses</span>
              <p className="font-black text-[#173B32] text-sm">{previewTarget.report.recordCounts.rentalHouses}</p>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 px-3 py-2">
              <span className="text-slate-500">Incomes</span>
              <p className="font-black text-[#173B32] text-sm">{previewTarget.report.recordCounts.incomes}</p>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 px-3 py-2">
              <span className="text-slate-500">Expenses</span>
              <p className="font-black text-[#173B32] text-sm">{previewTarget.report.recordCounts.expenses}</p>
            </div>
            <div className="rounded-xl bg-white border border-slate-200 px-3 py-2">
              <span className="text-slate-500">Loans / Goals</span>
              <p className="font-black text-[#173B32] text-sm">
                {previewTarget.report.recordCounts.loans} / {previewTarget.report.recordCounts.savingsGoals}
              </p>
            </div>
          </div>

          {previewTarget.report.warnings.length > 0 && (
            <div className="text-[11px] text-amber-800 font-semibold">
              Note: {previewTarget.report.warnings.join(' ')}
            </div>
          )}

          {previewTarget.report.errors.length > 0 && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
              {previewTarget.report.errors.join(' ')}
            </div>
          )}

          {previewTarget.report.valid && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <input
                type="password"
                value={restorePassword}
                onChange={(e) => setRestorePassword(e.target.value)}
                placeholder="Enter Master Admin password to authorize"
                data-testid="restore-confirm-password-input"
                className="rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold w-64"
              />
              <label className="flex items-center gap-1.5 text-xs font-bold text-[#173B32]">
                <input
                  type="checkbox"
                  checked={restoreConfirmed}
                  onChange={(e) => setRestoreConfirmed(e.target.checked)}
                />
                <span>I confirm live restore (automatic pre-restore snapshot runs first)</span>
              </label>
              <button
                type="button"
                disabled={busy || !restorePassword || !restoreConfirmed}
                onClick={() => void handleConfirmRestore()}
                data-testid="execute-verified-restore-btn"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{busy ? 'Restoring...' : 'Confirm & Execute Restore'}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Delete Confirmation Bar */}
      {deleteTargetName && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-extrabold text-rose-900">
              Confirm Deletion of Archive: {deleteTargetName}
            </span>
            <button
              type="button"
              onClick={() => {
                setDeleteTargetName(null);
                setDeletePassword('');
                setDeleteConfirmed(false);
              }}
              className="font-bold text-rose-800"
            >
              Cancel
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="Master Admin password"
              className="rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold w-56"
            />
            <label className="flex items-center gap-1.5 font-bold text-rose-950">
              <input
                type="checkbox"
                checked={deleteConfirmed}
                onChange={(e) => setDeleteConfirmed(e.target.checked)}
              />
              <span>Permanently delete this non-protected archive</span>
            </label>
            <button
              type="button"
              disabled={busy || !deletePassword || !deleteConfirmed}
              onClick={() => void handleDeleteArchive()}
              className="rounded-xl bg-rose-700 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
            >
              Delete Archive
            </button>
          </div>
        </div>
      )}

      {/* Active Backup Archives List (Verified JSON + Encrypted ZIPs) */}
      {svc && (
        <div className="border border-[#E3EAE5] rounded-2xl overflow-hidden">
          <div className="px-4 py-2.5 bg-[#F8FAF8] border-b border-[#E3EAE5] flex items-center justify-between">
            <span className="text-xs font-extrabold text-[#173B32] flex items-center gap-1.5">
              <FileArchive className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>Available Backup Archives ({svc.archives.length})</span>
            </span>
            <span className="text-[11px] text-slate-500">
              Retention: Keep {svc.config.retentionZipCount} ZIP + {svc.config.retentionJsonCount} JSON
            </span>
          </div>

          {svc.archives.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              No active backup archives found yet. Click &quot;Create Encrypted Backup&quot; above.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F8FAF8]/60 text-[10px] font-bold uppercase text-slate-500 border-b border-[#E3EAE5]">
                  <tr>
                    <th className="py-2.5 px-4">Archive File</th>
                    <th className="py-2.5 px-4">Type &amp; Encryption</th>
                    <th className="py-2.5 px-4">Created (IST)</th>
                    <th className="py-2.5 px-4 text-right">Size</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3EAE5]/70">
                  {svc.archives.slice(0, 20).map((item) => (
                    <tr key={item.fileName} className="hover:bg-[#F8FAF8]">
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-[#173B32]">{item.fileName}</span>
                          {item.isLatestProtected && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                              Latest Protected
                            </span>
                          )}
                        </div>
                        {item.sha256 && (
                          <p className="text-[10px] font-mono text-slate-400">
                            SHA-256: {item.sha256.slice(0, 20)}...
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className="font-bold text-slate-700">
                          {item.encrypted ? 'AES-256-GCM ZIP' : 'JSON Snapshot'}
                        </span>
                        <p className="text-[10px] text-slate-500 capitalize">
                          {item.backupType.replace(/_/g, ' ')} • {item.destination}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 tabular-nums whitespace-nowrap">
                        {formatISTDateTimeDisplay(item.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-bold text-[#173B32] tabular-nums whitespace-nowrap">
                        {formatBytesHuman(item.sizeBytes)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleVerifyLocalArchive(item.fileName)}
                          data-testid={`verify-archive-btn-${item.fileName}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                        >
                          <ShieldCheck className="w-3 h-3" />
                          <span>Verify &amp; Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownloadArchive(item.fileName)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                        >
                          <Download className="w-3 h-3" />
                        </button>
                        {!item.isLatestProtected && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setDeleteTargetName(item.fileName);
                              setDeletePassword('');
                              setDeleteConfirmed(false);
                            }}
                            title="Delete archive (requires Admin password)"
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
