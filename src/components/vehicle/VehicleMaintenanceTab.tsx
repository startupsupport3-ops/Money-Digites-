import React, { useEffect, useMemo, useState } from 'react';
import { useFinance } from '../../context/FinanceContext';
import {
  FamilyFinanceDB,
  VehicleComponentType,
  VehicleMaintenanceJob,
  VehicleMaintenanceLogKind,
  VehicleMaintenanceLog,
  VehicleProfile,
} from '../../types/finance';
import { formatINR } from '../../utils/finance';
import { getISTDateString } from '../../utils/dateIST';
import {
  DEFAULT_VEHICLE_MAINTENANCE_CATEGORIES,
  EMERGENCY_REPAIR_TYPES,
  VEHICLE_COMPONENT_LABELS,
  evaluateServiceSchedule,
} from '../../utils/vehicleFinance';
import { ResponsiveModal } from '../ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../AdminDeleteModal';
import { VehicleAttachmentInput, VehicleAttachmentViewerButton } from './VehicleMediaBadge';
import {
  AlertOctagon,
  CheckCircle2,
  Cog,
  Plus,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';

interface VehicleMaintenanceTabProps {
  db: FamilyFinanceDB;
  vehicles: VehicleProfile[];
  selectedVehicleId: string;
  openMakeServiceSignal?: number;
}

export const VehicleMaintenanceTab: React.FC<VehicleMaintenanceTabProps> = ({
  db,
  vehicles,
  selectedVehicleId,
  openMakeServiceSignal,
}) => {
  const {
    saveVehicleMaintenance,
    makeVehicleService,
    deleteVehicleMaintenance,
    updateVehicleSettings,
    canSection,
  } = useFinance();

  const [subFilter, setSubFilter] = useState<'all' | 'regular' | 'emergency' | 'component' | 'timeline'>('all');
  const [modalMode, setModalMode] = useState<'closed' | 'maintenance' | 'make_service'>('closed');
  const [logKind, setLogKind] = useState<VehicleMaintenanceLogKind>('regular');
  const [editingId, setEditingId] = useState<string | null>(null);

  const defaultVeh =
    (selectedVehicleId !== 'all'
      ? vehicles.find((v) => v.id === selectedVehicleId)
      : vehicles.find((v) => v.status === 'active') || vehicles[0]) || null;

  const [vehicleId, setVehicleId] = useState(defaultVeh?.id || '');
  const [date, setDate] = useState(getISTDateString());
  const [odometer, setOdometer] = useState(String(defaultVeh?.currentOdometer || 0));
  const [selectedCategories, setSelectedCategories] = useState<string[]>(['General servicing']);
  const [customCategoryInput, setCustomCategoryInput] = useState('');
  const [jobs, setJobs] = useState<VehicleMaintenanceJob[]>([]);
  const [partsCost, setPartsCost] = useState('0');
  const [labourCost, setLabourCost] = useState('0');
  const [additionalCharges, setAdditionalCharges] = useState('0');
  const [workshopName, setWorkshopName] = useState('');
  const [mechanicName, setMechanicName] = useState('');
  const [emergencyType, setEmergencyType] = useState<string>(EMERGENCY_REPAIR_TYPES[0]);
  const [componentType, setComponentType] = useState<VehicleComponentType>('tyre');
  const [componentBrand, setComponentBrand] = useState('');
  const [componentSpec, setComponentSpec] = useState('');
  const [installDate, setInstallDate] = useState(getISTDateString());
  const [installOdometer, setInstallOdometer] = useState('');
  const [nextServiceDate, setNextServiceDate] = useState('');
  const [nextServiceOdometer, setNextServiceOdometer] = useState('');
  const [completedScheduleIds, setCompletedScheduleIds] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [bankAccountId, setBankAccountId] = useState(db.bankAccounts[0]?.id || 'acc-cash');
  const [recordAsExpense, setRecordAsExpense] = useState(true);
  const [billUrl, setBillUrl] = useState<string | undefined>(undefined);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);

  const availableCategories = useMemo(() => {
    const custom = db.settings?.vehicleSettings?.customMaintenanceCategories || [];
    return Array.from(new Set([...DEFAULT_VEHICLE_MAINTENANCE_CATEGORIES, ...custom]));
  }, [db.settings?.vehicleSettings?.customMaintenanceCategories]);

  const activeVehicle = vehicles.find((v) => v.id === vehicleId) || defaultVeh;

  const openModal = (mode: 'maintenance' | 'make_service', kind: VehicleMaintenanceLogKind = 'regular', existing?: VehicleMaintenanceLog) => {
    setModalMode(mode);
    if (existing) {
      setEditingId(existing.id);
      setVehicleId(existing.vehicleId);
      setDate(existing.date);
      setOdometer(String(existing.odometer));
      setLogKind(existing.logKind);
      setSelectedCategories(existing.categories || []);
      setJobs(existing.jobs || []);
      setPartsCost(String(existing.partsCost || 0));
      setLabourCost(String(existing.labourCost || 0));
      setAdditionalCharges(String(existing.additionalCharges || 0));
      setWorkshopName(existing.workshopName || '');
      setMechanicName(existing.mechanicName || '');
      setEmergencyType(existing.emergencyType || EMERGENCY_REPAIR_TYPES[0]);
      setComponentType(existing.componentType || 'tyre');
      setComponentBrand(existing.componentBrand || '');
      setComponentSpec(existing.componentSpec || '');
      setInstallDate(existing.installDate || existing.date);
      setInstallOdometer(existing.installOdometer !== undefined ? String(existing.installOdometer) : '');
      setNextServiceDate(existing.nextServiceDate || '');
      setNextServiceOdometer(existing.nextServiceOdometer !== undefined ? String(existing.nextServiceOdometer) : '');
      setCompletedScheduleIds(existing.completedScheduleIds || []);
      setPaymentMethod(existing.paymentMethod || 'UPI');
      setBankAccountId(existing.bankAccountId || db.bankAccounts[0]?.id || 'acc-cash');
      setRecordAsExpense(existing.recordAsExpense !== false);
      setBillUrl(existing.billUrl);
      setNotes(existing.notes || '');
      return;
    }

    const v =
      (selectedVehicleId !== 'all'
        ? vehicles.find((x) => x.id === selectedVehicleId)
        : vehicles.find((x) => x.status === 'active') || vehicles[0]) || null;
    setEditingId(null);
    setVehicleId(v?.id || '');
    setDate(getISTDateString());
    setOdometer(String(v?.currentOdometer || 0));
    setLogKind(mode === 'make_service' ? 'make_service' : kind);
    setSelectedCategories(kind === 'emergency' ? ['Emergency / Roadside Repair'] : ['General servicing']);
    setJobs([]);
    setPartsCost('0');
    setLabourCost('0');
    setAdditionalCharges('0');
    setWorkshopName('');
    setMechanicName('');
    setComponentBrand('');
    setComponentSpec('');
    setInstallDate(getISTDateString());
    setInstallOdometer(String(v?.currentOdometer || 0));
    setNextServiceDate('');
    setNextServiceOdometer('');
    setPaymentMethod('UPI');
    setBankAccountId(db.bankAccounts[0]?.id || 'acc-cash');
    setRecordAsExpense(true);
    setBillUrl(undefined);
    setNotes('');

    if (mode === 'make_service' && v) {
      const dueScheds = (db.vehicleServiceSchedules || [])
        .filter((s) => s.vehicleId === v.id && s.active)
        .filter((s) => {
          const ev = evaluateServiceSchedule(s, v);
          return ev.status === 'due_soon' || ev.status === 'due' || ev.status === 'overdue';
        });
      setCompletedScheduleIds(dueScheds.map((s) => s.id));
      if (dueScheds.length > 0) {
        setSelectedCategories(dueScheds.map((s) => s.itemName));
      }
    } else {
      setCompletedScheduleIds([]);
    }
  };

  useEffect(() => {
    if (openMakeServiceSignal && openMakeServiceSignal > 0 && vehicles.length > 0) {
      openModal('make_service', 'make_service');
    }
  }, [openMakeServiceSignal]);

  const vehicleSchedules = useMemo(() => {
    if (!activeVehicle) return [];
    return (db.vehicleServiceSchedules || [])
      .filter((s) => s.vehicleId === activeVehicle.id && s.active)
      .map((s) => ({ sched: s, eval: evaluateServiceSchedule(s, activeVehicle) }));
  }, [db.vehicleServiceSchedules, activeVehicle]);

  const totalComputedCost = useMemo(() => {
    const jobsSum = jobs.reduce((s, j) => s + Math.max(0, Number(j.cost || 0)), 0);
    const total =
      jobsSum +
      Math.max(0, Number(partsCost || 0)) +
      Math.max(0, Number(labourCost || 0)) +
      Math.max(0, Number(additionalCharges || 0));
    return Math.round(total * 100) / 100;
  }, [jobs, partsCost, labourCost, additionalCharges]);

  const handleAddCustomCategory = async () => {
    const trimmed = customCategoryInput.trim();
    if (!trimmed) return;
    const existingCustom = db.settings?.vehicleSettings?.customMaintenanceCategories || [];
    if (!availableCategories.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      await updateVehicleSettings({
        customMaintenanceCategories: [...existingCustom, trimmed],
      });
    }
    if (!selectedCategories.includes(trimmed)) {
      setSelectedCategories((prev) => [...prev, trimmed]);
    }
    setCustomCategoryInput('');
  };

  const toggleCategory = (cat: string) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleAddJobRow = () => {
    setJobs((prev) => [
      ...prev,
      {
        id: `job-${Date.now()}-${prev.length}`,
        category: selectedCategories[0] || 'General servicing',
        description: '',
        cost: 0,
      },
    ]);
  };

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVehicle) return;
    setSaving(true);
    try {
      const finalKind: VehicleMaintenanceLogKind = modalMode === 'make_service' ? 'make_service' : logKind;
      const payload = {
        id: editingId || undefined,
        vehicleId: activeVehicle.id,
        date,
        odometer: Number(odometer || 0),
        logKind: finalKind,
        categories: selectedCategories.length > 0 ? selectedCategories : ['General servicing'],
        jobs,
        partsCost: Number(partsCost || 0),
        labourCost: Number(labourCost || 0),
        additionalCharges: Number(additionalCharges || 0),
        totalCost: totalComputedCost,
        workshopName: workshopName.trim(),
        mechanicName: mechanicName.trim(),
        emergencyType: logKind === 'emergency' ? emergencyType : undefined,
        componentType: logKind === 'component' ? componentType : undefined,
        componentBrand: logKind === 'component' ? componentBrand.trim() : undefined,
        componentSpec: logKind === 'component' ? componentSpec.trim() : undefined,
        installDate: logKind === 'component' ? installDate : undefined,
        installOdometer:
          logKind === 'component' && installOdometer !== '' ? Number(installOdometer) : undefined,
        nextServiceDate: nextServiceDate || undefined,
        nextServiceOdometer: nextServiceOdometer !== '' ? Number(nextServiceOdometer) : undefined,
        completedScheduleIds,
        paymentMethod,
        bankAccountId: paymentMethod === 'Cash' ? 'acc-cash' : bankAccountId,
        recordAsExpense,
        billUrl,
        notes: notes.trim(),
      };
      const ok =
        modalMode === 'make_service'
          ? await makeVehicleService(payload)
          : await saveVehicleMaintenance(payload);
      if (ok) setModalMode('closed');
    } finally {
      setSaving(false);
    }
  };

  const allLogs = useMemo(() => {
    return (db.vehicleMaintenanceLogs || [])
      .filter((m) => selectedVehicleId === 'all' || m.vehicleId === selectedVehicleId)
      .filter((m) => {
        if (subFilter === 'regular') return m.logKind === 'regular' || m.logKind === 'make_service';
        if (subFilter === 'emergency') return m.logKind === 'emergency';
        if (subFilter === 'component') return m.logKind === 'component';
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.odometer - a.odometer);
  }, [db.vehicleMaintenanceLogs, selectedVehicleId, subFilter]);

  const vehMap = new Map(vehicles.map((v) => [v.id, v]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All Logs' },
              { id: 'regular', label: 'Regular & Service' },
              { id: 'emergency', label: 'Emergency Repairs' },
              { id: 'component', label: 'Component History' },
              { id: 'timeline', label: 'Timeline' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSubFilter(f.id)}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition min-h-[40px] ${
                subFilter === f.id
                  ? 'bg-[#087F5B] text-white'
                  : 'bg-white border border-[#E3EAE5] text-[#173B32] hover:bg-[#EEF3F0]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {canSection('vehicles', 'add') && vehicles.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openModal('make_service', 'make_service')}
              data-testid="make-service-btn"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#06684A] text-white text-xs font-bold shadow-xs min-h-[44px]"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Make Service</span>
            </button>
            <button
              type="button"
              onClick={() => openModal('maintenance', 'regular')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E3EAE5] bg-white hover:bg-[#EEF3F0] text-[#173B32] text-xs font-bold min-h-[44px]"
            >
              <Wrench className="w-4 h-4 text-[#087F5B]" />
              <span>Log Maintenance</span>
            </button>
            <button
              type="button"
              onClick={() => openModal('maintenance', 'emergency')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold min-h-[44px]"
            >
              <AlertOctagon className="w-4 h-4" />
              <span>Emergency Repair</span>
            </button>
            <button
              type="button"
              onClick={() => openModal('maintenance', 'component')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E3EAE5] bg-white hover:bg-[#EEF3F0] text-[#173B32] text-xs font-bold min-h-[44px]"
            >
              <Cog className="w-4 h-4 text-amber-700" />
              <span>Component Install</span>
            </button>
          </div>
        )}
      </div>

      {/* Logs or Timeline */}
      {allLogs.length === 0 ? (
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-8 text-center text-xs text-slate-500">
          No maintenance, repair, or component records match this view yet.
        </div>
      ) : subFilter === 'timeline' ? (
        <div className="rounded-2xl border border-[#E3EAE5] bg-white p-5">
          <h3 className="font-extrabold text-sm text-[#173B32] mb-4">
            Chronological Maintenance & Component Timeline
          </h3>
          <div className="relative pl-5 border-l-2 border-[#087F5B]/30 space-y-5">
            {allLogs.map((log) => (
              <div key={log.id} className="relative">
                <span
                  className={`absolute -left-[25px] top-1 w-3 h-3 rounded-full border-2 border-white ${
                    log.logKind === 'emergency'
                      ? 'bg-red-600'
                      : log.logKind === 'component'
                        ? 'bg-amber-500'
                        : 'bg-[#087F5B]'
                  }`}
                />
                <div className="rounded-xl border border-[#EEF3F0] bg-[#F8FAF8] p-3.5 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold text-[#173B32]">
                      {log.date} • {vehMap.get(log.vehicleId)?.name} (@ {log.odometer} km)
                    </span>
                    <span className="font-black text-[#087F5B] tabular-nums">
                      {formatINR(log.totalCost)}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-700">
                    {log.categories.join(', ')}
                    {log.componentType
                      ? ` • ${VEHICLE_COMPONENT_LABELS[log.componentType]}${
                          log.componentBrand ? ` (${log.componentBrand})` : ''
                        }`
                      : ''}
                  </p>
                  {log.workshopName && (
                    <p className="text-slate-500">Workshop: {log.workshopName}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#E3EAE5] bg-white divide-y divide-[#EEF3F0]">
          {allLogs.map((log) => (
            <div
              key={log.id}
              className="p-4 flex flex-wrap items-start justify-between gap-3 text-xs hover:bg-[#F8FAF8]"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold text-[#173B32]">
                    {vehMap.get(log.vehicleId)?.name || 'Vehicle'}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      log.logKind === 'emergency'
                        ? 'bg-red-100 text-red-700'
                        : log.logKind === 'component'
                          ? 'bg-amber-100 text-amber-800'
                          : log.logKind === 'make_service'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-orange-100 text-orange-800'
                    }`}
                  >
                    {log.logKind.replace('_', ' ')}
                  </span>
                  {log.linkedExpenseId && (
                    <span className="px-2 py-0.5 rounded-full bg-[#EEF3F0] text-[#087F5B] font-semibold text-[10px]">
                      Expense Synced
                    </span>
                  )}
                </div>

                <p className="font-semibold text-slate-700">{log.categories.join(', ')}</p>
                {log.componentType && (
                  <p className="text-slate-600">
                    Component: <strong>{VEHICLE_COMPONENT_LABELS[log.componentType]}</strong>
                    {log.componentBrand ? ` • Brand: ${log.componentBrand}` : ''}
                    {log.componentSpec ? ` • ${log.componentSpec}` : ''}
                  </p>
                )}
                <p className="text-slate-500">
                  {log.date} • Odo {log.odometer} km
                  {log.workshopName ? ` • ${log.workshopName}` : ''}
                  {log.mechanicName ? ` (Mech: ${log.mechanicName})` : ''} • Parts{' '}
                  {formatINR(log.partsCost)} + Labour {formatINR(log.labourCost)}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <VehicleAttachmentViewerButton url={log.billUrl} label="Bill" />
                <span className="text-sm font-black text-[#173B32] tabular-nums">
                  {formatINR(log.totalCost)}
                </span>
                {canSection('vehicles', 'edit') && (
                  <button
                    type="button"
                    onClick={() => openModal(log.logKind === 'make_service' ? 'make_service' : 'maintenance', log.logKind, log)}
                    className="px-2.5 py-1 rounded-lg border border-[#E5E7EB] font-bold text-[#064E3B] hover:bg-[#F4FBF7]"
                  >
                    Edit
                  </button>
                )}
                {canSection('vehicles', 'delete') && (
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteTarget({
                        id: log.id,
                        entityType: 'Vehicle Maintenance Log',
                        recordName: `${vehMap.get(log.vehicleId)?.name || 'Vehicle'} • ${log.categories.join(', ')}`,
                        amount: log.totalCost,
                        balanceImpactNote: log.linkedExpenseId
                          ? 'Deleting reverses the linked TM Cashbook Expense and refunds the bank/cash account.'
                          : undefined,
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

      {/* Make Service / Log Maintenance Modal */}
      {modalMode !== 'closed' && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => setModalMode('closed')}
          maxWidthClass="max-w-2xl"
          title={
            modalMode === 'make_service'
              ? 'Make Service & Update Schedules'
              : logKind === 'emergency'
                ? 'Log Emergency / Breakdown Repair'
                : logKind === 'component'
                  ? 'Log Component Replacement / History'
                  : 'Log Maintenance / Service Visit'
          }
          subtitle={
            modalMode === 'make_service'
              ? 'Marks selected pending rules complete, sets next due KM/Date & syncs expense'
              : 'Multi-job costs, parts + labour + charges, workshop details & TM Cashbook Expense sync'
          }
          footer={
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setModalMode('closed')}
                className="w-1/3 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="vehicle-maint-form"
                disabled={saving}
                className="w-2/3 rounded-xl bg-[#087F5B] hover:bg-[#06684A] py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {saving
                  ? 'Saving...'
                  : modalMode === 'make_service'
                    ? `Complete Service (${formatINR(totalComputedCost)})`
                    : `Save Log (${formatINR(totalComputedCost)})`}
              </button>
            </div>
          }
        >
          <form id="vehicle-maint-form" onSubmit={handleSaveSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">Vehicle *</label>
                <select
                  value={vehicleId}
                  onChange={(e) => {
                    const vid = e.target.value;
                    setVehicleId(vid);
                    const f = vehicles.find((x) => x.id === vid);
                    if (f && !editingId) setOdometer(String(f.currentOdometer || 0));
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
                <label className="block text-xs font-bold text-[#173B32] mb-1">Service Date</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Odometer (km) *
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  step="any"
                  value={odometer}
                  onChange={(e) => setOdometer(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {modalMode !== 'make_service' && (
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'regular', label: 'Regular Maintenance' },
                    { id: 'emergency', label: 'Emergency Repair' },
                    { id: 'component', label: 'Component Log' },
                  ] as const
                ).map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => setLogKind(k.id)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                      logKind === k.id
                        ? 'border-[#087F5B] bg-[#EEF3F0] text-[#087F5B]'
                        : 'border-slate-200 text-slate-600'
                    }`}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            )}

            {logKind === 'emergency' && (
              <div>
                <label className="block text-xs font-bold text-red-800 mb-1">
                  Emergency Subtype
                </label>
                <select
                  value={emergencyType}
                  onChange={(e) => setEmergencyType(e.target.value)}
                  className="w-full rounded-xl border border-red-200 px-3 py-2 text-sm bg-white"
                >
                  {EMERGENCY_REPAIR_TYPES.map((em) => (
                    <option key={em} value={em}>
                      {em}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {logKind === 'component' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#173B32] mb-1">
                    Component Type
                  </label>
                  <select
                    value={componentType}
                    onChange={(e) => setComponentType(e.target.value as VehicleComponentType)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {Object.entries(VEHICLE_COMPONENT_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#173B32] mb-1">
                    Brand (e.g. MRF, Amaron, Exide)
                  </label>
                  <input
                    type="text"
                    value={componentBrand}
                    onChange={(e) => setComponentBrand(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#173B32] mb-1">
                    Spec / Model / Warranty
                  </label>
                  <input
                    type="text"
                    value={componentSpec}
                    onChange={(e) => setComponentSpec(e.target.value)}
                    placeholder="e.g. 195/55 R16 • 36 mo warranty"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#173B32] mb-1">
                    Install Odometer (km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={installOdometer}
                    onChange={(e) => setInstallOdometer(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  />
                </div>
              </div>
            )}

            {/* Pending Service Schedules Checkbox Section for Make Service */}
            {modalMode === 'make_service' && vehicleSchedules.length > 0 && (
              <div className="rounded-xl border border-[#087F5B]/30 bg-[#EEF3F0]/60 p-3 space-y-2">
                <p className="text-xs font-extrabold text-[#173B32]">
                  Pending Service Rules to Mark Completed & Recalculate Next Interval
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {vehicleSchedules.map(({ sched, eval: ev }) => {
                    const checked = completedScheduleIds.includes(sched.id);
                    return (
                      <label
                        key={sched.id}
                        className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border text-xs cursor-pointer ${
                          checked
                            ? 'border-[#087F5B] bg-white'
                            : 'border-slate-200 bg-white/60'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setCompletedScheduleIds((prev) =>
                                prev.includes(sched.id)
                                  ? prev.filter((id) => id !== sched.id)
                                  : [...prev, sched.id]
                              )
                            }
                            className="h-4 w-4 rounded text-[#087F5B]"
                          />
                          <span className="font-bold truncate">{sched.itemName}</span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase shrink-0 ${
                            ev.status === 'overdue'
                              ? 'bg-red-100 text-red-700'
                              : ev.status === 'due' || ev.status === 'due_soon'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {ev.status.replace('_', ' ')}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Multi-select Categories + Custom Category */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-[#173B32]">
                Service Categories (Select 1 or more)
              </label>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2 rounded-xl border border-slate-200 bg-[#F8FAF8]">
                {availableCategories.map((cat) => {
                  const selected = selectedCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                        selected
                          ? 'bg-[#087F5B] text-white border-[#087F5B]'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-[#EEF3F0]'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={customCategoryInput}
                  onChange={(e) => setCustomCategoryInput(e.target.value)}
                  placeholder="Add custom maintenance category..."
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleAddCustomCategory()}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-[#173B32]"
                >
                  + Add Category
                </button>
              </div>
            </div>

            {/* Optional Multi-Job Breakdown */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-[#173B32]">
                  Individual Jobs / Line Items (Optional)
                </label>
                <button
                  type="button"
                  onClick={handleAddJobRow}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#087F5B] hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Job Row
                </button>
              </div>
              {jobs.map((job, idx) => (
                <div key={job.id} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={job.category}
                    onChange={(e) =>
                      setJobs((prev) =>
                        prev.map((j, i) => (i === idx ? { ...j, category: e.target.value } : j))
                      )
                    }
                    className="col-span-5 rounded-lg border border-slate-300 px-2 py-1.5 text-xs bg-white"
                  >
                    {availableCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={job.description || ''}
                    onChange={(e) =>
                      setJobs((prev) =>
                        prev.map((j, i) => (i === idx ? { ...j, description: e.target.value } : j))
                      )
                    }
                    placeholder="Details"
                    className="col-span-4 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  <input
                    type="number"
                    min="0"
                    value={job.cost}
                    onChange={(e) =>
                      setJobs((prev) =>
                        prev.map((j, i) =>
                          i === idx ? { ...j, cost: Number(e.target.value || 0) } : j
                        )
                      )
                    }
                    className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setJobs((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 p-1 text-slate-400 hover:text-red-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            {/* Parts, Labour, Charges */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">Parts Cost (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={partsCost}
                  onChange={(e) => setPartsCost(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">Labour Cost (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={labourCost}
                  onChange={(e) => setLabourCost(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">Other / Tax (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={additionalCharges}
                  onChange={(e) => setAdditionalCharges(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="rounded-xl bg-[#EEF3F0] p-2.5 flex flex-col justify-center">
                <span className="text-[11px] font-bold text-slate-500">Total Bill</span>
                <strong className="text-base font-black text-[#087F5B] tabular-nums">
                  {formatINR(totalComputedCost)}
                </strong>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Workshop / Service Center
                </label>
                <input
                  type="text"
                  value={workshopName}
                  onChange={(e) => setWorkshopName(e.target.value)}
                  placeholder="Authorized SC / Local Garage"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Mechanic Name
                </label>
                <input
                  type="text"
                  value={mechanicName}
                  onChange={(e) => setMechanicName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="UPI">UPI</option>
                  <option value="Bank Transfer">Bank / Card</option>
                  <option value="Cash">Cash in Hand</option>
                </select>
              </div>
              {paymentMethod !== 'Cash' && (
                <div>
                  <label className="block text-xs font-bold text-[#173B32] mb-1">Account</label>
                  <select
                    value={bankAccountId}
                    onChange={(e) => setBankAccountId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    {db.bankAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({formatINR(acc.currentBalance)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-[#173B32] cursor-pointer">
                <input
                  type="checkbox"
                  checked={recordAsExpense}
                  onChange={(e) => setRecordAsExpense(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#087F5B]"
                />
                <span>Sync 1-to-1 to TM Cashbook Expenses</span>
              </label>

              <VehicleAttachmentInput
                label="Service Bill / Invoice Photo"
                url={billUrl}
                documentType="vehicle_service_bill"
                onChange={(next) => setBillUrl(next.url)}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Observations, warranty notes, parts replaced..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </form>
        </ResponsiveModal>
      )}

      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={deleteVehicleMaintenance}
      />
    </div>
  );
};
