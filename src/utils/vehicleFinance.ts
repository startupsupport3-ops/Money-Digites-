import {
  BankAccount,
  Category,
  ExpenseRecord,
  FamilyFinanceDB,
  VehicleComponentType,
  VehicleDocumentRecord,
  VehicleDocumentType,
  VehicleFuelLog,
  VehicleFuelType,
  VehicleMaintenanceLog,
  VehicleProfile,
  VehicleServiceSchedule,
  VehicleServiceStatus,
  VehicleSettings,
  VehicleTripPurpose,
  VehicleTripRecord,
  VehicleType,
} from '../types/finance';
import { getISTDateString } from './dateIST';
import { isCashPaymentMethod, resolveAccountIdForExpense } from './expenseHelpers';

export const DEFAULT_VEHICLE_MAINTENANCE_CATEGORIES: string[] = [
  'Engine oil change',
  'Oil filter change',
  'Air filter cleaning',
  'Air filter replacement',
  'Tyre replacement',
  'Tyre puncture',
  'Brake pad replacement',
  'Brake servicing',
  'Battery replacement',
  'Chain cleaning and adjustment',
  'Clutch servicing',
  'General servicing',
  'Coolant replacement',
  'Spark plug replacement',
  'Electrical repairs',
  'Suspension repairs',
  'Accident repairs',
  'Washing and cleaning',
  'Other maintenance',
];

export const EMERGENCY_REPAIR_TYPES: string[] = [
  'Roadside repairs',
  'Breakdown expenses',
  'Towing charges',
  'Emergency puncture repairs',
  'Accident repairs',
  'Other unexpected costs',
];

export const VEHICLE_TRIP_PURPOSES: { value: VehicleTripPurpose; label: string }[] = [
  { value: 'office', label: 'Office' },
  { value: 'personal', label: 'Personal' },
  { value: 'family', label: 'Family' },
  { value: 'business', label: 'Business' },
  { value: 'shopping', label: 'Shopping' },
  { value: 'other', label: 'Other' },
];

export const VEHICLE_COMPONENT_LABELS: Record<VehicleComponentType, string> = {
  tyre: 'Tyre Replacement / Rotation',
  battery: 'Battery Health & Replacement',
  chain_sprocket: 'Chain & Sprocket Kit',
  brake_pad: 'Brake Pads / Shoes',
  air_filter: 'Air Filter',
  clutch: 'Clutch Plates / Cable',
  other: 'Other Component',
};

export const VEHICLE_DOCUMENT_LABELS: Record<VehicleDocumentType, string> = {
  rc: 'RC (Registration Certificate)',
  insurance: 'Vehicle Insurance',
  puc: 'PUC (Pollution Certificate)',
  driving_licence: 'Driving Licence',
  purchase: 'Purchase Invoice / Tax Receipt',
  warranty: 'Warranty Certificate',
  service: 'Service Records / Booklet',
  other: 'Other Vehicle Document',
};

export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = {
  motorcycle: 'Motorcycle / Bike',
  scooter: 'Scooter',
  car: 'Car / SUV',
  other: 'Other Vehicle',
};

export const VEHICLE_FUEL_LABELS: Record<VehicleFuelType, string> = {
  petrol: 'Petrol',
  diesel: 'Diesel',
  electric: 'Electric (EV)',
  cng: 'CNG',
  hybrid: 'Hybrid',
};

export const DEFAULT_VEHICLE_SETTINGS: Required<VehicleSettings> = {
  customMaintenanceCategories: [],
  soundAlertsEnabled: true,
  browserAlertsEnabled: true,
  runningCostIncludeFuel: true,
  runningCostIncludeMaintenance: true,
  runningCostIncludeEmergency: true,
  runningCostIncludeComponents: true,
  runningCostIncludeDocuments: true,
  notificationStates: {},
  lastFuelPricesByKey: {},
};

function sanitizeFuelPriceMap(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const num = Number(v);
    if (k && Number.isFinite(num) && num > 0) {
      out[k] = Math.round(num * 100) / 100;
    }
  }
  return out;
}

export function getMergedVehicleSettings(db?: FamilyFinanceDB | null): Required<VehicleSettings> {
  const vs = db?.settings?.vehicleSettings;
  return {
    customMaintenanceCategories: Array.isArray(vs?.customMaintenanceCategories)
      ? vs!.customMaintenanceCategories
      : [],
    soundAlertsEnabled: vs?.soundAlertsEnabled ?? true,
    browserAlertsEnabled: vs?.browserAlertsEnabled ?? true,
    runningCostIncludeFuel: vs?.runningCostIncludeFuel ?? true,
    runningCostIncludeMaintenance: vs?.runningCostIncludeMaintenance ?? true,
    runningCostIncludeEmergency: vs?.runningCostIncludeEmergency ?? true,
    runningCostIncludeComponents: vs?.runningCostIncludeComponents ?? true,
    runningCostIncludeDocuments: vs?.runningCostIncludeDocuments ?? true,
    notificationStates: vs?.notificationStates ? { ...vs.notificationStates } : {},
    lastFuelPricesByKey: sanitizeFuelPriceMap(vs?.lastFuelPricesByKey),
  };
}

export function getAllMaintenanceCategories(db?: FamilyFinanceDB | null): string[] {
  const custom = getMergedVehicleSettings(db).customMaintenanceCategories;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...DEFAULT_VEHICLE_MAINTENANCE_CATEGORIES, ...custom]) {
    const cleaned = String(item || '').trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

export function addDaysToISTDate(dateStr: string, deltaDays: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function diffDaysIST(fromDateStr: string, toDateStr: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDateStr) || !/^\d{4}-\d{2}-\d{2}$/.test(toDateStr)) {
    return 0;
  }
  const [y1, m1, d1] = fromDateStr.split('-').map(Number);
  const [y2, m2, d2] = toDateStr.split('-').map(Number);
  const utc1 = Date.UTC(y1, m1 - 1, d1);
  const utc2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((utc2 - utc1) / 86_400_000);
}

export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Resolves the appropriate household expense category for a vehicle expenditure
 * without forcing schema migrations on existing categories.
 */
export function resolveExpenseCategoryForVehicle(
  categories: Category[],
  sourceType: 'fuel' | 'maintenance' | 'document',
  vehicleType?: VehicleType,
  labelHint?: string
): { categoryId: string; categoryName: string } {
  const list = Array.isArray(categories) ? categories : [];
  if (sourceType === 'fuel') {
    const petrolCat =
      list.find((c) => c.id === 'cat-petrol') ||
      list.find((c) => /petrol|fuel|diesel|ev charg/i.test(c.name)) ||
      list.find((c) => c.id === 'cat-transport' || /transport/i.test(c.name));
    if (petrolCat) return { categoryId: petrolCat.id, categoryName: petrolCat.name };
    return {
      categoryId: 'cat-petrol',
      categoryName: vehicleType === 'car' ? 'Fuel' : 'Petrol',
    };
  }

  const transportCat =
    list.find((c) => c.id === 'cat-transport') ||
    list.find((c) => /transport|vehicle/i.test(c.name)) ||
    list.find((c) => c.id === 'cat-other-expense');

  if (transportCat) {
    return { categoryId: transportCat.id, categoryName: transportCat.name };
  }

  return {
    categoryId: 'cat-transport',
    categoryName: labelHint || 'Transport',
  };
}

export function buildVehicleLinkedExpenseId(
  sourceType: 'fuel' | 'maintenance' | 'document',
  sourceId: string
): string {
  const cleaned = String(sourceId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 96);
  return `exp-veh-${sourceType}-${cleaned}`;
}

export function normalizeVehiclePaymentMethod(
  rawMethod: string | undefined,
  bankAccounts: BankAccount[],
  preferredBankAccountId?: string
): { paymentMethod: string; bankAccountId: string } {
  const trimmed = String(rawMethod || '').trim();
  const method = isCashPaymentMethod(trimmed) ? 'Cash' : trimmed || 'UPI';
  const bankAccountId = resolveAccountIdForExpense(bankAccounts, method, preferredBankAccountId);
  return { paymentMethod: method, bankAccountId };
}

// --- ODOMETER VALIDATION & STATS ---

export function computeHighestRecordedOdometer(
  vehicle: VehicleProfile,
  trips: VehicleTripRecord[],
  fuelLogs: VehicleFuelLog[],
  maintenanceLogs: VehicleMaintenanceLog[]
): number {
  let highest = Number(vehicle.initialOdometer || 0);
  for (const t of trips) {
    if (t.vehicleId !== vehicle.id) continue;
    if (typeof t.endOdometer === 'number' && Number.isFinite(t.endOdometer)) {
      highest = Math.max(highest, t.endOdometer);
    }
  }
  for (const f of fuelLogs) {
    if (f.vehicleId !== vehicle.id) continue;
    if (Number.isFinite(f.odometer)) highest = Math.max(highest, f.odometer);
  }
  for (const m of maintenanceLogs) {
    if (m.vehicleId !== vehicle.id) continue;
    if (Number.isFinite(m.odometer)) highest = Math.max(highest, m.odometer);
  }
  return Math.max(highest, Number(vehicle.currentOdometer || 0));
}

export function summarizeVehicleTrips(
  vehicleId: string | 'all',
  trips: VehicleTripRecord[],
  fromDate?: string,
  toDate?: string
): {
  totalKm: number;
  tripCount: number;
  byPurpose: Record<VehicleTripPurpose, number>;
  dailyTotals: Array<{ date: string; totalKm: number; tripCount: number }>;
} {
  const filtered = (trips || []).filter((t) => {
    if (vehicleId !== 'all' && t.vehicleId !== vehicleId) return false;
    if (fromDate && t.date < fromDate) return false;
    if (toDate && t.date > toDate) return false;
    return true;
  });

  const byPurpose: Record<VehicleTripPurpose, number> = {
    office: 0,
    personal: 0,
    family: 0,
    business: 0,
    shopping: 0,
    other: 0,
  };
  const dailyMap = new Map<string, { totalKm: number; tripCount: number }>();
  let totalKm = 0;

  for (const t of filtered) {
    const km = Math.max(0, Number(t.distanceKm || 0));
    totalKm += km;
    const purpose = byPurpose[t.purpose] !== undefined ? t.purpose : 'other';
    byPurpose[purpose] += km;
    const existing = dailyMap.get(t.date) || { totalKm: 0, tripCount: 0 };
    existing.totalKm += km;
    existing.tripCount += 1;
    dailyMap.set(t.date, existing);
  }

  const dailyTotals = Array.from(dailyMap.entries())
    .map(([date, v]) => ({
      date,
      totalKm: Math.round(v.totalKm * 100) / 100,
      tripCount: v.tripCount,
    }))
    .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));

  return {
    totalKm: Math.round(totalKm * 100) / 100,
    tripCount: filtered.length,
    byPurpose,
    dailyTotals,
  };
}

// --- FULL-TANK-TO-FULL-TANK MILEAGE ENGINE ---

export interface FuelCycleMeasurement {
  logId: string;
  date: string;
  odometer: number;
  distanceKm: number;
  fuelUnits: number;
  totalCost: number;
  mileage: number; // km per litre or km per kWh
  costPerKm: number;
  efficiencyLabel: 'km/L' | 'km/kWh';
  accuracy: 'measured';
  stationName?: string;
}

export interface FuelStationStat {
  stationName: string;
  fillCount: number;
  totalUnits: number;
  totalSpend: number;
  avgPricePerUnit: number;
  minPricePerUnit: number;
  maxPricePerUnit: number;
}

export interface VehicleMileageSummary {
  vehicleId: string;
  fuelType: VehicleFuelType;
  isElectric: boolean;
  unitLabel: 'L' | 'kWh';
  efficiencyLabel: 'km/L' | 'km/kWh';
  fillCount: number;
  totalUnits: number;
  totalFuelSpend: number;
  avgPricePerUnit: number;
  measuredCycles: FuelCycleMeasurement[];
  lastRecordedMileage: number | null;
  previousRecordedMileage: number | null;
  mileageDelta: number | null; // positive = improved, negative = dropped
  overallMeasuredMileage: number | null;
  monthlyMeasuredMileage: number | null;
  estimatedOverallMileage: number | null;
  estimatedStatusLabel: 'Measured (Full-to-Full)' | 'Pending Full Tank' | 'Insufficient Data';
  pendingPartialUnits: number;
  pendingPartialFills: number;
  lastFullTankOdometer: number | null;
  stationComparison: FuelStationStat[];
}

export function sortFuelLogsChronologically(logs: VehicleFuelLog[]): VehicleFuelLog[] {
  return [...logs].sort((a, b) => {
    if (a.odometer !== b.odometer) return a.odometer - b.odometer;
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    const ta = a.time || '00:00';
    const tb = b.time || '00:00';
    if (ta !== tb) return ta.localeCompare(tb);
    return a.id.localeCompare(b.id);
  });
}

export function computeVehicleMileageSummary(
  vehicle: VehicleProfile,
  allFuelLogs: VehicleFuelLog[],
  targetMonthKey?: string
): VehicleMileageSummary {
  const logs = sortFuelLogsChronologically(
    (allFuelLogs || []).filter((l) => l.vehicleId === vehicle.id)
  );
  const isElectric = vehicle.fuelType === 'electric';
  const unitLabel: 'L' | 'kWh' = isElectric ? 'kWh' : 'L';
  const efficiencyLabel: 'km/L' | 'km/kWh' = isElectric ? 'km/kWh' : 'km/L';

  let totalUnits = 0;
  let totalFuelSpend = 0;

  let lastFullTank: VehicleFuelLog | null = null;
  let pendingPartialUnits = 0;
  let pendingPartialCost = 0;
  let pendingPartialFills = 0;
  const measuredCycles: FuelCycleMeasurement[] = [];

  const stationMap = new Map<
    string,
    { fillCount: number; totalUnits: number; totalSpend: number; minPrice: number; maxPrice: number }
  >();

  for (const log of logs) {
    const qty = Math.max(0, Number(log.quantity || 0));
    const cost = Math.max(0, Number(log.totalAmount || qty * Number(log.pricePerUnit || 0)));
    const price = qty > 0 ? cost / qty : Number(log.pricePerUnit || 0);
    totalUnits += qty;
    totalFuelSpend += cost;

    const stKey = (log.stationName || '').trim() || 'Unspecified Station';
    const st = stationMap.get(stKey) || {
      fillCount: 0,
      totalUnits: 0,
      totalSpend: 0,
      minPrice: price > 0 ? price : Infinity,
      maxPrice: 0,
    };
    st.fillCount += 1;
    st.totalUnits += qty;
    st.totalSpend += cost;
    if (price > 0) {
      st.minPrice = Math.min(st.minPrice, price);
      st.maxPrice = Math.max(st.maxPrice, price);
    }
    stationMap.set(stKey, st);

    if (log.isFullTank) {
      if (lastFullTank) {
        const dist = Number(log.odometer || 0) - Number(lastFullTank.odometer || 0);
        const cycleUnits = pendingPartialUnits + qty;
        const cycleCost = pendingPartialCost + cost;
        if (dist > 0 && cycleUnits > 0) {
          measuredCycles.push({
            logId: log.id,
            date: log.date,
            odometer: log.odometer,
            distanceKm: Math.round(dist * 100) / 100,
            fuelUnits: Math.round(cycleUnits * 1000) / 1000,
            totalCost: Math.round(cycleCost * 100) / 100,
            mileage: Math.round((dist / cycleUnits) * 100) / 100,
            costPerKm: Math.round((cycleCost / dist) * 100) / 100,
            efficiencyLabel,
            accuracy: 'measured',
            stationName: log.stationName,
          });
        }
      }
      lastFullTank = log;
      pendingPartialUnits = 0;
      pendingPartialCost = 0;
      pendingPartialFills = 0;
    } else if (lastFullTank) {
      pendingPartialUnits += qty;
      pendingPartialCost += cost;
      pendingPartialFills += 1;
    } else {
      pendingPartialUnits += qty;
      pendingPartialCost += cost;
      pendingPartialFills += 1;
    }
  }

  const totalMeasuredDist = measuredCycles.reduce((s, c) => s + c.distanceKm, 0);
  const totalMeasuredUnits = measuredCycles.reduce((s, c) => s + c.fuelUnits, 0);
  const overallMeasuredMileage =
    totalMeasuredDist > 0 && totalMeasuredUnits > 0
      ? Math.round((totalMeasuredDist / totalMeasuredUnits) * 100) / 100
      : null;

  const lastCycle = measuredCycles.length > 0 ? measuredCycles[measuredCycles.length - 1] : null;
  const prevCycle = measuredCycles.length > 1 ? measuredCycles[measuredCycles.length - 2] : null;
  const lastRecordedMileage = lastCycle ? lastCycle.mileage : null;
  const previousRecordedMileage = prevCycle ? prevCycle.mileage : null;
  const mileageDelta =
    lastRecordedMileage !== null && previousRecordedMileage !== null
      ? Math.round((lastRecordedMileage - previousRecordedMileage) * 100) / 100
      : null;

  let monthlyMeasuredMileage: number | null = null;
  if (targetMonthKey) {
    const monthCycles = measuredCycles.filter((c) => c.date.startsWith(targetMonthKey));
    const mDist = monthCycles.reduce((s, c) => s + c.distanceKm, 0);
    const mUnits = monthCycles.reduce((s, c) => s + c.fuelUnits, 0);
    if (mDist > 0 && mUnits > 0) {
      monthlyMeasuredMileage = Math.round((mDist / mUnits) * 100) / 100;
    }
  }

  // Fallback rough estimate strictly labeled when user hasn't completed 2 full tanks yet
  let estimatedOverallMileage: number | null = null;
  if (overallMeasuredMileage === null && logs.length >= 2) {
    const firstOdo = logs[0].odometer;
    const lastOdo = logs[logs.length - 1].odometer;
    const estUnits = totalUnits - logs[logs.length - 1].quantity;
    if (lastOdo > firstOdo && estUnits > 0) {
      estimatedOverallMileage = Math.round(((lastOdo - firstOdo) / estUnits) * 100) / 100;
    }
  }

  const stationComparison: FuelStationStat[] = Array.from(stationMap.entries())
    .map(([stationName, s]) => ({
      stationName,
      fillCount: s.fillCount,
      totalUnits: Math.round(s.totalUnits * 100) / 100,
      totalSpend: Math.round(s.totalSpend * 100) / 100,
      avgPricePerUnit: s.totalUnits > 0 ? Math.round((s.totalSpend / s.totalUnits) * 100) / 100 : 0,
      minPricePerUnit: s.minPrice === Infinity ? 0 : Math.round(s.minPrice * 100) / 100,
      maxPricePerUnit: Math.round(s.maxPrice * 100) / 100,
    }))
    .sort((a, b) => b.fillCount - a.fillCount || a.avgPricePerUnit - b.avgPricePerUnit);

  return {
    vehicleId: vehicle.id,
    fuelType: vehicle.fuelType,
    isElectric,
    unitLabel,
    efficiencyLabel,
    fillCount: logs.length,
    totalUnits: Math.round(totalUnits * 100) / 100,
    totalFuelSpend: Math.round(totalFuelSpend * 100) / 100,
    avgPricePerUnit: totalUnits > 0 ? Math.round((totalFuelSpend / totalUnits) * 100) / 100 : 0,
    measuredCycles,
    lastRecordedMileage,
    previousRecordedMileage,
    mileageDelta,
    overallMeasuredMileage,
    monthlyMeasuredMileage,
    estimatedOverallMileage,
    estimatedStatusLabel:
      measuredCycles.length > 0
        ? 'Measured (Full-to-Full)'
        : logs.length > 0
          ? 'Pending Full Tank'
          : 'Insufficient Data',
    pendingPartialUnits: Math.round(pendingPartialUnits * 100) / 100,
    pendingPartialFills,
    lastFullTankOdometer: lastFullTank ? lastFullTank.odometer : null,
    stationComparison,
  };
}

// --- SERVICE SCHEDULER & DUE STATUS ENGINE ---

export interface EvaluatedServiceSchedule {
  schedule: VehicleServiceSchedule;
  vehicleName: string;
  dueOdometer: number | null;
  dueDate: string | null;
  remainingKm: number | null;
  remainingDays: number | null;
  status: VehicleServiceStatus;
  isSnoozed: boolean;
  urgencyRank: number;
  statusMessage: string;
}

export function evaluateServiceSchedule(
  schedule: VehicleServiceSchedule,
  vehicle: VehicleProfile | undefined,
  todayIST: string = getISTDateString()
): EvaluatedServiceSchedule {
  const currentOdo = Number(vehicle?.currentOdometer || 0);
  const dueOdometer =
    typeof schedule.nextDueOdometer === 'number' && Number.isFinite(schedule.nextDueOdometer)
      ? schedule.nextDueOdometer
      : typeof schedule.lastDoneOdometer === 'number' && typeof schedule.intervalKm === 'number'
        ? schedule.lastDoneOdometer + schedule.intervalKm
        : null;

  const dueDate =
    schedule.nextDueDate && /^\d{4}-\d{2}-\d{2}$/.test(schedule.nextDueDate)
      ? schedule.nextDueDate
      : schedule.lastDoneDate && typeof schedule.intervalDays === 'number' && schedule.intervalDays > 0
        ? addDaysToISTDate(schedule.lastDoneDate, schedule.intervalDays)
        : null;

  const remainingKm =
    dueOdometer !== null ? Math.round((dueOdometer - currentOdo) * 10) / 10 : null;
  const remainingDays = dueDate !== null ? diffDaysIST(todayIST, dueDate) : null;

  const snoozedByDate =
    Boolean(schedule.snoozedUntilDate && schedule.snoozedUntilDate > todayIST);
  const snoozedByOdo =
    typeof schedule.snoozedUntilOdometer === 'number' && currentOdo < schedule.snoozedUntilOdometer;
  const isSnoozed = snoozedByDate || snoozedByOdo;

  const maxAdvKm =
    Array.isArray(schedule.advanceKmAlerts) && schedule.advanceKmAlerts.length > 0
      ? Math.max(...schedule.advanceKmAlerts)
      : 500;
  const maxAdvDays =
    Array.isArray(schedule.advanceDayAlerts) && schedule.advanceDayAlerts.length > 0
      ? Math.max(...schedule.advanceDayAlerts)
      : 15;

  const checkKm = schedule.triggerMode === 'km' || schedule.triggerMode === 'whichever_first';
  const checkDate = schedule.triggerMode === 'date' || schedule.triggerMode === 'whichever_first';

  const kmOverdue = checkKm && remainingKm !== null && remainingKm < 0;
  const dateOverdue = checkDate && remainingDays !== null && remainingDays < 0;
  const kmDue = checkKm && remainingKm !== null && remainingKm === 0;
  const dateDue = checkDate && remainingDays !== null && remainingDays === 0;
  const kmSoon = checkKm && remainingKm !== null && remainingKm > 0 && remainingKm <= maxAdvKm;
  const dateSoon = checkDate && remainingDays !== null && remainingDays > 0 && remainingDays <= maxAdvDays;

  let status: VehicleServiceStatus = 'upcoming';
  if (!schedule.active) {
    status = 'completed';
  } else if (!isSnoozed) {
    if (kmOverdue || dateOverdue) status = 'overdue';
    else if (kmDue || dateDue) status = 'due';
    else if (kmSoon || dateSoon) status = 'due_soon';
    else status = 'upcoming';
  }

  const urgencyRank =
    status === 'overdue'
      ? 4
      : status === 'due'
        ? 3
        : status === 'due_soon'
          ? 2
          : status === 'upcoming'
            ? 1
            : 0;

  const parts: string[] = [];
  if (remainingKm !== null && checkKm) {
    parts.push(
      remainingKm < 0
        ? `Overdue by ${Math.abs(remainingKm).toLocaleString('en-IN')} km`
        : remainingKm === 0
          ? 'Due at current odometer'
          : `${remainingKm.toLocaleString('en-IN')} km left`
    );
  }
  if (remainingDays !== null && checkDate) {
    parts.push(
      remainingDays < 0
        ? `Overdue by ${Math.abs(remainingDays)} day(s)`
        : remainingDays === 0
          ? 'Due today'
          : `${remainingDays} day(s) left (${dueDate})`
    );
  }

  return {
    schedule,
    vehicleName: vehicle?.name || 'Vehicle',
    dueOdometer,
    dueDate,
    remainingKm,
    remainingDays,
    status,
    isSnoozed,
    urgencyRank,
    statusMessage: parts.join(' • ') || 'Scheduled',
  };
}

// --- DOCUMENT EXPIRY EVALUATOR ---

export type VehicleDocExpiryStatus = 'valid' | 'expiring_soon' | 'expired' | 'no_expiry';

export interface EvaluatedVehicleDocument {
  document: VehicleDocumentRecord;
  vehicleName: string;
  daysRemaining: number | null;
  status: VehicleDocExpiryStatus;
  matchedThreshold: number | null;
}

export function evaluateVehicleDocument(
  doc: VehicleDocumentRecord,
  vehicle: VehicleProfile | undefined,
  todayIST: string = getISTDateString()
): EvaluatedVehicleDocument {
  if (!doc.expiryDate || !/^\d{4}-\d{2}-\d{2}$/.test(doc.expiryDate)) {
    return {
      document: doc,
      vehicleName: vehicle?.name || 'Vehicle',
      daysRemaining: null,
      status: 'no_expiry',
      matchedThreshold: null,
    };
  }
  const daysRemaining = diffDaysIST(todayIST, doc.expiryDate);
  const thresholds =
    Array.isArray(doc.alertDaysBefore) && doc.alertDaysBefore.length > 0
      ? [...doc.alertDaysBefore].sort((a, b) => a - b)
      : [1, 7, 15, 30];
  const maxThresh = Math.max(...thresholds);

  let status: VehicleDocExpiryStatus = 'valid';
  let matchedThreshold: number | null = null;
  if (daysRemaining < 0) {
    status = 'expired';
    matchedThreshold = 0;
  } else if (daysRemaining <= maxThresh) {
    status = 'expiring_soon';
    matchedThreshold = thresholds.find((t) => daysRemaining <= t) ?? maxThresh;
  }

  return {
    document: doc,
    vehicleName: vehicle?.name || 'Vehicle',
    daysRemaining,
    status,
    matchedThreshold,
  };
}

// --- VEHICLE ALERT CENTER AGGREGATOR ---

export interface VehicleAlertItem {
  id: string;
  cycleKey: string;
  kind: 'service' | 'document';
  vehicleId: string;
  vehicleName: string;
  title: string;
  message: string;
  severity: 'danger' | 'warning' | 'info';
  statusLabel: string;
  dueDate?: string;
  dueOdometer?: number;
  read: boolean;
  dismissed: boolean;
  snoozed: boolean;
}

export function collectVehicleAlerts(
  db: FamilyFinanceDB | null | undefined,
  todayIST: string = getISTDateString()
): VehicleAlertItem[] {
  if (!db) return [];
  const vehicles = db.vehicles || [];
  const vMap = new Map(vehicles.map((v) => [v.id, v]));
  const states = getMergedVehicleSettings(db).notificationStates;
  const alerts: VehicleAlertItem[] = [];

  for (const sched of db.vehicleServiceSchedules || []) {
    if (!sched.active) continue;
    const vehicle = vMap.get(sched.vehicleId);
    if (vehicle?.status === 'sold') continue;
    const ev = evaluateServiceSchedule(sched, vehicle, todayIST);
    if (ev.status === 'due_soon' || ev.status === 'due' || ev.status === 'overdue') {
      const cycleKey = `veh-svc:${sched.id}:${ev.status}:${ev.dueDate || ev.dueOdometer || 'na'}`;
      const st = states[cycleKey];
      const snoozed = Boolean(st?.snoozedUntilDate && st.snoozedUntilDate > todayIST) || ev.isSnoozed;
      alerts.push({
        id: `alt-svc-${sched.id}`,
        cycleKey,
        kind: 'service',
        vehicleId: sched.vehicleId,
        vehicleName: ev.vehicleName,
        title: `${ev.vehicleName}: ${sched.itemName}`,
        message: ev.statusMessage,
        severity: ev.status === 'overdue' || ev.status === 'due' ? 'danger' : 'warning',
        statusLabel:
          ev.status === 'overdue' ? 'Overdue' : ev.status === 'due' ? 'Due Now' : 'Due Soon',
        dueDate: ev.dueDate || undefined,
        dueOdometer: ev.dueOdometer ?? undefined,
        read: Boolean(st?.readAt),
        dismissed: Boolean(st?.dismissedAt),
        snoozed,
      });
    }
  }

  for (const d of db.vehicleDocuments || []) {
    const vehicle = vMap.get(d.vehicleId);
    if (vehicle?.status === 'sold') continue;
    const ev = evaluateVehicleDocument(d, vehicle, todayIST);
    if (ev.status === 'expired' || ev.status === 'expiring_soon') {
      const cycleKey = `veh-doc:${d.id}:${ev.status}:${d.expiryDate || 'na'}`;
      const st = states[cycleKey];
      const snoozed = Boolean(st?.snoozedUntilDate && st.snoozedUntilDate > todayIST);
      const docLabel = d.title || VEHICLE_DOCUMENT_LABELS[d.documentType];
      alerts.push({
        id: `alt-doc-${d.id}`,
        cycleKey,
        kind: 'document',
        vehicleId: d.vehicleId,
        vehicleName: ev.vehicleName,
        title: `${ev.vehicleName}: ${docLabel}`,
        message:
          ev.status === 'expired'
            ? `Expired ${Math.abs(ev.daysRemaining || 0)} day(s) ago (${d.expiryDate})`
            : ev.daysRemaining === 0
              ? `Expires today (${d.expiryDate})`
              : `Expires in ${ev.daysRemaining} day(s) (${d.expiryDate})`,
        severity: ev.status === 'expired' || (ev.daysRemaining ?? 99) <= 7 ? 'danger' : 'warning',
        statusLabel: ev.status === 'expired' ? 'Expired' : 'Expiring Soon',
        dueDate: d.expiryDate,
        read: Boolean(st?.readAt),
        dismissed: Boolean(st?.dismissedAt),
        snoozed,
      });
    }
  }

  return alerts.sort((a, b) => {
    const sevOrder = { danger: 3, warning: 2, info: 1 };
    return sevOrder[b.severity] - sevOrder[a.severity];
  });
}

// --- VEHICLE CALENDAR ENGINE ---

export type VehicleCalendarCategory =
  | 'driving'
  | 'fuel'
  | 'maintenance'
  | 'service_due'
  | 'doc_expiry';

export interface VehicleCalendarDayEvent {
  id: string;
  date: string;
  category: VehicleCalendarCategory;
  vehicleId: string;
  vehicleName: string;
  title: string;
  subtitle: string;
  amount?: number;
  distanceKm?: number;
}

export function buildVehicleCalendarEventsMap(
  db: FamilyFinanceDB | null | undefined,
  options?: {
    vehicleId?: string | 'all';
    categories?: VehicleCalendarCategory[];
    todayIST?: string;
  }
): Map<string, VehicleCalendarDayEvent[]> {
  const map = new Map<string, VehicleCalendarDayEvent[]>();
  if (!db) return map;
  const vFilter = options?.vehicleId || 'all';
  const catFilter = options?.categories ? new Set(options.categories) : null;
  const todayIST = options?.todayIST || getISTDateString();
  const vMap = new Map((db.vehicles || []).map((v) => [v.id, v]));

  const pushEvent = (ev: VehicleCalendarDayEvent) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ev.date)) return;
    if (vFilter !== 'all' && ev.vehicleId !== vFilter) return;
    if (catFilter && !catFilter.has(ev.category)) return;
    const list = map.get(ev.date) || [];
    list.push(ev);
    map.set(ev.date, list);
  };

  for (const t of db.vehicleTrips || []) {
    const v = vMap.get(t.vehicleId);
    pushEvent({
      id: `cal-tr-${t.id}`,
      date: t.date,
      category: 'driving',
      vehicleId: t.vehicleId,
      vehicleName: v?.name || 'Vehicle',
      title: `Drove ${t.distanceKm} km (${t.purpose})`,
      subtitle: t.notes || (t.entryMethod === 'gps' ? 'GPS trip' : 'Daily KM log'),
      distanceKm: t.distanceKm,
    });
  }

  for (const f of db.vehicleFuelLogs || []) {
    const v = vMap.get(f.vehicleId);
    const unit = f.fuelType === 'electric' ? 'kWh' : 'L';
    pushEvent({
      id: `cal-fl-${f.id}`,
      date: f.date,
      category: 'fuel',
      vehicleId: f.vehicleId,
      vehicleName: v?.name || 'Vehicle',
      title: `${VEHICLE_FUEL_LABELS[f.fuelType]}: ${f.quantity} ${unit} • ₹${Math.round(f.totalAmount)}`,
      subtitle: `${f.isFullTank ? 'Full Tank' : 'Partial Fill'}${f.stationName ? ` • ${f.stationName}` : ''}`,
      amount: f.totalAmount,
    });
  }

  for (const m of db.vehicleMaintenanceLogs || []) {
    const v = vMap.get(m.vehicleId);
    pushEvent({
      id: `cal-mt-${m.id}`,
      date: m.date,
      category: 'maintenance',
      vehicleId: m.vehicleId,
      vehicleName: v?.name || 'Vehicle',
      title: `${m.logKind === 'emergency' ? 'Emergency Repair' : m.logKind === 'component' ? 'Component' : 'Service'}: ₹${Math.round(m.totalCost)}`,
      subtitle: m.categories.join(', ') || m.workshopName || 'Workshop visit',
      amount: m.totalCost,
    });
  }

  for (const s of db.vehicleServiceSchedules || []) {
    if (!s.active) continue;
    const v = vMap.get(s.vehicleId);
    const ev = evaluateServiceSchedule(s, v, todayIST);
    if (ev.dueDate) {
      pushEvent({
        id: `cal-sd-${s.id}`,
        date: ev.dueDate,
        category: 'service_due',
        vehicleId: s.vehicleId,
        vehicleName: ev.vehicleName,
        title: `Service Due: ${s.itemName}`,
        subtitle: ev.statusMessage,
      });
    } else if (ev.status === 'overdue' || ev.status === 'due') {
      pushEvent({
        id: `cal-sd-${s.id}`,
        date: todayIST,
        category: 'service_due',
        vehicleId: s.vehicleId,
        vehicleName: ev.vehicleName,
        title: `Service ${ev.status === 'overdue' ? 'Overdue' : 'Due'}: ${s.itemName}`,
        subtitle: ev.statusMessage,
      });
    }
  }

  for (const d of db.vehicleDocuments || []) {
    if (!d.expiryDate) continue;
    const v = vMap.get(d.vehicleId);
    pushEvent({
      id: `cal-dc-${d.id}`,
      date: d.expiryDate,
      category: 'doc_expiry',
      vehicleId: d.vehicleId,
      vehicleName: v?.name || 'Vehicle',
      title: `Expiry: ${d.title || VEHICLE_DOCUMENT_LABELS[d.documentType]}`,
      subtitle: d.documentNumber ? `Doc #: ${d.documentNumber}` : VEHICLE_DOCUMENT_LABELS[d.documentType],
      amount: d.feeAmount,
    });
  }

  return map;
}

// --- RUNNING COST PER KM & VEHICLE COMPARISON ENGINE ---

export interface RunningCostBreakdown {
  vehicleId: string;
  vehicleName: string;
  vehicleType: VehicleType;
  fuelType: VehicleFuelType;
  distanceKm: number;
  fuelCost: number;
  maintenanceCost: number;
  emergencyCost: number;
  componentCost: number;
  documentCost: number;
  totalOperatingCost: number;
  costPerKm: number | null;
  purchasePrice: number;
  salePrice: number;
  measuredMileage: number | null;
  efficiencyLabel: 'km/L' | 'km/kWh';
}

export interface RunningCostInclusionFlags {
  includeFuel?: boolean;
  includeMaintenance?: boolean;
  includeEmergency?: boolean;
  includeComponents?: boolean;
  includeDocuments?: boolean;
}

export function computeVehicleRunningCost(
  vehicle: VehicleProfile,
  db: FamilyFinanceDB,
  options?: {
    fromDate?: string;
    toDate?: string;
    include?: RunningCostInclusionFlags;
  }
): RunningCostBreakdown {
  const fromDate = options?.fromDate;
  const toDate = options?.toDate;
  const settings = getMergedVehicleSettings(db);
  const incFuel = options?.include?.includeFuel ?? settings.runningCostIncludeFuel;
  const incMaint = options?.include?.includeMaintenance ?? settings.runningCostIncludeMaintenance;
  const incEmerg = options?.include?.includeEmergency ?? settings.runningCostIncludeEmergency;
  const incComp = options?.include?.includeComponents ?? settings.runningCostIncludeComponents;
  const incDocs = options?.include?.includeDocuments ?? settings.runningCostIncludeDocuments;

  const inRange = (dt?: string) => {
    if (!dt) return !fromDate && !toDate;
    if (fromDate && dt < fromDate) return false;
    if (toDate && dt > toDate) return false;
    return true;
  };

  const trips = (db.vehicleTrips || []).filter((t) => t.vehicleId === vehicle.id && inRange(t.date));
  const fuelLogs = (db.vehicleFuelLogs || []).filter((f) => f.vehicleId === vehicle.id && inRange(f.date));
  const maintLogs = (db.vehicleMaintenanceLogs || []).filter(
    (m) => m.vehicleId === vehicle.id && inRange(m.date)
  );
  const docLogs = (db.vehicleDocuments || []).filter((d) => {
    if (d.vehicleId !== vehicle.id) return false;
    const feeDate = d.issueDate || (d.updatedAt ? d.updatedAt.slice(0, 10) : '');
    return inRange(feeDate);
  });

  // Distance calculation avoids double counting trips + odometers while handling either data entry style
  const tripDistance = trips.reduce((s, t) => s + Math.max(0, Number(t.distanceKm || 0)), 0);
  const odoReadings: number[] = [];
  for (const t of trips) {
    if (typeof t.startOdometer === 'number') odoReadings.push(t.startOdometer);
    if (typeof t.endOdometer === 'number') odoReadings.push(t.endOdometer);
  }
  for (const f of fuelLogs) {
    if (Number.isFinite(f.odometer)) odoReadings.push(f.odometer);
  }
  for (const m of maintLogs) {
    if (Number.isFinite(m.odometer)) odoReadings.push(m.odometer);
  }
  const odoSpan =
    odoReadings.length >= 2 ? Math.max(0, Math.max(...odoReadings) - Math.min(...odoReadings)) : 0;
  const lifetimeSpan =
    !fromDate && !toDate
      ? Math.max(0, Number(vehicle.currentOdometer || 0) - Number(vehicle.initialOdometer || 0))
      : 0;
  const distanceKm = Math.round(Math.max(tripDistance, odoSpan, lifetimeSpan) * 100) / 100;

  const fuelCost = incFuel
    ? fuelLogs.reduce((s, f) => s + Math.max(0, Number(f.totalAmount || 0)), 0)
    : 0;
  const maintenanceCost = incMaint
    ? maintLogs
        .filter((m) => m.logKind === 'regular' || m.logKind === 'make_service')
        .reduce((s, m) => s + Math.max(0, Number(m.totalCost || 0)), 0)
    : 0;
  const emergencyCost = incEmerg
    ? maintLogs
        .filter((m) => m.logKind === 'emergency')
        .reduce((s, m) => s + Math.max(0, Number(m.totalCost || 0)), 0)
    : 0;
  const componentCost = incComp
    ? maintLogs
        .filter((m) => m.logKind === 'component')
        .reduce((s, m) => s + Math.max(0, Number(m.totalCost || 0)), 0)
    : 0;
  const documentCost = incDocs
    ? docLogs.reduce((s, d) => s + Math.max(0, Number(d.feeAmount || 0)), 0)
    : 0;

  // Vehicle purchase price is STRICTLY excluded from running cost per km (Section 20)
  const totalOperatingCost =
    Math.round((fuelCost + maintenanceCost + emergencyCost + componentCost + documentCost) * 100) /
    100;
  const costPerKm =
    distanceKm > 0 ? Math.round((totalOperatingCost / distanceKm) * 100) / 100 : null;

  const mileage = computeVehicleMileageSummary(vehicle, db.vehicleFuelLogs || []);

  return {
    vehicleId: vehicle.id,
    vehicleName: vehicle.name,
    vehicleType: vehicle.vehicleType,
    fuelType: vehicle.fuelType,
    distanceKm,
    fuelCost: Math.round(fuelCost * 100) / 100,
    maintenanceCost: Math.round(maintenanceCost * 100) / 100,
    emergencyCost: Math.round(emergencyCost * 100) / 100,
    componentCost: Math.round(componentCost * 100) / 100,
    documentCost: Math.round(documentCost * 100) / 100,
    totalOperatingCost,
    costPerKm,
    purchasePrice: Math.max(0, Number(vehicle.purchasePrice || 0)),
    salePrice: Math.max(0, Number(vehicle.salePrice || 0)),
    measuredMileage: mileage.overallMeasuredMileage,
    efficiencyLabel: mileage.efficiencyLabel,
  };
}

/**
 * Verifies 1-to-1 Kutumba Expense ledger reconciliation for vehicle records
 * without duplicating any transaction.
 */
export function getVehicleLinkedExpenseMap(
  expenses: ExpenseRecord[]
): Map<string, ExpenseRecord> {
  const map = new Map<string, ExpenseRecord>();
  for (const exp of expenses || []) {
    if (exp.vehicleSourceId) {
      map.set(exp.vehicleSourceId, exp);
    }
  }
  return map;
}

export type FuelEntryMethod = 'quantity' | 'amount';

export function formatINRWithDecimals(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return '₹0.00';
  }
  const isNegative = amount < 0;
  const absVal = Math.round(Math.abs(amount) * 100) / 100;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(absVal);
  return `${isNegative ? '-' : ''}₹${formatted}`;
}

export function buildFuelPriceKey(vehicleId: string, fuelType: VehicleFuelType): string {
  return `${vehicleId}:${fuelType}`;
}

export function buildFuelTypeFallbackKey(fuelType: VehicleFuelType): string {
  return `fuel:${fuelType}`;
}

export const DEFAULT_INITIAL_PETROL_PRICE = 110.18;

export interface RememberedFuelPriceResolution {
  price: number | null;
  source: 'saved_vehicle' | 'saved_fuel_type' | 'initial_default' | 'none';
}

/**
 * Reads only saved fuel price preferences or historical logs for this customer account
 * without applying any initial default fallback.
 */
export function getSavedFuelPricePreference(
  db: FamilyFinanceDB | null | undefined,
  vehicleId: string,
  fuelType: VehicleFuelType
): { price: number | null; source: 'saved_vehicle' | 'saved_fuel_type' | 'none' } {
  if (!db) return { price: null, source: 'none' };
  const priceMap = sanitizeFuelPriceMap(db.settings?.vehicleSettings?.lastFuelPricesByKey);

  if (vehicleId) {
    const exactPref = priceMap[buildFuelPriceKey(vehicleId, fuelType)];
    if (Number.isFinite(exactPref) && exactPref > 0) {
      return { price: exactPref, source: 'saved_vehicle' };
    }

    const vehicleLogs = (db.vehicleFuelLogs || []).filter(
      (l) => l.vehicleId === vehicleId && l.fuelType === fuelType && Number(l.pricePerUnit || 0) > 0
    );
    if (vehicleLogs.length > 0) {
      const sorted = [...vehicleLogs].sort(
        (a, b) =>
          (a.date || '').localeCompare(b.date || '') ||
          (a.time || '').localeCompare(b.time || '') ||
          Number(a.odometer || 0) - Number(b.odometer || 0) ||
          (a.updatedAt || '').localeCompare(b.updatedAt || '')
      );
      const latest = Number(sorted[sorted.length - 1].pricePerUnit);
      if (Number.isFinite(latest) && latest > 0) {
        return { price: Math.round(latest * 100) / 100, source: 'saved_vehicle' };
      }
    }
  }

  const fuelTypePref = priceMap[buildFuelTypeFallbackKey(fuelType)];
  if (Number.isFinite(fuelTypePref) && fuelTypePref > 0) {
    return { price: fuelTypePref, source: 'saved_fuel_type' };
  }

  const anyVehicleLogs = (db.vehicleFuelLogs || []).filter(
    (l) => l.fuelType === fuelType && Number(l.pricePerUnit || 0) > 0
  );
  if (anyVehicleLogs.length > 0) {
    const sorted = [...anyVehicleLogs].sort(
      (a, b) =>
        (a.date || '').localeCompare(b.date || '') ||
        (a.time || '').localeCompare(b.time || '') ||
        Number(a.odometer || 0) - Number(b.odometer || 0) ||
        (a.updatedAt || '').localeCompare(b.updatedAt || '')
    );
    const latest = Number(sorted[sorted.length - 1].pricePerUnit);
    if (Number.isFinite(latest) && latest > 0) {
      return { price: Math.round(latest * 100) / 100, source: 'saved_fuel_type' };
    }
  }

  return { price: null, source: 'none' };
}

/**
 * Resolves the default unit price (₹/L or ₹/kWh) for a customer account + vehicle + fuel type.
 * Returns saved price if present; otherwise falls back to ₹110.18/L for petrol/hybrid
 * (as required for initial petrol price display) and null for diesel/cng/electric.
 */
export function resolveFuelPriceWithSource(
  db: FamilyFinanceDB | null | undefined,
  vehicleId: string,
  fuelType: VehicleFuelType
): RememberedFuelPriceResolution {
  const saved = getSavedFuelPricePreference(db, vehicleId, fuelType);
  if (saved.price !== null) {
    return saved;
  }
  if (fuelType === 'petrol' || fuelType === 'hybrid') {
    return { price: DEFAULT_INITIAL_PETROL_PRICE, source: 'initial_default' };
  }
  return { price: null, source: 'none' };
}

export function resolveRememberedFuelPrice(
  db: FamilyFinanceDB | null | undefined,
  vehicleId: string,
  fuelType: VehicleFuelType
): number | null {
  return resolveFuelPriceWithSource(db, vehicleId, fuelType).price;
}

export interface FuelEntryCalculationResult {
  valid: boolean;
  quantity: number;
  totalAmount: number;
  pricePerUnit: number;
}

/**
 * Pure decimal calculator supporting both fuel entry methods:
 * - 'quantity': user enters Litres/kWh + Price -> auto-calculates Total Amount (₹)
 * - 'amount': user enters Total Amount (₹) + Price -> auto-calculates Litres/kWh (2 decimals)
 */
export function calculateFuelEntryAmounts(params: {
  entryMethod: FuelEntryMethod;
  pricePerUnit: number;
  quantityInput?: number;
  totalAmountInput?: number;
}): FuelEntryCalculationResult {
  const price = Number(params.pricePerUnit);
  if (!Number.isFinite(price) || price < 0) {
    return { valid: false, quantity: 0, totalAmount: 0, pricePerUnit: 0 };
  }

  if (params.entryMethod === 'amount') {
    const rawAmt = Number(params.totalAmountInput);
    if (!Number.isFinite(rawAmt) || rawAmt <= 0 || price <= 0) {
      return {
        valid: false,
        quantity: 0,
        totalAmount: Number.isFinite(rawAmt) && rawAmt > 0 ? Math.round(rawAmt * 100) / 100 : 0,
        pricePerUnit: Math.round(price * 100) / 100,
      };
    }
    const cleanTotal = Math.round(rawAmt * 100) / 100;
    const calcQty = Math.round((cleanTotal / price) * 100) / 100;
    if (!Number.isFinite(calcQty) || calcQty <= 0) {
      return { valid: false, quantity: 0, totalAmount: cleanTotal, pricePerUnit: price };
    }
    return {
      valid: true,
      quantity: calcQty,
      totalAmount: cleanTotal,
      pricePerUnit: Math.round(price * 100) / 100,
    };
  }

  const rawQty = Number(params.quantityInput);
  if (!Number.isFinite(rawQty) || rawQty <= 0) {
    return {
      valid: false,
      quantity: 0,
      totalAmount: 0,
      pricePerUnit: Math.round(price * 100) / 100,
    };
  }
  const cleanQty = Math.round(rawQty * 1000) / 1000;
  const calcTotal = Math.round(rawQty * price * 100) / 100;
  return {
    valid: true,
    quantity: cleanQty,
    totalAmount: calcTotal,
    pricePerUnit: Math.round(price * 100) / 100,
  };
}

// --- UNIFIED CHRONOLOGICAL ODOMETER & DAILY RUNNING TRACKER ---

export function getISTWeekStartDate(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0 = Sun, 1 = Mon, ...
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return dt.toISOString().slice(0, 10);
}

export function extractVehicleTripTime(trip: VehicleTripRecord): string {
  if (trip.time && /^\d{2}:\d{2}/.test(trip.time)) return trip.time.slice(0, 5);
  if (typeof trip.gpsRouteSummary === 'string' && trip.gpsRouteSummary.startsWith('odo_time:')) {
    const raw = trip.gpsRouteSummary.slice(9).trim();
    if (/^\d{2}:\d{2}/.test(raw)) return raw.slice(0, 5);
  }
  return '00:00';
}

export interface OdometerTimelineCheckpoint {
  id: string;
  sourceId: string;
  vehicleId: string;
  date: string;
  time: string;
  odometer: number;
  previousOdometer: number;
  distanceDeltaKm: number;
  source: 'odometer_log' | 'fuel' | 'direct_km';
  isDuplicateReading: boolean;
  isLowerThanPrevious: boolean;
  notes?: string;
}

export interface VehicleOdometerTimelineResult {
  checkpoints: OdometerTimelineCheckpoint[];
  dailyDistances: Array<{ date: string; totalKm: number; readingCount: number }>;
  totalDistanceKm: number;
  weeklyDistanceKm: number;
  monthlyDistanceKm: number;
  latestCheckpoint: { odometer: number; date: string; time: string } | null;
}

/**
 * Builds a de-duplicated chronological odometer & running distance timeline across
 * daily odometer readings (`vehicleTrips`) AND refuelling readings (`vehicleFuelLogs`).
 * Ensures equal readings from refuelling and daily tracker never double-count distance.
 */
export function computeVehicleOdometerTimeline(
  vehicle: VehicleProfile,
  trips: VehicleTripRecord[],
  fuelLogs: VehicleFuelLog[],
  todayIST: string = getISTDateString(),
  excludeTripId?: string
): VehicleOdometerTimelineResult {
  const vehTrips = (trips || []).filter(
    (t) => t.vehicleId === vehicle.id && t.id !== excludeTripId
  );
  const vehFuels = (fuelLogs || []).filter((f) => f.vehicleId === vehicle.id);

  type RawEvent = {
    id: string;
    sourceId: string;
    date: string;
    time: string;
    odometer: number;
    source: 'odometer_log' | 'fuel';
    startOdometer?: number;
    notes?: string;
  };

  const events: RawEvent[] = [];
  const manualNoOdoTrips: VehicleTripRecord[] = [];

  for (const t of vehTrips) {
    if (typeof t.endOdometer === 'number' && Number.isFinite(t.endOdometer)) {
      events.push({
        id: `tr-${t.id}`,
        sourceId: t.id,
        date: t.date,
        time: extractVehicleTripTime(t),
        odometer: Number(t.endOdometer),
        startOdometer:
          typeof t.startOdometer === 'number' && Number.isFinite(t.startOdometer)
            ? Number(t.startOdometer)
            : undefined,
        source: 'odometer_log',
        notes: t.notes,
      });
    } else if (Number(t.distanceKm || 0) > 0) {
      manualNoOdoTrips.push(t);
    }
  }

  for (const f of vehFuels) {
    if (Number.isFinite(Number(f.odometer))) {
      events.push({
        id: `fl-${f.id}`,
        sourceId: f.id,
        date: f.date,
        time: f.time && /^\d{2}:\d{2}/.test(f.time) ? f.time.slice(0, 5) : '00:00',
        odometer: Number(f.odometer),
        source: 'fuel',
        notes: f.stationName ? `Fuel • ${f.stationName}` : 'Refuelling reading',
      });
    }
  }

  events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.time.localeCompare(b.time) ||
      a.odometer - b.odometer ||
      (a.source === b.source ? a.id.localeCompare(b.id) : a.source === 'fuel' ? -1 : 1)
  );

  let runningPrev = Number(vehicle.initialOdometer || 0);
  if (events.length > 0 && runningPrev === 0) {
    // If vehicle started with explicit first reading > 0 and no prior baseline trip
    const first = events[0];
    if (typeof first.startOdometer === 'number' && first.startOdometer >= 0) {
      runningPrev = first.startOdometer;
    } else {
      runningPrev = first.odometer;
    }
  }

  const checkpoints: OdometerTimelineCheckpoint[] = [];
  const dailyMap = new Map<string, { totalKm: number; readingCount: number }>();

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (i === 0 && typeof ev.startOdometer === 'number' && ev.startOdometer < ev.odometer) {
      runningPrev = Math.min(runningPrev, ev.startOdometer);
      if (Number(vehicle.initialOdometer || 0) === 0 || runningPrev === 0) {
        runningPrev = ev.startOdometer;
      }
    }

    const isLowerThanPrevious = ev.odometer < runningPrev;
    const isDuplicateReading = ev.odometer === runningPrev;
    const delta = isLowerThanPrevious
      ? 0
      : Math.round((ev.odometer - runningPrev) * 100) / 100;

    checkpoints.push({
      id: ev.id,
      sourceId: ev.sourceId,
      vehicleId: vehicle.id,
      date: ev.date,
      time: ev.time,
      odometer: ev.odometer,
      previousOdometer: runningPrev,
      distanceDeltaKm: delta,
      source: ev.source,
      isDuplicateReading,
      isLowerThanPrevious,
      notes: ev.notes,
    });

    if (!isLowerThanPrevious) {
      runningPrev = ev.odometer;
    }

    const dayAgg = dailyMap.get(ev.date) || { totalKm: 0, readingCount: 0 };
    dayAgg.totalKm = Math.round((dayAgg.totalKm + delta) * 100) / 100;
    dayAgg.readingCount += 1;
    dailyMap.set(ev.date, dayAgg);
  }

  // Add standalone direct_km / gps trips (which did not record an endOdometer checkpoint)
  for (const mt of manualNoOdoTrips) {
    const km = Math.max(0, Number(mt.distanceKm || 0));
    checkpoints.push({
      id: `mt-${mt.id}`,
      sourceId: mt.id,
      vehicleId: vehicle.id,
      date: mt.date,
      time: extractVehicleTripTime(mt),
      odometer: 0,
      previousOdometer: 0,
      distanceDeltaKm: Math.round(km * 100) / 100,
      source: 'direct_km',
      isDuplicateReading: false,
      isLowerThanPrevious: false,
      notes: mt.notes,
    });
    const dayAgg = dailyMap.get(mt.date) || { totalKm: 0, readingCount: 0 };
    dayAgg.totalKm = Math.round((dayAgg.totalKm + km) * 100) / 100;
    dayAgg.readingCount += 1;
    dailyMap.set(mt.date, dayAgg);
  }

  const weekStart = getISTWeekStartDate(todayIST);
  const weekEnd = addDaysToISTDate(weekStart, 6);
  const monthKey = todayIST.slice(0, 7);

  let totalDistanceKm = checkpoints.reduce((s, c) => s + c.distanceDeltaKm, 0);
  const odoRangeSpan = Math.max(
    0,
    Number(vehicle.currentOdometer || 0) - Number(vehicle.initialOdometer || 0)
  );
  if (totalDistanceKm === 0 && odoRangeSpan > 0 && events.length === 0) {
    totalDistanceKm = odoRangeSpan;
  }

  const weeklyDistanceKm = checkpoints
    .filter((c) => c.date >= weekStart && c.date <= weekEnd)
    .reduce((s, c) => s + c.distanceDeltaKm, 0);
  const monthlyDistanceKm = checkpoints
    .filter((c) => c.date.startsWith(monthKey))
    .reduce((s, c) => s + c.distanceDeltaKm, 0);

  const dailyDistances = Array.from(dailyMap.entries())
    .map(([date, info]) => ({
      date,
      totalKm: Math.round(info.totalKm * 100) / 100,
      readingCount: info.readingCount,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  const lastOdoEv = events.length > 0 ? events[events.length - 1] : null;
  const latestCheckpoint = lastOdoEv
    ? { odometer: lastOdoEv.odometer, date: lastOdoEv.date, time: lastOdoEv.time }
    : {
        odometer: Number(vehicle.currentOdometer || vehicle.initialOdometer || 0),
        date: vehicle.purchaseDate || todayIST,
        time: '00:00',
      };

  return {
    checkpoints,
    dailyDistances,
    totalDistanceKm: Math.round(totalDistanceKm * 100) / 100,
    weeklyDistanceKm: Math.round(weeklyDistanceKm * 100) / 100,
    monthlyDistanceKm: Math.round(monthlyDistanceKm * 100) / 100,
    latestCheckpoint,
  };
}

/**
 * Finds the previous chronological valid odometer reading immediately preceding (date, time)
 * across BOTH daily odometer readings and refuelling readings for a vehicle.
 */
export function findPreviousOdometerReading(
  vehicle: VehicleProfile,
  trips: VehicleTripRecord[],
  fuelLogs: VehicleFuelLog[],
  targetDate: string,
  targetTime: string = '23:59',
  excludeTripId?: string
): { odometer: number; date: string; time: string; source: 'odometer_log' | 'fuel' | 'initial' } {
  const normalizedTime = /^\d{2}:\d{2}/.test(targetTime) ? targetTime.slice(0, 5) : '23:59';
  const candidates: Array<{
    odometer: number;
    date: string;
    time: string;
    source: 'odometer_log' | 'fuel';
  }> = [];

  for (const t of trips || []) {
    if (t.vehicleId !== vehicle.id || t.id === excludeTripId) continue;
    if (typeof t.endOdometer !== 'number' || !Number.isFinite(t.endOdometer)) continue;
    const tTime = extractVehicleTripTime(t);
    if (t.date < targetDate || (t.date === targetDate && tTime <= normalizedTime)) {
      candidates.push({
        odometer: Number(t.endOdometer),
        date: t.date,
        time: tTime,
        source: 'odometer_log',
      });
    }
  }

  for (const f of fuelLogs || []) {
    if (f.vehicleId !== vehicle.id || !Number.isFinite(Number(f.odometer))) continue;
    const fTime = f.time && /^\d{2}:\d{2}/.test(f.time) ? f.time.slice(0, 5) : '00:00';
    if (f.date < targetDate || (f.date === targetDate && fTime <= normalizedTime)) {
      candidates.push({
        odometer: Number(f.odometer),
        date: f.date,
        time: fTime,
        source: 'fuel',
      });
    }
  }

  if (candidates.length === 0) {
    return {
      odometer: Number(vehicle.initialOdometer || 0),
      date: vehicle.purchaseDate || targetDate,
      time: '00:00',
      source: 'initial',
    };
  }

  candidates.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.time.localeCompare(b.time) ||
      a.odometer - b.odometer
  );
  return candidates[candidates.length - 1];
}

// --- VEHICLE OVERVIEW & WEEKLY / MONTHLY ANALYTICS ENGINE ---

export interface VehicleOverviewMetrics {
  totalDistanceKm: number;
  weeklyDistanceKm: number;
  monthlyDistanceKm: number;
  totalFuelUnits: number;
  weeklyFuelUnits: number;
  monthlyFuelUnits: number;
  totalFuelSpend: number;
  weeklyFuelSpend: number;
  monthlyFuelSpend: number;
  averageFuelPrice: number | null;
  averageMileage: number | null; // Strictly confirmed full-tank-to-full-tank
  estimatedMileage: number | null; // Separately flagged when < 2 full tanks exist
  runningCostPerKm: number | null; // Fuel spend ÷ Distance travelled
  currentOdometer: number;
  efficiencyLabel: 'km/L' | 'km/kWh';
  unitLabel: 'L' | 'kWh';
}

export function computeVehicleOverviewMetrics(
  db: FamilyFinanceDB,
  vehicles: VehicleProfile[],
  selectedVehicleId: string,
  todayIST: string = getISTDateString()
): VehicleOverviewMetrics {
  const scopeVehicles =
    selectedVehicleId !== 'all'
      ? vehicles.filter((v) => v.id === selectedVehicleId)
      : vehicles;
  const monthKey = todayIST.slice(0, 7);
  const weekStart = getISTWeekStartDate(todayIST);
  const weekEnd = addDaysToISTDate(weekStart, 6);

  let totalDistanceKm = 0;
  let weeklyDistanceKm = 0;
  let monthlyDistanceKm = 0;
  let totalFuelUnits = 0;
  let weeklyFuelUnits = 0;
  let monthlyFuelUnits = 0;
  let totalFuelSpend = 0;
  let weeklyFuelSpend = 0;
  let monthlyFuelSpend = 0;
  let totalMeasuredDist = 0;
  let totalMeasuredUnits = 0;
  let estWeightedDist = 0;
  let estWeightedUnits = 0;
  let currentOdometer = 0;

  for (const v of scopeVehicles) {
    const timeline = computeVehicleOdometerTimeline(
      v,
      db.vehicleTrips || [],
      db.vehicleFuelLogs || [],
      todayIST
    );
    totalDistanceKm += timeline.totalDistanceKm;
    weeklyDistanceKm += timeline.weeklyDistanceKm;
    monthlyDistanceKm += timeline.monthlyDistanceKm;
    currentOdometer += Number(v.currentOdometer || 0);

    const fuelLogs = (db.vehicleFuelLogs || []).filter((l) => l.vehicleId === v.id);
    for (const f of fuelLogs) {
      const qty = Math.max(0, Number(f.quantity || 0));
      const amt = Math.max(0, Number(f.totalAmount || qty * Number(f.pricePerUnit || 0)));
      totalFuelUnits += qty;
      totalFuelSpend += amt;
      if (f.date >= weekStart && f.date <= weekEnd) {
        weeklyFuelUnits += qty;
        weeklyFuelSpend += amt;
      }
      if (f.date.startsWith(monthKey)) {
        monthlyFuelUnits += qty;
        monthlyFuelSpend += amt;
      }
    }

    const mil = computeVehicleMileageSummary(v, db.vehicleFuelLogs || [], monthKey);
    for (const c of mil.measuredCycles) {
      totalMeasuredDist += c.distanceKm;
      totalMeasuredUnits += c.fuelUnits;
    }
    if (mil.measuredCycles.length === 0 && mil.estimatedOverallMileage && fuelLogs.length >= 2) {
      const sortedF = sortFuelLogsChronologically(fuelLogs);
      const dist = Math.max(0, sortedF[sortedF.length - 1].odometer - sortedF[0].odometer);
      const units = sortedF
        .slice(0, sortedF.length - 1)
        .reduce((s, l) => s + Math.max(0, Number(l.quantity || 0)), 0);
      estWeightedDist += dist;
      estWeightedUnits += units;
    }
  }

  const singleVeh = scopeVehicles.length === 1 ? scopeVehicles[0] : null;
  const isEvOnly = singleVeh?.fuelType === 'electric';
  const unitLabel: 'L' | 'kWh' = isEvOnly ? 'kWh' : 'L';
  const efficiencyLabel: 'km/L' | 'km/kWh' = isEvOnly ? 'km/kWh' : 'km/L';

  totalDistanceKm = Math.round(totalDistanceKm * 100) / 100;
  weeklyDistanceKm = Math.round(weeklyDistanceKm * 100) / 100;
  monthlyDistanceKm = Math.round(monthlyDistanceKm * 100) / 100;
  totalFuelUnits = Math.round(totalFuelUnits * 100) / 100;
  weeklyFuelUnits = Math.round(weeklyFuelUnits * 100) / 100;
  monthlyFuelUnits = Math.round(monthlyFuelUnits * 100) / 100;
  totalFuelSpend = Math.round(totalFuelSpend * 100) / 100;
  weeklyFuelSpend = Math.round(weeklyFuelSpend * 100) / 100;
  monthlyFuelSpend = Math.round(monthlyFuelSpend * 100) / 100;

  return {
    totalDistanceKm,
    weeklyDistanceKm,
    monthlyDistanceKm,
    totalFuelUnits,
    weeklyFuelUnits,
    monthlyFuelUnits,
    totalFuelSpend,
    weeklyFuelSpend,
    monthlyFuelSpend,
    averageFuelPrice:
      totalFuelUnits > 0 ? Math.round((totalFuelSpend / totalFuelUnits) * 100) / 100 : null,
    averageMileage:
      totalMeasuredDist > 0 && totalMeasuredUnits > 0
        ? Math.round((totalMeasuredDist / totalMeasuredUnits) * 100) / 100
        : null,
    estimatedMileage:
      totalMeasuredDist === 0 && estWeightedDist > 0 && estWeightedUnits > 0
        ? Math.round((estWeightedDist / estWeightedUnits) * 100) / 100
        : null,
    runningCostPerKm:
      totalDistanceKm > 0 && totalFuelSpend > 0
        ? Math.round((totalFuelSpend / totalDistanceKm) * 100) / 100
        : null,
    currentOdometer: Math.round(currentOdometer * 100) / 100,
    efficiencyLabel,
    unitLabel,
  };
}

export interface PeriodicVehicleReportRow {
  periodKey: string; // YYYY-MM-DD (week start) or YYYY-MM (month)
  label: string;
  startDate: string;
  endDate: string;
  distanceKm: number;
  fuelUnits: number;
  fuelSpend: number;
  avgFuelPrice: number | null;
  measuredMileage: number | null;
  runningCostPerKm: number | null;
  fillCount: number;
}

export interface MileageTrendPoint {
  date: string;
  vehicleName: string;
  mileage: number;
  distanceKm: number;
  fuelUnits: number;
  efficiencyLabel: 'km/L' | 'km/kWh';
}

export function buildVehiclePeriodicReports(
  db: FamilyFinanceDB,
  selectedVehicleId: string,
  todayIST: string = getISTDateString(),
  rangeFilter?: { fromDate?: string; toDate?: string }
): {
  weeklyRows: PeriodicVehicleReportRow[];
  monthlyRows: PeriodicVehicleReportRow[];
  mileageTrend: MileageTrendPoint[];
} {
  const allVehicles = db.vehicles || [];
  const scopeVehicles =
    selectedVehicleId !== 'all'
      ? allVehicles.filter((v) => v.id === selectedVehicleId)
      : allVehicles;

  const weekMap = new Map<
    string,
    {
      distanceKm: number;
      fuelUnits: number;
      fuelSpend: number;
      measuredDist: number;
      measuredUnits: number;
      fillCount: number;
    }
  >();
  const monthMap = new Map<
    string,
    {
      distanceKm: number;
      fuelUnits: number;
      fuelSpend: number;
      measuredDist: number;
      measuredUnits: number;
      fillCount: number;
    }
  >();
  const mileageTrend: MileageTrendPoint[] = [];

  const inRange = (dt: string) => {
    if (rangeFilter?.fromDate && dt < rangeFilter.fromDate) return false;
    if (rangeFilter?.toDate && dt > rangeFilter.toDate) return false;
    return true;
  };

  const ensureBucket = (map: Map<string, any>, key: string) => {
    if (!map.has(key)) {
      map.set(key, {
        distanceKm: 0,
        fuelUnits: 0,
        fuelSpend: 0,
        measuredDist: 0,
        measuredUnits: 0,
        fillCount: 0,
      });
    }
    return map.get(key)!;
  };

  // Seed current week and current month so empty current period is always visible
  ensureBucket(weekMap, getISTWeekStartDate(todayIST));
  ensureBucket(monthMap, todayIST.slice(0, 7));

  for (const v of scopeVehicles) {
    const timeline = computeVehicleOdometerTimeline(
      v,
      db.vehicleTrips || [],
      db.vehicleFuelLogs || [],
      todayIST
    );
    for (const cp of timeline.checkpoints) {
      if (!inRange(cp.date)) continue;
      if (cp.distanceDeltaKm <= 0) continue;
      const wKey = getISTWeekStartDate(cp.date);
      const mKey = cp.date.slice(0, 7);
      ensureBucket(weekMap, wKey).distanceKm += cp.distanceDeltaKm;
      ensureBucket(monthMap, mKey).distanceKm += cp.distanceDeltaKm;
    }

    const fuelLogs = (db.vehicleFuelLogs || []).filter((f) => f.vehicleId === v.id && inRange(f.date));
    for (const f of fuelLogs) {
      const qty = Math.max(0, Number(f.quantity || 0));
      const spend = Math.max(0, Number(f.totalAmount || qty * Number(f.pricePerUnit || 0)));
      const wKey = getISTWeekStartDate(f.date);
      const mKey = f.date.slice(0, 7);
      const wBucket = ensureBucket(weekMap, wKey);
      wBucket.fuelUnits += qty;
      wBucket.fuelSpend += spend;
      wBucket.fillCount += 1;
      const mBucket = ensureBucket(monthMap, mKey);
      mBucket.fuelUnits += qty;
      mBucket.fuelSpend += spend;
      mBucket.fillCount += 1;
    }

    const mil = computeVehicleMileageSummary(v, db.vehicleFuelLogs || [], todayIST.slice(0, 7));
    for (const c of mil.measuredCycles) {
      if (!inRange(c.date)) continue;
      const wKey = getISTWeekStartDate(c.date);
      const mKey = c.date.slice(0, 7);
      const wBucket = ensureBucket(weekMap, wKey);
      wBucket.measuredDist += c.distanceKm;
      wBucket.measuredUnits += c.fuelUnits;
      const mBucket = ensureBucket(monthMap, mKey);
      mBucket.measuredDist += c.distanceKm;
      mBucket.measuredUnits += c.fuelUnits;

      mileageTrend.push({
        date: c.date,
        vehicleName: v.name,
        mileage: c.mileage,
        distanceKm: c.distanceKm,
        fuelUnits: c.fuelUnits,
        efficiencyLabel: c.efficiencyLabel,
      });
    }
  }

  const finalizeRows = (
    map: Map<string, any>,
    isWeekly: boolean
  ): PeriodicVehicleReportRow[] => {
    return Array.from(map.entries())
      .map(([key, b]) => {
        const startDate = isWeekly ? key : `${key}-01`;
        const endDate = isWeekly ? addDaysToISTDate(key, 6) : `${key}-31`;
        const distanceKm = Math.round(b.distanceKm * 100) / 100;
        const fuelUnits = Math.round(b.fuelUnits * 100) / 100;
        const fuelSpend = Math.round(b.fuelSpend * 100) / 100;
        const avgFuelPrice =
          fuelUnits > 0 ? Math.round((fuelSpend / fuelUnits) * 100) / 100 : null;
        const measuredMileage =
          b.measuredDist > 0 && b.measuredUnits > 0
            ? Math.round((b.measuredDist / b.measuredUnits) * 100) / 100
            : null;
        const runningCostPerKm =
          distanceKm > 0 && fuelSpend > 0
            ? Math.round((fuelSpend / distanceKm) * 100) / 100
            : null;
        return {
          periodKey: key,
          label: isWeekly ? `${startDate} to ${endDate}` : key,
          startDate,
          endDate,
          distanceKm,
          fuelUnits,
          fuelSpend,
          avgFuelPrice,
          measuredMileage,
          runningCostPerKm,
          fillCount: b.fillCount,
        };
      })
      .sort((a, b) => b.periodKey.localeCompare(a.periodKey));
  };

  return {
    weeklyRows: finalizeRows(weekMap, true),
    monthlyRows: finalizeRows(monthMap, false),
    mileageTrend: mileageTrend.sort((a, b) => a.date.localeCompare(b.date)),
  };
}


