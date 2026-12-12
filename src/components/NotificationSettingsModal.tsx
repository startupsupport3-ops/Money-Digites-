import React, { useEffect, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { ResponsiveModal } from './ResponsiveModal';
import { getNotificationSettings } from '../utils/houseRentBescom';
import {
  BrowserNotificationPermissionState,
  dispatchBrowserNotification,
  getBrowserNotificationPermission,
  playReminderChimeWithStatus,
  requestBrowserNotificationPermission,
} from '../utils/reminderNotifications';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  Home,
  Info,
  ShieldAlert,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';

interface NotificationSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const NotificationSettingsModal: React.FC<NotificationSettingsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { db, saveNotificationSettings } = useFinance();
  const current = getNotificationSettings(db);

  const [enabled, setEnabled] = useState(current.enabled);
  const [houseRentEnabled, setHouseRentEnabled] = useState(current.houseRentEnabled);
  const [bescomEnabled, setBescomEnabled] = useState(current.bescomEnabled);
  const [soundEnabled, setSoundEnabled] = useState(current.soundEnabled);
  const [daysBefore, setDaysBefore] = useState(current.daysBefore);
  const [permission, setPermission] = useState<BrowserNotificationPermissionState>(() =>
    getBrowserNotificationPermission()
  );
  const [requestingPerm, setRequestingPerm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<'info' | 'warn'>('info');

  useEffect(() => {
    if (!isOpen) return;
    const fresh = getNotificationSettings(db);
    setEnabled(fresh.enabled);
    setHouseRentEnabled(fresh.houseRentEnabled);
    setBescomEnabled(fresh.bescomEnabled);
    setSoundEnabled(fresh.soundEnabled);
    setDaysBefore(fresh.daysBefore);
    setPermission(getBrowserNotificationPermission());
    setStatusMsg(null);
    setStatusTone('info');
  }, [isOpen, db]);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setStatusMsg(null);
    const ok = await saveNotificationSettings({
      enabled,
      houseRentEnabled,
      bescomEnabled,
      soundEnabled,
      daysBefore,
    });
    setSaving(false);
    if (ok) {
      onClose();
    } else {
      setStatusTone('warn');
      setStatusMsg('Unable to save notification settings.');
    }
  };

  const handleTestSound = async (kind: 'house_rent' | 'bescom') => {
    const res = await playReminderChimeWithStatus(kind);
    if (res.played) {
      setStatusTone('info');
      setStatusMsg(
        kind === 'house_rent'
          ? 'Played House Rent soft two-note chime (warm E5 → C5).'
          : 'Played BESCOM Electricity distinct two-note chime (D5 → A5).'
      );
    } else if (res.blockedByAutoplay) {
      setStatusTone('warn');
      setStatusMsg(
        'Audio playback was paused by browser autoplay rules. Tap the page once and try again.'
      );
    } else {
      setStatusTone('warn');
      setStatusMsg('Web Audio API is unavailable on this browser or device.');
    }
  };

  const handleEnableBrowserPermission = async () => {
    setRequestingPerm(true);
    const result = await requestBrowserNotificationPermission();
    setPermission(result);
    setRequestingPerm(false);

    if (result === 'granted') {
      setStatusTone('info');
      setStatusMsg('Browser notifications enabled! You will now receive payment alerts when due.');
    } else if (result === 'denied') {
      setStatusTone('warn');
      setStatusMsg(
        'Browser notification permission was blocked. Follow the instructions below to allow it in site settings.'
      );
    } else if (result === 'unsupported') {
      setStatusTone('warn');
      setStatusMsg(
        'Browser push notifications are unavailable here. In-app reminder banners and chimes remain active.'
      );
    }
  };

  const handleSendTestNotification = () => {
    const sent = dispatchBrowserNotification({
      kind: 'house_rent',
      cycleKey: 'test-preview-notification',
      monthKey: '2026-11',
      title: 'Kutumba Finance Reminder Test',
      message: 'Browser payment notifications and soft reminder chimes are active.',
      amount: 1500,
      dueDate: new Date().toISOString().slice(0, 10),
    });
    if (sent) {
      setStatusTone('info');
      setStatusMsg('Sent a test browser notification.');
    } else {
      setStatusTone('warn');
      setStatusMsg('Browser notification permission is not granted yet.');
    }
  };

  return (
    <ResponsiveModal
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-lg"
      headerBgClass="bg-[#FBF9F5]"
      title="Reminder & Notification Sound Settings"
      subtitle="Configure smart alerts, browser permissions, and soft chimes"
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="px-5 py-2 rounded-xl bg-[#047857] text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        {statusMsg && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
              statusTone === 'warn'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-indigo-200 bg-indigo-50 text-indigo-800'
            }`}
          >
            {statusTone === 'warn' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-indigo-600" />
            )}
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Global Enable/Disable Option */}
        <label className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 p-3.5 cursor-pointer hover:bg-slate-50">
          <div className="flex items-center gap-2.5">
            <Bell className="w-4 h-4 text-indigo-600 shrink-0" />
            <div>
              <p className="text-xs sm:text-sm font-bold text-slate-800">
                Enable Bill Notifications
              </p>
              <p className="text-[11px] text-slate-500">
                Alerts fire only when an amount &gt; ₹0 is Pending and the due date has arrived or
                is overdue
              </p>
            </div>
          </div>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4 rounded text-indigo-600"
          />
        </label>

        {/* Individual Toggles + Sound On/Off */}
        <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
          <label className="flex items-center justify-between gap-3 p-3.5 cursor-pointer hover:bg-slate-50">
            <div className="flex items-center gap-2.5">
              <Home className="w-4 h-4 text-blue-600 shrink-0" />
              <div>
                <p className="text-xs sm:text-sm font-bold text-slate-800">
                  House Rent Monthly Reminder
                </p>
                <p className="text-[11px] text-slate-500">
                  Warm ding-dong chime • Stops automatically when marked Paid
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!enabled}
              checked={houseRentEnabled}
              onChange={(e) => setHouseRentEnabled(e.target.checked)}
              className="h-4 w-4 rounded text-blue-600"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3.5 cursor-pointer hover:bg-slate-50">
            <div className="flex items-center gap-2.5">
              <Zap className="w-4 h-4 text-amber-600 shrink-0" />
              <div>
                <p className="text-xs sm:text-sm font-bold text-slate-800">
                  BESCOM Electricity Reminder
                </p>
                <p className="text-[11px] text-slate-500">
                  Distinct rising chime • Skipped when bill is ₹0, blank, or unrecorded
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!enabled}
              checked={bescomEnabled}
              onChange={(e) => setBescomEnabled(e.target.checked)}
              className="h-4 w-4 rounded text-amber-600"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3.5 cursor-pointer hover:bg-slate-50">
            <div className="flex items-center gap-2.5">
              {soundEnabled ? (
                <Volume2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-400 shrink-0" />
              )}
              <div>
                <p className="text-xs sm:text-sm font-bold text-slate-800">
                  Reminder Sound Effects (On / Off)
                </p>
                <p className="text-[11px] text-slate-500">
                  Soft, short two-note notification chimes with zero duplicate replays
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              disabled={!enabled}
              checked={soundEnabled}
              onChange={(e) => setSoundEnabled(e.target.checked)}
              className="h-4 w-4 rounded text-emerald-600"
            />
          </label>
        </div>

        {/* Browser Notification Permission Handling */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-indigo-600 shrink-0" />
              <span className="text-xs sm:text-sm font-bold text-slate-800">
                Browser Notification Permission
              </span>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                permission === 'granted'
                  ? 'bg-emerald-100 text-emerald-800'
                  : permission === 'denied'
                    ? 'bg-red-100 text-red-700'
                    : permission === 'default'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-200 text-slate-700'
              }`}
            >
              {permission === 'granted'
                ? 'Allowed'
                : permission === 'denied'
                  ? 'Blocked by Browser'
                  : permission === 'default'
                    ? 'Permission Needed'
                    : 'Unavailable Here'}
            </span>
          </div>

          {permission === 'granted' && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
              <span>Browser desktop/mobile alerts are enabled for overdue and due-today bills.</span>
              <button
                type="button"
                onClick={handleSendTestNotification}
                className="px-2.5 py-1 rounded-lg border border-indigo-200 bg-white font-bold text-indigo-700 hover:bg-indigo-50 transition"
              >
                Send Test Alert
              </button>
            </div>
          )}

          {permission === 'default' && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-600 flex-1 min-w-[180px]">
                Allow browser notifications to see payment reminders even while viewing another tab.
              </p>
              <button
                type="button"
                disabled={requestingPerm}
                onClick={() => void handleEnableBrowserPermission()}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50 transition shrink-0"
              >
                {requestingPerm ? 'Requesting...' : 'Enable Browser Notifications'}
              </button>
            </div>
          )}

          {permission === 'denied' && (
            <div className="rounded-xl border border-red-200 bg-white p-3 text-[11px] text-slate-700 space-y-1">
              <p className="font-bold text-red-700 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>How to enable blocked browser notifications:</span>
              </p>
              <ol className="list-decimal list-inside space-y-0.5 text-slate-600">
                <li>
                  Click the <strong>lock / site settings icon</strong> at the left of your
                  browser&apos;s address bar.
                </li>
                <li>
                  Find <strong>Notifications</strong> and change it from <em>Block</em> to{' '}
                  <strong>Allow</strong>.
                </li>
                <li>Reload the page to apply permission changes.</li>
              </ol>
              <p className="text-[10px] text-slate-500 pt-0.5">
                In-app floating alerts and reminder chimes will continue to work inside Kutumba
                Finance even while browser notifications are blocked.
              </p>
            </div>
          )}

          {permission === 'unsupported' && (
            <div className="rounded-xl border border-slate-200 bg-white p-3 text-[11px] text-slate-700 space-y-1">
              <p className="font-bold text-slate-800 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>Browser notification permission is unavailable in this environment.</span>
              </p>
              <p className="text-slate-600">
                To use OS/browser notifications, open Kutumba Finance directly in a standard Chrome,
                Edge, or Safari tab (not an embedded preview frame or private window) and allow
                notifications in Site Settings. In-app reminder banners and chimes remain active
                here.
              </p>
            </div>
          )}
        </div>

        {/* Advance Window (0 = exact due date or overdue) */}
        <div className="rounded-2xl border border-slate-200 p-3.5 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs sm:text-sm font-bold text-slate-800">
              Notify Days Before Due Date
            </p>
            <p className="text-[11px] text-slate-500">
              Keep at <strong>0</strong> to notify strictly on due date or when overdue
            </p>
          </div>
          <input
            type="number"
            min={0}
            max={15}
            value={daysBefore}
            onChange={(e) =>
              setDaysBefore(Math.min(15, Math.max(0, Number(e.target.value) || 0)))
            }
            className="w-20 rounded-xl border border-slate-300 px-3 py-1.5 text-sm font-bold text-center"
          />
        </div>

        {/* Independent Sound Preview Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handleTestSound('house_rent')}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 py-2.5 px-3 text-xs font-bold text-blue-800 hover:bg-blue-100 transition"
          >
            <Volume2 className="w-4 h-4 shrink-0" />
            <span>Test House Rent Sound</span>
          </button>
          <button
            type="button"
            onClick={() => void handleTestSound('bescom')}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 py-2.5 px-3 text-xs font-bold text-amber-900 hover:bg-amber-100 transition"
          >
            <Volume2 className="w-4 h-4 shrink-0" />
            <span>Test BESCOM Sound</span>
          </button>
        </div>
      </div>
    </ResponsiveModal>
  );
};
