import React from 'react';
import { createPortal } from 'react-dom';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { formatINR, getHouseForMonth } from '../utils/finance';
import { formatISTMonthLabel, getISTDateString } from '../utils/dateIST';
import { getCustomUserReminders } from '../utils/houseRentBescom';
import { collectActionableAlerts } from '../utils/reminderNotifications';
import { Bell, Check, Calendar, AlertTriangle, X } from 'lucide-react';

interface RemindersModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RemindersModal: React.FC<RemindersModalProps> = ({ isOpen, onClose }) => {
  const {
    db,
    selectedMonth,
    saveReminder,
    recordRentalPayment,
  } = useFinance();

  useBackOverlay(isOpen, onClose);

  if (!isOpen || !db) return null;

  const customReminders = getCustomUserReminders(db.recurringReminders || []);
  const pendingReminders = customReminders.filter(
    (r) => r.status === 'pending' && Number(r.amount || 0) > 0
  );

  const pendingRentHouses = (db.rentalHouses || []).filter((h) => {
    const snap = getHouseForMonth(h, selectedMonth);
    return Number(snap.monthlyRent || 0) > 0 && snap.rentStatus !== 'received';
  });

  const actionableAlerts = collectActionableAlerts(db, selectedMonth);

  const totalPendingCount =
    pendingReminders.length +
    pendingRentHouses.length +
    actionableAlerts.length;

  const handleMarkReminderPaid = async (remId: string) => {
    const rem = customReminders.find((r) => r.id === remId);
    if (!rem) return;
    await saveReminder({ ...rem, status: 'paid' });
  };

  const handleMarkRentReceived = async (houseId: string) => {
    const house = db.rentalHouses.find((h) => h.id === houseId);
    if (!house) return;
    const snap = getHouseForMonth(house, selectedMonth);
    const canara = db.bankAccounts.find((b) => b.id === 'acc-canara');
    await recordRentalPayment(house.id, {
      amount: snap.rentPendingAmount || snap.monthlyRent,
      date: getISTDateString(),
      monthKey: selectedMonth,
      bankAccountId: canara?.id || db.bankAccounts[0]?.id || 'acc-canara',
      notes: `Rent received for ${house.name} (${selectedMonth})`,
    });
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center bg-slate-950/60 p-3 pt-4 sm:p-5 sm:pt-10 backdrop-blur-xs overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0D201A] border border-[#E5E7EB] dark:border-emerald-800/60 shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-2rem)] sm:max-h-[85vh] animate-modal-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[#E5E7EB] dark:border-emerald-800/50 bg-[#FBF9F5] dark:bg-[#091813]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#ECFDF5] dark:bg-emerald-950/70 border border-[#D1FAE5] dark:border-emerald-700/50 flex items-center justify-center text-[#047857] dark:text-emerald-300">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold font-display text-[#064E3B] dark:text-emerald-100">
                Payment &amp; Bill Reminders
              </h3>
              <p className="text-xs text-slate-500 dark:text-emerald-300/75 tabular-nums">
                {totalPendingCount} pending {totalPendingCount === 1 ? 'item' : 'items'} ·{' '}
                {formatISTMonthLabel(selectedMonth, 'long')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reminders"
            className="rounded-full p-1.5 text-slate-400 hover:bg-[#ECFDF5] dark:hover:bg-emerald-900/50 hover:text-[#064E3B] dark:hover:text-emerald-100 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {totalPendingCount === 0 && (
            <div className="text-center py-10 text-slate-500">
              <Check className="w-12 h-12 text-emerald-500 mx-auto mb-2" />
              <p className="font-semibold text-slate-700">All clear!</p>
              <p className="text-xs text-slate-400 mt-1">
                No overdue or pending payments for {formatISTMonthLabel(selectedMonth, 'long')}.
              </p>
            </div>
          )}



          {pendingRentHouses.length > 0 && (
            <div>
              <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                Rent Collection Pending
              </h4>
              <div className="space-y-2">
                {pendingRentHouses.map((house) => {
                  const snap = getHouseForMonth(house, selectedMonth);
                  return (
                    <div
                      key={house.id}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl border border-amber-200 bg-amber-50/40"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-800 truncate">
                          {house.name} - {house.tenantName}
                        </p>
                        <p className="text-xs text-slate-500">
                          Due:{' '}
                          <span className="font-semibold text-slate-800">
                            {formatINR(snap.rentPendingAmount)}
                          </span>{' '}
                          (Due day: {house.rentDueDate}th)
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleMarkRentReceived(house.id)}
                        className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 active:scale-95 transition"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Mark Received
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}



          {pendingReminders.length > 0 && (
            <div>
              <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-blue-500" />
                Scheduled Reminders
              </h4>
              <div className="space-y-2">
                {pendingReminders.map((rem) => (
                  <div
                    key={rem.id}
                    className="flex items-center justify-between gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50/70"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-800 truncate">{rem.title}</p>
                      <p className="text-xs text-slate-500">
                        Amount:{' '}
                        <span className="font-semibold text-slate-700">
                          {formatINR(rem.amount)}
                        </span>{' '}
                        | Due: {rem.dueDate}
                      </p>
                      {rem.reminderMessage && (
                        <p className="text-[11px] text-slate-400 mt-0.5 italic">
                          {rem.reminderMessage}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleMarkReminderPaid(rem.id)}
                      className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 active:scale-95 transition"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Done
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {actionableAlerts.length > 0 && (
            <div>
              <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                Cards, Budgets &amp; Business Alerts
              </h4>
              <div className="space-y-2">
                {actionableAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`flex items-center justify-between gap-2 p-3 rounded-xl border ${
                      alert.severity === 'danger'
                        ? 'border-red-200 dark:border-rose-800/60 bg-red-50/40 dark:bg-rose-950/35'
                        : 'border-amber-200 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/35'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-800 dark:text-emerald-100 truncate">{alert.title}</p>
                      <p className="text-xs text-slate-600 dark:text-emerald-200/80 mt-0.5">{alert.message}</p>
                    </div>
                    {typeof alert.amount === 'number' && alert.amount > 0 && (
                      <span className="shrink-0 text-xs font-black text-slate-800 dark:text-emerald-100 tabular-nums">
                        {formatINR(alert.amount)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="shrink-0 p-3 bg-slate-50 dark:bg-[#091813] border-t border-slate-100 dark:border-emerald-800/50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 dark:text-emerald-200 hover:bg-slate-200 dark:hover:bg-emerald-900/50 transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
