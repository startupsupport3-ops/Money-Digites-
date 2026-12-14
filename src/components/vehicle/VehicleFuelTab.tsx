import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFinance } from '../../context/FinanceContext';
import {
  FamilyFinanceDB,
  VehicleFuelLog,
  VehicleFuelType,
  VehicleProfile,
} from '../../types/finance';
import { formatINR } from '../../utils/finance';
import {
  formatISTDateLabel,
  getISTDateString,
  getISTTimeString,
  getISTYearMonth,
} from '../../utils/dateIST';
import {
  getCashAccount,
  getRegisteredBankAccounts,
  isCashPaymentMethod,
} from '../../utils/expenseHelpers';
import {
  calculateFuelEntryAmounts,
  computeVehicleMileageSummary,
  formatINRWithDecimals,
  FuelEntryMethod,
  resolveFuelPriceWithSource,
  resolveRememberedFuelPrice,
  sortFuelLogsChronologically,
} from '../../utils/vehicleFinance';
import { AdminDeleteModal, DeleteTargetInfo } from '../AdminDeleteModal';
import { VehicleAttachmentInput, VehicleAttachmentViewerButton } from './VehicleMediaBadge';
import {
  AlertCircle,
  Banknote,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  Fuel,
  Plus,
  RotateCcw,
  Smartphone,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
  Zap,
} from 'lucide-react';

interface VehicleFuelTabProps {
  db: FamilyFinanceDB;
  vehicles: VehicleProfile[];
  selectedVehicleId: string;
}

const getFuelUnitLabel = (fuelType: VehicleFuelType): 'kWh' | 'Kg' | 'Litres' => {
  if (fuelType === 'electric') return 'kWh';
  if (fuelType === 'cng') return 'Kg';
  return 'Litres';
};

const getFuelShortUnit = (fuelType: VehicleFuelType): 'kWh' | 'Kg' | 'L' => {
  if (fuelType === 'electric') return 'kWh';
  if (fuelType === 'cng') return 'Kg';
  return 'L';
};

export const VehicleFuelTab: React.FC<VehicleFuelTabProps> = ({
  db,
  vehicles,
  selectedVehicleId,
}) => {
  const {
    saveVehicleFuel,
    deleteVehicleFuel,
    undoLastAction,
    canSection,
    actionError,
    clearActionError,
  } = useFinance();

  const defaultVehicle =
    (selectedVehicleId !== 'all'
      ? vehicles.find((v) => v.id === selectedVehicleId)
      : vehicles.find((v) => v.status === 'active') || vehicles[0]) || null;

  const registeredBanks = useMemo(
    () => getRegisteredBankAccounts(db.bankAccounts || []),
    [db.bankAccounts]
  );
  const cashAccount = useMemo(() => getCashAccount(db.bankAccounts || []), [db.bankAccounts]);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [vehicleId, setVehicleId] = useState(defaultVehicle?.id || '');
  const [date, setDate] = useState(() => getISTDateString());
  const [time, setTime] = useState(() => getISTTimeString());
  const [odometer, setOdometer] = useState(String(defaultVehicle?.currentOdometer || 0));
  const [fuelType, setFuelType] = useState<VehicleFuelType>(defaultVehicle?.fuelType || 'petrol');
  const [entryMethod, setEntryMethod] = useState<FuelEntryMethod>('quantity');
  const [quantity, setQuantity] = useState('');
  const [totalAmountInput, setTotalAmountInput] = useState('');
  const [pricePerUnit, setPricePerUnit] = useState(() => {
    const initialVid = defaultVehicle?.id || '';
    const initialFuel = defaultVehicle?.fuelType || 'petrol';
    const resolved = resolveRememberedFuelPrice(db, initialVid, initialFuel);
    return resolved !== null ? String(resolved) : '';
  });
  const [priceEditedManually, setPriceEditedManually] = useState(false);
  const [stationName, setStationName] = useState('');
  const [stationLocation, setStationLocation] = useState('');
  const [paymentMethod, setPaymentMethod] = useState(() =>
    registeredBanks.length > 0 ? 'UPI' : 'Cash'
  );
  const [bankAccountId, setBankAccountId] = useState(
    () => registeredBanks[0]?.id || cashAccount?.id || 'acc-cash'
  );
  const [isFullTank, setIsFullTank] = useState(true);
  const [recordAsExpense, setRecordAsExpense] = useState(true);
  const [receiptUrl, setReceiptUrl] = useState<string | undefined>(undefined);
  const [notes, setNotes] = useState('');
  const [showAdditionalDetails, setShowAdditionalDetails] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saveBanner, setSaveBanner] = useState<{
    message: string;
    canUndo: boolean;
  } | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);

  const currentVehicle = vehicles.find((v) => v.id === vehicleId) || defaultVehicle;
  const vehicleIsEv = currentVehicle?.fuelType === 'electric';
  const effectiveFuelType: VehicleFuelType = vehicleIsEv ? 'electric' : fuelType;
  const isEv = effectiveFuelType === 'electric';
  const unitLong = getFuelUnitLabel(effectiveFuelType);
  const unitShort = getFuelShortUnit(effectiveFuelType);
  const unitPerPriceLabel = isEv ? 'kWh' : effectiveFuelType === 'cng' ? 'Kg' : 'Litre';

  const rememberedPriceInfo = useMemo(
    () => resolveFuelPriceWithSource(db, currentVehicle?.id || vehicleId, effectiveFuelType),
    [db, currentVehicle?.id, vehicleId, effectiveFuelType]
  );
  const rememberedPrice = rememberedPriceInfo.price;

  // Sync vehicle selection from header switcher
  useEffect(() => {
    if (selectedVehicleId !== 'all') {
      setVehicleId(selectedVehicleId);
      const found = vehicles.find((v) => v.id === selectedVehicleId);
      if (found && !editingId) {
        setOdometer(String(found.currentOdometer || 0));
        setFuelType(found.fuelType);
        setPriceEditedManually(false);
      }
    } else if (!vehicleId && vehicles[0]) {
      setVehicleId(vehicles[0].id);
      setOdometer(String(vehicles[0].currentOdometer || 0));
      setFuelType(vehicles[0].fuelType);
    }
  }, [selectedVehicleId, vehicles, editingId, vehicleId]);

  // Populate remembered last unit price automatically when adding a new entry
  useEffect(() => {
    if (editingId || priceEditedManually) return;
    if (rememberedPrice !== null) {
      setPricePerUnit(String(rememberedPrice));
    } else {
      setPricePerUnit('');
    }
  }, [editingId, priceEditedManually, rememberedPrice]);

  // Keep valid registered bank account selected when payment method requires a bank account
  useEffect(() => {
    if (isCashPaymentMethod(paymentMethod)) return;
    if (registeredBanks.length === 0) return;
    if (!bankAccountId || !registeredBanks.some((acc) => acc.id === bankAccountId)) {
      setBankAccountId(registeredBanks[0].id);
    }
  }, [registeredBanks, bankAccountId, paymentMethod]);

  const calcResult = useMemo(
    () =>
      calculateFuelEntryAmounts({
        entryMethod,
        pricePerUnit: pricePerUnit === '' ? NaN : Number(pricePerUnit),
        quantityInput: quantity === '' ? NaN : Number(quantity),
        totalAmountInput: totalAmountInput === '' ? NaN : Number(totalAmountInput),
      }),
    [entryMethod, pricePerUnit, quantity, totalAmountInput]
  );

  const effectiveQuantity = calcResult.quantity;
  const computedTotal = calcResult.totalAmount;

  const isCashSelected = isCashPaymentMethod(paymentMethod);
  const selectedAccount = useMemo(() => {
    if (isCashSelected) {
      return cashAccount || null;
    }
    return registeredBanks.find((a) => a.id === bankAccountId) || registeredBanks[0] || null;
  }, [isCashSelected, cashAccount, registeredBanks, bankAccountId]);

  // Chronological logs for active vehicle (excluding entry currently being edited)
  const vehicleChronoLogs = useMemo(() => {
    if (!currentVehicle) return [];
    return sortFuelLogsChronologically(
      (db.vehicleFuelLogs || []).filter(
        (l) => l.vehicleId === currentVehicle.id && l.id !== editingId
      )
    );
  }, [db.vehicleFuelLogs, currentVehicle, editingId]);

  const lastRefill =
    vehicleChronoLogs.length > 0 ? vehicleChronoLogs[vehicleChronoLogs.length - 1] : null;

  const monthKey = getISTYearMonth();
  const mileageSummary = useMemo(() => {
    if (!currentVehicle) return null;
    return computeVehicleMileageSummary(currentVehicle, db.vehicleFuelLogs || [], monthKey);
  }, [currentVehicle, db.vehicleFuelLogs, monthKey]);

  // Compute live accurate preview ONLY when Full Tank/Charge is selected and a baseline full tank exists
  const liveCyclePreview = useMemo(() => {
    if (!currentVehicle || !isFullTank) return null;
    const odoNum = Number(odometer);
    const qtyNum = effectiveQuantity;
    if (!Number.isFinite(odoNum) || !Number.isFinite(qtyNum) || qtyNum <= 0) return null;

    const entryDate = date || '';
    const entryTime = time || '23:59';

    // Inspect chronological logs prior to entered (date, time) & odometer to find nearest prior full tank + partials
    let baselineFull: VehicleFuelLog | null = null;
    let partialUnits = 0;
    for (const log of vehicleChronoLogs) {
      const logDate = log.date || '';
      const logTime = log.time || '00:00';
      if (log.odometer >= odoNum) break;
      if (entryDate && (logDate > entryDate || (logDate === entryDate && logTime > entryTime))) {
        break;
      }
      if (log.isFullTank) {
        baselineFull = log;
        partialUnits = 0;
      } else if (baselineFull) {
        partialUnits += Math.max(0, Number(log.quantity || 0));
      }
    }

    if (!baselineFull) return null;
    const dist = odoNum - Number(baselineFull.odometer || 0);
    const cycleUnits = partialUnits + qtyNum;
    if (dist <= 0 || cycleUnits <= 0) return null;

    return {
      distanceKm: Math.round(dist * 100) / 100,
      cycleUnits: Math.round(cycleUnits * 1000) / 1000,
      mileage: Math.round((dist / cycleUnits) * 100) / 100,
      efficiencyLabel: isEv ? 'km/kWh' : 'km/L',
    };
  }, [currentVehicle, isFullTank, odometer, effectiveQuantity, vehicleChronoLogs, isEv, date, time]);

  const odometerDelta = useMemo(() => {
    if (!lastRefill) return null;
    const odoNum = Number(odometer);
    if (!Number.isFinite(odoNum) || odometer === '') return null;
    return Math.round((odoNum - Number(lastRefill.odometer || 0)) * 100) / 100;
  }, [lastRefill, odometer]);

  const handleEntryMethodChange = (nextMethod: FuelEntryMethod) => {
    if (nextMethod === entryMethod) return;
    setFormError(null);
    if (nextMethod === 'amount') {
      if (computedTotal > 0) {
        setTotalAmountInput(String(computedTotal));
      }
    } else {
      if (effectiveQuantity > 0) {
        setQuantity(String(effectiveQuantity));
      }
    }
    setEntryMethod(nextMethod);
  };

  const handlePaymentSourceSelect = (method: 'Bank Account' | 'UPI' | 'Cash') => {
    setFormError(null);
    setPaymentMethod(method);
    if (method === 'Cash') {
      if (cashAccount?.id) {
        setBankAccountId(cashAccount.id);
      }
    } else if (
      registeredBanks.length > 0 &&
      !registeredBanks.some((acc) => acc.id === bankAccountId)
    ) {
      setBankAccountId(registeredBanks[0].id);
    }
  };

  const handleEditFuel = (log: VehicleFuelLog) => {
    setFormError(null);
    if (actionError) clearActionError();
    setEditingId(log.id);
    setVehicleId(log.vehicleId);
    setDate(log.date);
    setTime(log.time || getISTTimeString());
    setOdometer(String(log.odometer));
    setFuelType(log.fuelType);
    setEntryMethod('quantity');
    setQuantity(String(log.quantity));
    setTotalAmountInput(String(log.totalAmount));
    setPriceEditedManually(true);
    setPricePerUnit(String(log.pricePerUnit));
    setStationName(log.stationName || '');
    setStationLocation(log.stationLocation || '');
    const normalizedMethod = isCashPaymentMethod(log.paymentMethod)
      ? 'Cash'
      : log.paymentMethod === 'UPI'
        ? 'UPI'
        : 'Bank Account';
    setPaymentMethod(normalizedMethod);
    if (normalizedMethod === 'Cash') {
      setBankAccountId(cashAccount?.id || 'acc-cash');
    } else {
      setBankAccountId(log.bankAccountId || registeredBanks[0]?.id || 'acc-cash');
    }
    setIsFullTank(log.isFullTank);
    setRecordAsExpense(log.recordAsExpense !== false);
    setReceiptUrl(log.receiptUrl);
    setNotes(log.notes || '');
    const hasOptional = Boolean(
      log.stationName || log.stationLocation || log.receiptUrl || log.notes
    );
    setShowAdditionalDetails(hasOptional);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const resetForm = (nextOdometer?: number, savedPrice?: number) => {
    setEditingId(null);
    setDate(getISTDateString());
    setTime(getISTTimeString());
    setQuantity('');
    setTotalAmountInput('');
    setPriceEditedManually(false);
    if (typeof savedPrice === 'number' && Number.isFinite(savedPrice) && savedPrice > 0) {
      setPricePerUnit(String(savedPrice));
    } else {
      const remembered = currentVehicle
        ? resolveRememberedFuelPrice(db, currentVehicle.id, currentVehicle.fuelType)
        : null;
      setPricePerUnit(remembered !== null ? String(remembered) : '');
    }
    setStationName('');
    setStationLocation('');
    setReceiptUrl(undefined);
    setNotes('');
    setFormError(null);
    setShowAdditionalDetails(false);
    if (currentVehicle) {
      const targetOdo =
        typeof nextOdometer === 'number' && Number.isFinite(nextOdometer)
          ? Math.max(Number(currentVehicle.currentOdometer || 0), nextOdometer)
          : currentVehicle.currentOdometer || 0;
      setOdometer(String(targetOdo));
      setFuelType(currentVehicle.fuelType);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentVehicle || savingRef.current) return;
    setFormError(null);
    setSaveBanner(null);
    if (actionError) clearActionError();

    const odoNum = Number(odometer);
    const priceNum = pricePerUnit === '' ? NaN : Number(pricePerUnit);
    const qtyInputNum = quantity === '' ? NaN : Number(quantity);
    const amtInputNum = totalAmountInput === '' ? NaN : Number(totalAmountInput);

    if (odometer === '' || !Number.isFinite(odoNum) || odoNum < 0) {
      setFormError('Please enter a valid odometer reading (0 or higher).');
      return;
    }

    if (entryMethod === 'amount') {
      if (!Number.isFinite(priceNum) || priceNum <= 0) {
        setFormError(
          `Please enter a valid price per ${unitPerPriceLabel} greater than 0 to calculate ${unitLong.toLowerCase()}.`
        );
        return;
      }
      if (!Number.isFinite(amtInputNum) || amtInputNum <= 0) {
        setFormError('Please enter a valid total fuel amount greater than ₹0.');
        return;
      }
    } else {
      if (
        !Number.isFinite(priceNum) ||
        priceNum < 0 ||
        (!isEv && priceNum <= 0)
      ) {
        setFormError(
          `Please enter a valid price per ${unitPerPriceLabel}${isEv ? '.' : ' greater than 0.'}`
        );
        return;
      }
      if (!Number.isFinite(qtyInputNum) || qtyInputNum <= 0) {
        setFormError(
          `Please enter a valid ${isEv ? 'energy (kWh)' : 'fuel quantity'} greater than 0.`
        );
        return;
      }
    }

    const finalCalc = calculateFuelEntryAmounts({
      entryMethod,
      pricePerUnit: priceNum,
      quantityInput: qtyInputNum,
      totalAmountInput: amtInputNum,
    });

    if (!finalCalc.valid || finalCalc.quantity <= 0 || finalCalc.totalAmount < 0) {
      setFormError('Please check your fuel quantity, price, and total amount values.');
      return;
    }

    if (recordAsExpense && !isCashSelected && registeredBanks.length === 0) {
      setFormError(
        'No registered bank account found. Select Cash or register a bank account first.'
      );
      return;
    }

    const targetBankId = isCashSelected
      ? cashAccount?.id || 'acc-cash'
      : selectedAccount?.id || registeredBanks[0]?.id || 'acc-cash';

    savingRef.current = true;
    setSaving(true);
    try {
      const wasEditing = Boolean(editingId);
      const ok = await saveVehicleFuel({
        id: editingId || undefined,
        vehicleId: currentVehicle.id,
        date: date || getISTDateString(),
        time: time || getISTTimeString(),
        odometer: odoNum,
        fuelType: effectiveFuelType,
        quantity: finalCalc.quantity,
        pricePerUnit: finalCalc.pricePerUnit,
        totalAmount: finalCalc.totalAmount,
        stationName: stationName.trim(),
        stationLocation: stationLocation.trim(),
        paymentMethod,
        bankAccountId: targetBankId,
        isFullTank,
        recordAsExpense,
        receiptUrl,
        notes: notes.trim(),
      });
      if (ok) {
        const paySourceLabel = recordAsExpense
          ? isCashSelected
            ? 'Cash'
            : `${paymentMethod} (${selectedAccount?.name || 'Bank'})`
          : 'Mileage only';
        setSaveBanner({
          message: `${wasEditing ? 'Updated' : 'Saved'} ${finalCalc.quantity} ${unitShort} for ${currentVehicle.name} • ${formatINRWithDecimals(finalCalc.totalAmount)} (${paySourceLabel})`,
          canUndo: true,
        });
        resetForm(wasEditing ? undefined : odoNum, finalCalc.pricePerUnit);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleQuickUndo = async () => {
    const res = await undoLastAction();
    if (res.success) {
      setSaveBanner({
        message: 'Reverted last fuel entry and restored account balance.',
        canUndo: false,
      });
    } else if (res.error) {
      setFormError(res.error);
    }
  };

  // Map measured cycle efficiency strictly by closing logId (never fabricates partial mileage)
  const measuredCycleByLogId = useMemo(() => {
    const map = new Map<
      string,
      {
        mileage: number;
        distanceKm: number;
        fuelUnits: number;
        costPerKm: number;
        efficiencyLabel: string;
        unitLabel: string;
      }
    >();
    const targetVehicles =
      selectedVehicleId === 'all'
        ? vehicles
        : vehicles.filter((v) => v.id === selectedVehicleId);

    for (const v of targetVehicles) {
      const summary = computeVehicleMileageSummary(v, db.vehicleFuelLogs || [], monthKey);
      for (const cycle of summary.measuredCycles) {
        map.set(cycle.logId, {
          mileage: cycle.mileage,
          distanceKm: cycle.distanceKm,
          fuelUnits: cycle.fuelUnits,
          costPerKm: cycle.costPerKm,
          efficiencyLabel: cycle.efficiencyLabel,
          unitLabel: summary.unitLabel,
        });
      }
    }
    return map;
  }, [vehicles, selectedVehicleId, db.vehicleFuelLogs, monthKey]);

  // Identify baseline full tank (first full tank of each vehicle) so we can label it accurately
  const baselineFullTankIds = useMemo(() => {
    const ids = new Set<string>();
    for (const v of vehicles) {
      const chrono = sortFuelLogsChronologically(
        (db.vehicleFuelLogs || []).filter((l) => l.vehicleId === v.id)
      );
      const firstFull = chrono.find((l) => l.isFullTank);
      if (firstFull) ids.add(firstFull.id);
    }
    return ids;
  }, [vehicles, db.vehicleFuelLogs]);

  const stationComparison = useMemo(() => {
    const map = new Map<
      string,
      { name: string; totalQty: number; totalSpend: number; fills: number; avgPrice: number; unit: string }
    >();
    const logs = (db.vehicleFuelLogs || []).filter(
      (f) => selectedVehicleId === 'all' || f.vehicleId === selectedVehicleId
    );
    for (const f of logs) {
      const defaultLabel = f.fuelType === 'electric' ? 'Charging Hub (Unspecified)' : 'Unspecified Station';
      const key = (f.stationName || defaultLabel).trim();
      const row = map.get(key) || {
        name: key,
        totalQty: 0,
        totalSpend: 0,
        fills: 0,
        avgPrice: 0,
        unit: getFuelShortUnit(f.fuelType),
      };
      row.totalQty += Number(f.quantity || 0);
      row.totalSpend += Number(f.totalAmount || 0);
      row.fills += 1;
      row.avgPrice = row.totalQty > 0 ? row.totalSpend / row.totalQty : 0;
      map.set(key, row);
    }
    return Array.from(map.values()).sort((a, b) => b.totalSpend - a.totalSpend);
  }, [db.vehicleFuelLogs, selectedVehicleId]);

  const visibleLogs = useMemo(() => {
    return (db.vehicleFuelLogs || [])
      .filter((f) => selectedVehicleId === 'all' || f.vehicleId === selectedVehicleId)
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          (b.time || '').localeCompare(a.time || '') ||
          b.odometer - a.odometer
      );
  }, [db.vehicleFuelLogs, selectedVehicleId]);

  const vehMap = new Map(vehicles.map((v) => [v.id, v]));

  const additionalDetailsSummary = useMemo(() => {
    const parts: string[] = [];
    if (stationName.trim()) {
      parts.push(stationName.trim());
    }
    if (stationLocation.trim()) {
      parts.push(stationLocation.trim());
    }
    if (receiptUrl) parts.push('Receipt attached');
    if (notes.trim()) parts.push('Notes added');
    return parts.join(' • ');
  }, [stationName, stationLocation, receiptUrl, notes]);

  if (vehicles.length === 0) {
    return (
      <div className="luxury-card rounded-2xl border border-[#E3EAE5] bg-white p-8 text-center space-y-2">
        <Fuel className="w-8 h-8 text-[#087F5B] mx-auto" />
        <h3 className="text-base font-extrabold text-[#173B32] font-display">
          No Vehicles Added Yet
        </h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          Add a car, bike, scooter, or EV in the Vehicles tab to track fuel refills, EV charging,
          full-tank mileage, and automatic expenses.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Primary Fuel / EV Charge Form */}
      {canSection('vehicles', 'add') && (
        <form
          onSubmit={handleSubmit}
          data-testid="vehicle-fuel-form"
          className="luxury-card rounded-2xl border border-[#E5E7EB] bg-white p-4 sm:p-6 space-y-5"
        >
          {/* Form Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EEF3F0]">
            <div className="flex items-center gap-2.5">
              <div
                className={`p-2 rounded-xl border ${
                  isEv
                    ? 'bg-emerald-50 border-[#087F5B]/30 text-[#087F5B]'
                    : 'bg-[#EEF3F0] border-[#D6B46A]/40 text-[#173B32]'
                }`}
              >
                {isEv ? <Zap className="w-4 h-4 text-[#087F5B]" /> : <Fuel className="w-4 h-4 text-[#087F5B]" />}
              </div>
              <div>
                <h3 className="font-extrabold text-base text-[#173B32] font-display">
                  {editingId
                    ? isEv
                      ? 'Edit EV Charge Entry'
                      : 'Edit Fuel Refill'
                    : isEv
                      ? 'Log EV Charge'
                      : 'Log Fuel Refill'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {isEv
                    ? 'Tracks energy in kWh, cost per kWh, and km/kWh range efficiency'
                    : 'Simple refill entry with automatic total & full-tank mileage tracking'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {isEv && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EEF3F0] border border-[#087F5B]/25 text-[11px] font-bold text-[#087F5B]">
                  <Zap className="w-3 h-3" />
                  EV • kWh
                </span>
              )}
              {editingId && (
                <button
                  type="button"
                  onClick={() => resetForm()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 min-h-[40px]"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel Edit
                </button>
              )}
            </div>
          </div>

          {/* Previous Refill Quick Context Strip */}
          {currentVehicle && lastRefill && (
            <div
              data-testid="previous-refill-summary"
              className="rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#173B32]">
                <span className="font-bold text-[#087F5B]">
                  Previous {lastRefill.fuelType === 'electric' ? 'Charge' : 'Refill'}:
                </span>
                <span className="font-semibold">
                  {formatISTDateLabel(lastRefill.date)}
                  {lastRefill.time ? ` • ${lastRefill.time}` : ''}
                </span>
                <span className="text-slate-400">|</span>
                <span className="font-bold tabular-nums">
                  Odo {Number(lastRefill.odometer).toLocaleString('en-IN')} km
                </span>
                <span className="text-slate-400">|</span>
                <span className="tabular-nums">
                  {lastRefill.quantity} {getFuelShortUnit(lastRefill.fuelType)} @{' '}
                  {formatINR(lastRefill.pricePerUnit)}/{getFuelShortUnit(lastRefill.fuelType)}
                </span>
              </div>
              <span className="font-bold text-[#173B32] tabular-nums">
                {formatINR(lastRefill.totalAmount)} •{' '}
                <span className={lastRefill.isFullTank ? 'text-[#087F5B]' : 'text-amber-700'}>
                  {lastRefill.isFullTank
                    ? lastRefill.fuelType === 'electric'
                      ? '100% Charge'
                      : 'Full Tank'
                    : 'Partial'}
                </span>
              </span>
            </div>
          )}

          {/* Save Confirmation & Quick Undo Banner */}
          {saveBanner && (
            <div
              data-testid="fuel-save-confirmation-banner"
              role="status"
              className="rounded-xl border border-[#087F5B]/35 bg-[#EEF3F0] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#173B32]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-[#087F5B] shrink-0" />
                <span className="font-bold">{saveBanner.message}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {saveBanner.canUndo && (
                  <button
                    type="button"
                    data-testid="fuel-quick-undo-btn"
                    onClick={() => void handleQuickUndo()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#087F5B]/40 text-[#087F5B] font-extrabold hover:bg-[#087F5B] hover:text-white transition min-h-[34px]"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Quick Undo</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSaveBanner(null)}
                  aria-label="Dismiss confirmation"
                  className="p-1 rounded hover:bg-white/70 text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Validation / Sync Error Banner */}
          {(formError || actionError) && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 flex items-start justify-between gap-2 text-xs text-red-800"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span className="font-semibold">{formError || actionError}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  if (actionError) clearActionError();
                }}
                aria-label="Dismiss error"
                className="p-0.5 rounded hover:bg-red-100 text-red-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* 1. Vehicle | 2. Date & Time | 3. Odometer */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {/* 1. Vehicle Selection (auto-selected when single vehicle exists) */}
            <div className="sm:col-span-2 lg:col-span-1">
              <label
                htmlFor="fuel-vehicle-select"
                className="block text-xs font-bold text-[#173B32] mb-1.5"
              >
                1. Vehicle *
              </label>
              {vehicles.length === 1 && currentVehicle ? (
                <div
                  id="fuel-vehicle-select"
                  data-testid="fuel-single-vehicle-auto"
                  className="w-full rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] px-3.5 py-2.5 text-sm font-bold text-[#173B32] flex items-center justify-between gap-2 min-h-[44px]"
                >
                  <span className="truncate">
                    {currentVehicle.name}
                    {currentVehicle.fuelType === 'electric' ? ' (EV)' : ''}
                  </span>
                  <span className="text-[11px] font-semibold text-[#087F5B] shrink-0">
                    Auto-selected
                  </span>
                </div>
              ) : (
                <select
                  id="fuel-vehicle-select"
                  value={vehicleId}
                  onChange={(e) => {
                    const vid = e.target.value;
                    setVehicleId(vid);
                    const f = vehicles.find((v) => v.id === vid);
                    if (f && !editingId) {
                      setOdometer(String(f.currentOdometer || 0));
                      setFuelType(f.fuelType);
                      setPriceEditedManually(false);
                    }
                  }}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-medium bg-white text-[#173B32] focus:border-[#087F5B] focus:outline-none min-h-[44px]"
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} {v.fuelType === 'electric' ? '(EV)' : ''} —{' '}
                      {Number(v.currentOdometer || 0).toLocaleString('en-IN')} km
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* 2. Date (Auto-set IST, editable) */}
            <div>
              <label htmlFor="fuel-date" className="block text-xs font-bold text-[#173B32] mb-1.5">
                2. Date
              </label>
              <input
                id="fuel-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm bg-white text-[#173B32] focus:border-[#087F5B] focus:outline-none min-h-[44px]"
              />
            </div>

            {/* 2b. Time (Auto-set IST, editable) */}
            <div>
              <label htmlFor="fuel-time" className="block text-xs font-bold text-[#173B32] mb-1.5">
                Time
              </label>
              <input
                id="fuel-time"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm bg-white text-[#173B32] focus:border-[#087F5B] focus:outline-none min-h-[44px]"
              />
            </div>

            {/* 3. Odometer Reading */}
            <div>
              <label
                htmlFor="fuel-odometer"
                className="block text-xs font-bold text-[#173B32] mb-1.5"
              >
                3. Odometer Reading (km) *
              </label>
              <input
                id="fuel-odometer"
                type="number"
                required
                min="0"
                step="0.1"
                inputMode="decimal"
                value={odometer}
                onChange={(e) => setOdometer(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold tabular-nums bg-white text-[#173B32] focus:border-[#087F5B] focus:outline-none min-h-[44px]"
              />
              {odometerDelta !== null && odometerDelta > 0 && (
                <p className="text-[11px] font-semibold text-[#087F5B] mt-1 tabular-nums">
                  +{odometerDelta.toLocaleString('en-IN')} km since previous entry
                </p>
              )}
              {odometerDelta === 0 && lastRefill && (
                <p
                  data-testid="odometer-same-hint"
                  className="text-[11px] font-medium text-amber-700 mt-1"
                >
                  Same odometer as previous entry — update to current reading (+km) for accurate mileage.
                </p>
              )}
              {odometerDelta !== null &&
                odometerDelta < 0 &&
                lastRefill &&
                date >= lastRefill.date && (
                  <p className="text-[11px] font-medium text-amber-700 mt-1">
                    Below latest log ({lastRefill.odometer.toLocaleString('en-IN')} km) — check date
                    if backdating.
                  </p>
                )}
            </div>
          </div>

          {/* 4. Fuel Entry Method Selector (Enter Litres vs Enter Amount) */}
          <div className="space-y-2">
            <span className="block text-xs font-bold text-[#173B32]">
              4. {isEv ? 'EV Charge Entry Method' : 'Fuel Entry Method'}
            </span>
            <div
              role="radiogroup"
              aria-label="Fuel entry method"
              className="grid grid-cols-2 gap-2.5 p-1 rounded-xl bg-[#EEF3F0] border border-[#E3EAE5]"
            >
              <button
                type="button"
                role="radio"
                aria-checked={entryMethod === 'quantity'}
                data-testid="fuel-entry-method-quantity"
                onClick={() => handleEntryMethodChange('quantity')}
                className={`min-h-[44px] px-3 py-2 rounded-lg text-xs sm:text-sm font-extrabold transition ${
                  entryMethod === 'quantity'
                    ? 'bg-[#087F5B] text-white shadow-xs'
                    : 'text-[#173B32] hover:bg-white/70'
                }`}
              >
                {isEv ? 'Enter kWh' : effectiveFuelType === 'cng' ? 'Enter Kg' : 'Enter Litres'}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={entryMethod === 'amount'}
                data-testid="fuel-entry-method-amount"
                onClick={() => handleEntryMethodChange('amount')}
                className={`min-h-[44px] px-3 py-2 rounded-lg text-xs sm:text-sm font-extrabold transition ${
                  entryMethod === 'amount'
                    ? 'bg-[#087F5B] text-white shadow-xs'
                    : 'text-[#173B32] hover:bg-white/70'
                }`}
              >
                Enter Amount (₹)
              </button>
            </div>
          </div>

          {/* 5. Price per Litre (Remembered & Editable) + 6. Quantity OR Total Amount */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="fuel-price" className="block text-xs font-bold text-[#173B32] mb-1.5">
                5. {isEv ? 'Price per kWh (₹) *' : `Fuel Price per ${unitPerPriceLabel} (₹) *`}
              </label>
              <input
                id="fuel-price"
                type="number"
                required
                min={isEv ? '0' : '0.01'}
                step="any"
                inputMode="decimal"
                value={pricePerUnit}
                onChange={(e) => {
                  setPriceEditedManually(true);
                  setPricePerUnit(e.target.value);
                }}
                placeholder={isEv ? 'e.g. 14.00' : 'Enter rate per litre'}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold tabular-nums bg-white text-[#173B32] focus:border-[#087F5B] focus:outline-none min-h-[44px]"
              />
              {rememberedPrice !== null && (
                <p
                  data-testid="remembered-price-hint"
                  className="text-[11px] font-medium text-[#087F5B] mt-1 tabular-nums"
                >
                  Last updated price: {formatINRWithDecimals(rememberedPrice)}/{unitShort} (
                  {rememberedPriceInfo.source === 'initial_default' ? 'initial default, ' : ''}
                  editable)
                </p>
              )}
            </div>

            {entryMethod === 'quantity' ? (
              <div>
                <label
                  htmlFor="fuel-quantity"
                  className="block text-xs font-bold text-[#173B32] mb-1.5"
                >
                  6. {isEv ? 'Energy Charged (kWh) *' : `Fuel Quantity (${unitLong}) *`}
                </label>
                <input
                  id="fuel-quantity"
                  type="number"
                  required
                  min="0.001"
                  step="any"
                  inputMode="decimal"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder={isEv ? 'e.g. 12.5' : 'e.g. 3'}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold tabular-nums bg-white text-[#173B32] focus:border-[#087F5B] focus:outline-none min-h-[44px]"
                />
                <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                  {calcResult.valid
                    ? `Total calculated: ${formatINRWithDecimals(computedTotal)}`
                    : `Enter ${unitLong.toLowerCase()} to calculate total amount automatically`}
                </p>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="fuel-total-amount"
                  className="block text-xs font-bold text-[#173B32] mb-1.5"
                >
                  6. {isEv ? 'Total Charge Amount (₹) *' : 'Total Fuel Amount Paid (₹) *'}
                </label>
                <input
                  id="fuel-total-amount"
                  type="number"
                  required
                  min="0.01"
                  step="any"
                  inputMode="decimal"
                  value={totalAmountInput}
                  onChange={(e) => setTotalAmountInput(e.target.value)}
                  placeholder="e.g. 300"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold tabular-nums bg-white text-[#173B32] focus:border-[#087F5B] focus:outline-none min-h-[44px]"
                />
                <p
                  data-testid="calculated-quantity-readout"
                  className="text-[11px] font-semibold text-[#087F5B] mt-1 tabular-nums"
                >
                  {calcResult.valid
                    ? `Calculated quantity: ${effectiveQuantity.toFixed(2)} ${unitLong}`
                    : 'Enter total amount & price to calculate quantity automatically'}
                </p>
              </div>
            )}
          </div>

          {/* 7. Prominent Auto-Calculated Total Amount Banner */}
          <div
            data-testid="fuel-auto-total-box"
            className="rounded-xl bg-[#EEF3F0] border border-[#087F5B]/35 px-4 py-3 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <span className="text-xs font-extrabold tracking-wide text-[#173B32] uppercase block">
                7. {isEv ? 'TOTAL EV CHARGE AMOUNT:' : 'TOTAL FUEL AMOUNT:'}
              </span>
              <span className="text-[11px] text-slate-600 tabular-nums block">
                {calcResult.valid
                  ? entryMethod === 'amount'
                    ? `${effectiveQuantity.toFixed(2)} ${unitShort} @ ${formatINRWithDecimals(calcResult.pricePerUnit)}/${unitShort}`
                    : `${effectiveQuantity} ${unitShort} × ${formatINRWithDecimals(calcResult.pricePerUnit)}/${unitShort}`
                  : 'Updates automatically as values change'}
              </span>
            </div>
            <strong
              data-testid="fuel-auto-total-value"
              className="text-xl sm:text-2xl font-black text-[#087F5B] tabular-nums shrink-0"
            >
              {formatINRWithDecimals(computedTotal)}
            </strong>
          </div>

          {/* Live Mileage Preview (only when valid Full Tank cycle exists) */}
          {liveCyclePreview && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#173B32] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-[#087F5B]" />
                Measured Cycle Preview ({liveCyclePreview.distanceKm} km ÷{' '}
                {liveCyclePreview.cycleUnits} {unitShort}):
              </span>
              <strong className="text-sm font-black text-[#087F5B] tabular-nums">
                {liveCyclePreview.mileage.toFixed(2)} {liveCyclePreview.efficiencyLabel}
              </strong>
            </div>
          )}

          {/* 8 & 9. PAYMENT FROM — Promoted to Main Screen (Bank Account / UPI / Cash) */}
          <div
            data-testid="fuel-payment-from-section"
            className="rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] p-4 space-y-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold tracking-wide text-[#173B32] uppercase flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-[#087F5B]" />
                8. Payment From *
              </span>
              <span className="text-[11px] text-slate-500">
                {recordAsExpense
                  ? 'Automatically syncs expense & deducts balance'
                  : 'Mileage log only (no balance deduction)'}
              </span>
            </div>

            <div
              role="radiogroup"
              aria-label="Payment From"
              className="grid grid-cols-3 gap-2"
            >
              <button
                type="button"
                role="radio"
                aria-checked={paymentMethod === 'Bank Account'}
                data-testid="fuel-payment-method-bank"
                onClick={() => handlePaymentSourceSelect('Bank Account')}
                className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs sm:text-sm font-bold transition ${
                  paymentMethod === 'Bank Account'
                    ? 'border-[#087F5B] bg-[#087F5B] text-white shadow-xs'
                    : 'border-[#E3EAE5] bg-white text-[#173B32] hover:bg-[#EEF3F0]'
                }`}
              >
                <Building2 className="w-4 h-4 shrink-0" />
                <span>Bank Account</span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={paymentMethod === 'UPI'}
                data-testid="fuel-payment-method-upi"
                onClick={() => handlePaymentSourceSelect('UPI')}
                className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs sm:text-sm font-bold transition ${
                  paymentMethod === 'UPI'
                    ? 'border-[#087F5B] bg-[#087F5B] text-white shadow-xs'
                    : 'border-[#E3EAE5] bg-white text-[#173B32] hover:bg-[#EEF3F0]'
                }`}
              >
                <Smartphone className="w-4 h-4 shrink-0" />
                <span>UPI</span>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={isCashSelected}
                data-testid="fuel-payment-method-cash"
                onClick={() => handlePaymentSourceSelect('Cash')}
                className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs sm:text-sm font-bold transition ${
                  isCashSelected
                    ? 'border-[#087F5B] bg-[#087F5B] text-white shadow-xs'
                    : 'border-[#E3EAE5] bg-white text-[#173B32] hover:bg-[#EEF3F0]'
                }`}
              >
                <Banknote className="w-4 h-4 shrink-0" />
                <span>Cash</span>
              </button>
            </div>

            {/* 9. Registered Bank Account selector (shown immediately when Bank Account or UPI selected) */}
            {!isCashSelected ? (
              <div>
                <label
                  htmlFor="fuel-bank-account"
                  className="block text-xs font-bold text-[#173B32] mb-1.5"
                >
                  9. {paymentMethod === 'UPI' ? 'Select Funding Bank Account (UPI)' : 'Select Bank Account'} *
                </label>
                {registeredBanks.length > 0 ? (
                  <select
                    id="fuel-bank-account"
                    data-testid="fuel-bank-account-select"
                    value={selectedAccount?.id || bankAccountId}
                    onChange={(e) => setBankAccountId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold bg-white text-[#173B32] focus:border-[#087F5B] focus:outline-none min-h-[44px]"
                  >
                    {registeredBanks.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} — Balance: {formatINR(acc.currentBalance)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-800">
                    No bank accounts registered in your account yet. Select Cash or add a bank
                    account in Bank Accounts.
                  </p>
                )}
              </div>
            ) : (
              <div
                data-testid="fuel-cash-account-badge"
                className="rounded-xl border border-[#D6B46A]/50 bg-[#FDF8EC] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <span className="font-bold text-[#173B32]">
                  9. {cashAccount?.name || 'Cash in Hand'}
                </span>
                <span className="font-extrabold text-[#087F5B] tabular-nums">
                  Balance: {formatINR(cashAccount?.currentBalance ?? 0)}
                </span>
              </div>
            )}

            {/* Full Tank & Sync Expense Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition min-h-[50px] ${
                  isFullTank
                    ? 'border-[#087F5B] bg-white'
                    : 'border-amber-200 bg-amber-50/60 hover:bg-amber-50'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isFullTank}
                  onChange={(e) => setIsFullTank(e.target.checked)}
                  className="mt-0.5 h-5 w-5 rounded border-slate-300 text-[#087F5B] shrink-0"
                />
                <div className="min-w-0">
                  <span className="block text-xs font-extrabold text-[#173B32]">
                    {isEv ? '100% Full Charge' : 'Full Tank'}
                  </span>
                  <span className="block text-[11px] text-slate-600 mt-0.5">
                    {isFullTank
                      ? isEv
                        ? 'Computes accurate km/kWh cycle'
                        : 'Computes accurate km/L mileage'
                      : 'Partial refill — marked Pending Full Tank'}
                  </span>
                </div>
              </label>

              <label
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition min-h-[50px] ${
                  recordAsExpense
                    ? 'border-[#087F5B] bg-white'
                    : 'border-[#E3EAE5] bg-white/70 hover:bg-white'
                }`}
              >
                <input
                  type="checkbox"
                  checked={recordAsExpense}
                  onChange={(e) => setRecordAsExpense(e.target.checked)}
                  className="mt-0.5 h-5 w-5 rounded border-slate-300 text-[#087F5B] shrink-0"
                />
                <div className="min-w-0">
                  <span className="block text-xs font-extrabold text-[#173B32]">
                    Sync Expense &amp; Deduct Balance
                  </span>
                  <span className="block text-[11px] text-slate-600 mt-0.5">
                    {recordAsExpense
                      ? `1-to-1 TM Cashbook Expense (${
                          isCashSelected ? 'Cash' : `${paymentMethod} • ${selectedAccount?.name || 'Bank'}`
                        })`
                      : 'Save mileage/fuel record only'}
                  </span>
                </div>
              </label>
            </div>
          </div>

          {/* Optional Expandable Additional Details (Pump Name, Location, Receipt, Notes) */}
          <div className="rounded-xl border border-[#E3EAE5] bg-[#F8FAF8] overflow-hidden">
            <button
              type="button"
              data-testid="toggle-additional-details-btn"
              aria-expanded={showAdditionalDetails}
              onClick={() => setShowAdditionalDetails((prev) => !prev)}
              className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#EEF3F0]/60 transition min-h-[48px]"
            >
              <div className="min-w-0">
                <span className="text-xs font-extrabold text-[#173B32]">
                  Additional Details (Optional)
                </span>
                {!showAdditionalDetails && (
                  <p className="text-[11px] text-slate-500 truncate mt-0.5">
                    {additionalDetailsSummary
                      ? additionalDetailsSummary
                      : 'Petrol pump name, location, receipt photo & notes'}
                  </p>
                )}
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-[#087F5B] shrink-0">
                <span>{showAdditionalDetails ? 'Hide' : 'Add / Edit'}</span>
                {showAdditionalDetails ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </span>
            </button>

            {showAdditionalDetails && (
              <div
                data-testid="additional-details-panel"
                className="p-4 pt-3 border-t border-[#E3EAE5] bg-white space-y-3.5"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="fuel-station-name"
                      className="block text-xs font-bold text-[#173B32] mb-1"
                    >
                      {isEv ? 'Charging Station / Hub' : 'Petrol Pump / Station Name'}
                    </label>
                    <input
                      id="fuel-station-name"
                      type="text"
                      value={stationName}
                      onChange={(e) => setStationName(e.target.value)}
                      placeholder={
                        isEv ? 'Ather Grid / Tata Power / Home' : 'IndianOil / Shell / HPCL'
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[44px]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="fuel-station-location"
                      className="block text-xs font-bold text-[#173B32] mb-1"
                    >
                      Location
                    </label>
                    <input
                      id="fuel-station-location"
                      type="text"
                      value={stationLocation}
                      onChange={(e) => setStationLocation(e.target.value)}
                      placeholder="Indiranagar / NH-44"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[44px]"
                    />
                  </div>

                  {!vehicleIsEv && (
                    <div>
                      <label
                        htmlFor="fuel-grade-select"
                        className="block text-xs font-bold text-[#173B32] mb-1"
                      >
                        Fuel Type
                      </label>
                      <select
                        id="fuel-grade-select"
                        value={effectiveFuelType}
                        onChange={(e) => {
                          setPriceEditedManually(false);
                          setFuelType(e.target.value as VehicleFuelType);
                        }}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white min-h-[44px]"
                      >
                        <option value="petrol">Petrol (Litres)</option>
                        <option value="diesel">Diesel (Litres)</option>
                        <option value="cng">CNG (Kg)</option>
                        <option value="hybrid">Hybrid Petrol (Litres)</option>
                      </select>
                    </div>
                  )}

                  <div className={vehicleIsEv ? '' : 'sm:col-span-2 lg:col-span-3'}>
                    <label
                      htmlFor="fuel-notes"
                      className="block text-xs font-bold text-[#173B32] mb-1"
                    >
                      Notes
                    </label>
                    <input
                      id="fuel-notes"
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Highway trip / Bill # / Fast charger"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm min-h-[44px]"
                    />
                  </div>
                </div>

                <div className="pt-1">
                  <VehicleAttachmentInput
                    label="Receipt Photo / Bill"
                    url={receiptUrl}
                    documentType="vehicle_fuel_receipt"
                    onChange={(next) => setReceiptUrl(next.url)}
                  />
                </div>
              </div>
            )}
          </div>

          {/* 10. Save Fuel Entry Action Footer */}
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
            {editingId && (
              <button
                type="button"
                onClick={() => resetForm()}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-[#173B32] hover:bg-slate-50 min-h-[48px]"
              >
                Cancel Edit
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              data-testid="save-vehicle-fuel-btn"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#087F5B] hover:bg-[#06684A] text-white text-sm font-extrabold shadow-xs disabled:opacity-50 transition min-h-[48px]"
            >
              {isEv ? <Zap className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>
                {saving
                  ? 'Saving...'
                  : editingId
                    ? isEv
                      ? 'Update EV Charge'
                      : 'Update Fuel Entry'
                    : isEv
                      ? 'Save EV Charge'
                      : 'Save Fuel Entry'}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* Mileage KPIs for active / selected vehicle */}
      {mileageSummary && currentVehicle && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="fuel-mileage-kpi-grid">
          <div className="luxury-card rounded-2xl border border-[#E3EAE5] bg-white dark:bg-[#0D201A] dark:border-emerald-800/50 p-4">
            <div className="flex items-center justify-between gap-1">
              <p className="text-[11px] font-bold text-slate-500 dark:text-emerald-300/75 uppercase tracking-wide">
                {mileageSummary.isElectric ? 'EV Efficiency' : 'Overall Mileage'}
              </p>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  mileageSummary.overallMeasuredMileage !== null
                    ? 'bg-emerald-50 text-[#087F5B]'
                    : 'bg-amber-50 text-amber-800'
                }`}
              >
                {mileageSummary.overallMeasuredMileage !== null ? 'Full-Tank Measured' : 'Needs 2 Full Fills'}
              </span>
            </div>
            <p className="text-xl sm:text-2xl font-black text-[#087F5B] tabular-nums mt-1">
              {mileageSummary.overallMeasuredMileage !== null
                ? `${mileageSummary.overallMeasuredMileage.toFixed(2)} ${mileageSummary.efficiencyLabel}`
                : 'Insufficient data'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-emerald-200/75 mt-0.5 truncate tabular-nums">
              {mileageSummary.overallMeasuredMileage !== null
                ? `${currentVehicle.name} • Avg ${formatINRWithDecimals(
                    mileageSummary.measuredCycles.reduce((s, c) => s + c.costPerKm, 0) /
                      Math.max(1, mileageSummary.measuredCycles.length)
                  )}/km`
                : mileageSummary.estimatedOverallMileage !== null
                  ? `Est. between logs: ~${mileageSummary.estimatedOverallMileage.toFixed(2)} ${mileageSummary.efficiencyLabel}`
                  : `${currentVehicle.name} • Log next full ${mileageSummary.isElectric ? 'charge' : 'tank'} to unlock`}
            </p>
          </div>

          <div className="luxury-card rounded-2xl border border-[#E3EAE5] bg-white dark:bg-[#0D201A] dark:border-emerald-800/50 p-4">
            <p className="text-[11px] font-bold text-slate-500 dark:text-emerald-300/75 uppercase tracking-wide">
              {mileageSummary.isElectric ? 'Last Charge Cycle' : 'Last Tank Mileage'}
            </p>
            <div className="flex items-center gap-2 mt-1">
              <p className="text-xl sm:text-2xl font-black text-[#173B32] dark:text-emerald-100 tabular-nums">
                {mileageSummary.lastRecordedMileage !== null
                  ? `${mileageSummary.lastRecordedMileage.toFixed(2)} ${mileageSummary.efficiencyLabel}`
                  : '—'}
              </p>
              {mileageSummary.mileageDelta !== null && (
                <span
                  className={`inline-flex items-center gap-0.5 text-xs font-bold tabular-nums ${
                    mileageSummary.mileageDelta >= 0 ? 'text-emerald-700' : 'text-red-600'
                  }`}
                >
                  {mileageSummary.mileageDelta >= 0 ? (
                    <TrendingUp className="w-3.5 h-3.5" />
                  ) : (
                    <TrendingDown className="w-3.5 h-3.5" />
                  )}
                  {mileageSummary.mileageDelta >= 0 ? '+' : ''}
                  {mileageSummary.mileageDelta.toFixed(2)}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-emerald-200/75 mt-0.5">
              {mileageSummary.measuredCycles.length > 0
                ? `${mileageSummary.measuredCycles.length} completed cycle(s) (includes intermediate partials)`
                : mileageSummary.pendingPartialFills > 0
                  ? `${mileageSummary.pendingPartialFills} partial fill(s) waiting for full tank`
                  : 'No completed full-tank cycle yet'}
            </p>
          </div>

          <div className="luxury-card rounded-2xl border border-[#E3EAE5] bg-white dark:bg-[#0D201A] dark:border-emerald-800/50 p-4">
            <p className="text-[11px] font-bold text-slate-500 dark:text-emerald-300/75 uppercase tracking-wide">
              This Month Average
            </p>
            <p className="text-xl sm:text-2xl font-black text-[#173B32] dark:text-emerald-100 tabular-nums mt-1">
              {mileageSummary.monthlyMeasuredMileage !== null
                ? `${mileageSummary.monthlyMeasuredMileage.toFixed(2)} ${mileageSummary.efficiencyLabel}`
                : '—'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-emerald-200/75 mt-0.5">
              {mileageSummary.monthlyMeasuredMileage !== null
                ? 'Full-tank measured this month'
                : 'Updates on next full fill'}
            </p>
          </div>

          <div className="luxury-card rounded-2xl border border-[#E3EAE5] bg-white dark:bg-[#0D201A] dark:border-emerald-800/50 p-4">
            <p className="text-[11px] font-bold text-slate-500 dark:text-emerald-300/75 uppercase tracking-wide">
              {mileageSummary.isElectric ? 'Total EV Spend' : 'Total Fuel Cost'}
            </p>
            <p className="text-xl sm:text-2xl font-black text-[#173B32] dark:text-emerald-100 tabular-nums mt-1">
              {formatINR(mileageSummary.totalFuelSpend)}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-emerald-200/75 mt-0.5 tabular-nums">
              {mileageSummary.fillCount} log(s) • {mileageSummary.totalUnits}{' '}
              {mileageSummary.unitLabel}
              {mileageSummary.avgPricePerUnit > 0
                ? ` • Avg ${formatINRWithDecimals(mileageSummary.avgPricePerUnit)}/${mileageSummary.unitLabel}`
                : ''}
            </p>
          </div>
        </div>
      )}

      {/* Measured Mileage History & Station Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="luxury-card rounded-2xl border border-[#E3EAE5] bg-white dark:bg-[#0D201A] dark:border-emerald-800/50 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-extrabold text-sm text-[#173B32] dark:text-emerald-100 font-display">
              {mileageSummary?.isElectric
                ? 'Full-Charge Efficiency History'
                : 'Full-Tank Mileage History'}
            </h3>
            <span className="text-[11px] font-bold text-[#087F5B] dark:text-emerald-300">
              {mileageSummary?.estimatedStatusLabel || 'Pending Full Tank'}
            </span>
          </div>

          {!mileageSummary ||
          (mileageSummary.measuredCycles.length === 0 && mileageSummary.pendingPartialFills === 0) ? (
            <p className="text-xs text-slate-500 py-5 text-center bg-[#F8FAF8] rounded-xl">
              {mileageSummary?.isElectric
                ? 'Record at least two 100% full charges to view measured km/kWh history.'
                : 'Add at least two full-tank entries to view measured mileage intervals.'}
            </p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
              {mileageSummary.pendingPartialFills > 0 && (
                <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-amber-900">
                      {mileageSummary.pendingPartialFills} partial{' '}
                      {mileageSummary.isElectric ? 'charge(s)' : 'fill(s)'} pending
                    </p>
                    <p className="text-[11px] text-amber-800 tabular-nums">
                      {mileageSummary.pendingPartialUnits} {mileageSummary.unitLabel} accumulated
                      since{' '}
                      {mileageSummary.lastFullTankOdometer !== null
                        ? `${mileageSummary.lastFullTankOdometer.toLocaleString('en-IN')} km`
                        : 'first entry'}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 font-bold shrink-0">
                    <Clock className="w-3.5 h-3.5" />
                    Pending Full Tank
                  </span>
                </div>
              )}

              {mileageSummary.measuredCycles
                .slice()
                .reverse()
                .map((cycle) => (
                  <div
                    key={cycle.logId}
                    className="p-3 rounded-xl border border-[#EEF3F0] bg-[#F8FAF8] flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#173B32]">
                        {formatISTDateLabel(cycle.date)} • Odo{' '}
                        <span className="tabular-nums">
                          {Number(cycle.odometer).toLocaleString('en-IN')} km
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {cycle.distanceKm} km ÷ {cycle.fuelUnits} {mileageSummary.unitLabel} •{' '}
                        {formatINR(cycle.costPerKm)}/km
                        {cycle.stationName ? ` • ${cycle.stationName}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="inline-flex items-center gap-1 text-sm font-black text-[#087F5B] tabular-nums">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {cycle.mileage.toFixed(2)} {cycle.efficiencyLabel}
                      </span>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>

        <div className="luxury-card rounded-2xl border border-[#E3EAE5] bg-white p-4 sm:p-5 space-y-3">
          <h3 className="font-extrabold text-sm text-[#173B32] font-display">
            Station &amp; Rate Comparison
          </h3>
          {stationComparison.length === 0 ? (
            <p className="text-xs text-slate-500 py-5 text-center bg-[#F8FAF8] rounded-xl">
              Station averages appear here once refills or charges are recorded.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-[#E3EAE5] text-slate-500 uppercase text-[11px]">
                  <tr>
                    <th className="py-2 pr-2">Station</th>
                    <th className="py-2 px-2">Visits</th>
                    <th className="py-2 px-2">Avg Rate</th>
                    <th className="py-2 pl-2 text-right">Total Spend</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF3F0]">
                  {stationComparison.map((st) => (
                    <tr key={st.name} className="hover:bg-[#F8FAF8]">
                      <td className="py-2.5 pr-2 font-bold text-[#173B32]">{st.name}</td>
                      <td className="py-2.5 px-2 tabular-nums">{st.fills}</td>
                      <td className="py-2.5 px-2 tabular-nums">
                        {formatINR(st.avgPrice)}/{st.unit}
                      </td>
                      <td className="py-2.5 pl-2 text-right font-black text-[#087F5B] tabular-nums">
                        {formatINR(st.totalSpend)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Previous Refills & EV Charge History */}
      <div className="luxury-card rounded-2xl border border-[#E3EAE5] bg-white overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#EEF3F0] flex items-center justify-between gap-2">
          <h3 className="font-extrabold text-sm text-[#173B32] font-display">
            Previous Refill &amp; Charge History ({visibleLogs.length})
          </h3>
        </div>

        {visibleLogs.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">
            No fuel refills or EV charges recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-[#EEF3F0]">
            {visibleLogs.map((log) => {
              const logVeh = vehMap.get(log.vehicleId);
              const logIsEv = log.fuelType === 'electric';
              const logUnit = getFuelShortUnit(log.fuelType);
              const cycle = measuredCycleByLogId.get(log.id);
              const isBaseline = !cycle && log.isFullTank && baselineFullTankIds.has(log.id);
              const fundingBankName =
                db.bankAccounts?.find((a) => a.id === log.bankAccountId)?.name ||
                (isCashPaymentMethod(log.paymentMethod) ? 'Cash in Hand' : undefined);

              return (
                <div
                  key={log.id}
                  data-testid={`fuel-history-row-${log.id}`}
                  className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-[#F8FAF8] transition"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-extrabold text-[#173B32] text-sm">
                        {logVeh?.name || 'Vehicle'}
                      </span>
                      <span className="font-bold text-[#087F5B] tabular-nums">
                        {log.quantity} {logUnit} @ {formatINRWithDecimals(log.pricePerUnit)}/{logUnit}
                      </span>
                      <span className="text-slate-300">•</span>
                      {cycle ? (
                        <span className="font-extrabold text-emerald-700 tabular-nums">
                          {cycle.mileage.toFixed(2)} {cycle.efficiencyLabel} ({cycle.distanceKm} km)
                        </span>
                      ) : log.isFullTank ? (
                        <span className="font-semibold text-[#173B32]">
                          {isBaseline
                            ? logIsEv
                              ? '100% Charge Baseline'
                              : 'Full Tank Baseline'
                            : logIsEv
                              ? '100% Charge'
                              : 'Full Tank'}
                        </span>
                      ) : (
                        <span className="font-semibold text-amber-700">
                          Partial • Pending Full Tank
                        </span>
                      )}
                    </div>

                    <p className="text-slate-500 tabular-nums">
                      {formatISTDateLabel(log.date)}
                      {log.time ? ` • ${log.time}` : ''} • Odo{' '}
                      {Number(log.odometer).toLocaleString('en-IN')} km
                      {log.stationName ? ` • ${log.stationName}` : ''}
                      {log.stationLocation ? ` (${log.stationLocation})` : ''} •{' '}
                      {log.paymentMethod || 'UPI'}
                      {fundingBankName ? ` (${fundingBankName})` : ''}
                      {log.linkedExpenseId ? ' • Expense Synced' : ' • Mileage Only'}
                    </p>
                    {log.notes && <p className="text-[11px] text-slate-500 italic">{log.notes}</p>}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                    <div className="flex items-center gap-2">
                      <VehicleAttachmentViewerButton url={log.receiptUrl} label="Bill" />
                      <span className="text-base font-black text-[#173B32] tabular-nums">
                        {formatINRWithDecimals(log.totalAmount)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      {canSection('vehicles', 'edit') && (
                        <button
                          type="button"
                          onClick={() => handleEditFuel(log)}
                          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-[#047857] hover:bg-[#F4FBF7] transition"
                          title="Edit fuel log"
                          aria-label={`Edit fuel log ${log.date}`}
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}
                      {canSection('vehicles', 'delete') && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              id: log.id,
                              entityType: 'Vehicle Fuel Log',
                              recordName: `${logVeh?.name || 'Vehicle'} • ${log.quantity} ${logUnit} (${log.date})`,
                              amount: log.totalAmount,
                              balanceImpactNote: log.linkedExpenseId
                                ? 'Deleting reverses the linked TM Cashbook Expense and refunds the bank/cash account.'
                                : undefined,
                            })
                          }
                          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-red-600 hover:bg-red-50 transition"
                          title="Delete fuel log"
                          aria-label={`Delete fuel log ${log.date}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={deleteVehicleFuel}
      />
    </div>
  );
};
