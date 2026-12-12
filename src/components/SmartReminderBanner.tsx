import React, { useEffect, useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { getISTYearMonth } from '../utils/dateIST';
import { getNotificationSettings } from '../utils/houseRentBescom';
import {
  collectActionableAlerts,
  dispatchBrowserNotification,
  hasCycleAlreadyNotified,
  hasCycleSoundPlayed,
  markCycleAsNotified,
  markCycleSoundPlayed,
  playReminderChimeWithStatus,
} from '../utils/reminderNotifications';
import { AlertTriangle, Volume2, X, Car } from 'lucide-react';
import { collectVehicleAlerts } from '../utils/vehicleFinance';

interface SmartReminderBannerProps {
  onOpenExpensesTracker?: (section: 'house_rent' | 'bescom') => void;
  onOpenVehicleManager?: () => void;
  onOpenBudgets?: () => void;
  onOpenSettings?: () => void;
}

export const SmartReminderBanner: React.FC<SmartReminderBannerProps> = ({
  onOpenVehicleManager,
  onOpenBudgets,
}) => {
  const { db, accountMode, firebaseUser } = useFinance();

  const [dismissedVehicleAlertBanner, setDismissedVehicleAlertBanner] = useState(false);
  const [dismissedBudgetBanner, setDismissedBudgetBanner] = useState(false);

  const namespace =
    accountMode === 'firebase_user' ? firebaseUser?.uid || 'firebase' : 'admin';

  const settings = useMemo(() => getNotificationSettings(db), [db]);
  const vehicleSoundEnabled = db?.settings?.vehicleSettings?.soundAlertsEnabled ?? settings.soundEnabled;
  const activeUrgentVehicleAlerts = useMemo(() => {
    if (!db || db.settings?.modules?.vehicles === false) return [];
    return collectVehicleAlerts(db).filter(
      (a) => !a.dismissed && !a.snoozed && a.severity === 'danger'
    );
  }, [db]);
  const activeBudgetAlerts = useMemo(() => {
    if (!db || db.settings?.modules?.budgets === false) return [];
    return collectActionableAlerts(db, getISTYearMonth()).filter((a) => a.kind === 'budget');
  }, [db]);

  // Trigger vehicle alert sound & optional browser alert once per cycle when due/overdue
  useEffect(() => {
    if (!db || activeUrgentVehicleAlerts.length === 0) return;
    const cycleKey = `vehicle_alerts:${activeUrgentVehicleAlerts.map((a) => `${a.id}:${a.severity}`).join('|').slice(0, 120)}`;
    if (!hasCycleAlreadyNotified(cycleKey, namespace)) {
      markCycleAsNotified(cycleKey, namespace);
      if (db.settings?.vehicleSettings?.browserAlertsEnabled !== false) {
        const top = activeUrgentVehicleAlerts[0];
        dispatchBrowserNotification({
          kind: 'vehicle_alert',
          cycleKey,
          monthKey: '',
          title: top.title,
          message: `${top.vehicleName}: ${top.message}`,
          amount: 0,
          dueDate: top.dueDate || '',
        });
      }
    }
    if (vehicleSoundEnabled && !hasCycleSoundPlayed(cycleKey, namespace)) {
      void playReminderChimeWithStatus('vehicle_alert').then((res) => {
        if (res.played) {
          markCycleSoundPlayed(cycleKey, namespace);
        }
      });
    }
  }, [db, activeUrgentVehicleAlerts, namespace, vehicleSoundEnabled]);

  const showVehicleBanner =
    !dismissedVehicleAlertBanner && activeUrgentVehicleAlerts.length > 0 && Boolean(onOpenVehicleManager);
  const showBudgetBanner =
    !dismissedBudgetBanner && activeBudgetAlerts.length > 0;
  if ((!showVehicleBanner && !showBudgetBanner) || !db) return null;

  return (
    <div
      data-testid="smart-reminder-banner"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-40 flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
    >
      {showVehicleBanner && (
        <div
          key="vehicle-alerts-floating-card"
          className="pointer-events-auto rounded-2xl border border-amber-300 dark:border-amber-700/60 shadow-xl p-3.5 bg-white dark:bg-[#0D201A]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-[#EEF3F0] dark:bg-emerald-950/80 text-[#087F5B] dark:text-emerald-300">
                <Car className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#173B32] dark:text-emerald-100">
                  Vehicle Due Alert ({activeUrgentVehicleAlerts.length})
                </p>
                <p className="text-[11px] text-slate-600 dark:text-emerald-200/80 mt-0.5 leading-snug">
                  {activeUrgentVehicleAlerts[0].vehicleName}: {activeUrgentVehicleAlerts[0].title}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDismissedVehicleAlertBanner(true)}
              aria-label="Dismiss vehicle alert"
              className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-emerald-900/50 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-100 dark:border-emerald-800/50">
            <button
              type="button"
              onClick={() => {
                setDismissedVehicleAlertBanner(true);
                onOpenVehicleManager?.();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#087F5B] text-[11px] font-bold text-white hover:bg-[#06684A] transition"
            >
              Open Vehicle Manager
            </button>
            <button
              type="button"
              onClick={() => void playReminderChimeWithStatus('vehicle_alert')}
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-emerald-800 bg-slate-50 dark:bg-[#10261F] text-[11px] font-bold text-slate-700 dark:text-emerald-200 hover:bg-slate-100"
              title="Play Vehicle Alert Chime"
            >
              <Volume2 className="w-3 h-3" />
              <span>Chime</span>
            </button>
          </div>
        </div>
      )}

      {showBudgetBanner && (
        <div
          key="budget-alerts-floating-card"
          data-testid="smart-budget-alert-banner"
          className={`pointer-events-auto rounded-2xl border shadow-xl p-3.5 bg-white dark:bg-[#0D201A] ${
            activeBudgetAlerts[0]?.severity === 'danger'
              ? 'border-rose-300 dark:border-rose-700/60'
              : 'border-amber-300 dark:border-amber-700/60'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  activeBudgetAlerts[0]?.severity === 'danger'
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                }`}
              >
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-[#173B32] dark:text-emerald-100">
                  {activeBudgetAlerts[0]?.title}
                  {activeBudgetAlerts.length > 1 ? ` (+${activeBudgetAlerts.length - 1} more)` : ''}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-emerald-200/80 mt-0.5 leading-snug">
                  {activeBudgetAlerts[0]?.message}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDismissedBudgetBanner(true)}
              aria-label="Dismiss budget alert"
              className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-emerald-900/50 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {onOpenBudgets && (
            <div className="flex items-center justify-end gap-2 mt-3 pt-2.5 border-t border-slate-100 dark:border-emerald-800/50">
              <button
                type="button"
                onClick={() => {
                  setDismissedBudgetBanner(true);
                  onOpenBudgets();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#047857] text-[11px] font-bold text-white hover:bg-[#064E3B] transition"
              >
                Review Budgets
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
