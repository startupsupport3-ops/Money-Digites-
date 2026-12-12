import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  FolderLock,
  HardDrive,
  History,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { formatISTDateTimeDisplay } from '../utils/dateIST';
import {
  BackupStatusSummary,
  DriveBackupFileItem,
  FamilyFinanceDB,
  RestoreVerificationReport,
} from '../types/finance';
import {
  getCurrentGoogleUser,
  getInMemoryDriveToken,
  initDriveAuthListener,
  signInToGoogleDrive,
  signOutFromGoogleDrive,
} from '../services/googleDriveAuth';
import type { ExtractedUserAttachment } from '../services/userFirestoreDb';
import {
  executeAdminBackupRetentionCleanup,
  previewAdminBackupRetentionCleanup,
} from '../utils/activityTrackerClient';
import type { BackupCleanupPreviewResponse } from '../types/finance';

interface LocalBackupFileItem {
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
}

interface PendingRestoreCandidate {
  mode: 'test' | 'restore';
  source: 'drive' | 'local_file' | 'upload' | 'firebase_cloud';
  fileId?: string;
  driveFile?: DriveBackupFileItem;
  localFileName?: string;
  base64Data?: string;
  uploadedSnapshot?: FamilyFinanceDB | null;
  uploadedAttachments?: ExtractedUserAttachment[];
  fileName: string;
  report: RestoreVerificationReport;
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const RECORD_COUNT_LABELS: Record<string, string> = {
  bankAccounts: 'Bank Accounts',
  rentalHouses: 'Rental Houses',
  incomes: 'Incomes',
  expenses: 'Expenses',
  businessRecords: 'Business Entries',
  savingsGoals: 'Savings Goals',
  loans: 'Loans',
  moneyGiven: 'Money Given / Lent',
  recurringReminders: 'Reminders',
  categories: 'Categories',
  vehicles: 'Vehicles',
  chittis: 'Chittis',
  creditCards: 'Credit Cards',
  budgets: 'Budgets',
  rentLeaseEntries: 'Rent & Lease',
  bankTransfers: 'Bank Transfers',
  businessProfiles: 'Business Profiles',
  businessParties: 'Business Parties',
  businessInventory: 'Business Inventory',
};

interface DriveBackupSyncPanelProps {
  customerSimplified?: boolean;
}

export const DriveBackupSyncPanel: React.FC<DriveBackupSyncPanelProps> = ({
  customerSimplified = false,
}) => {
  const {
    db,
    accountMode,
    firebaseUser,
    isOnline,
    syncStatus,
    pendingSyncCount,
    lastSyncedAt,
    lastSyncError,
    syncProgress,
    syncErrorHistory,
    clearSyncErrorHistory,
    resolveSyncConflict,
    syncNow,
    downloadBackup,
    refreshData,
    getAdminAuthToken,
    userCloudBackupStatus,
    userDriveFiles,
    refreshUserCloudBackups,
    connectUserGoogleDrive,
    disconnectUserGoogleDrive,
    refreshUserGoogleDriveBackups,
    backupUserToGoogleDriveNow,
    downloadUserGoogleDriveBackup,
    verifyUserGoogleDriveBackup,
    createManualUserCloudBackup,
    verifyUserCloudBackupById,
    restoreUserCloudBackupById,
    verifyUploadedUserBackupFile,
    restoreUploadedUserSnapshot,
    downloadUserCompleteZipBackup,
    translate,
  } = useFinance();

  const isFirebaseUser = accountMode === 'firebase_user';

  const [driveStatus, setDriveStatus] = useState<BackupStatusSummary | null>(null);
  const [statusLoaded, setStatusLoaded] = useState<boolean>(isFirebaseUser);
  const [driveFiles, setDriveFiles] = useState<DriveBackupFileItem[]>([]);
  const [localFiles, setLocalFiles] = useState<LocalBackupFileItem[]>([]);
  const [hasLiveDriveToken, setHasLiveDriveToken] = useState<boolean>(() =>
    Boolean(getInMemoryDriveToken())
  );
  const [googleSessionEmail, setGoogleSessionEmail] = useState<string | null>(
    () => getCurrentGoogleUser().email
  );
  const [showHistory, setShowHistory] = useState(isFirebaseUser);
  const [selectedDateFilter, setSelectedDateFilter] = useState<string>('');
  const [zipPassphrase, setZipPassphrase] = useState<string>('');
  const [decryptPassphrase, setDecryptPassphrase] = useState<string>('');

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  // Disconnect confirmation modal
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);

  // Restore verification + confirmation modal
  const [restoreCandidate, setRestoreCandidate] = useState<PendingRestoreCandidate | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const [olderBackupConfirmed, setOlderBackupConfirmed] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);

  // Admin server retention cleanup preview
  const [cleanupPreview, setCleanupPreview] = useState<BackupCleanupPreviewResponse | null>(null);
  const [cleanupPreviewOpen, setCleanupPreviewOpen] = useState(false);
  const [cleanupConfirmed, setCleanupConfirmed] = useState(false);

  useBackOverlay(confirmDisconnectOpen, () => setConfirmDisconnectOpen(false));
  useBackOverlay(Boolean(restoreCandidate), () => {
    if (!restoreBusy) {
      setRestoreCandidate(null);
    }
  });

  const getAdminHeaders = useCallback(
    (includeDriveToken: boolean = false): Record<string, string> => {
      const token = getAdminAuthToken();
      const headers: Record<string, string> = {};
      if (token && !token.startsWith('offline-admin-')) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      if (includeDriveToken) {
        const dt = getInMemoryDriveToken();
        if (dt) headers['X-Drive-Token'] = dt;
      }
      return headers;
    },
    [getAdminAuthToken]
  );

  const fetchBackupStatus = useCallback(async () => {
    if (isFirebaseUser) {
      setStatusLoaded(true);
      if (navigator.onLine) {
        await refreshUserCloudBackups();
      }
      return;
    }
    const token = getAdminAuthToken();
    if (!navigator.onLine || !token || token.startsWith('offline-admin-')) {
      setStatusLoaded(true);
      return;
    }
    try {
      const res = await fetch('/api/backups/status', {
        headers: getAdminHeaders(false),
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.status) setDriveStatus(data.status);
    } catch {
      // Ignore transient offline status checks
    } finally {
      setStatusLoaded(true);
    }
  }, [isFirebaseUser, refreshUserCloudBackups, getAdminAuthToken, getAdminHeaders]);

  const fetchBackupHistory = useCallback(async () => {
    if (isFirebaseUser) {
      if (!navigator.onLine) return;
      setBusyAction('history');
      try {
        await refreshUserCloudBackups();
        if (getInMemoryDriveToken()) {
          const driveRes = await refreshUserGoogleDriveBackups();
          if (driveRes.error) {
            setBanner({ type: 'info', text: driveRes.error });
          }
        }
      } finally {
        setBusyAction(null);
      }
      return;
    }
    const token = getAdminAuthToken();
    if (!navigator.onLine || !token || token.startsWith('offline-admin-')) return;
    setBusyAction('history');
    try {
      const res = await fetch('/api/backups/drive/history', {
        headers: getAdminHeaders(true),
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: 'error', text: data?.error || 'Failed to load backup history.' });
        return;
      }
      if (data.status) setDriveStatus(data.status);
      setDriveFiles(Array.isArray(data.driveFiles) ? data.driveFiles : []);
      setLocalFiles(Array.isArray(data.localFiles) ? data.localFiles : []);
      if (data.driveError) {
        setBanner({ type: 'info', text: data.driveError });
      }
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to load backup history.' });
    } finally {
      setBusyAction(null);
    }
  }, [isFirebaseUser, refreshUserCloudBackups, refreshUserGoogleDriveBackups, getAdminAuthToken, getAdminHeaders]);

  const handlePreviewRetentionCleanup = async () => {
    if (isFirebaseUser) return;
    setBusyAction('cleanup_preview');
    setBanner(null);
    setCleanupConfirmed(false);
    try {
      const preview = await previewAdminBackupRetentionCleanup({
        adminToken: getAdminAuthToken(),
      });
      setCleanupPreview(preview);
      setCleanupPreviewOpen(true);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to preview retention cleanup.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmRetentionCleanup = async () => {
    if (isFirebaseUser || !cleanupPreview || !cleanupConfirmed) return;
    setBusyAction('cleanup_execute');
    setBanner(null);
    try {
      const res = await executeAdminBackupRetentionCleanup({
        adminToken: getAdminAuthToken(),
        keepCount: cleanupPreview.retentionKeepCount,
        fileNames: cleanupPreview.candidates.map((c) => c.name),
      });
      setCleanupPreview(res.preview);
      setCleanupConfirmed(false);
      if (res.preview.candidates.length === 0) {
        setCleanupPreviewOpen(false);
      }
      setBanner({
        type: 'success',
        text: `Cleaned ${res.deletedCount} stale/orphaned artifact(s) and freed ${formatBytes(res.freedBytes)}. Latest verified archive protected: ${res.protectedLatestBackupName || 'none'}.`,
      });
      await fetchBackupHistory();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Retention cleanup failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  useEffect(() => {
    void fetchBackupStatus();
  }, [fetchBackupStatus]);

  // Poll status gently while server upload or scheduled slot run is actively progressing
  useEffect(() => {
    if (isFirebaseUser) return;
    if (
      !driveStatus?.uploadProgress?.active &&
      driveStatus?.morningBackup?.status !== 'Running' &&
      driveStatus?.eveningBackup?.status !== 'Running'
    ) {
      return;
    }
    const timer = setInterval(() => {
      void fetchBackupStatus();
    }, 2500);
    return () => clearInterval(timer);
  }, [
    isFirebaseUser,
    driveStatus?.uploadProgress?.active,
    driveStatus?.morningBackup?.status,
    driveStatus?.eveningBackup?.status,
    fetchBackupStatus,
  ]);

  useEffect(() => {
    const unsub = initDriveAuthListener((state) => {
      setHasLiveDriveToken(state.hasLiveToken);
      setGoogleSessionEmail(state.email);
    });
    return () => unsub();
  }, []);

  const handleConnectGoogleDrive = async () => {
    if (!isOnline) {
      setBanner({ type: 'error', text: 'Connect to the internet first to authorize Google Drive.' });
      return;
    }
    if (isFirebaseUser) {
      setBusyAction('connect');
      setBanner(null);
      try {
        const res = await connectUserGoogleDrive();
        if (!res.success) {
          throw new Error(res.error || 'Google Drive sign-in failed.');
        }
        setHasLiveDriveToken(Boolean(getInMemoryDriveToken()));
        setGoogleSessionEmail(res.email || getCurrentGoogleUser().email);
        setShowHistory(true);
        setBanner({
          type: 'success',
          text: `Google Drive connected (${res.email || 'Authorized Account'}) — backups save inside "${res.folderName || 'Kutumba Finance Backups'}" with automatic session sync.`,
        });
      } catch (err: any) {
        setBanner({
          type: 'error',
          text: err?.message || 'Google Drive sign-in was cancelled or blocked by popup settings.',
        });
      } finally {
        setBusyAction(null);
      }
      return;
    }
    const adminToken = getAdminAuthToken();
    if (!adminToken || adminToken.startsWith('offline-admin-')) {
      setBanner({
        type: 'error',
        text: 'Online Admin login is required before connecting Google Drive.',
      });
      return;
    }

    setBusyAction('connect');
    setBanner(null);

    const width = 520;
    const height = 640;
    const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
    const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
    const popupFeatures = `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`;

    // Pre-open synchronously when server OAuth is already known so popup blockers allow navigation after async URL fetch
    let preOpenedPopup: Window | null = null;
    if (driveStatus?.serverOAuthConfigured) {
      preOpenedPopup = window.open('about:blank', 'kutumba_google_drive_oauth', popupFeatures);
      if (!preOpenedPopup) {
        setBusyAction(null);
        setBanner({
          type: 'error',
          text: 'Popup blocked by browser. Allow popups for this site and try again.',
        });
        return;
      }
    }

    try {
      let currentStatus = driveStatus;
      if (!currentStatus) {
        try {
          const statusRes = await fetch('/api/backups/status', {
            headers: getAdminHeaders(false),
            cache: 'no-store',
          });
          const statusData = await statusRes.json().catch(() => ({}));
          if (statusRes.ok && statusData?.status) {
            currentStatus = statusData.status;
            setDriveStatus(statusData.status);
          }
        } catch {
          // Proceed cleanly
        }
      }

      // Prefer server-side offline OAuth (with refresh_token) whenever server OAuth credentials are configured
      if (currentStatus?.serverOAuthConfigured) {
        const urlRes = await fetch('/api/backups/drive/oauth/url', {
          headers: getAdminHeaders(false),
          cache: 'no-store',
        });
        const urlData = await urlRes.json();
        if (!urlRes.ok || !urlData?.url) {
          if (preOpenedPopup && !preOpenedPopup.closed) {
            try {
              preOpenedPopup.close();
            } catch {
              // ignore
            }
          }
          throw new Error(urlData?.error || 'Unable to start server Google OAuth flow.');
        }

        let expectedCallbackOrigin = window.location.origin;
        try {
          if (urlData.callbackUrl) {
            expectedCallbackOrigin = new URL(urlData.callbackUrl, window.location.origin).origin;
          }
        } catch {
          expectedCallbackOrigin = window.location.origin;
        }

        const oauthResult = await new Promise<{
          email?: string;
          folderName?: string;
        }>((resolve, reject) => {
          let popup = preOpenedPopup;
          if (popup && !popup.closed) {
            popup.location.replace(urlData.url);
          } else {
            popup = window.open(urlData.url, 'kutumba_google_drive_oauth', popupFeatures);
          }
          if (!popup) {
            reject(
              new Error('Popup blocked by browser. Allow popups for this site and click Connect Google Drive again.')
            );
            return;
          }

          let settled = false;
          const cleanup = () => {
            window.removeEventListener('message', onMsg);
            clearInterval(closePoll);
            clearTimeout(timeoutId);
          };

          const onMsg = (ev: MessageEvent) => {
            if (
              ev.origin &&
              ev.origin !== window.location.origin &&
              ev.origin !== expectedCallbackOrigin
            ) {
              return;
            }
            const payload = ev.data;
            if (!payload || typeof payload !== 'object') return;
            if (payload.type === 'KUTUMBA_DRIVE_OAUTH_SUCCESS') {
              settled = true;
              cleanup();
              resolve({ email: payload.email, folderName: payload.folderName });
            } else if (payload.type === 'KUTUMBA_DRIVE_OAUTH_ERROR') {
              settled = true;
              cleanup();
              reject(new Error(payload.error || 'Google Drive authorization failed.'));
            }
          };

          const closePoll = setInterval(() => {
            if (popup && popup.closed && !settled) {
              settled = true;
              cleanup();
              // Re-check server status in case window.opener was cleared across cross-origin OAuth redirects
              setTimeout(() => {
                void (async () => {
                  try {
                    const verifyRes = await fetch('/api/backups/status', {
                      headers: getAdminHeaders(false),
                      cache: 'no-store',
                    });
                    const verifyData = await verifyRes.json().catch(() => ({}));
                    const st = verifyData?.status as BackupStatusSummary | undefined;
                    if (
                      verifyRes.ok &&
                      st?.driveConnectionState === 'connected' &&
                      st?.driveTokenAuthMode === 'server_offline_oauth'
                    ) {
                      setDriveStatus(st);
                      resolve({
                        email: st.driveConnectedAccount || undefined,
                        folderName: st.driveFolderName || undefined,
                      });
                      return;
                    }
                  } catch {
                    // Fall through to standard cancellation message
                  }
                  reject(new Error('Google Drive authorization window was closed before completing sign-in.'));
                })();
              }, 250);
            }
          }, 500);

          const timeoutId = setTimeout(() => {
            if (!settled) {
              settled = true;
              cleanup();
              try {
                popup?.close();
              } catch {
                // ignore
              }
              reject(new Error('Google Drive authorization timed out.'));
            }
          }, 180_000);

          window.addEventListener('message', onMsg);
        });

        await fetchBackupStatus();
        await fetchBackupHistory();
        setBanner({
          type: 'success',
          text: `Google Drive offline auto-backup connected (${oauthResult.email || 'Authorized Account'}) — automatic 6:00 AM & 6:00 PM IST uploads enabled in "${oauthResult.folderName || 'Kutumba Finance Backups'}".`,
        });
        return;
      }

      if (preOpenedPopup && !preOpenedPopup.closed) {
        try {
          preOpenedPopup.close();
        } catch {
          // ignore
        }
      }

      // Fallback to browser session OAuth popup if server offline OAuth credentials are not configured yet
      const authRes = await signInToGoogleDrive();
      setHasLiveDriveToken(true);
      setGoogleSessionEmail(authRes.email);

      const res = await fetch('/api/backups/drive/connect', {
        method: 'POST',
        headers: {
          ...getAdminHeaders(false),
          'Content-Type': 'application/json',
          'X-Drive-Token': authRes.accessToken,
        },
        body: JSON.stringify({
          email: authRes.email,
          displayName: authRes.displayName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to register Google Drive folder on server.');
      }
      setDriveStatus(data.status);
      setBanner({
        type: 'success',
        text: `Google Drive browser session connected (${authRes.email || 'Authorized Account'}) — folder "${data.status?.driveFolderName || 'Kutumba Finance Backups'}" ready. (Configure server GOOGLE_OAUTH_CLIENT_ID / SECRET for unattended browser-closed uploads.)`,
      });
      await fetchBackupHistory();
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err?.message || 'Google Drive sign-in was cancelled or blocked by popup settings.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnectGoogleDrive = async () => {
    setConfirmDisconnectOpen(false);
    setBusyAction('disconnect');
    setBanner(null);
    try {
      if (isFirebaseUser) {
        await disconnectUserGoogleDrive();
        setHasLiveDriveToken(false);
        setGoogleSessionEmail(null);
        setBanner({
          type: 'info',
          text: 'Google Drive disconnected from this browser session. Existing backup files inside "Kutumba Finance Backups" remain intact.',
        });
        return;
      }
      await signOutFromGoogleDrive();
      setHasLiveDriveToken(false);
      setGoogleSessionEmail(null);
      const res = await fetch('/api/backups/drive/disconnect', {
        method: 'POST',
        headers: getAdminHeaders(false),
      });
      const data = await res.json();
      if (data?.status) setDriveStatus(data.status);
      setDriveFiles([]);
      setBanner({
        type: 'info',
        text: 'Google Drive disconnected. Previously saved backup files in Drive were left intact.',
      });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Failed to disconnect Google Drive.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateUserCloudBackup = async () => {
    if (!isOnline) {
      setBanner({ type: 'error', text: 'Internet is offline. Connect to create a cloud backup.' });
      return;
    }
    setBusyAction('backup_cloud');
    setBanner(null);
    try {
      const res = await createManualUserCloudBackup();
      if (!res.success) {
        throw new Error(res.error || 'Cloud backup creation failed.');
      }
      setBanner({
        type: 'success',
        text: `Verified cloud snapshot "${res.fileName}" (${formatBytes(res.sizeBytes)}) saved securely to your Firebase Cloud Vault.`,
      });
      setShowHistory(true);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Cloud backup failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const isServerDriveConnected = !isFirebaseUser && driveStatus?.driveTokenAuthMode === 'server_offline_oauth';
  const isDriveReady = isServerDriveConnected || hasLiveDriveToken;

  const handleBackupNow = async (localOnly: boolean = false) => {
    if (!isOnline && !localOnly) {
      setBanner({ type: 'error', text: 'Internet is offline. Cannot upload to Google Drive right now.' });
      return;
    }
    if (isFirebaseUser && !localOnly) {
      if (!getInMemoryDriveToken()) {
        setBanner({
          type: 'info',
          text: 'Click "Connect Google Drive" above first to authorize your personal Google Drive folder.',
        });
        return;
      }
      setBusyAction('backup_drive');
      setBanner(null);
      try {
        const res = await backupUserToGoogleDriveNow({
          encryptionPassword: zipPassphrase.trim() || undefined,
          source: 'manual',
        });
        if (!res.success) {
          throw new Error(res.error || 'Google Drive upload failed.');
        }
        setBanner({
          type: 'success',
          text: `Uploaded & SHA-256 verified "${res.fileName}" (${formatBytes(res.sizeBytes)}, ${res.uploadFileCount || 0} attachment(s)) to your Google Drive.`,
        });
        setShowHistory(true);
      } catch (err: any) {
        setBanner({ type: 'error', text: err?.message || 'Google Drive backup failed.' });
      } finally {
        setBusyAction(null);
      }
      return;
    }

    const driveToken = getInMemoryDriveToken();
    if (!localOnly && !driveToken && !isServerDriveConnected) {
      setBanner({
        type: 'info',
        text: 'Click "Connect Google Drive" first to authorize automatic backups before uploading to Google Drive.',
      });
      return;
    }

    setBusyAction(localOnly ? 'backup_local' : 'backup_drive');
    setBanner(null);
    try {
      const res = await fetch('/api/backups/drive/backup-now', {
        method: 'POST',
        headers: {
          ...getAdminHeaders(true),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ localOnly }),
      });
      const data = await res.json();
      if (data?.status) setDriveStatus(data.status);
      if (!res.ok) {
        throw new Error(data?.error || 'Backup creation failed.');
      }
      setBanner({
        type: 'success',
        text:
          destinationLabel(data.backup) +
          ` Verified encrypted archive "${data.backup.fileName}" (${formatBytes(data.backup.sizeBytes)}).`,
      });
      setShowHistory(true);
      await fetchBackupHistory();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Backup failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRetryQueuedUploads = async () => {
    if (isFirebaseUser) {
      await handleCreateUserCloudBackup();
      return;
    }
    if (!isOnline) {
      setBanner({ type: 'error', text: 'Internet is offline. Uploads will retry automatically once reconnected.' });
      return;
    }
    setBusyAction('retry_queue');
    setBanner(null);
    try {
      const res = await fetch('/api/backups/drive/retry', {
        method: 'POST',
        headers: getAdminHeaders(true),
      });
      const data = await res.json();
      if (data?.status) setDriveStatus(data.status);
      if (data?.reconnectRequired) {
        setBanner({
          type: 'error',
          text: data.error || 'Google Drive authorization expired or revoked. Click "Reconnect Google Drive".',
        });
      } else if (!res.ok || data?.error) {
        setBanner({ type: 'error', text: data?.error || 'Retry attempt encountered an error.' });
      } else {
        setBanner({
          type: 'success',
          text:
            data.uploadedCount > 0 || data.slotRanCount > 0
              ? `Retry completed: uploaded ${data.uploadedCount || 0} queued archive(s) and verified ${data.slotRanCount || 0} scheduled slot(s).`
              : 'All pending backups verified — no failed uploads remaining in queue.',
        });
      }
      await fetchBackupHistory();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Retry failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunSchedulerTest = async () => {
    setBusyAction('scheduler_test');
    setBanner(null);
    try {
      const res = await fetch('/api/backups/scheduler/run-test', {
        method: 'POST',
        headers: {
          ...getAdminHeaders(true),
          'Content-Type': 'application/json',
        },
      });
      const data = await res.json();
      if (data?.status) setDriveStatus(data.status);
      if (!res.ok) {
        throw new Error(data?.error || 'Scheduled backup test failed.');
      }
      setBanner({
        type: data.uploadedToDrive ? 'success' : 'info',
        text: data.message || `Scheduled backup test passed (${data.backup?.fileName}).`,
      });
      setShowHistory(true);
      await fetchBackupHistory();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Scheduled backup test failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const destinationLabel = (bkp: any) =>
    bkp?.destination === 'google_drive'
      ? 'Uploaded to Google Drive ("Kutumba Finance Backups") & saved locally.'
      : 'Saved & verified encrypted backup locally.';

  const handleEncryptedOrCloudZipDownload = async () => {
    setBusyAction('download_zip');
    setBanner(null);
    try {
      if (isFirebaseUser) {
        const res = await downloadUserCompleteZipBackup(zipPassphrase.trim() || undefined);
        if (!res.success) throw new Error(res.error || 'ZIP backup creation failed.');
        setBanner({
          type: 'success',
          text: `Downloaded complete backup "${res.fileName}" (${res.uploadFileCount || 0} attachment(s) included${zipPassphrase.trim() ? ', password-encrypted AES-256-GCM' : ''}).`,
        });
        return;
      }
      const res = await fetch('/api/backups/download/zip', {
        headers: getAdminHeaders(false),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err.error || 'Failed to build encrypted ZIP backup.');
      }
      const disposition = res.headers.get('Content-Disposition') || '';
      const nameMatch = disposition.match(/filename="([^"]+)"/);
      const fileName = nameMatch?.[1] || `kutumba_complete_encrypted.zip`;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBanner({ type: 'success', text: `Downloaded encrypted backup "${fileName}".` });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'ZIP backup download failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadDriveFile = async (file: DriveBackupFileItem) => {
    setBusyAction(`dl-${file.id}`);
    setBanner(null);
    try {
      if (isFirebaseUser) {
        const res = await downloadUserGoogleDriveBackup(file);
        if (!res.success) {
          throw new Error(res.error || 'Failed to download backup from Google Drive.');
        }
        return;
      }
      const res = await fetch(`/api/backups/drive/download/${encodeURIComponent(file.id)}`, {
        headers: getAdminHeaders(true),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        throw new Error(err.error || 'Failed to download backup from Google Drive.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name || 'kutumba_drive_backup.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Drive download failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const verifyRestoreCandidate = async (params: {
    mode?: 'test' | 'restore';
    source: 'drive' | 'local_file' | 'upload' | 'firebase_cloud';
    fileId?: string;
    driveFile?: DriveBackupFileItem;
    localFileName?: string;
    base64Data?: string;
    fileName: string;
    password?: string;
  }) => {
    const mode = params.mode || 'restore';
    setBusyAction(mode === 'test' ? 'test_restore' : 'verify_restore');
    setBanner(null);
    try {
      if (isFirebaseUser) {
        setRestorePassword('');
        setRestoreConfirmed(false);
        setOlderBackupConfirmed(false);
        if (!params.password) {
          setDecryptPassphrase('');
        }
        if (params.source === 'firebase_cloud' && params.fileId) {
          const report = await verifyUserCloudBackupById(params.fileId);
          setRestoreCandidate({
            mode,
            source: 'firebase_cloud',
            fileId: params.fileId,
            fileName: params.fileName,
            report,
          });
          return;
        }
        if (params.source === 'drive' && (params.driveFile || params.fileId)) {
          const targetFile =
            params.driveFile || userDriveFiles.find((f) => f.id === params.fileId);
          if (!targetFile) {
            throw new Error('Selected Google Drive backup file was not found.');
          }
          const { report, snapshot, attachments } = await verifyUserGoogleDriveBackup(
            targetFile,
            params.password
          );
          setRestoreCandidate({
            mode,
            source: 'drive',
            fileId: targetFile.id,
            driveFile: targetFile,
            uploadedSnapshot: snapshot,
            uploadedAttachments: attachments,
            fileName: targetFile.name,
            report,
          });
          return;
        }
        if (params.source === 'upload' && params.base64Data) {
          const { report, snapshot, attachments } = await verifyUploadedUserBackupFile(
            params.fileName,
            params.base64Data,
            params.password
          );
          setRestoreCandidate({
            mode,
            source: 'upload',
            base64Data: params.base64Data,
            uploadedSnapshot: snapshot,
            uploadedAttachments: attachments,
            fileName: params.fileName,
            report,
          });
          return;
        }
      }

      const res = await fetch('/api/backups/restore/verify', {
        method: 'POST',
        headers: {
          ...getAdminHeaders(true),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source: params.source,
          fileId: params.fileId,
          localFileName: params.localFileName,
          base64Data: params.base64Data,
          fileName: params.fileName,
        }),
      });
      const data = await res.json();
      if (!data?.report) {
        throw new Error(data?.error || 'Verification failed');
      }
      setRestorePassword('');
      setRestoreConfirmed(false);
      setOlderBackupConfirmed(false);
      setRestoreCandidate({
        mode,
        source: params.source,
        fileId: params.fileId,
        localFileName: params.localFileName,
        base64Data: params.base64Data,
        fileName: params.fileName,
        report: data.report,
      });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Could not verify backup file.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadFileForRestore = (
    e: React.ChangeEvent<HTMLInputElement>,
    mode: 'test' | 'restore' = 'restore'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result;
      if (typeof result === 'string') {
        void verifyRestoreCandidate({
          mode,
          source: 'upload',
          base64Data: result,
          fileName: file.name,
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleConfirmExecuteRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreCandidate || !restoreCandidate.report.valid) return;
    const hasOlderWarning = restoreCandidate.report.warnings.some((w) =>
      w.toUpperCase().includes('OLDER')
    );
    if (!restoreConfirmed || (hasOlderWarning && !olderBackupConfirmed)) {
      setBanner({
        type: 'error',
        text: 'Please check all required confirmation boxes before restoring.',
      });
      return;
    }

    setRestoreBusy(true);
    try {
      if (isFirebaseUser) {
        const res =
          restoreCandidate.source === 'firebase_cloud' && restoreCandidate.fileId
            ? await restoreUserCloudBackupById(restoreCandidate.fileId)
            : restoreCandidate.uploadedSnapshot
              ? await restoreUploadedUserSnapshot(
                  restoreCandidate.uploadedSnapshot,
                  restoreCandidate.fileName,
                  restoreCandidate.uploadedAttachments || []
                )
              : { success: false, error: 'Invalid restore source.' };
        if (!res.success) {
          throw new Error(res.error || 'Cloud restore failed.');
        }
        const restoredAttText =
          'restoredAttachments' in res && res.restoredAttachments
            ? ` (${res.restoredAttachments} attachment(s) restored)`
            : '';
        setRestoreCandidate(null);
        setRestorePassword('');
        setDecryptPassphrase('');
        setRestoreConfirmed(false);
        setOlderBackupConfirmed(false);
        setBanner({
          type: 'success',
          text: `Workspace safely restored from "${restoreCandidate.fileName}"${restoredAttText}. Pre-restore safety snapshot saved: ${res.preRestoreFileName || 'created'}.`,
        });
        return;
      }

      const res = await fetch('/api/backups/restore/execute', {
        method: 'POST',
        headers: {
          ...getAdminHeaders(true),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source: restoreCandidate.source,
          fileId: restoreCandidate.fileId,
          localFileName: restoreCandidate.localFileName,
          base64Data: restoreCandidate.base64Data,
          fileName: restoreCandidate.fileName,
          adminPassword: restorePassword,
          confirmed: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Restore failed.');
      }
      if (data.status) setDriveStatus(data.status);
      setRestoreCandidate(null);
      setRestorePassword('');
      setRestoreConfirmed(false);
      setOlderBackupConfirmed(false);
      await refreshData();
      setBanner({
        type: 'success',
        text: `Database safely restored from "${restoreCandidate.fileName}". Pre-restore recovery backup created: ${data.preRestoreFileName}.`,
      });
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Restore failed.' });
    } finally {
      setRestoreBusy(false);
    }
  };

  const handleClearAlerts = async () => {
    try {
      const res = await fetch('/api/backups/alerts/clear', {
        method: 'POST',
        headers: getAdminHeaders(false),
      });
      const data = await res.json();
      if (data?.status) setDriveStatus(data.status);
    } catch {
      // ignore
    }
  };

  const handleSyncNowClick = async () => {
    setBusyAction('sync');
    const ok = await syncNow();
    setBusyAction(null);
    if (ok) {
      setBanner({ type: 'success', text: 'Synchronization completed with cloud database.' });
    } else if (lastSyncError) {
      setBanner({ type: 'error', text: lastSyncError });
    }
  };

  const activeStatus = isFirebaseUser ? userCloudBackupStatus : driveStatus;
  const activeConflicts = (db?.syncConflicts || []).filter((c) => !c.resolved);
  const connectedAccountDisplay = isFirebaseUser
    ? firebaseUser?.email || firebaseUser?.displayName || 'Firebase Cloud Account'
    : activeStatus?.driveConnectedAccount || googleSessionEmail || null;
  const lastBackupTime =
    activeStatus?.lastSuccessfulBackupAt ||
    activeStatus?.lastManualBackupAt ||
    activeStatus?.lastAutoBackupAt ||
    null;
  const pendingUploadCount = activeStatus?.pendingUploadCount || 0;
  const driveConnectionState = activeStatus?.driveConnectionState || (isDriveReady ? 'connected' : 'not_connected');

  const healthLevel: 'green' | 'yellow' | 'red' =
    activeStatus?.lastBackupStatus === 'failed' ||
    syncStatus === 'SYNC_FAILED' ||
    driveConnectionState === 'reconnect_required'
      ? 'red'
      : !isOnline ||
          pendingSyncCount > 0 ||
          pendingUploadCount > 0 ||
          !lastBackupTime ||
          activeStatus?.lastBackupStatus === 'never'
        ? 'yellow'
        : 'green';

  const toISTDateOnly = (isoOrDate?: string | null): string => {
    if (!isoOrDate) return '';
    try {
      const parsed = new Date(isoOrDate);
      if (Number.isNaN(parsed.getTime())) return '';
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(parsed);
    } catch {
      return '';
    }
  };

  const cloudHistoryList = activeStatus?.history || [];
  const activeDriveFiles = isFirebaseUser ? userDriveFiles : driveFiles;
  const availableBackupDates = Array.from(
    new Set(
      [
        ...activeDriveFiles.map((f) => toISTDateOnly(f.createdTime)),
        ...localFiles.map((f) => toISTDateOnly(f.modifiedAt)),
        ...cloudHistoryList.map((h) => toISTDateOnly(h.createdAtIST)),
      ].filter(Boolean)
    )
  )
    .sort()
    .reverse();

  const filteredDriveFiles = selectedDateFilter
    ? activeDriveFiles.filter((df) => toISTDateOnly(df.createdTime) === selectedDateFilter)
    : activeDriveFiles;

  const filteredLocalFiles = selectedDateFilter
    ? localFiles.filter((lf) => toISTDateOnly(lf.modifiedAt) === selectedDateFilter)
    : localFiles;

  const filteredCloudHistory = selectedDateFilter
    ? cloudHistoryList.filter((h) => toISTDateOnly(h.createdAtIST) === selectedDateFilter)
    : cloudHistoryList;

  const formattedSyncBadge =
    syncStatus === 'SYNCING'
      ? 'Syncing'
      : syncStatus === 'SYNC_FAILED'
        ? 'Failed'
        : pendingSyncCount > 0
          ? 'Pending'
          : syncStatus === 'OFFLINE_LOCAL'
            ? 'Offline (Local Saved)'
            : 'Synced';

  const handleRetryBackup = () => {
    if (isFirebaseUser) {
      if (hasLiveDriveToken && isOnline) {
        void handleBackupNow(false);
      } else {
        void handleCreateUserCloudBackup();
      }
      return;
    }
    if (pendingUploadCount > 0 || isServerDriveConnected) {
      void handleRetryQueuedUploads();
      return;
    }
    const canPushDrive = isOnline && isDriveReady;
    void handleBackupNow(!canPushDrive);
  };

  const slotStatusBadgeClass = (st?: string) => {
    switch (st) {
      case 'Successful':
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
      case 'Running':
        return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'Retry Required':
        return 'bg-amber-100 text-amber-800 border-amber-200';
      case 'Failed':
        return 'bg-red-100 text-red-800 border-red-200';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  };

  const modalsJsx = (
    <>
      {/* Explicit Confirmation Modal: Disconnect Google Drive */}
      {confirmDisconnectOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 dark:bg-slate-950/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Disconnect Google Drive Confirmation"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#0D201A] p-6 shadow-2xl space-y-4 text-slate-900 dark:text-emerald-50">
            <h4 className="text-base font-extrabold text-slate-900 dark:text-emerald-100">
              Disconnect Google Drive?
            </h4>
            <p className="text-xs text-slate-600 dark:text-emerald-200/80 leading-relaxed">
              This signs out Kutumba Finance from your Google Drive session on this browser. Existing backup files inside{' '}
              <strong>&quot;{driveStatus?.driveFolderName || 'Kutumba Finance Backups'}&quot;</strong> will remain safe in your Drive.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDisconnectOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-emerald-700/50 bg-white dark:bg-[#10261F] text-xs font-bold text-slate-700 dark:text-emerald-100 hover:bg-slate-50 dark:hover:bg-emerald-900/50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDisconnectGoogleDrive}
                className="px-4 py-2 rounded-xl bg-red-600 text-xs font-bold text-white hover:bg-red-700"
              >
                Confirm Disconnect
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Isolated Verification & Safe Live Restore Confirmation Modal */}
      {restoreCandidate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 dark:bg-slate-950/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Backup Verification & Restore Confirmation"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#0D201A] p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto text-slate-900 dark:text-emerald-50">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-emerald-800/45 pb-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-emerald-300">
                  {restoreCandidate.mode === 'test'
                    ? 'Safe Backup Restore Test (Dry-Run)'
                    : 'Backup Verification & Restore'}
                </p>
                <h4 className="text-base font-extrabold text-slate-900 dark:text-emerald-100 break-all">
                  {restoreCandidate.fileName}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setRestoreCandidate(null)}
                className="p-1.5 rounded-full text-slate-400 dark:text-emerald-300 hover:bg-slate-100 dark:hover:bg-emerald-900/50"
                aria-label="Close restore modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`rounded-xl border p-3.5 text-xs space-y-1 ${
                restoreCandidate.report.valid && restoreCandidate.report.checksumVerified
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-700/50 dark:bg-emerald-950/60 dark:text-emerald-100'
                  : 'border-red-200 bg-red-50 text-red-900 dark:border-red-700/50 dark:bg-red-950/60 dark:text-red-100'
              }`}
            >
              <p className="font-extrabold">
                {restoreCandidate.report.valid && restoreCandidate.report.checksumVerified
                  ? 'TEST RESULT: PASS — Backup verified cleanly (Live records untouched)'
                  : 'TEST RESULT: FAIL — Backup integrity verification failed'}
              </p>
              <p>
                Format: {restoreCandidate.report.format} • Encrypted:{' '}
                {restoreCandidate.report.encrypted ? 'Yes (AES-256-GCM)' : 'SHA-256 Verified'} • Checksums:{' '}
                {restoreCandidate.report.checksumVerified ? 'Verified' : 'Mismatch'}
              </p>
            </div>

            {restoreCandidate.report.errors.length > 0 && (
              <div className="rounded-xl border border-red-200 bg-red-50 dark:border-red-800/50 dark:bg-red-950/50 p-3 text-xs text-red-800 dark:text-red-200 space-y-2">
                {restoreCandidate.report.errors.map((e, i) => (
                  <p key={i}>• {e}</p>
                ))}
                {isFirebaseUser &&
                  restoreCandidate.report.encrypted &&
                  (restoreCandidate.source === 'upload' || restoreCandidate.source === 'drive') && (
                    <div className="pt-1 flex flex-wrap items-center gap-2">
                      <input
                        type="password"
                        value={decryptPassphrase}
                        onChange={(e) => setDecryptPassphrase(e.target.value)}
                        placeholder="Enter backup decryption password"
                        className="flex-1 min-w-[180px] rounded-lg border border-red-300 dark:border-emerald-700 bg-white dark:bg-[#10261F] px-3 py-1.5 text-xs text-slate-900 dark:text-emerald-100 focus:border-emerald-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!decryptPassphrase.trim() || busyAction !== null}
                        onClick={() =>
                          void verifyRestoreCandidate({
                            mode: restoreCandidate.mode,
                            source: restoreCandidate.source,
                            fileId: restoreCandidate.fileId,
                            driveFile: restoreCandidate.driveFile,
                            base64Data: restoreCandidate.base64Data,
                            fileName: restoreCandidate.fileName,
                            password: decryptPassphrase.trim(),
                          })
                        }
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Decrypt &amp; Verify
                      </button>
                    </div>
                  )}
              </div>
            )}

            {restoreCandidate.report.warnings.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-700/50 dark:bg-amber-950/50 p-3 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                {restoreCandidate.report.warnings.map((w, i) => (
                  <p key={i}>• {w}</p>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              {Object.entries(restoreCandidate.report.recordCounts)
                .filter(([, v]) => typeof v === 'number')
                .map(([k, v]) => (
                  <div
                    key={k}
                    className="rounded-lg bg-slate-50 dark:bg-[#10261F] border border-slate-200 dark:border-emerald-800/45 px-2.5 py-1.5"
                  >
                    <span className="text-slate-500 dark:text-emerald-300/75">
                      {RECORD_COUNT_LABELS[k] || k}:{' '}
                    </span>
                    <strong className="text-slate-900 dark:text-emerald-100">{v}</strong>
                  </div>
                ))}
            </div>

            {restoreCandidate.mode === 'test' || !restoreCandidate.report.valid ? (
              <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-emerald-800/45">
                <button
                  type="button"
                  onClick={() => setRestoreCandidate(null)}
                  className="px-4 py-2 rounded-xl bg-[#064E3B] text-xs font-bold text-white hover:bg-[#047857] transition"
                >
                  Close Test Report
                </button>
              </div>
            ) : (
              <form onSubmit={handleConfirmExecuteRestore} className="space-y-3 pt-2 border-t border-slate-100 dark:border-emerald-800/45">
                <p className="text-xs text-slate-600 dark:text-emerald-200/80">
                  A fresh pre-restore recovery backup will be created automatically before restoring live records.
                </p>

                <label className="flex items-start gap-2 text-xs text-slate-700 dark:text-emerald-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={restoreConfirmed}
                    onChange={(e) => setRestoreConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600"
                  />
                  <span>
                    I understand this replaces current live records with this verified backup snapshot.
                  </span>
                </label>

                {restoreCandidate.report.warnings.some((w) =>
                  w.toUpperCase().includes('OLDER')
                ) && (
                  <label className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-700/50 dark:bg-amber-950/60 p-3 text-xs font-semibold text-amber-950 dark:text-amber-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={olderBackupConfirmed}
                      onChange={(e) => setOlderBackupConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-600"
                    />
                    <span>
                      Warning override: I confirm I want to restore an OLDER backup snapshot over my newer live records.
                    </span>
                  </label>
                )}

                {!isFirebaseUser && (
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-emerald-200 mb-1">
                      Confirm Admin Password
                    </label>
                    <input
                      type="password"
                      required
                      value={restorePassword}
                      onChange={(e) => setRestorePassword(e.target.value)}
                      placeholder="Enter admin password to authorize restore"
                      className="w-full rounded-xl border border-slate-300 dark:border-emerald-700 bg-white dark:bg-[#10261F] px-3.5 py-2 text-sm text-slate-900 dark:text-emerald-100 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRestoreCandidate(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 dark:border-emerald-700/50 bg-white dark:bg-[#10261F] text-xs font-bold text-slate-700 dark:text-emerald-100 hover:bg-slate-50 dark:hover:bg-emerald-900/50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      restoreBusy ||
                      !restoreConfirmed ||
                      (restoreCandidate.report.warnings.some((w) =>
                        w.toUpperCase().includes('OLDER')
                      ) &&
                        !olderBackupConfirmed)
                    }
                    className="px-4 py-2 rounded-xl bg-amber-600 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {restoreBusy ? 'Restoring...' : 'Confirm & Restore'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );

  const driveLastSuccessAt =
    activeStatus?.lastDriveBackupAt ||
    activeStatus?.lastSuccessfulBackupAt ||
    lastBackupTime ||
    null;
  const isDriveBackupFailed =
    activeStatus?.lastBackupStatus === 'failed' ||
    driveConnectionState === 'reconnect_required';
  const isDriveProtected =
    hasLiveDriveToken &&
    !isDriveBackupFailed &&
    Boolean(driveLastSuccessAt) &&
    activeStatus?.lastBackupStatus !== 'never';

  const customerBackupStatusLabel = isDriveBackupFailed
    ? translate('drive.statusFailed' as any, 'Backup Failed / Reconnect Needed')
    : !hasLiveDriveToken
      ? translate('drive.statusDisconnected' as any, 'Not Protected — Drive Disconnected')
      : !driveLastSuccessAt || activeStatus?.lastBackupStatus === 'never'
        ? translate('drive.statusPending' as any, 'Pending First Verified Backup')
        : translate('drive.statusProtected' as any, 'Verified & Active');

  if (customerSimplified && isFirebaseUser) {
    return (
      <div className="space-y-4" data-testid="customer-drive-backup-panel">
        {banner && (
          <div
            role="status"
            className={`rounded-2xl border p-3.5 text-xs font-semibold flex items-start justify-between gap-3 ${
              banner.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-700/50 dark:bg-emerald-950/60 dark:text-emerald-100'
                : banner.type === 'error'
                  ? 'border-red-200 bg-red-50 text-red-900 dark:border-red-700/50 dark:bg-red-950/60 dark:text-red-100'
                  : 'border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-700/50 dark:bg-blue-950/60 dark:text-blue-100'
            }`}
          >
            <div className="flex items-start gap-2">
              {banner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{banner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="p-1 rounded-lg hover:bg-black/5 shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Honest Google Drive Connection & Backup Status Card */}
        <div
          data-testid="customer-drive-status-summary"
          className={`rounded-xl border p-4 space-y-3 ${
            isDriveBackupFailed
              ? 'border-rose-300 bg-rose-50/75 dark:border-rose-700/60 dark:bg-rose-950/45'
              : isDriveProtected
                ? 'border-emerald-300 bg-[#FAF8F3] dark:border-emerald-700/60 dark:bg-[#10261F]'
                : 'border-amber-300 bg-amber-50/65 dark:border-amber-700/55 dark:bg-[#10261F]'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[#064E3B] dark:text-emerald-100">
                {hasLiveDriveToken ? (
                  <Cloud className="w-4 h-4 text-[#047857] dark:text-emerald-400 shrink-0" />
                ) : (
                  <CloudOff className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                )}
                <span>
                  {hasLiveDriveToken
                    ? `${translate('drive.connectedLabel', 'Connected')}: ${activeStatus?.driveConnectedAccount || googleSessionEmail || 'Google Drive'}`
                    : translate('drive.disconnectedLabel', 'Disconnected — Google Drive Not Connected')}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-emerald-200/75 leading-relaxed">
                {hasLiveDriveToken
                  ? `Backups are saved inside "${activeStatus?.driveFolderName || 'Kutumba Finance Backups'}" in your personal Google Drive.`
                  : translate(
                      'drive.connectPrompt',
                      'Connect your personal Google Drive so your family ledger snapshots are stored safely in your own Drive folder.'
                    )}
              </p>
            </div>

            <div className="shrink-0">
              {!hasLiveDriveToken ? (
                <button
                  type="button"
                  onClick={handleConnectGoogleDrive}
                  disabled={busyAction !== null || !isOnline}
                  data-testid="connect-google-drive-btn"
                  className="inline-flex items-center gap-2 rounded-xl bg-[#047857] hover:bg-[#064E3B] px-4 py-2 text-xs font-bold text-white shadow-xs disabled:opacity-50 transition whitespace-nowrap"
                >
                  <Cloud className="w-4 h-4" />
                  <span>
                    {busyAction === 'connect'
                      ? translate('drive.connecting', 'Connecting...')
                      : driveConnectionState === 'reconnect_required'
                        ? translate('drive.reconnect', 'Reconnect Google Drive')
                        : translate('drive.connect', 'Connect Google Drive')}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDisconnectOpen(true)}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-2 rounded-xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition whitespace-nowrap"
                >
                  <CloudOff className="w-4 h-4" />
                  <span>{translate('drive.disconnect', 'Disconnect')}</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-200/75 dark:border-emerald-800/45 text-[11px]">
            <div>
              <p className="font-semibold text-slate-500 dark:text-emerald-300/75">
                {translate('drive.backupStatusHeading', 'Backup Status')}
              </p>
              <p
                data-testid="customer-drive-status-label"
                className={`font-extrabold mt-0.5 flex items-center gap-1.5 ${
                  isDriveBackupFailed
                    ? 'text-rose-700 dark:text-rose-300'
                    : isDriveProtected
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-amber-700 dark:text-amber-300'
                }`}
              >
                {isDriveProtected ? (
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{customerBackupStatusLabel}</span>
              </p>
            </div>
            <div>
              <p className="font-semibold text-slate-500 dark:text-emerald-300/75">
                {translate('drive.lastSuccessHeading', 'Last Successful Backup')}
              </p>
              <p
                data-testid="customer-drive-last-success"
                className="font-bold text-slate-800 dark:text-emerald-100 mt-0.5 tabular-nums"
              >
                {driveLastSuccessAt
                  ? formatISTDateTimeDisplay(driveLastSuccessAt)
                  : translate('drive.neverBackedUp', 'Never')}
              </p>
            </div>
            <div>
              <p className="font-semibold text-slate-500 dark:text-emerald-300/75">
                {translate('drive.scheduleHeading', 'Backup Schedule')}
              </p>
              <p className="font-semibold text-slate-700 dark:text-emerald-200 mt-0.5">
                {hasLiveDriveToken
                  ? translate(
                      'drive.scheduleConnected',
                      'Automatic sync on active session + manual backup anytime'
                    )
                  : translate(
                      'drive.scheduleDisconnected',
                      'Paused until Google Drive is connected'
                    )}
              </p>
            </div>
          </div>
        </div>

        {/* Failed Backup Warning Banner */}
        {isDriveBackupFailed && (
          <div
            data-testid="customer-drive-failed-warning"
            className="rounded-xl border border-rose-300 dark:border-rose-700/60 bg-rose-50 dark:bg-rose-950/60 p-3.5 text-xs text-rose-900 dark:text-rose-100 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1 flex-1">
              <p className="font-extrabold">
                {translate('drive.failedTitle', 'Google Drive Backup Failed or Session Expired')}
              </p>
              <p className="text-[11px] leading-relaxed">
                {activeStatus?.lastBackupError ||
                  translate(
                    'drive.failedDesc',
                    'Your last Google Drive backup did not complete. Reconnect Google Drive and click "Backup Now to Google Drive" to protect recent entries.'
                  )}
              </p>
            </div>
          </div>
        )}

        {/* Customer Responsibility & Data-Loss Risk Notice */}
        {(!hasLiveDriveToken || isDriveBackupFailed || !driveLastSuccessAt) && (
          <div
            data-testid="customer-drive-risk-notice"
            className="rounded-xl border border-amber-300/80 dark:border-amber-700/55 bg-amber-50/80 dark:bg-amber-950/40 p-3.5 text-[11px] text-amber-950 dark:text-amber-100 flex items-start gap-2.5"
          >
            <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-relaxed">
              <p className="font-extrabold">
                {translate(
                  'drive.responsibilityTitle',
                  'Customer Backup Responsibility & Data-Loss Notice'
                )}
              </p>
              <p>
                {translate(
                  'drive.responsibilityBody',
                  'Your Drive backups are stored exclusively in your personal Google Drive account. If Google Drive remains disconnected, lacks storage space, or fails to complete a backup, unsynced local changes cannot be restored from Google Drive if your device is lost or reset.'
                )}
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 rounded-xl border border-slate-200 dark:border-emerald-800/45 bg-white dark:bg-[#0D201A] px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-emerald-200 shrink-0">
            <Lock className="w-3.5 h-3.5 text-[#047857] dark:text-emerald-400" />
            <span>Optional Backup Password:</span>
          </div>
          <input
            type="password"
            value={zipPassphrase}
            onChange={(e) => setZipPassphrase(e.target.value)}
            placeholder="Optional password for AES-256-GCM Drive backup"
            className="flex-1 rounded-lg border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#10261F] px-3 py-1.5 text-xs text-slate-800 dark:text-emerald-100 focus:border-emerald-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => handleBackupNow(false)}
            disabled={busyAction !== null || !isOnline}
            data-testid="customer-drive-backup-now-btn"
            className="flex-1 min-w-[180px] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#047857] to-[#0D9488] px-4 py-2.5 text-xs font-bold text-white shadow-xs hover:brightness-105 disabled:opacity-50 transition"
          >
            <Cloud className="w-4 h-4" />
            <span>
              {busyAction === 'backup_drive'
                ? 'Uploading to Google Drive...'
                : 'Backup Now to Google Drive'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowHistory(true);
              void fetchBackupHistory();
            }}
            disabled={busyAction !== null || !isOnline}
            data-testid="customer-drive-refresh-btn"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-900/15 dark:border-emerald-700/50 bg-white dark:bg-[#10261F] px-3.5 py-2.5 text-xs font-bold text-[#064E3B] dark:text-emerald-100 hover:bg-emerald-50 dark:hover:bg-emerald-900/50 disabled:opacity-50 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'history' ? 'animate-spin' : ''}`} />
            <span>Refresh Drive List</span>
          </button>
        </div>

        <div className="space-y-2 pt-1">
          <h5 className="text-[11px] font-extrabold uppercase tracking-wider text-[#047857] dark:text-emerald-300">
            Restore from Google Drive ({filteredDriveFiles.length})
          </h5>
          {!hasLiveDriveToken ? (
            <p className="text-xs text-slate-500 dark:text-emerald-200/75 rounded-xl bg-slate-50 dark:bg-[#10261F] border border-slate-200 dark:border-emerald-800/45 p-3">
              Connect your Google Drive above to view and restore backups saved in your Drive folder.
            </p>
          ) : filteredDriveFiles.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-emerald-200/75 rounded-xl bg-slate-50 dark:bg-[#10261F] border border-slate-200 dark:border-emerald-800/45 p-3">
              No Google Drive backups found yet. Click &quot;Backup Now to Google Drive&quot; above to save your first Drive backup.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-emerald-800/45 border border-slate-200 dark:border-emerald-800/45 rounded-xl max-h-64 overflow-y-auto bg-white dark:bg-[#0D201A]">
              {filteredDriveFiles.map((df) => (
                <div
                  key={df.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs hover:bg-slate-50 dark:hover:bg-emerald-950/40"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800 dark:text-emerald-100 truncate">{df.name}</p>
                    <p className="text-[11px] text-slate-500 dark:text-emerald-300/75">
                      {formatBytes(df.sizeBytes)} • {formatISTDateTimeDisplay(df.createdTime)}
                      {df.appProperties?.encrypted === 'true' ? ' • Encrypted' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        verifyRestoreCandidate({
                          mode: 'restore',
                          source: 'drive',
                          fileId: df.id,
                          driveFile: df,
                          fileName: df.name,
                        })
                      }
                      disabled={busyAction !== null}
                      data-testid="customer-drive-restore-btn"
                      className="px-3 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-900/60 text-[11px] font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-200 dark:hover:bg-amber-800/70"
                    >
                      Restore
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {modalsJsx}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Global Feedback Banner */}
      {banner && (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-2xl border p-4 text-xs font-semibold ${
            banner.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : banner.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : 'border-blue-200 bg-blue-50 text-blue-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{banner.text}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {banner.type === 'error' && (
              <button
                type="button"
                onClick={handleRetryBackup}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry Backup</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="p-1 rounded-lg hover:bg-black/5 shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* GREEN / YELLOW / RED Backup & Sync Protection Health Banner */}
      <div
        data-testid="backup-health-banner"
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 shadow-2xs ${
          healthLevel === 'green'
            ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
            : healthLevel === 'yellow'
              ? 'border-amber-300 bg-amber-50 text-amber-950'
              : 'border-red-300 bg-red-50 text-red-950'
        }`}
      >
        <div className="flex items-start gap-3">
          <span
            className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 rounded-full ring-4 ${
              healthLevel === 'green'
                ? 'bg-emerald-500 ring-emerald-200'
                : healthLevel === 'yellow'
                  ? 'bg-amber-500 ring-amber-200'
                  : 'bg-red-600 ring-red-200'
            }`}
          />
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider">
              {healthLevel === 'green'
                ? 'Backup Status: GREEN — Protected & Verified'
                : healthLevel === 'yellow'
                  ? 'Backup Status: YELLOW — Pending Verification or Sync'
                  : 'Backup Status: RED — Backup or Sync Failed'}
            </p>
            <p className="text-xs opacity-90 mt-0.5">
              {healthLevel === 'green'
                ? `Latest verified backup (${formatISTDateTimeDisplay(lastBackupTime || '')}) and live database sync are healthy.`
                : healthLevel === 'yellow'
                  ? !isOnline
                    ? 'Device is offline. Changes are saved safely to isolated IndexedDB and will sync automatically when online.'
                    : pendingSyncCount > 0
                      ? `${pendingSyncCount} offline change(s) waiting to finish syncing.`
                      : 'Create your first cloud backup snapshot below to verify and protect your workspace.'
                  : activeStatus?.lastBackupError ||
                    lastSyncError ||
                    'An automatic backup or sync error occurred. Click Retry Backup below.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleRetryBackup}
          disabled={busyAction !== null || !isOnline}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold text-white shadow-xs disabled:opacity-50 transition ${
            healthLevel === 'red'
              ? 'bg-red-600 hover:bg-red-700'
              : healthLevel === 'yellow'
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-emerald-600 hover:bg-emerald-700'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>{isFirebaseUser ? 'Back Up Now' : 'Verify & Backup Now'}</span>
        </button>
      </div>

      {/* Alerts from Automatic 2:00 AM IST Scheduler or Backup Failures */}
      {((activeStatus && activeStatus.alerts.length > 0) || activeStatus?.lastBackupStatus === 'failed') && (
        <div
          className={`rounded-2xl border p-4 space-y-2 ${
            activeStatus?.lastBackupStatus === 'failed'
              ? 'border-red-200 bg-red-50'
              : 'border-amber-200 bg-amber-50'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className={`flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider ${
                activeStatus?.lastBackupStatus === 'failed' ? 'text-red-900' : 'text-amber-900'
              }`}
            >
              <ShieldAlert
                className={`w-4 h-4 ${
                  activeStatus?.lastBackupStatus === 'failed' ? 'text-red-700' : 'text-amber-700'
                }`}
              />
              <span>Backup & Scheduler Notifications</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleRetryBackup}
                disabled={busyAction !== null}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry Backup</span>
              </button>
              {activeStatus && activeStatus.alerts.length > 0 && !isFirebaseUser && (
                <button
                  type="button"
                  onClick={handleClearAlerts}
                  className="text-[11px] font-bold text-amber-800 hover:underline"
                >
                  Dismiss All
                </button>
              )}
            </div>
          </div>
          {activeStatus?.lastBackupStatus === 'failed' && activeStatus.lastBackupError && (
            <div className="text-xs font-semibold text-red-900 bg-white/80 rounded-xl px-3 py-2 border border-red-200">
              Latest backup attempt failed: {activeStatus.lastBackupError}
            </div>
          )}
          <div className="space-y-1.5">
            {(activeStatus?.alerts || []).slice(0, 4).map((al) => (
              <div
                key={al.id}
                className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 bg-white/70 rounded-xl px-3 py-2 border border-amber-200/70"
              >
                <span>{al.message}</span>
                <span className="text-[10px] text-amber-700 font-semibold">
                  {formatISTDateTimeDisplay(al.timestamp)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Server Backup Upload Progress Bar */}
      {!isFirebaseUser && activeStatus?.uploadProgress?.active && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-emerald-900">
            <span className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-emerald-600" />
              {activeStatus.uploadProgress.message || 'Processing encrypted backup...'}
            </span>
            <span>{activeStatus.uploadProgress.percent ?? 50}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-emerald-200 overflow-hidden">
            <div
              className="h-full bg-emerald-600 transition-all duration-300"
              style={{ width: `${Math.max(10, activeStatus.uploadProgress.percent ?? 50)}%` }}
            />
          </div>
        </div>
      )}

      {/* Sync Progress Bar */}
      {syncProgress.active && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-blue-900">
            <span className="flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-blue-600" />
              {syncProgress.label || 'Synchronizing changes...'}
            </span>
            <span>
              {syncProgress.completed} / {syncProgress.total}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-blue-200 overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all duration-200"
              style={{
                width: `${
                  syncProgress.total > 0
                    ? Math.min(100, Math.round((syncProgress.completed / syncProgress.total) * 100))
                    : 20
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Twice-Daily Automatic Backup Schedule Cards (6:00 AM IST Morning & 6:00 PM IST Evening) */}
      {!isFirebaseUser && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[activeStatus?.morningBackup, activeStatus?.eveningBackup].map((slotInfo, idx) => {
            const slotName = slotInfo?.slot || (idx === 0 ? 'morning' : 'evening');
            const label =
              slotInfo?.label ||
              (slotName === 'morning' ? 'Morning Backup (6:00 AM IST)' : 'Evening Backup (6:00 PM IST)');
            const statusText = slotInfo?.status || 'Pending';
            return (
              <div
                key={slotName}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-slate-900">{label}</p>
                    <p className="text-[11px] text-slate-500">Asia/Kolkata daily schedule</p>
                  </div>
                  <span
                    className={`rounded-lg border px-2.5 py-0.5 text-[11px] font-bold ${slotStatusBadgeClass(
                      statusText
                    )}`}
                  >
                    {statusText}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600">
                  <div>
                    <span className="text-slate-400 block">Last Verified Success</span>
                    <span className="font-bold text-slate-800">
                      {slotInfo?.lastSuccessAtIST
                        ? formatISTDateTimeDisplay(slotInfo.lastSuccessAtIST)
                        : 'Not run yet'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Archive & Checksum</span>
                    <span className="font-bold text-slate-800 truncate block">
                      {slotInfo?.sizeBytes
                        ? `${formatBytes(slotInfo.sizeBytes)}${slotInfo.verified ? ' • SHA-256 Verified' : ''}`
                        : 'Pending first snapshot'}
                    </span>
                  </div>
                </div>
                {slotInfo?.error && (
                  <p className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-800">
                    {slotInfo.error}
                    {slotInfo.nextRetryAtIST
                      ? ` • Next retry: ${formatISTDateTimeDisplay(slotInfo.nextRetryAtIST)}`
                      : ''}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 10 Status Fields Grid (Mobile Responsive) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              {isFirebaseUser
                ? 'Personal Firebase Cloud Backup & Offline Sync Status'
                : 'Google Drive Backup & Offline Sync Status'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isFirebaseUser
                ? 'Live overview of your isolated Firebase Cloud storage, automatic daily backups, pending offline sync queue, and integrity verification'
                : 'Live overview of server-side Drive authorization, 6:00 AM & 6:00 PM IST schedule, retry queue, and AES-256-GCM integrity'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-bold text-emerald-800">
            <Lock className="w-3.5 h-3.5" />
            {isFirebaseUser ? 'SHA-256 Verified Cloud Vault' : 'AES-256-GCM Encrypted Backups'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* 1. Network Connectivity */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              1. Connectivity
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              {isOnline ? (
                <Wifi className="w-4 h-4 text-emerald-600" />
              ) : (
                <WifiOff className="w-4 h-4 text-amber-600" />
              )}
              <span
                className={`text-sm font-extrabold ${
                  isOnline ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {isOnline ? 'ONLINE' : 'OFFLINE'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">Sync status: {formattedSyncBadge}</p>
          </div>

          {/* 2. Pending Offline & Retry Queue Count */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              2. Pending Sync / Retries
            </p>
            <p
              className={`mt-1.5 text-lg font-black ${
                pendingSyncCount > 0 || pendingUploadCount > 0 ? 'text-amber-700' : 'text-slate-800'
              }`}
            >
              {pendingSyncCount + pendingUploadCount}{' '}
              {pendingSyncCount + pendingUploadCount === 1 ? 'item' : 'items'}
            </p>
            <p className="text-[11px] text-slate-500">
              {pendingUploadCount > 0
                ? `${pendingUploadCount} Drive upload retry queued`
                : pendingSyncCount > 0
                  ? 'Queued safely in IndexedDB'
                  : 'All changes & uploads synced'}
            </p>
          </div>

          {/* 3. Last Sync Timestamp */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              3. Last Sync Timestamp
            </p>
            <p className="mt-1.5 text-xs font-bold text-slate-800 break-words">
              {lastSyncedAt ? formatISTDateTimeDisplay(lastSyncedAt) : 'Not synced yet'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {lastSyncError ? lastSyncError : 'Cloud ledger up to date'}
            </p>
          </div>

          {/* 4. Cloud Storage / Drive Status */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {isFirebaseUser ? '4. Cloud & Drive Status' : '4. Google Drive Status'}
            </p>
            <div className="mt-1.5 flex items-center gap-1.5">
              {(isFirebaseUser && hasLiveDriveToken) || isDriveReady ? (
                <Cloud className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : isFirebaseUser ? (
                <Cloud className="w-4 h-4 text-blue-600 shrink-0" />
              ) : (
                <CloudOff className="w-4 h-4 text-slate-400 shrink-0" />
              )}
              <span
                className={`text-xs font-extrabold ${
                  isFirebaseUser
                    ? hasLiveDriveToken
                      ? 'text-emerald-700'
                      : driveConnectionState === 'reconnect_required'
                        ? 'text-red-700'
                        : 'text-blue-700'
                    : isDriveReady
                      ? 'text-emerald-700'
                      : driveConnectionState === 'reconnect_required'
                        ? 'text-red-700'
                        : 'text-slate-600'
                }`}
              >
                {isFirebaseUser
                  ? hasLiveDriveToken
                    ? 'Firebase + Google Drive Active'
                    : driveConnectionState === 'reconnect_required'
                      ? 'Drive Reconnect Needed'
                      : 'Firebase Vault (Drive Optional)'
                  : isServerDriveConnected
                    ? 'Connected (Auto-Sync Active)'
                    : hasLiveDriveToken
                      ? 'Connected (Browser Session)'
                      : driveConnectionState === 'reconnect_required'
                        ? 'Reconnect Required'
                        : 'Not Connected'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isFirebaseUser
                ? hasLiveDriveToken
                  ? 'Drive Folder + UID Vault'
                  : 'Connect Google Drive below'
                : isServerDriveConnected
                  ? 'Server offline refresh token'
                  : 'Least-privilege drive.file scope'}
            </p>
          </div>

          {/* 5. Connected Account */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {isFirebaseUser ? '5. Signed-In Account' : '5. Connected Google Account'}
            </p>
            <p className="mt-1.5 text-xs font-bold text-slate-800 break-all">
              {connectedAccountDisplay || 'None connected'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              {isFirebaseUser
                ? activeStatus?.driveConnectedAccount
                  ? `Drive: ${activeStatus.driveConnectedAccount}`
                  : firebaseUser?.displayName || 'Personal Cloud Profile'
                : activeStatus?.driveDisplayName || 'Authorize below to link Drive'}
            </p>
          </div>

          {/* 6. Backup Folder Name */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              6. Backup Vault Path
            </p>
            <div className="mt-1.5 flex items-center gap-1.5">
              <FolderLock className="w-4 h-4 text-indigo-600 shrink-0" />
              <span className="text-xs font-extrabold text-slate-800 truncate">
                {isFirebaseUser
                  ? hasLiveDriveToken
                    ? activeStatus?.driveFolderName || 'Kutumba Finance Backups'
                    : `/users/${firebaseUser?.uid?.slice(0, 10) || '...'} /backups`
                  : activeStatus?.driveFolderName || 'Kutumba Finance Backups'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isFirebaseUser
                ? hasLiveDriveToken
                  ? 'Private Drive Folder + UID Vault'
                  : 'Private isolated cloud path'
                : 'Private app folder in Drive'}
            </p>
          </div>

          {/* 7. Last Successful Backup Timestamp */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              7. Last Successful Backup
            </p>
            <p className="mt-1.5 text-xs font-bold text-slate-800 break-words">
              {lastBackupTime ? formatISTDateTimeDisplay(lastBackupTime) : 'No backup run yet'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {isFirebaseUser
                ? activeStatus?.lastBackupDestination === 'google_drive'
                  ? 'Destination: Google Drive (.zip)'
                  : activeStatus?.lastBackupDestination === 'firebase_cloud'
                    ? 'Destination: Firebase Cloud Vault'
                    : 'Create your first backup below'
                : activeStatus?.lastBackupDestination === 'google_drive'
                  ? 'Destination: Google Drive + Local'
                  : activeStatus?.lastBackupDestination === 'local'
                    ? 'Destination: Verified Local Vault'
                    : 'Click Backup Now to test'}
            </p>
          </div>

          {/* 8. Backup File Size & Verification */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              8. Last Backup Size & Status
            </p>
            <p className="mt-1.5 text-xs font-extrabold text-slate-800">
              {activeStatus?.lastBackupFileSize
                ? formatBytes(activeStatus.lastBackupFileSize)
                : '—'}
              {activeStatus?.lastBackupVerified ? ' • Verified' : ''}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {activeStatus?.lastBackupFileName || 'No archive generated yet'}
            </p>
          </div>

          {/* 9. Next Scheduled Backup (6 AM / 6 PM IST) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {isFirebaseUser ? '9. Daily Auto-Backup' : '9. Next Scheduled Backup'}
            </p>
            <p className="mt-1.5 text-xs font-bold text-slate-800 break-words">
              {isFirebaseUser
                ? hasLiveDriveToken
                  ? 'Active (Cloud Vault + Session Drive)'
                  : 'Active (Daily IST Cloud Vault)'
                : activeStatus?.nextScheduledBackupIST
                  ? formatISTDateTimeDisplay(activeStatus.nextScheduledBackupIST)
                  : '06:00 AM / 06:00 PM IST'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Retains {activeStatus?.retentionDays || 30} verified backups
            </p>
          </div>

          {/* 10. Integrity & Conflicts Count */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              10. Conflicts & Sync Errors
            </p>
            <p
              className={`mt-1.5 text-xs font-extrabold ${
                activeConflicts.length > 0 || syncErrorHistory.length > 0
                  ? 'text-amber-700'
                  : 'text-emerald-700'
              }`}
            >
              {activeConflicts.length} conflicts • {syncErrorHistory.length} error logs
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {activeConflicts.length > 0
                ? 'Review conflicting edits below'
                : 'No unresolved data conflicts'}
            </p>
          </div>
        </div>
      </div>

      {/* Primary Action Controls */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xs space-y-5">
        {isFirebaseUser ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-950">
                  <ShieldCheck className="w-4 h-4 text-indigo-700 shrink-0" />
                  <span>
                    Personal Google Drive Backup (Minimum Permission: <code>drive.file</code>)
                  </span>
                </div>
                <p className="text-xs text-indigo-900/80 leading-relaxed">
                  {hasLiveDriveToken
                    ? `Connected as ${activeStatus?.driveConnectedAccount || googleSessionEmail || 'Google Account'}. Backups package your finance ledger, vehicle records, photos, fuel receipts, service bills & documents into "${activeStatus?.driveFolderName || 'Kutumba Finance Backups'}".`
                    : 'Connect your Google Drive account to store complete SHA-256 verified ZIP archives (all ledger data + vehicle & expense attachments) inside your private Drive folder. Access tokens stay in memory only for maximum security.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {!hasLiveDriveToken ? (
                  <button
                    type="button"
                    onClick={handleConnectGoogleDrive}
                    disabled={busyAction !== null || !isOnline}
                    data-testid="connect-google-drive-btn"
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 shadow-xs hover:bg-slate-50 disabled:opacity-50 transition"
                  >
                    <Cloud className="w-4 h-4 text-emerald-600" />
                    <span>
                      {busyAction === 'connect'
                        ? 'Connecting...'
                        : driveConnectionState === 'reconnect_required'
                          ? 'Reconnect Google Drive'
                          : 'Connect Google Drive'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnectOpen(true)}
                    disabled={busyAction !== null}
                    className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-bold text-red-700 hover:bg-red-100 transition"
                  >
                    <CloudOff className="w-4 h-4" />
                    <span>Disconnect Google Drive</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700 shrink-0">
                <Lock className="w-3.5 h-3.5 text-emerald-700" />
                <span>Optional Backup Password (AES-256-GCM):</span>
              </div>
              <input
                type="password"
                value={zipPassphrase}
                onChange={(e) => setZipPassphrase(e.target.value)}
                placeholder="Leave blank for standard verified ZIP, or set password to encrypt Drive/ZIP exports"
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-950">
                  <ShieldCheck className="w-4 h-4 text-indigo-700 shrink-0" />
                  <span>
                    {driveStatus?.serverOAuthConfigured
                      ? 'Automatic Server-Side Google Drive OAuth (6:00 AM & 6:00 PM IST)'
                      : 'Private Google Drive Access (Minimum Permission Only)'}
                  </span>
                </div>
                <p className="text-xs text-indigo-900/80 leading-relaxed">
                  {driveStatus?.serverOAuthConfigured ? (
                    <>
                      Connecting authorizes encrypted offline refresh tokens on the server using scope{' '}
                      <code>drive.file</code> so automatic 6:00 AM &amp; 6:00 PM IST backups upload
                      even when your browser is closed.
                    </>
                  ) : (
                    <>
                      Requests permission <strong>only</strong> for Kutumba Finance backup files inside{' '}
                      <code>Kutumba Finance Backups</code> (<code>drive.file</code>). Set{' '}
                      <code>GOOGLE_OAUTH_CLIENT_ID</code> &amp; <code>GOOGLE_OAUTH_CLIENT_SECRET</code> on
                      the server to enable unattended browser-closed uploads.
                    </>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {!isDriveReady ? (
                  <button
                    type="button"
                    onClick={handleConnectGoogleDrive}
                    disabled={busyAction !== null || !isOnline || !statusLoaded}
                    data-testid="connect-google-drive-btn"
                    className="inline-flex items-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 shadow-xs hover:bg-slate-50 active:scale-[0.99] disabled:opacity-50 transition"
                  >
                    <svg
                      className="w-4 h-4 shrink-0"
                      viewBox="0 0 48 48"
                      xmlns="http://www.w3.org/2000/svg"
                    >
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
                    <span>
                      {!statusLoaded
                        ? 'Checking Drive OAuth...'
                        : busyAction === 'connect'
                          ? 'Connecting...'
                          : connectedAccountDisplay || driveConnectionState === 'reconnect_required'
                            ? 'Reconnect Google Drive'
                            : 'Connect Google Drive'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnectOpen(true)}
                    disabled={busyAction !== null}
                    className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-bold text-red-700 hover:bg-red-100 transition"
                  >
                    <CloudOff className="w-4 h-4" />
                    <span>Disconnect Google Drive</span>
                  </button>
                )}
              </div>
            </div>

            {driveStatus && !driveStatus.serverOAuthConfigured && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-[11px] text-amber-950 space-y-2">
                <p className="font-bold">
                  Server Offline OAuth Not Configured Yet — Unattended Browser-Closed Uploads Paused
                </p>
                <p>
                  Configure <code>GOOGLE_OAUTH_CLIENT_ID</code> and <code>GOOGLE_OAUTH_CLIENT_SECRET</code>{' '}
                  in your server environment, and add this authorized redirect URI in Google Cloud Console:{' '}
                  <code className="break-all bg-white/80 px-1.5 py-0.5 rounded border border-amber-200">
                    {driveStatus.oauthCallbackUrl || '/api/backups/drive/oauth/callback'}
                  </code>
                </p>
                {driveStatus.serverOAuthReadiness && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {[
                      { label: 'APP_URL', ok: driveStatus.serverOAuthReadiness.appUrlConfigured },
                      {
                        label: 'GOOGLE_OAUTH_CLIENT_ID',
                        ok: driveStatus.serverOAuthReadiness.clientIdConfigured,
                      },
                      {
                        label: 'GOOGLE_OAUTH_CLIENT_SECRET',
                        ok: driveStatus.serverOAuthReadiness.clientSecretConfigured,
                      },
                      {
                        label: 'GOOGLE_OAUTH_REDIRECT_URI',
                        ok: driveStatus.serverOAuthReadiness.redirectUriOverrideConfigured,
                      },
                    ].map((item) => (
                      <span
                        key={item.label}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                          item.ok
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-amber-300 bg-white/80 text-amber-900'
                        }`}
                      >
                        <span>{item.label}:</span>
                        <span>{item.ok ? 'Configured' : 'Not set'}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {driveStatus?.backupMasterKeyStatus &&
              !driveStatus.backupMasterKeyStatus.persistentEnvConfigured &&
              driveStatus.backupMasterKeyStatus.warning && (
                <div
                  className={`rounded-xl border px-4 py-3 text-[11px] space-y-1.5 ${
                    driveStatus.backupMasterKeyStatus.severity === 'error'
                      ? 'border-red-200 bg-red-50/85 text-red-950'
                      : 'border-amber-200 bg-amber-50/85 text-amber-950'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>
                      Persistent Backup Encryption Key Protection{' '}
                      {driveStatus.backupMasterKeyStatus.mode === 'invalid_env'
                        ? 'Misconfigured'
                        : 'Not Configured'}
                    </span>
                  </div>
                  <p>{driveStatus.backupMasterKeyStatus.warning}</p>
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white/80 px-2 py-0.5 text-[10px] font-bold">
                      <span>BACKUP_MASTER_KEY:</span>
                      <span>
                        {driveStatus.backupMasterKeyStatus.mode === 'invalid_env'
                          ? 'Invalid format'
                          : 'Not set'}
                      </span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                        driveStatus.backupMasterKeyStatus.dataDirConfigured
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-amber-300 bg-white/80 text-amber-900'
                      }`}
                    >
                      <span>DATA_DIR:</span>
                      <span>
                        {driveStatus.backupMasterKeyStatus.dataDirConfigured
                          ? 'Configured'
                          : 'Local ./data'}
                      </span>
                    </span>
                  </div>
                </div>
              )}
          </div>
        )}

        {/* Action Buttons Grid */}
        {isFirebaseUser ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => handleBackupNow(false)}
              disabled={busyAction !== null || !isOnline}
              className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50 transition"
            >
              <Cloud className="w-4 h-4" />
              <span>
                {busyAction === 'backup_drive'
                  ? 'Uploading to Google Drive...'
                  : 'Backup Now to Google Drive'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleCreateUserCloudBackup}
              disabled={busyAction !== null || !isOnline}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#064E3B] px-4 py-3 text-xs font-bold text-white shadow-xs hover:bg-[#047857] disabled:opacity-50 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>
                {busyAction === 'backup_cloud'
                  ? 'Saving Cloud Vault...'
                  : 'Create Firebase Cloud Snapshot'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleSyncNowClick}
              disabled={busyAction !== null || syncProgress.active}
              className="flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-50 transition"
            >
              <RefreshCw className={`w-4 h-4 ${busyAction === 'sync' ? 'animate-spin' : ''}`} />
              <span>{busyAction === 'sync' ? 'Syncing...' : 'Sync Now'}</span>
            </button>

            <button
              type="button"
              onClick={handleEncryptedOrCloudZipDownload}
              disabled={busyAction !== null || !isOnline}
              className="flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 transition"
            >
              <Download className="w-4 h-4" />
              <span>
                {busyAction === 'download_zip'
                  ? 'Packaging ZIP...'
                  : 'Download Complete Backup (.zip)'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void downloadBackup()}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
            >
              <Download className="w-4 h-4" />
              <span>Download JSON Snapshot (.json)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowHistory(true);
                void fetchBackupHistory();
              }}
              className="flex items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-900 hover:bg-amber-100 transition"
            >
              <Upload className="w-4 h-4" />
              <span>View / Verify & Restore Backups</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* Backup Now (Google Drive) */}
            <button
              type="button"
              onClick={() => handleBackupNow(false)}
              disabled={busyAction !== null || !isOnline}
              className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-bold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-50 transition"
            >
              <Cloud className="w-4 h-4" />
              <span>
                {busyAction === 'backup_drive'
                  ? 'Encrypting & Uploading...'
                  : 'Backup Now to Google Drive'}
              </span>
            </button>

            {/* Local Verified Encrypted Backup */}
            <button
              type="button"
              onClick={() => handleBackupNow(true)}
              disabled={busyAction !== null || !isOnline}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#064E3B] px-4 py-3 text-xs font-bold text-white shadow-xs hover:bg-[#047857] disabled:opacity-50 transition"
            >
              <HardDrive className="w-4 h-4" />
              <span>
                {busyAction === 'backup_local'
                  ? 'Creating Local ZIP...'
                  : 'Create Verified Local ZIP Backup'}
              </span>
            </button>

            {/* Sync Now */}
            <button
              type="button"
              onClick={handleSyncNowClick}
              disabled={busyAction !== null || syncProgress.active}
              className="flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs font-bold text-blue-800 hover:bg-blue-100 disabled:opacity-50 transition"
            >
              <RefreshCw className={`w-4 h-4 ${busyAction === 'sync' ? 'animate-spin' : ''}`} />
              <span>{busyAction === 'sync' ? 'Syncing...' : 'Sync Now'}</span>
            </button>

            {/* View Backup History */}
            <button
              type="button"
              onClick={() => {
                const next = !showHistory;
                setShowHistory(next);
                if (next) void fetchBackupHistory();
              }}
              className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
            >
              <History className="w-4 h-4" />
              <span>{showHistory ? 'Hide Backup History' : 'View Backup History'}</span>
            </button>

            {/* Download Encrypted Complete ZIP Backup */}
            <button
              type="button"
              onClick={handleEncryptedOrCloudZipDownload}
              disabled={busyAction !== null || !isOnline}
              className="flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 transition"
            >
              <Download className="w-4 h-4" />
              <span>
                {busyAction === 'download_zip'
                  ? 'Packaging Archive...'
                  : 'Download Encrypted Backup (.zip)'}
              </span>
            </button>

            {/* Test Daily Scheduler + Retry Queue + Restore + JSON Quick Actions */}
            <div className="flex flex-wrap gap-2">
              {pendingUploadCount > 0 && (
                <button
                  type="button"
                  onClick={handleRetryQueuedUploads}
                  disabled={busyAction !== null || !isOnline}
                  className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-3 py-3 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'retry_queue' ? 'animate-spin' : ''}`} />
                  <span>
                    {busyAction === 'retry_queue'
                      ? 'Retrying...'
                      : `Retry Uploads (${pendingUploadCount})`}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={handleRunSchedulerTest}
                disabled={busyAction !== null || !isOnline}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-3 text-xs font-bold text-indigo-900 hover:bg-indigo-100 disabled:opacity-50 transition"
                title="Run a safe test of the 6:00 AM / 6:00 PM IST backup pipeline"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {busyAction === 'scheduler_test' ? 'Testing...' : 'Test Auto-Backup'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowHistory(true);
                  void fetchBackupHistory();
                }}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-3 text-xs font-bold text-amber-900 hover:bg-amber-100 transition"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Restore Backup</span>
              </button>

              <button
                type="button"
                onClick={() => void downloadBackup()}
                className="flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-3 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
                title="Download decrypted JSON snapshot"
              >
                <Download className="w-3.5 h-3.5" />
                <span>.json</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Expandable Backup History & Select by Date to Restore */}
      {showHistory && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900">
                Backup History & Restore by Date (Google Drive & Verified Local Snapshots)
              </h4>
              <p className="text-xs text-slate-500">
                Select a backup date from Google Drive or local snapshots, or upload a downloaded .zip / .json file. Integrity is verified before restoring.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-900 hover:bg-indigo-100 cursor-pointer transition">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Safe Test File (.zip)</span>
                <input
                  type="file"
                  accept=".zip,.json"
                  onChange={(e) => handleUploadFileForRestore(e, 'test')}
                  className="hidden"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer transition">
                <Upload className="w-3.5 h-3.5" />
                <span>Upload File (.zip / .json)</span>
                <input
                  type="file"
                  accept=".zip,.json"
                  onChange={(e) => handleUploadFileForRestore(e, 'restore')}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={fetchBackupHistory}
                disabled={busyAction === 'history'}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'history' ? 'animate-spin' : ''}`} />
                <span>Refresh List</span>
              </button>
            </div>
          </div>

          {/* Filter Backups by Date (IST) */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
            <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
              <span>Select Backup Date:</span>
              <input
                type="date"
                value={selectedDateFilter}
                onChange={(e) => setSelectedDateFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-emerald-500 focus:outline-none"
              />
            </label>
            {selectedDateFilter && (
              <button
                type="button"
                onClick={() => setSelectedDateFilter('')}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
              >
                Show All Dates
              </button>
            )}
            {availableBackupDates.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500 font-semibold">Available dates:</span>
                {availableBackupDates.slice(0, 5).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSelectedDateFilter(selectedDateFilter === d ? '' : d)}
                    className={`rounded-lg px-2 py-0.5 font-bold border transition ${
                      selectedDateFilter === d
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Google Drive & Firebase Cloud Vault Tables (Personal Cloud Account) */}
          {isFirebaseUser ? (
            <div className="space-y-5">
              {/* Customer Personal Google Drive Backups Table */}
              <div className="space-y-2">
                <h5 className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                  Google Drive Folder: {activeStatus?.driveFolderName || 'Kutumba Finance Backups'} ({filteredDriveFiles.length})
                </h5>
                {!hasLiveDriveToken ? (
                  <p className="text-xs text-slate-500 rounded-xl bg-slate-50 border border-slate-200 p-3">
                    Connect Google Drive above to browse, download, test, or restore complete backups (including attachments &amp; vehicle files) stored in your Drive folder.
                  </p>
                ) : filteredDriveFiles.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-xl bg-slate-50 border border-slate-200 p-3">
                    {selectedDateFilter
                      ? `No Google Drive backups found for ${selectedDateFilter}.`
                      : 'No Google Drive backups uploaded yet for this account. Click "Backup Now to Google Drive" above.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-72 overflow-y-auto">
                    {filteredDriveFiles.map((df) => (
                      <div
                        key={df.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 truncate">{df.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {formatBytes(df.sizeBytes)} • Created {formatISTDateTimeDisplay(df.createdTime)}
                            {df.appProperties?.uploadFileCount
                              ? ` • ${df.appProperties.uploadFileCount} attachment(s)`
                              : ''}
                            {df.appProperties?.encrypted === 'true' ? ' • Password-Encrypted' : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDownloadDriveFile(df)}
                            disabled={busyAction !== null}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-white"
                          >
                            Download
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              verifyRestoreCandidate({
                                mode: 'test',
                                source: 'drive',
                                fileId: df.id,
                                driveFile: df,
                                fileName: df.name,
                              })
                            }
                            disabled={busyAction !== null}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                          >
                            Test Restore
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              verifyRestoreCandidate({
                                mode: 'restore',
                                source: 'drive',
                                fileId: df.id,
                                driveFile: df,
                                fileName: df.name,
                              })
                            }
                            disabled={busyAction !== null}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-100 text-[11px] font-bold text-amber-900 hover:bg-amber-200"
                          >
                            Verify & Restore
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Firebase Cloud Snapshots Table */}
              <div className="space-y-2">
                <h5 className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  Firebase Cloud Vault &amp; Backup Activity Log ({filteredCloudHistory.length})
                </h5>
                {filteredCloudHistory.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-xl bg-slate-50 border border-slate-200 p-3">
                    {selectedDateFilter
                      ? `No cloud backups found for ${selectedDateFilter}. Clear date filter or choose another date.`
                      : 'No cloud backups stored yet. Click "Create Firebase Cloud Snapshot" above to save an immutable snapshot.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-80 overflow-y-auto">
                    {filteredCloudHistory.map((b) => (
                      <div
                        key={b.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 truncate">{b.fileName}</p>
                          <p className="text-[11px] text-slate-500">
                            {formatBytes(b.sizeBytes)} • {formatISTDateTimeDisplay(b.createdAtIST)} •{' '}
                            <span className="font-semibold text-slate-700">
                              {b.destination === 'google_drive'
                                ? 'Google Drive'
                                : 'Firebase Cloud Vault'}
                            </span>{' '}
                            •{' '}
                            {b.source === 'scheduled'
                              ? 'Daily Auto'
                              : b.source === 'pre_restore'
                                ? 'Pre-Restore Safety'
                                : 'Manual'}{' '}
                            • {b.verified ? 'SHA-256 Verified' : b.status}
                          </p>
                          {b.error && (
                            <p className="text-[11px] font-semibold text-red-600 mt-0.5">{b.error}</p>
                          )}
                        </div>
                        {b.status === 'success' && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                verifyRestoreCandidate({
                                  mode: 'test',
                                  source: 'firebase_cloud',
                                  fileId: b.id,
                                  fileName: b.fileName,
                                })
                              }
                              disabled={busyAction !== null}
                              className="px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                            >
                              Test Restore
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                verifyRestoreCandidate({
                                  mode: 'restore',
                                  source: 'firebase_cloud',
                                  fileId: b.id,
                                  fileName: b.fileName,
                                })
                              }
                              disabled={busyAction !== null}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-100 text-[11px] font-bold text-amber-900 hover:bg-amber-200"
                            >
                              Verify & Restore
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Google Drive Backups Table */}
              <div className="space-y-2">
                <h5 className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                  Google Drive Folder: {driveStatus?.driveFolderName || 'Kutumba Finance Backups'} ({filteredDriveFiles.length})
                </h5>
                {!isDriveReady ? (
                  <p className="text-xs text-slate-500 rounded-xl bg-slate-50 border border-slate-200 p-3">
                    Connect Google Drive above to browse, download, or restore backups directly from your Drive folder.
                  </p>
                ) : filteredDriveFiles.length === 0 ? (
                  <p className="text-xs text-slate-500 rounded-xl bg-slate-50 border border-slate-200 p-3">
                    {selectedDateFilter
                      ? `No Google Drive backups found for ${selectedDateFilter}. Clear date filter or choose another date.`
                      : `No backups uploaded to "${driveStatus?.driveFolderName || 'Kutumba Finance Backups'}" yet. Click "Backup Now to Google Drive" above.`}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {filteredDriveFiles.map((df) => (
                      <div
                        key={df.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 truncate">{df.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {formatBytes(df.sizeBytes)} • Created{' '}
                            {formatISTDateTimeDisplay(df.createdTime)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDownloadDriveFile(df)}
                            disabled={busyAction !== null}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold text-slate-700 hover:bg-white"
                          >
                            Download
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              verifyRestoreCandidate({
                                mode: 'test',
                                source: 'drive',
                                fileId: df.id,
                                fileName: df.name,
                              })
                            }
                            disabled={busyAction !== null}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                          >
                            Test Restore
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              verifyRestoreCandidate({
                                mode: 'restore',
                                source: 'drive',
                                fileId: df.id,
                                fileName: df.name,
                              })
                            }
                            disabled={busyAction !== null}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-100 text-[11px] font-bold text-amber-900 hover:bg-amber-200"
                          >
                            Verify & Restore
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Local Verified Vault Backups */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h5 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Server Local Verified Snapshots ({filteredLocalFiles.length})
                  </h5>
                  <button
                    type="button"
                    onClick={handlePreviewRetentionCleanup}
                    disabled={busyAction !== null || !isOnline}
                    data-testid="preview-retention-cleanup-btn"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>
                      {busyAction === 'cleanup_preview' ? 'Scanning...' : 'Preview Safe Cleanup'}
                    </span>
                  </button>
                </div>

                {cleanupPreviewOpen && cleanupPreview && (
                  <div
                    data-testid="retention-cleanup-preview-panel"
                    className="rounded-xl border border-amber-300 bg-amber-50/70 p-3.5 space-y-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-extrabold text-amber-950">
                          Storage Cleanup Preview ({cleanupPreview.candidates.length} removable artifact(s) •{' '}
                          {formatBytes(cleanupPreview.recoverableBytes)} recoverable)
                        </p>
                        <p className="text-[11px] text-amber-900/80 mt-0.5">
                          Protected latest verified backup:{' '}
                          <strong>{cleanupPreview.protectedLatestBackupName || 'None'}</strong>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCleanupPreviewOpen(false)}
                        className="rounded-md p-1 text-amber-900 hover:bg-amber-100"
                        aria-label="Close cleanup preview"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {cleanupPreview.restoreInProgress && (
                      <p className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-[11px] font-bold text-indigo-800">
                        Cleanup paused: a restore operation is currently active.
                      </p>
                    )}

                    {cleanupPreview.candidates.length === 0 ? (
                      <p className="text-[11px] font-semibold text-emerald-800">
                        No stale backups beyond retention ({cleanupPreview.retentionKeepCount}) or orphaned temp files found.
                      </p>
                    ) : (
                      <>
                        <div className="max-h-36 overflow-y-auto divide-y divide-amber-200/70 rounded-lg border border-amber-200 bg-white">
                          {cleanupPreview.candidates.map((cand) => (
                            <div
                              key={cand.id}
                              className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span className="font-semibold text-slate-800 truncate">
                                {cand.name}{' '}
                                <span className="text-slate-500 font-normal">
                                  ({cand.reason.replace(/_/g, ' ')})
                                </span>
                              </span>
                              <span className="font-bold text-slate-700 shrink-0">
                                {formatBytes(cand.sizeBytes)}
                              </span>
                            </div>
                          ))}
                        </div>
                        <label className="flex items-center gap-2 text-[11px] font-bold text-amber-950 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={cleanupConfirmed}
                            onChange={(e) => setCleanupConfirmed(e.target.checked)}
                          />
                          <span>
                            I confirm permanent deletion of these {cleanupPreview.candidates.length} stale/orphaned items (latest verified backup stays protected).
                          </span>
                        </label>
                        <button
                          type="button"
                          disabled={
                            !cleanupConfirmed ||
                            cleanupPreview.restoreInProgress ||
                            busyAction !== null
                          }
                          onClick={handleConfirmRetentionCleanup}
                          className="rounded-lg bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                        >
                          {busyAction === 'cleanup_execute'
                            ? 'Cleaning Up...'
                            : 'Delete Selected Stale Artifacts'}
                        </button>
                      </>
                    )}
                  </div>
                )}

                {filteredLocalFiles.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    {selectedDateFilter
                      ? `No local snapshots found for ${selectedDateFilter}.`
                      : 'No local snapshots found yet.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-72 overflow-y-auto">
                    {filteredLocalFiles.map((lf) => (
                      <div
                        key={lf.fileName}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 truncate">{lf.fileName}</p>
                          <p className="text-[11px] text-slate-500">
                            {formatBytes(lf.sizeBytes)} • {formatISTDateTimeDisplay(lf.modifiedAt)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              verifyRestoreCandidate({
                                mode: 'test',
                                source: 'local_file',
                                localFileName: lf.fileName,
                                fileName: lf.fileName,
                              })
                            }
                            disabled={busyAction !== null}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100"
                          >
                            Test Restore
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              verifyRestoreCandidate({
                                mode: 'restore',
                                source: 'local_file',
                                localFileName: lf.fileName,
                                fileName: lf.fileName,
                              })
                            }
                            disabled={busyAction !== null}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-[11px] font-bold text-slate-800 hover:bg-slate-200"
                          >
                            Verify & Restore
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
          {/* Backup Activity & Verification Status History */}
          {driveStatus && driveStatus.history.length > 0 && (
            <div className="space-y-2">
              <h5 className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                Backup Run Log & Verification Status ({driveStatus.history.length})
              </h5>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-56 overflow-y-auto">
                {driveStatus.history
                  .filter((h) => !selectedDateFilter || toISTDateOnly(h.createdAtIST) === selectedDateFilter)
                  .map((h) => (
                    <div
                      key={h.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-800 truncate">{h.fileName}</p>
                        <p className="text-[11px] text-slate-500">
                          {formatISTDateTimeDisplay(h.createdAtIST)} • {formatBytes(h.sizeBytes)} •{' '}
                          {h.destination === 'google_drive'
                            ? 'Google Drive + Local'
                            : h.destination === 'firebase_cloud'
                              ? 'Firebase Cloud Vault'
                              : 'Local Encrypted Vault'}{' '}
                          •{' '}
                          {h.slot === 'morning'
                            ? '6 AM IST Auto'
                            : h.slot === 'evening'
                              ? '6 PM IST Auto'
                              : h.source === 'scheduled'
                                ? 'Scheduled Auto'
                                : h.source === 'pre_restore'
                                  ? 'Pre-Restore'
                                  : 'Manual'}
                        </p>
                        {h.error && <p className="text-[11px] text-red-600 font-semibold mt-0.5">{h.error}</p>}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {h.encrypted && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[10px] font-bold text-slate-700">
                            AES-256-GCM
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            h.status === 'success'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {h.status === 'success'
                            ? h.verified
                              ? 'Success • Verified'
                              : 'Success'
                            : 'Failed'}
                        </span>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sync Conflicts Preservation & Resolution Viewer */}
      {activeConflicts.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-extrabold text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-700" />
            <span>Preserved Sync Conflicts ({activeConflicts.length})</span>
          </div>
          <p className="text-xs text-amber-900">
            Both versions were preserved so no offline edits are silently lost. Choose which version to keep:
          </p>
          <div className="space-y-3">
            {activeConflicts.map((conf) => (
              <div
                key={conf.id}
                className="rounded-xl border border-amber-200 bg-white p-3.5 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-extrabold text-slate-800">
                    {conf.entityType} ({conf.recordId})
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Offline Edit: {conf.clientTimestamp} | Server: {conf.serverTimestamp}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void resolveSyncConflict(conf.id, 'keep_server')}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Keep Server Version
                  </button>
                  <button
                    type="button"
                    onClick={() => void resolveSyncConflict(conf.id, 'apply_local')}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 font-bold text-white hover:bg-amber-700"
                  >
                    Apply Preserved Offline Version
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sync Error History */}
      {syncErrorHistory.length > 0 && (
        <div className="rounded-2xl border border-red-200 bg-red-50/70 p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-red-900 uppercase tracking-wider">
              Synchronization Error History ({syncErrorHistory.length})
            </span>
            <button
              type="button"
              onClick={() => void clearSyncErrorHistory()}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700 hover:underline"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear Log</span>
            </button>
          </div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {syncErrorHistory.map((err) => (
              <div
                key={err.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-1.5 text-xs text-red-800 border border-red-100"
              >
                <span className="truncate">{err.message}</span>
                <span className="text-[10px] text-slate-400 shrink-0">
                  {formatISTDateTimeDisplay(err.timestamp)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal: Disconnect Google Drive */}
      {confirmDisconnectOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-slate-950/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Disconnect Google Drive"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#0D201A] p-6 shadow-2xl space-y-4 text-slate-900 dark:text-emerald-50">
            <h4 className="text-base font-extrabold text-slate-900 dark:text-emerald-100">Disconnect Google Drive?</h4>
            <p className="text-xs text-slate-600 dark:text-emerald-200/80 leading-relaxed">
              This signs out Kutumba Finance from your Google Drive session on this browser. Existing backup files inside{' '}
              <strong>"{driveStatus?.driveFolderName || 'Kutumba Finance Backups'}"</strong> will remain safe in your Drive.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDisconnectOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-emerald-700/50 bg-white dark:bg-[#10261F] text-xs font-bold text-slate-700 dark:text-emerald-100 hover:bg-slate-50 dark:hover:bg-emerald-900/50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDisconnectGoogleDrive}
                className="px-4 py-2 rounded-xl bg-red-600 text-xs font-bold text-white hover:bg-red-700"
              >
                Confirm Disconnect
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Isolated Verification & Safe Live Restore Confirmation Modal */}
      {restoreCandidate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-slate-950/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Verify & Restore Backup"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#0D201A] p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto text-slate-900 dark:text-emerald-50">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                  {restoreCandidate.mode === 'test'
                    ? 'Safe Backup Restore Test (Isolated Sandbox Dry-Run)'
                    : 'Isolated Sandbox Verification & Restore'}
                </p>
                <h4 className="text-base font-extrabold text-slate-900 break-all">
                  {restoreCandidate.fileName}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setRestoreCandidate(null)}
                className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`rounded-xl border p-3.5 text-xs space-y-1 ${
                restoreCandidate.report.valid && restoreCandidate.report.checksumVerified
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <p className="font-extrabold">
                {restoreCandidate.report.valid && restoreCandidate.report.checksumVerified
                  ? 'TEST RESULT: PASS — Backup verified in isolated sandbox (Live DB untouched)'
                  : 'TEST RESULT: FAIL — Backup integrity verification failed'}
              </p>
              <p>
                Format: {restoreCandidate.report.format} • Encrypted:{' '}
                {restoreCandidate.report.encrypted
                  ? 'Yes (AES-256-GCM)'
                  : restoreCandidate.report.format === 'json'
                    ? 'No (Unencrypted JSON • SHA-256 & Rule Protected)'
                    : 'No (Unencrypted Archive • SHA-256 Verified)'}{' '}
                • Checksums:{' '}
                {restoreCandidate.report.checksumVerified ? 'Verified' : 'Mismatch'}
              </p>
              <p>
                Files checked: {restoreCandidate.report.fileCount} (Uploads:{' '}
                {restoreCandidate.report.uploadFileCount}) • Admin & Recovery:{' '}
                {restoreCandidate.report.hasAdminCredentials && restoreCandidate.report.hasRecoveryQuestion
                  ? 'Included'
                  : restoreCandidate.report.hasAdminCredentials
                    ? 'Admin Login Included'
                    : 'Preserved from live DB'}
              </p>
              <p>
                Branding & App Settings:{' '}
                {restoreCandidate.report.hasBrandingSettings && restoreCandidate.report.hasModuleSettings
                  ? 'Included & Valid'
                  : 'Partial'}
              </p>
            </div>

            {restoreCandidate.report.errors.length > 0 && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 space-y-2">
                {restoreCandidate.report.errors.map((e, i) => (
                  <p key={i}>• {e}</p>
                ))}
                {isFirebaseUser &&
                  restoreCandidate.report.encrypted &&
                  (restoreCandidate.source === 'upload' || restoreCandidate.source === 'drive') && (
                    <div className="pt-1 flex flex-wrap items-center gap-2">
                      <input
                        type="password"
                        value={decryptPassphrase}
                        onChange={(e) => setDecryptPassphrase(e.target.value)}
                        placeholder="Enter backup decryption password"
                        className="flex-1 min-w-[180px] rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!decryptPassphrase.trim() || busyAction !== null}
                        onClick={() =>
                          void verifyRestoreCandidate({
                            mode: restoreCandidate.mode,
                            source: restoreCandidate.source,
                            fileId: restoreCandidate.fileId,
                            driveFile: restoreCandidate.driveFile,
                            base64Data: restoreCandidate.base64Data,
                            fileName: restoreCandidate.fileName,
                            password: decryptPassphrase.trim(),
                          })
                        }
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Decrypt &amp; Verify
                      </button>
                    </div>
                  )}
              </div>
            )}

            {restoreCandidate.report.warnings.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 space-y-1">
                {restoreCandidate.report.warnings.map((w, i) => (
                  <p key={i}>• {w}</p>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              {Object.entries(restoreCandidate.report.recordCounts)
                .filter(([, v]) => typeof v === 'number')
                .map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5">
                    <span className="text-slate-500">{RECORD_COUNT_LABELS[k] || k}: </span>
                    <strong className="text-slate-900">{v}</strong>
                  </div>
                ))}
            </div>

            {restoreCandidate.mode === 'test' || !restoreCandidate.report.valid ? (
              <div className="flex justify-end pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRestoreCandidate(null)}
                  className="px-4 py-2 rounded-xl bg-[#064E3B] text-xs font-bold text-white hover:bg-[#047857] transition"
                >
                  Close Test Report
                </button>
              </div>
            ) : (
              <form onSubmit={handleConfirmExecuteRestore} className="space-y-3 pt-2 border-t border-slate-100">
                <p className="text-xs text-slate-600">
                  A fresh pre-restore recovery backup will be created automatically before restoring live records.
                </p>

                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={restoreConfirmed}
                    onChange={(e) => setRestoreConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600"
                  />
                  <span>
                    I understand this replaces current live records with this verified backup snapshot.
                  </span>
                </label>

                {restoreCandidate.report.warnings.some((w) =>
                  w.toUpperCase().includes('OLDER')
                ) && (
                  <label className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={olderBackupConfirmed}
                      onChange={(e) => setOlderBackupConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-600"
                    />
                    <span>
                      Warning override: I confirm I want to restore an OLDER backup snapshot over my newer live records.
                    </span>
                  </label>
                )}

                {!isFirebaseUser && (
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Confirm Admin Password
                    </label>
                    <input
                      type="password"
                      required
                      value={restorePassword}
                      onChange={(e) => setRestorePassword(e.target.value)}
                      placeholder="Enter admin password to authorize restore"
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setRestoreCandidate(null)}
                    className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={
                      restoreBusy ||
                      !restoreConfirmed ||
                      (restoreCandidate.report.warnings.some((w) =>
                        w.toUpperCase().includes('OLDER')
                      ) &&
                        !olderBackupConfirmed)
                    }
                    className="px-4 py-2 rounded-xl bg-amber-600 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {restoreBusy ? 'Creating Pre-Restore Backup & Restoring...' : 'Confirm & Restore'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
