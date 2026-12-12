import React from 'react';
import { useFinance } from '../context/FinanceContext';
import { formatISTDateTimeDisplay } from '../utils/dateIST';
import {
  CheckCircle2,
  WifiOff,
  RefreshCw,
  AlertTriangle,
  X,
} from 'lucide-react';

export const OfflineIndicator: React.FC = () => {
  const {
    syncStatus,
    pendingSyncCount,
    lastSyncedAt,
    lastSyncError,
    syncNow,
    actionError,
    clearActionError,
  } = useFinance();

  const getStatusMeta = () => {
    switch (syncStatus) {
      case 'OFFLINE_LOCAL':
        return {
          label: 'OFFLINE – Changes saved locally',
          bg: 'bg-amber-50 border-amber-200 text-amber-900',
          dot: 'bg-amber-500',
          icon: <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />,
        };
      case 'SYNCING':
        return {
          label: 'SYNCING – Synchronization in progress',
          bg: 'bg-blue-50 border-blue-200 text-blue-900',
          dot: 'bg-blue-500',
          icon: <RefreshCw className="w-3.5 h-3.5 text-blue-700 animate-spin shrink-0" />,
        };
      case 'SYNC_FAILED':
        return {
          label: 'SYNC FAILED – Retry required',
          bg: 'bg-red-50 border-red-200 text-red-900',
          dot: 'bg-red-500',
          icon: <AlertTriangle className="w-3.5 h-3.5 text-red-700 shrink-0" />,
        };
      case 'ONLINE_SYNCED':
      default:
        if (pendingSyncCount > 0) {
          return {
            label: 'PENDING – Waiting to synchronize',
            bg: 'bg-amber-50 border-amber-200 text-amber-900',
            dot: 'bg-amber-500',
            icon: <RefreshCw className="w-3.5 h-3.5 text-amber-700 shrink-0" />,
          };
        }
        return {
          label: 'ONLINE – Synced',
          bg: 'bg-[#EEF3F0] border-[#E3EAE5] text-[#173B32]',
          dot: 'bg-[#087F5B]',
          icon: <CheckCircle2 className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />,
        };
    }
  };

  const meta = getStatusMeta();

  return (
    <div className="w-full no-print" data-testid="sync-status-bar">
      <div className={`border-b px-3 sm:px-6 py-1.5 text-xs ${meta.bg}`}>
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {meta.icon}
            <span className="font-bold tracking-tight" data-testid="sync-status-label">
              {meta.label}
            </span>
            {pendingSyncCount > 0 && (
              <span
                className="px-2 py-0.5 rounded-md bg-white/80 border border-current/20 text-[11px] font-extrabold"
                data-testid="pending-sync-count"
              >
                {pendingSyncCount} pending {pendingSyncCount === 1 ? 'change' : 'changes'}
              </span>
            )}
            {lastSyncedAt && syncStatus !== 'SYNC_FAILED' && (
              <span
                className="hidden sm:inline text-[11px] opacity-75"
                data-testid="last-synced-label"
              >
                • Last synced: {formatISTDateTimeDisplay(lastSyncedAt)}
              </span>
            )}
            {syncStatus === 'SYNC_FAILED' && lastSyncError && (
              <span className="text-[11px] opacity-85 truncate max-w-[260px] sm:max-w-md">
                ({lastSyncError})
              </span>
            )}
          </div>

          {(syncStatus === 'SYNC_FAILED' || (syncStatus !== 'SYNCING' && pendingSyncCount > 0)) && (
            <button
              type="button"
              onClick={() => syncNow()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-current/25 font-bold text-[11px] hover:bg-slate-50 active:scale-95 transition shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry Sync</span>
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="border-b border-red-200 bg-red-600 text-white px-3 sm:px-6 py-2 text-xs"
        >
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={clearActionError}
              className="p-1 rounded-lg hover:bg-red-700 transition shrink-0"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
