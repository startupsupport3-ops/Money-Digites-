import React, { useState } from 'react';
import { useFinance } from '../../context/FinanceContext';
import {
  VehicleFuelType,
  VehicleProfile,
  VehicleStatus,
  VehicleType,
} from '../../types/finance';
import { formatINR } from '../../utils/finance';
import { getISTDateString } from '../../utils/dateIST';
import { VEHICLE_FUEL_LABELS, VEHICLE_TYPE_LABELS } from '../../utils/vehicleFinance';
import { ResponsiveModal } from '../ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../AdminDeleteModal';
import { VehicleAttachmentInput, VehicleAttachmentViewerButton } from './VehicleMediaBadge';
import {
  Car,
  Edit3,
  Gauge,
  History,
  Plus,
  ShieldAlert,
  Tag,
  Trash2,
} from 'lucide-react';

interface VehiclesFleetTabProps {
  vehicles: VehicleProfile[];
  openAddSignal?: number;
  onSelectVehicle: (vehicleId: string) => void;
}

export const VehiclesFleetTab: React.FC<VehiclesFleetTabProps> = ({
  vehicles,
  openAddSignal,
  onSelectVehicle,
}) => {
  const { saveVehicle, adjustVehicleOdometer, deleteVehicle, canSection, actionError, clearActionError } = useFinance();
  const [statusFilter, setStatusFilter] = useState<'all' | VehicleStatus>('all');
  const [modalError, setModalError] = useState<string | null>(null);

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [vehicleType, setVehicleType] = useState<VehicleType>('car');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [fuelType, setFuelType] = useState<VehicleFuelType>('petrol');
  const [initialOdometer, setInitialOdometer] = useState('0');
  const [currentOdometer, setCurrentOdometer] = useState('0');
  const [status, setStatus] = useState<VehicleStatus>('active');
  const [soldDate, setSoldDate] = useState('');
  const [resaleAmount, setResaleAmount] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [resaleNotes, setResaleNotes] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [adjustModalVehicle, setAdjustModalVehicle] = useState<VehicleProfile | null>(null);
  const [adjustNewOdometer, setAdjustNewOdometer] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustDate, setAdjustDate] = useState(getISTDateString());

  const [soldModalVehicle, setSoldModalVehicle] = useState<VehicleProfile | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);

  const openCreateModal = () => {
    setEditingId(null);
    setName('');
    setVehicleType('car');
    setRegistrationNumber('');
    setBrand('');
    setModel('');
    setPurchaseDate(getISTDateString());
    setPurchasePrice('');
    setFuelType('petrol');
    setInitialOdometer('0');
    setCurrentOdometer('0');
    setStatus('active');
    setSoldDate('');
    setResaleAmount('');
    setBuyerName('');
    setResaleNotes('');
    setPhotoUrl(undefined);
    setNotes('');
    setModalError(null);
    clearActionError();
    setEditModalOpen(true);
  };

  React.useEffect(() => {
    if (openAddSignal && openAddSignal > 0) {
      openCreateModal();
    }
  }, [openAddSignal]);

  const openEditModal = (v: VehicleProfile) => {
    setEditingId(v.id);
    setName(v.name);
    setVehicleType(v.vehicleType);
    setRegistrationNumber(v.registrationNumber || '');
    setBrand(v.brand || '');
    setModel(v.model || '');
    setPurchaseDate(v.purchaseDate || '');
    setPurchasePrice(v.purchasePrice !== undefined ? String(v.purchasePrice) : '');
    setFuelType(v.fuelType);
    setInitialOdometer(String(v.initialOdometer || 0));
    setCurrentOdometer(String(v.currentOdometer || 0));
    setStatus(v.status);
    setSoldDate(v.saleDate || '');
    setResaleAmount(v.salePrice !== undefined ? String(v.salePrice) : '');
    setBuyerName(v.buyerName || '');
    setResaleNotes(v.resaleNotes || '');
    setPhotoUrl(v.photoUrl);
    setNotes(v.notes || '');
    setModalError(null);
    clearActionError();
    setEditModalOpen(true);
  };

  const handleSaveVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setModalError(null);
    clearActionError();
    try {
      const parsedInit = Number(initialOdometer || 0);
      const initOdo = Number.isFinite(parsedInit) ? Math.max(0, parsedInit) : 0;
      const parsedCurr = Number(currentOdometer || initOdo);
      const safeCurr = Number.isFinite(parsedCurr) ? Math.max(0, parsedCurr) : initOdo;
      const currOdo = editingId ? safeCurr : Math.max(initOdo, safeCurr);
      const parsedPurchase = Number(purchasePrice);
      const parsedResale = Number(resaleAmount);
      const ok = await saveVehicle({
        id: editingId || undefined,
        name: name.trim(),
        vehicleType,
        registrationNumber: registrationNumber.trim(),
        brand: brand.trim(),
        model: model.trim(),
        purchaseDate: purchaseDate || undefined,
        purchasePrice:
          purchasePrice !== '' && Number.isFinite(parsedPurchase)
            ? Math.max(0, parsedPurchase)
            : undefined,
        fuelType,
        initialOdometer: initOdo,
        currentOdometer: currOdo,
        status,
        saleDate: status === 'sold' ? soldDate || getISTDateString() : undefined,
        salePrice:
          status === 'sold' && resaleAmount !== '' && Number.isFinite(parsedResale)
            ? Math.max(0, parsedResale)
            : undefined,
        buyerName: status === 'sold' ? buyerName.trim() : undefined,
        resaleNotes: status === 'sold' ? resaleNotes.trim() : undefined,
        photoUrl: photoUrl || '',
        notes: notes.trim(),
      });
      if (ok) {
        setEditModalOpen(false);
      } else {
        setModalError('Failed to save vehicle. Please verify values and cloud permissions.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustModalVehicle || !adjustReason.trim()) return;
    const ok = await adjustVehicleOdometer(adjustModalVehicle.id, {
      newOdometer: Number(adjustNewOdometer),
      reason: adjustReason.trim(),
      date: adjustDate,
    });
    if (ok) {
      setAdjustModalVehicle(null);
      setAdjustReason('');
    }
  };

  const handleMarkSoldSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!soldModalVehicle) return;
    const ok = await saveVehicle({
      ...soldModalVehicle,
      status: 'sold',
      saleDate: soldDate || getISTDateString(),
      salePrice: resaleAmount !== '' ? Number(resaleAmount) : undefined,
      buyerName: buyerName.trim() || undefined,
      resaleNotes: resaleNotes.trim() || undefined,
    });
    if (ok) {
      setSoldModalVehicle(null);
    }
  };

  const filteredVehicles = vehicles.filter(
    (v) => statusFilter === 'all' || v.status === statusFilter
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', 'active', 'inactive', 'sold'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold capitalize transition min-h-[40px] ${
                statusFilter === s
                  ? 'bg-[#047857] text-white'
                  : 'bg-white border border-[#E5E7EB] text-[#064E3B] hover:bg-[#F4FBF7]'
              }`}
            >
              {s} ({s === 'all' ? vehicles.length : vehicles.filter((v) => v.status === s).length})
            </button>
          ))}
        </div>

        {canSection('vehicles', 'add') && (
          <button
            type="button"
            onClick={openCreateModal}
            data-testid="add-vehicle-btn"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#047857] hover:bg-[#064E3B] text-white text-xs font-bold shadow-xs transition min-h-[44px]"
          >
            <Plus className="w-4 h-4" />
            <span>Add Vehicle</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredVehicles.map((v) => (
          <div
            key={v.id}
            className={`rounded-2xl border bg-white p-5 shadow-2xs space-y-3 ${
              v.status === 'sold' ? 'border-amber-200 bg-amber-50/20' : 'border-[#E3EAE5]'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div
                onClick={() => onSelectVehicle(v.id)}
                className="flex items-start gap-3 cursor-pointer min-w-0"
              >
                <div className="p-2.5 rounded-xl bg-[#EEF3F0] text-[#087F5B] shrink-0">
                  <Car className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h4 className="font-extrabold text-[#173B32] text-base truncate">{v.name}</h4>
                  <p className="text-xs text-slate-500 truncate">
                    {v.registrationNumber || 'No Reg Number'} • {v.brand} {v.model}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-600 mt-1">
                    {VEHICLE_TYPE_LABELS[v.vehicleType]} • {VEHICLE_FUEL_LABELS[v.fuelType]}
                  </p>
                </div>
              </div>

              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase shrink-0 ${
                  v.status === 'active'
                    ? 'bg-emerald-100 text-emerald-800'
                    : v.status === 'sold'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-slate-200 text-slate-700'
                }`}
              >
                {v.status}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-[#F8FAF8] border border-[#EEF3F0] p-3 text-xs">
              <div>
                <span className="text-slate-400 font-semibold block">Current Odometer</span>
                <span className="font-black text-[#173B32] tabular-nums">
                  {Number(v.currentOdometer || 0).toLocaleString('en-IN')} km
                </span>
              </div>
              <div>
                <span className="text-slate-400 font-semibold block">Initial Odometer</span>
                <span className="font-bold text-slate-700 tabular-nums">
                  {Number(v.initialOdometer || 0).toLocaleString('en-IN')} km
                </span>
              </div>
              {typeof v.purchasePrice === 'number' && v.purchasePrice > 0 && (
                <div>
                  <span className="text-slate-400 font-semibold block">Purchase Price</span>
                  <span className="font-bold text-slate-700 tabular-nums">
                    {formatINR(v.purchasePrice)}
                  </span>
                </div>
              )}
              {v.status === 'sold' && (
                <div>
                  <span className="text-amber-700 font-semibold block">Sold Resale Value</span>
                  <span className="font-bold text-amber-800 tabular-nums">
                    {typeof v.salePrice === 'number' ? formatINR(v.salePrice) : 'Recorded'} (
                    {v.saleDate || '—'})
                  </span>
                </div>
              )}
            </div>

            {v.odometerAdjustments && v.odometerAdjustments.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600 space-y-1">
                <p className="font-bold text-slate-700 flex items-center gap-1">
                  <History className="w-3.5 h-3.5 text-[#087F5B]" />
                  <span>Odometer Audit Log ({v.odometerAdjustments.length})</span>
                </p>
                {v.odometerAdjustments.slice(0, 2).map((adj) => (
                  <p key={adj.id}>
                    {adj.date}: {adj.previousOdometer} → {adj.newOdometer} km ({adj.reason})
                  </p>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EEF3F0]">
              <div className="flex flex-wrap items-center gap-1.5">
                <VehicleAttachmentViewerButton url={v.photoUrl} label="Photo" />
                {canSection('vehicles', 'edit') && (
                  <>
                    <button
                      type="button"
                      onClick={() => openEditModal(v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] text-xs font-bold text-[#064E3B] hover:bg-[#F4FBF7]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAdjustModalVehicle(v);
                        setAdjustNewOdometer(String(v.currentOdometer));
                        setAdjustReason('');
                        setAdjustDate(getISTDateString());
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E5E7EB] text-xs font-bold text-[#064E3B] hover:bg-[#F4FBF7]"
                    >
                      <Gauge className="w-3.5 h-3.5" />
                      <span>Adjust Odo</span>
                    </button>
                    {v.status !== 'sold' && (
                      <button
                        type="button"
                        onClick={() => {
                          setSoldModalVehicle(v);
                          setSoldDate(getISTDateString());
                          setResaleAmount('');
                          setBuyerName('');
                          setResaleNotes('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-xs font-bold text-amber-800 hover:bg-amber-100"
                      >
                        <Tag className="w-3.5 h-3.5" />
                        <span>Mark Sold</span>
                      </button>
                    )}
                  </>
                )}
              </div>

              {canSection('vehicles', 'delete') && (
                <button
                  type="button"
                  onClick={() =>
                    setDeleteTarget({
                      id: v.id,
                      entityType: 'Vehicle Profile & History',
                      recordName: `${v.name} (${v.registrationNumber || v.vehicleType})`,
                      balanceImpactNote:
                        'Deleting permanently removes this vehicle, its trips, fuel logs, maintenance logs, schedules, documents, and linked TM Cashbook expense deductions. Use "Mark Sold" instead to preserve history.',
                    })
                  }
                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                  title="Delete vehicle"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Add / Edit Vehicle Modal */}
      {editModalOpen && (
        <ResponsiveModal
          isOpen={editModalOpen}
          onClose={() => setEditModalOpen(false)}
          maxWidthClass="max-w-xl"
          title={editingId ? 'Edit Vehicle Profile' : 'Add New Vehicle'}
          subtitle="Track bikes, scooters, cars & family fleet vehicles"
          footer={
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="w-1/3 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="vehicle-form"
                disabled={saving}
                className="w-2/3 rounded-xl bg-[#087F5B] hover:bg-[#06684A] py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Vehicle'}
              </button>
            </div>
          }
        >
          <form id="vehicle-form" onSubmit={handleSaveVehicle} className="space-y-3.5">
            {(actionError || modalError) && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {actionError || modalError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Vehicle Name *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Honda Activa 6G / Swift VXI"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Vehicle Type *
                </label>
                <select
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="motorcycle">Motorcycle</option>
                  <option value="scooter">Scooter</option>
                  <option value="car">Car</option>
                  <option value="other">Other Vehicle</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Registration Number
                </label>
                <input
                  type="text"
                  value={registrationNumber}
                  onChange={(e) => setRegistrationNumber(e.target.value.toUpperCase())}
                  placeholder="KA 01 AB 1234"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">Fuel Type *</label>
                <select
                  value={fuelType}
                  onChange={(e) => setFuelType(e.target.value as VehicleFuelType)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="petrol">Petrol</option>
                  <option value="diesel">Diesel</option>
                  <option value="electric">Electric (EV)</option>
                  <option value="cng">CNG</option>
                  <option value="hybrid">Hybrid</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">Brand</label>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="Honda / Maruti / Ather"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">Model</label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="Activa / Baleno / 450X"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Purchase Date
                </label>
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Purchase Price (Optional, excluded from Running Cost/km)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                  placeholder="Optional ₹"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Initial Odometer (km)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={initialOdometer}
                  onChange={(e) => setInitialOdometer(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">
                  Current Odometer (km)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={currentOdometer}
                  onChange={(e) => setCurrentOdometer(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#173B32] mb-1">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as VehicleStatus)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="sold">Sold (Preserves Full History)</option>
                </select>
              </div>
            </div>

            {status === 'sold' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-amber-900 mb-1">Sold Date</label>
                  <input
                    type="date"
                    value={soldDate}
                    onChange={(e) => setSoldDate(e.target.value)}
                    className="w-full rounded-xl border border-amber-300 px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-amber-900 mb-1">
                    Resale Amount (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={resaleAmount}
                    onChange={(e) => setResaleAmount(e.target.value)}
                    className="w-full rounded-xl border border-amber-300 px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-amber-900 mb-1">Buyer Name</label>
                  <input
                    type="text"
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    className="w-full rounded-xl border border-amber-300 px-3 py-2 text-sm bg-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-amber-900 mb-1">Resale Notes</label>
                  <input
                    type="text"
                    value={resaleNotes}
                    onChange={(e) => setResaleNotes(e.target.value)}
                    className="w-full rounded-xl border border-amber-300 px-3 py-2 text-sm bg-white"
                  />
                </div>
              </div>
            )}

            <VehicleAttachmentInput
              label="Vehicle Photo (Optional)"
              url={photoUrl}
              documentType="vehicle_photo"
              accept="image/*"
              onChange={(next) => setPhotoUrl(next.url)}
            />

            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">Notes</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Insurance agent, key specs, tyre sizes..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Authorized Odometer Adjustment Modal */}
      {adjustModalVehicle && (
        <ResponsiveModal
          isOpen={Boolean(adjustModalVehicle)}
          onClose={() => setAdjustModalVehicle(null)}
          maxWidthClass="max-w-md"
          title={`Adjust Odometer — ${adjustModalVehicle.name}`}
          subtitle="Authorized override with mandatory audit reason"
          footer={
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAdjustModalVehicle(null)}
                className="w-1/3 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="adjust-odo-form"
                className="w-2/3 rounded-xl bg-[#087F5B] py-2.5 text-sm font-bold text-white"
              >
                Save Odometer Adjustment
              </button>
            </div>
          }
        >
          <form id="adjust-odo-form" onSubmit={handleAdjustSubmit} className="space-y-3">
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Current Odometer is{' '}
                <strong>{adjustModalVehicle.currentOdometer.toLocaleString('en-IN')} km</strong>.
                All manual adjustments are permanently logged in the audit trail.
              </span>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Corrected Odometer Reading (km) *
              </label>
              <input
                type="number"
                required
                min="0"
                step="any"
                value={adjustNewOdometer}
                onChange={(e) => setAdjustNewOdometer(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Adjustment Date
              </label>
              <input
                type="date"
                value={adjustDate}
                onChange={(e) => setAdjustDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Reason for Adjustment *
              </label>
              <input
                type="text"
                required
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="e.g. Speedometer cluster replaced or typo correction"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Mark Sold Modal */}
      {soldModalVehicle && (
        <ResponsiveModal
          isOpen={Boolean(soldModalVehicle)}
          onClose={() => setSoldModalVehicle(null)}
          maxWidthClass="max-w-md"
          title={`Mark Vehicle Sold — ${soldModalVehicle.name}`}
          subtitle="All trips, fuel, maintenance & document history stay preserved"
          footer={
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSoldModalVehicle(null)}
                className="w-1/3 rounded-xl border border-slate-300 py-2.5 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="mark-sold-form"
                className="w-2/3 rounded-xl bg-amber-600 hover:bg-amber-700 py-2.5 text-sm font-bold text-white"
              >
                Confirm Sold & Archive
              </button>
            </div>
          }
        >
          <form id="mark-sold-form" onSubmit={handleMarkSoldSubmit} className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">Sold Date</label>
              <input
                type="date"
                value={soldDate}
                onChange={(e) => setSoldDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">
                Resale Price (₹)
              </label>
              <input
                type="number"
                min="0"
                value={resaleAmount}
                onChange={(e) => setResaleAmount(e.target.value)}
                placeholder="Optional resale value"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">Buyer Name</label>
              <input
                type="text"
                value={buyerName}
                onChange={(e) => setBuyerName(e.target.value)}
                placeholder="Optional buyer / dealer name"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#173B32] mb-1">Resale Notes</label>
              <textarea
                rows={2}
                value={resaleNotes}
                onChange={(e) => setResaleNotes(e.target.value)}
                placeholder="RC transfer status, NOC details..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </form>
        </ResponsiveModal>
      )}

      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={deleteVehicle}
      />
    </div>
  );
};
