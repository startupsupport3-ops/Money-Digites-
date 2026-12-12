import React, { useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { formatINR } from '../utils/finance';
import { getISTDateString } from '../utils/dateIST';
import { RecurringReminder } from '../types/finance';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../components/AdminDeleteModal';
import { getCustomUserReminders } from '../utils/houseRentBescom';
import { collectActionableAlerts } from '../utils/reminderNotifications';
import { NotificationSettingsModal } from '../components/NotificationSettingsModal';
import {
  Bell,
  Plus,
  CheckCircle2,
  Clock,
  Trash2,
  Edit2,
  Settings2,
  PauseCircle,
  PlayCircle,
} from 'lucide-react';

const UTILITY_BILL_PRESETS = [
  { title: 'Electricity Bill', category: 'Utilities', frequency: 'monthly' as const, message: 'Pay monthly electricity bill before due date' },
  { title: 'Water Bill', category: 'Utilities', frequency: 'monthly' as const, message: 'Check and pay water utility bill' },
  { title: 'LPG Gas Cylinder', category: 'Utilities', frequency: 'this_month' as const, message: 'Book / pay LPG gas cylinder refill' },
  { title: 'Mobile Recharge', category: 'Utilities', frequency: 'monthly' as const, message: 'Recharge family mobile plan' },
  { title: 'Internet / Broadband', category: 'Utilities', frequency: 'monthly' as const, message: 'Pay broadband internet bill' },
  { title: 'School Fees', category: 'Education', frequency: 'monthly' as const, message: 'Pay monthly school tuition fee' },
];

function getFrequencyLabel(freq: RecurringReminder['frequency']): string {
  switch (freq) {
    case 'this_month':
      return 'This Month Only';
    case 'monthly':
      return 'Every Month';
    case 'annual':
      return 'Every Year';
    case 'one-time':
      return 'One-Time Reminder';
    case 'quarterly':
      return 'Quarterly';
    default:
      return String(freq || 'Every Month');
  }
}

export const RemindersView: React.FC = () => {
  const {
    db,
    selectedMonth,
    saveReminder,
    deleteReminder,
    canSection,
  } = useFinance();
  const canAddRem = canSection('calendar', 'add');
  const canEditRem = canSection('calendar', 'edit');
  const canDeleteRem = canSection('calendar', 'delete');
  const canManageNotifs = canSection('settings', 'manageSettings');
  const [editingReminder, setEditingReminder] = useState<RecurringReminder | null>(null);
  const [presetDraft, setPresetDraft] = useState<Partial<RecurringReminder> | null>(null);
  const [isNewModal, setIsNewModal] = useState(false);
  const [notifSettingsOpen, setNotifSettingsOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);

  const reminders = getCustomUserReminders(db?.recurringReminders || []);
  const actionableAlerts = collectActionableAlerts(db, selectedMonth);

  const handleToggleStatus = async (rem: RecurringReminder) => {
    const nextStatus = rem.status === 'paid' ? 'pending' : 'paid';
    await saveReminder({
      ...rem,
      status: nextStatus,
      autoAdvanceNextMonth: nextStatus === 'paid',
    });
  };

  const handleTogglePause = async (rem: RecurringReminder) => {
    await saveReminder({
      ...rem,
      paused: !rem.paused,
    });
  };

  const openNewWithPreset = (preset?: (typeof UTILITY_BILL_PRESETS)[number]) => {
    setEditingReminder(null);
    setPresetDraft(
      preset
        ? {
            title: preset.title,
            category: preset.category,
            frequency: preset.frequency,
            reminderMessage: preset.message,
            dueDate: getISTDateString(),
            reminderDaysBefore: 1,
            reminderTime: '09:00',
            status: 'pending',
            paused: false,
          }
        : null
    );
    setIsNewModal(true);
  };

  const activeModalData = editingReminder || presetDraft;

  return (
    <div className="space-y-6">
      {/* Banner */}
      <div className="luxury-hero-emerald rounded-3xl p-5 sm:p-7 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="text-xs font-semibold text-[#D4AF37] uppercase tracking-wider">
              Schedules &amp; Alerts
            </span>
            <h2 className="text-xl sm:text-2xl font-extrabold font-display mt-1">
              Recurring Payments &amp; Reminders
            </h2>
            <p className="text-xs sm:text-sm text-emerald-100/90 mt-1">
              Manage monthly bills, pause alerts anytime, and choose reminder frequency
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canManageNotifs && (
              <button
                type="button"
                onClick={() => setNotifSettingsOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2.5 bg-white/10 text-white border border-white/25 font-bold rounded-2xl hover:bg-white/20 active:scale-95 transition text-xs sm:text-sm whitespace-nowrap"
              >
                <Settings2 className="w-4 h-4" />
                <span>Alert &amp; Chime Settings</span>
              </button>
            )}
            {canAddRem && (
              <button
                type="button"
                onClick={() => openNewWithPreset()}
                className="flex items-center gap-1.5 px-4 py-2.5 bg-[#D4AF37] text-[#064E3B] font-bold rounded-2xl shadow hover:bg-[#c59f2c] active:scale-95 transition text-xs sm:text-sm whitespace-nowrap"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>Create Reminder</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Quick Utility Bill Presets */}
      {canAddRem && (
        <div className="rounded-2xl aurora-glass-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Quick Utility &amp; Bill Presets
            </h3>
            <span className="text-xs text-slate-400">Tap any preset to schedule</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {UTILITY_BILL_PRESETS.map((preset) => (
              <button
                key={preset.title}
                type="button"
                onClick={() => openNewWithPreset(preset)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] bg-[#FBF9F5] text-xs font-semibold text-[#064E3B] hover:bg-emerald-50 hover:border-[#047857] transition whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#047857]" />
                <span>{preset.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Actionable Module Alerts (Credit Cards, Business Parties, Budgets) */}
      {actionableAlerts.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
              Upcoming Dues &amp; Budget Alerts ({actionableAlerts.length})
            </h3>
            <span className="text-[11px] font-semibold text-amber-700">
              Auto-clears once settled
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {actionableAlerts.map((alert) => (
              <div
                key={alert.id}
                className={`rounded-xl border p-3.5 bg-white flex items-start justify-between gap-3 ${
                  alert.severity === 'danger' ? 'border-red-200' : 'border-amber-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                        alert.severity === 'danger'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {alert.kind.replace('_', ' ')}
                    </span>
                    {alert.dueDate && (
                      <span className="text-[11px] text-slate-500 font-medium">
                        Due {alert.dueDate}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-bold text-slate-800 mt-1">{alert.title}</p>
                  <p className="text-xs text-slate-600 mt-0.5">{alert.message}</p>
                </div>
                <p className="text-sm font-black text-slate-900 tabular-nums shrink-0">
                  {formatINR(alert.amount)}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Reminders List */}
      {reminders.length === 0 ? (
        <div className="rounded-2xl aurora-glass-card p-12 text-center text-slate-400">
          <Bell className="w-12 h-12 mx-auto mb-2 opacity-30" />
          <p className="font-semibold text-slate-700 text-sm">No custom reminders created</p>
          <p className="text-xs text-slate-400 mt-1">
            Tap a Quick Utility Preset or Create Reminder to add bill alerts.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {reminders.map((rem) => {
            const isPaused = Boolean(rem.paused);
            return (
              <div
                key={rem.id}
                className={`rounded-2xl aurora-glass-card aurora-interactive p-5 transition flex flex-col justify-between ${
                  isPaused ? 'opacity-80' : ''
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div
                        className={`p-2.5 rounded-xl ${
                          isPaused
                            ? 'bg-slate-200 text-slate-500'
                            : rem.status === 'paid'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {isPaused ? <PauseCircle className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
                      </div>
                      <div>
                        <h3 className="font-extrabold text-slate-800 text-base">{rem.title}</h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {rem.category || 'Recurring'} · {getFrequencyLabel(rem.frequency)}
                          {isPaused ? ' · Paused' : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {canEditRem && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleTogglePause(rem)}
                            className={`p-2 rounded-lg transition ${
                              isPaused
                                ? 'text-[#047857] hover:bg-emerald-50'
                                : 'text-slate-400 hover:text-amber-700 hover:bg-amber-50'
                            }`}
                            title={isPaused ? `Resume reminder ${rem.title}` : `Pause reminder ${rem.title}`}
                          >
                            {isPaused ? (
                              <PlayCircle className="w-4 h-4" />
                            ) : (
                              <PauseCircle className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPresetDraft(null);
                              setIsNewModal(false);
                              setEditingReminder(rem);
                            }}
                            className="p-2 rounded-lg text-slate-400 hover:text-[#064E3B] hover:bg-emerald-50"
                            title={`Edit reminder ${rem.title}`}
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                      {canDeleteRem && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              id: rem.id,
                              entityType: 'Reminder',
                              recordName: `${rem.title} (${rem.dueDate})`,
                              amount: rem.amount,
                            })
                          }
                          className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                          title={`Delete reminder ${rem.title}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 p-3 bg-slate-50 rounded-xl border border-slate-100 flex items-center justify-between">
                    <div>
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Amount Due
                      </span>
                      <p className="text-lg font-black text-slate-800 tabular-nums">
                        {formatINR(rem.amount)}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Due Date
                      </span>
                      <p className="text-sm font-bold text-slate-700 tabular-nums">{rem.dueDate}</p>
                    </div>
                  </div>

                  <div className="mt-3 text-xs text-slate-500 space-y-1">
                    <p>
                      Alert: <strong>{rem.reminderDaysBefore} day(s) before</strong> at{' '}
                      {rem.reminderTime}
                    </p>
                    {rem.reminderMessage && (
                      <p className="italic text-slate-500 bg-slate-50 p-2 rounded-lg">
                        &ldquo;{rem.reminderMessage}&rdquo;
                      </p>
                    )}
                  </div>
                </div>

                {/* Status Action */}
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleStatus(rem)}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                      rem.status === 'paid'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {rem.status === 'paid' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" /> Paid / Completed
                      </>
                    ) : (
                      <>
                        <Clock className="w-3.5 h-3.5" /> Pending
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleTogglePause(rem)}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 whitespace-nowrap"
                  >
                    {isPaused ? 'Resume Alert' : 'Pause Alert'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Reminder Modal */}
      {(isNewModal || editingReminder) && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => {
            setIsNewModal(false);
            setEditingReminder(null);
            setPresetDraft(null);
          }}
          maxWidthClass="max-w-md"
          headerBgClass="bg-indigo-50/70"
          title={editingReminder ? 'Edit Reminder' : 'New Recurring Reminder'}
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsNewModal(false);
                  setEditingReminder(null);
                  setPresetDraft(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="reminder-crud-form"
                className="px-5 py-2 rounded-xl bg-indigo-600 text-xs font-bold text-white hover:bg-indigo-700"
              >
                Save Reminder
              </button>
            </div>
          }
        >
          <form
            id="reminder-crud-form"
            key={editingReminder?.id || presetDraft?.title || 'new-rem'}
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.target as HTMLFormElement & {
                remTitle: HTMLInputElement;
                remAmount: HTMLInputElement;
                remDueDate: HTMLInputElement;
                remFrequency: HTMLSelectElement;
                remDaysBefore: HTMLInputElement;
                remTime: HTMLInputElement;
                remMessage: HTMLInputElement;
                remCategory: HTMLInputElement;
                remStatus: HTMLSelectElement;
                remPaused: HTMLInputElement;
              };
              const ok = await saveReminder({
                id: editingReminder?.id,
                title: form.remTitle.value,
                amount: parseFloat(form.remAmount.value) || 0,
                dueDate: form.remDueDate.value,
                frequency: form.remFrequency.value as RecurringReminder['frequency'],
                reminderDaysBefore: parseInt(form.remDaysBefore.value, 10) || 0,
                reminderTime: form.remTime.value || '09:00',
                reminderMessage: form.remMessage.value,
                category: form.remCategory.value,
                status: form.remStatus.value as RecurringReminder['status'],
                paused: form.remPaused.checked,
              });
              if (ok) {
                setIsNewModal(false);
                setEditingReminder(null);
                setPresetDraft(null);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Reminder Title
              </label>
              <input
                name="remTitle"
                defaultValue={activeModalData?.title || ''}
                placeholder="e.g. Electricity Bill"
                required
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Amount (₹)</label>
                <input
                  name="remAmount"
                  type="number"
                  min="0"
                  step="any"
                  defaultValue={activeModalData?.amount ?? ''}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Due Date</label>
                <input
                  name="remDueDate"
                  type="date"
                  defaultValue={activeModalData?.dueDate || getISTDateString()}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                How often would you like to receive this reminder?
              </label>
              <select
                name="remFrequency"
                defaultValue={activeModalData?.frequency || 'monthly'}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
              >
                <option value="this_month">This Month Only</option>
                <option value="monthly">Every Month</option>
                <option value="annual">Every Year</option>
                <option value="one-time">One-Time Reminder</option>
                {editingReminder?.frequency === 'quarterly' && (
                  <option value="quarterly">Quarterly</option>
                )}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Status</label>
                <select
                  name="remStatus"
                  defaultValue={activeModalData?.status || 'pending'}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="pending">Pending</option>
                  <option value="paid">Paid / Completed</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Category</label>
                <input
                  name="remCategory"
                  defaultValue={activeModalData?.category || 'Household'}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Days Before</label>
                <input
                  name="remDaysBefore"
                  type="number"
                  min="0"
                  max="30"
                  defaultValue={activeModalData?.reminderDaysBefore ?? 1}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Alert Time</label>
                <input
                  name="remTime"
                  type="time"
                  defaultValue={activeModalData?.reminderTime || '09:00'}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Description / Message
              </label>
              <input
                name="remMessage"
                defaultValue={activeModalData?.reminderMessage || ''}
                placeholder="e.g. Pay bill before due date"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>

            <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                name="remPaused"
                defaultChecked={Boolean(activeModalData?.paused)}
                className="w-4 h-4 rounded text-indigo-600"
              />
              <span>Pause this reminder (suppress alerts until resumed)</span>
            </label>
          </form>
        </ResponsiveModal>
      )}

      {/* Password Verified Delete Modal */}
      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={(id, pw) => deleteReminder(id, pw)}
      />

      <NotificationSettingsModal
        isOpen={notifSettingsOpen}
        onClose={() => setNotifSettingsOpen(false)}
      />
    </div>
  );
};

