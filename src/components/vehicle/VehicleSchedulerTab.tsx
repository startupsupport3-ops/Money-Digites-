import React, { useMemo, useState } from 'react';
import { useFinance } from '../../context/FinanceContext';
import {
  FamilyFinanceDB,
  VehicleProfile,
  VehicleServiceTriggerMode,
  VehicleServiceSchedule,
} from '../../types/finance';
import { getISTDateString } from '../../utils/dateIST';
import {
  DEFAULT_VEHICLE_MAINTENANCE_CATEGORIES,
  collectVehicleAlerts,
  evaluateServiceSchedule,
} from '../../utils/vehicleFinance';
import { playReminderChimeWithStatus } from '../../utils/reminderNotifications';
import { AdminDeleteModal, DeleteTargetInfo } from '../AdminDeleteModal';
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  Plus,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface VehicleSchedulerTabProps {
  db: FamilyFinanceDB;
  vehicles: VehicleProfile[];
  selectedVehicleId: string;
  onMakeServiceClick: (vehicleId: string) => void;
}

export const VehicleSchedulerTab: React.FC<VehicleSchedulerTabProps> = ({
  db,
  vehicles,
  selectedVehicleId,
  onMakeServiceClick,
}) => {
  const {
    saveVehicleSchedule,
    deleteVehicleSchedule,
    updateVehicleSettings,
    canSection,
  } = useFinance();

  const defaultVeh =
    (selectedVehicleId !== 'all'
      ? vehicles.find((v) => v.id === selectedVehicleId)
      : vehicles.find((v) => v.status === 'active') || vehicles[0]) || null;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [vehicleId, setVehicleId] = useState(defaultVeh?.id || '');
  const [itemName, setItemName] = useState('Engine Oil');
  const [triggerMode, setTriggerMode] = useState<VehicleServiceTriggerMode>('whichever_first');
  const [intervalKm, setIntervalKm] = useState('5000');
  const [intervalDays, setIntervalDays] = useState('180');
  const [lastDoneDate, setLastDoneDate] = useState(getISTDateString());
  const [lastDoneOdometer, setLastDoneOdometer] = useState(
    String(defaultVeh?.currentOdometer || 0)
  );
  const [advanceKmCsv, setAdvanceKmCsv] = useState('500, 100, 0');
  const [advanceDaysCsv, setAdvanceDaysCsv] = useState('15, 7, 1, 0');
  const [saving, setSaving] = useState(false);

  const [soundTestMsg, setSoundTestMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);

  const vSettings = db.settings?.vehicleSettings || {};
  const soundEnabled = vSettings.soundAlertsEnabled ?? true;
  const browserEnabled = vSettings.browserAlertsEnabled ?? true;

  const categories = useMemo(() => {
    const custom = vSettings.customMaintenanceCategories || [];
    return Array.from(new Set([...DEFAULT_VEHICLE_MAINTENANCE_CATEGORIES, ...custom]));
  }, [vSettings.customMaintenanceCategories]);

  const handleEdit = (s: VehicleServiceSchedule) => {
    setEditingId(s.id);
    setVehicleId(s.vehicleId);
    setItemName(s.itemName);
    setTriggerMode(s.triggerMode);
    setIntervalKm(s.intervalKm !== undefined ? String(s.intervalKm) : '');
    setIntervalDays(s.intervalDays !== undefined ? String(s.intervalDays) : '');
    setLastDoneDate(s.lastDoneDate || getISTDateString());
    setLastDoneOdometer(s.lastDoneOdometer !== undefined ? String(s.lastDoneOdometer) : '0');
    setAdvanceKmCsv((s.advanceKmAlerts || [500, 100, 0]).join(', '));
    setAdvanceDaysCsv((s.advanceDayAlerts || [15, 7, 1, 0]).join(', '));
  };

  const resetForm = () => {
    setEditingId(null);
    setItemName('Engine Oil');
    setTriggerMode('whichever_first');
    setIntervalKm('5000');
    setIntervalDays('180');
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetVeh = vehicles.find((v) => v.id === vehicleId) || defaultVeh;
    if (!targetVeh) return;
    setSaving(true);
    try {
      const parseNums = (txt: string) =>
        txt
          .split(',')
          .map((x) => Number(x.trim()))
          .filter((n) => Number.isFinite(n) && n >= 0);

      const ok = await saveVehicleSchedule({
        id: editingId || undefined,
        vehicleId: targetVeh.id,
        itemName: itemName.trim(),
        triggerMode,
        intervalKm: triggerMode !== 'date' && intervalKm ? Number(intervalKm) : undefined,
        intervalDays: triggerMode !== 'km' && intervalDays ? Number(intervalDays) : undefined,
        lastDoneDate,
        lastDoneOdometer: Number(lastDoneOdometer || 0),
        advanceKmAlerts: parseNums(advanceKmCsv),
        advanceDayAlerts: parseNums(advanceDaysCsv),
        active: true,
      });
      if (ok) resetForm();
    } finally {
      setSaving(false);
    }
  };

  const schedules = useMemo(() => {
    const vehMap = new Map(vehicles.map((v) => [v.id, v]));
    return (db.vehicleServiceSchedules || [])
      .filter((s) => selectedVehicleId === 'all' || s.vehicleId === selectedVehicleId)
      .map((s) => {
        const vehicle = vehMap.get(s.vehicleId);
        return {
          schedule: s,
          vehicle,
          evaluated: vehicle ? evaluateServiceSchedule(s, vehicle) : null,
        };
      });
  }, [db.vehicleServiceSchedules, vehicles, selectedVehicleId]);

  const alerts = useMemo(() => collectVehicleAlerts(db), [db]);

  const handleAlertState = async (
    cycleKey: string,
    patch: { readAt?: string; dismissedAt?: string; snoozedUntilDate?: string }
  ) => {
    const prev = vSettings.notificationStates || {};
    const existing = prev[cycleKey] || {};
    const merged = { ...existing, ...patch };
    if (patch.dismissedAt === undefined && 'dismissedAt' in patch) {
      delete merged.dismissedAt;
    }
    if (patch.snoozedUntilDate === undefined && 'snoozedUntilDate' in patch) {
      delete merged.snoozedUntilDate;
    }
    await updateVehicleSettings({
      notificationStates: {
        ...prev,
        [cycleKey]: merged,
      },
    });
  };

  const handlePlayTestSound = async () => {
    const res = await playReminderChimeWithStatus('vehicle_alert');
    setSoundTestMsg(
      res.played
        ? 'Vehicle alert sound chime played.'
        : 'Audio blocked by browser until click — please click again.'
    );
  };

  const addDaysStr = (days: number) => {
    const [y, m, d] = getISTDateString().split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + days));
    return dt.toISOString().slice(0, 10);
  };

  return (
    <div className="space-y-5">
      {/* Sound & Alert Settings Bar */}
      <div className="rounded-2xl border border-[#E3EAE5] bg-white p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-[#EEF3F0] text-[#087F5B]">
            {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </div>
          <div>
            <h3 className="font-extrabold text-sm text-[#173B32]">
              Service & Document Sound Alert Center
            </h3>
            <p className="text-xs text-slate-500">
              Web Audio alert chimes fire automatically for Due / Overdue rules & expiring
              documents without breaking silent mode when toggled off.
            </p>
            {soundTestMsg && (
              <p className="text-[11px] font-bold text-[#087F5B] mt-1">{soundTestMsg}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handlePlayTestSound()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#087F5B]/30 bg-[#EEF3F0] text-[#087F5B] text-xs font-bold min-h-[40px]"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Test Alert Sound</span>
          </button>
          <button
            type="button"
            onClick={() => void updateVehicleSettings({ soundAlertsEnabled: !soundEnabled })}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold min-h-[40px] ${
              soundEnabled
                ? 'bg-[#087F5B] text-white'
                : 'bg-slate-200 text-slate-700'
            }`}
          >
            Sound: {soundEnabled ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => void updateVehicleSettings({ browserAlertsEnabled: !browserEnabled })}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold min-h-[40px] ${
              browserEnabled
                ? 'bg-[#173B32] text-white'
                : 'bg-slate-200 text-slate-700'
            }`}
          >
            Popup Alert: {browserEnabled ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {/* Add / Edit Rule Form */}
      {canSection('vehicles', 'add') && vehicles.length > 0 && (
        <form
          onSubmit={handleSaveRule}
          className="rounded-2xl border border-[#E3EAE5] bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-extrabold text-sm text-[#173B32] flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#087F5B]" />
              <span>
                {editingId
                  ? 'Edit Service Schedule Rule'
                  : 'Create Customizable Service Schedule Rule'}
              </span>
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-bold text-slate-500 hover:underline"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">Vehicle *</label>
              <select
                value={vehicleId}
                onChange={(e) => {
                  const vid = e.target.value;
                  setVehicleId(vid);
                  const found = vehicles.find((v) => v.id === vid);
                  if (found && !editingId) setLastDoneOdometer(String(found.currentOdometer || 0));
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.currentOdometer} km)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Service Item *
              </label>
              <input
                list="vehicle-service-items-list"
                required
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <datalist id="vehicle-service-items-list">
                {categories.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">Trigger Mode</label>
              <select
                value={triggerMode}
                onChange={(e) => setTriggerMode(e.target.value as VehicleServiceTriggerMode)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="whichever_first">Whichever Comes First (KM or Date)</option>
                <option value="km">KM Interval Only</option>
                <option value="date">Time / Date Interval Only</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Last Done Date
              </label>
              <input
                type="date"
                value={lastDoneDate}
                onChange={(e) => setLastDoneDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            {triggerMode !== 'date' && (
              <>
                <div>
                  <label className="block text-xs font-bold text-[#173B32] mb-1">
                    Last Done Odometer (km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={lastDoneOdometer}
                    onChange={(e) => setLastDoneOdometer(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#173B32] mb-1">
                    Every X Kilometres *
                  </label>
                  <input
                    type="number"
                    required
                    min="100"
                    value={intervalKm}
                    onChange={(e) => setIntervalKm(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </>
            )}

            {triggerMode !== 'km' && (
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Every X Days *
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  value={intervalDays}
                  onChange={(e) => setIntervalDays(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Advance Alert Thresholds
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={advanceKmCsv}
                  onChange={(e) => setAdvanceKmCsv(e.target.value)}
                  title="Advance KM thresholds (comma-separated)"
                  placeholder="500, 100"
                  className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs"
                />
                <input
                  type="text"
                  value={advanceDaysCsv}
                  onChange={(e) => setAdvanceDaysCsv(e.target.value)}
                  title="Advance Days thresholds (comma-separated)"
                  placeholder="15, 7, 1"
                  className="rounded-xl border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#06684A] text-white text-xs font-bold min-h-[44px]"
            >
              <Plus className="w-4 h-4" />
              <span>{saving ? 'Saving...' : editingId ? 'Update Rule' : 'Add Service Rule'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Rules List */}
      <div className="rounded-2xl border border-[#E3EAE5] bg-white overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#EEF3F0] flex items-center justify-between">
          <h3 className="font-extrabold text-sm text-[#173B32]">
            Configured Service Rules ({schedules.length})
          </h3>
        </div>
        {schedules.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">
            No custom service intervals set yet. Add a rule above (e.g. Engine Oil every 5,000 km /
            180 days).
          </p>
        ) : (
          <div className="divide-y divide-[#EEF3F0]">
            {schedules.map(({ schedule, vehicle, evaluated }) => (
              <div
                key={schedule.id}
                className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-[#F8FAF8]"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-[#173B32] text-sm">
                      {vehicle?.name} — {schedule.itemName}
                    </span>
                    {evaluated && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          evaluated.status === 'overdue'
                            ? 'bg-red-100 text-red-700'
                            : evaluated.status === 'due'
                              ? 'bg-amber-100 text-amber-800'
                              : evaluated.status === 'due_soon'
                                ? 'bg-sky-100 text-sky-800'
                                : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {evaluated.status.replace('_', ' ')}
                      </span>
                    )}
                  </div>
                  <p className="text-slate-600">{evaluated?.statusMessage}</p>
                  <p className="text-slate-400">
                    Trigger: {schedule.triggerMode.replace('_', ' ')}
                    {schedule.nextDueOdometer ? ` • Next Odo: ${schedule.nextDueOdometer} km` : ''}
                    {schedule.nextDueDate ? ` • Next Date: ${schedule.nextDueDate}` : ''} • Completed:{' '}
                    {schedule.completedCount || 0} time(s)
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {canSection('vehicles', 'add') && (
                    <button
                      type="button"
                      onClick={() => vehicle && onMakeServiceClick(vehicle.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#047857] text-white font-bold hover:bg-[#064E3B]"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Make Service</span>
                    </button>
                  )}
                  {canSection('vehicles', 'edit') && (
                    <button
                      type="button"
                      onClick={() => handleEdit(schedule)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-[#047857] hover:bg-[#F4FBF7]"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  )}
                  {canSection('vehicles', 'delete') && (
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteTarget({
                          id: schedule.id,
                          entityType: 'Service Schedule Rule',
                          recordName: `${vehicle?.name || 'Vehicle'} — ${schedule.itemName}`,
                        })
                      }
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Notification History & Snooze Controls */}
      <div className="rounded-2xl border border-[#E3EAE5] bg-white p-5 space-y-3">
        <h3 className="font-extrabold text-sm text-[#173B32] flex items-center gap-2">
          <Bell className="w-4 h-4 text-amber-600" />
          <span>Active & Snoozed Alerts History ({alerts.length})</span>
        </h3>
        {alerts.length === 0 ? (
          <p className="text-xs text-slate-500">No active service or document alerts right now.</p>
        ) : (
          <div className="divide-y divide-[#EEF3F0]">
            {alerts.map((a) => (
              <div
                key={a.id}
                className={`py-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
                  a.dismissed ? 'opacity-50' : ''
                }`}
              >
                <div>
                  <p className="font-bold text-[#173B32]">
                    {a.title}
                    {a.snoozed && (
                      <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        Snoozed
                      </span>
                    )}
                    {a.dismissed && (
                      <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        Dismissed
                      </span>
                    )}
                  </p>
                  <p className="text-slate-500">{a.message}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {!a.snoozed && !a.dismissed && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleAlertState(a.cycleKey, { snoozedUntilDate: addDaysStr(7) })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold"
                    >
                      <Clock className="w-3 h-3" /> Snooze 7d
                    </button>
                  )}
                  {!a.read && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleAlertState(a.cycleKey, { readAt: new Date().toISOString() })
                      }
                      className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold"
                    >
                      Mark Read
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      void handleAlertState(a.cycleKey, {
                        dismissedAt: a.dismissed ? undefined : new Date().toISOString(),
                        snoozedUntilDate: undefined,
                      })
                    }
                    className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold"
                  >
                    {a.dismissed ? 'Restore' : 'Dismiss'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={deleteVehicleSchedule}
      />
    </div>
  );
};
