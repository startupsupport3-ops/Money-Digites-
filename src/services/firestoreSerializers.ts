import {
  BudgetRule,
  BusinessInventoryItem,
  BusinessParty,
  BusinessProfile,
  ChittiRecord,
  CreditCardPayment,
  CreditCardRecord,
  CreditCardTransaction,
  FamilyWorkspaceInvite,
  FamilyWorkspaceMember,
  RentLeaseEntry,
  UserWorkspaceLink,
  VehicleDocumentRecord,
  VehicleFuelLog,
  VehicleMaintenanceLog,
  VehicleProfile,
  VehicleServiceSchedule,
  VehicleTripRecord,
} from '../types/finance';
import { normalizeChittiRecord } from '../utils/chittiFinance';
import { getISTDateString, getISTYearMonth } from '../utils/dateIST';
import { normalizePermissionsMatrix } from '../utils/rbac';

function toSafeId(raw: string | undefined, fallbackPrefix: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 128);
  return cleaned.length >= 1 ? cleaned : `${fallbackPrefix}-${Date.now()}`;
}

function clampStr(value: unknown, maxLen: number, fallback: string = ''): string {
  const s = value === undefined || value === null ? fallback : String(value);
  return s.slice(0, maxLen);
}

function optStr(value: unknown, maxLen: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  return String(value).slice(0, maxLen);
}

function finiteNum(value: unknown, fallback: number = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function nonNegNum(value: unknown, fallback: number = 0): number {
  const n = finiteNum(value, fallback);
  return n < 0 ? 0 : n;
}

function stripUndefinedDeep<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (Array.isArray(input)) {
    return input
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(input as Record<string, any>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return input;
}

export function serializeBusinessProfile(uid: string, p: BusinessProfile) {
  return stripUndefinedDeep({
    id: toSafeId(p.id, 'bizp'),
    userId: uid,
    name: clampStr(p.name || 'Business', 120, 'Business'),
    industryType: clampStr(p.industryType || 'custom', 60, 'custom'),
    usesOnlineDeliveryPlatforms:
      p.usesOnlineDeliveryPlatforms !== undefined ? Boolean(p.usesOnlineDeliveryPlatforms) : undefined,
    defaultBankAccountId: optStr(p.defaultBankAccountId, 128),
    customCategories: Array.isArray(p.customCategories)
      ? p.customCategories.slice(0, 60).map((c) => clampStr(c, 80))
      : undefined,
    notes: optStr(p.notes, 1000),
    active: p.active !== undefined ? Boolean(p.active) : true,
    clientUpdatedAt: optStr(p.updatedAt, 40),
  });
}

export function serializeBusinessParty(uid: string, p: BusinessParty) {
  return stripUndefinedDeep({
    id: toSafeId(p.id, 'party'),
    userId: uid,
    businessId: optStr(p.businessId, 128),
    businessName: optStr(p.businessName, 120),
    partyType: p.partyType === 'supplier' ? 'supplier' : 'customer',
    name: clampStr(p.name || 'Party', 120, 'Party'),
    phone: optStr(p.phone, 40),
    openingBalance: p.openingBalance !== undefined ? finiteNum(p.openingBalance, 0) : undefined,
    balanceAmount: finiteNum(p.balanceAmount, 0),
    advanceBalance: p.advanceBalance !== undefined ? nonNegNum(p.advanceBalance, 0) : undefined,
    dueDate: optStr(p.dueDate, 20),
    notes: optStr(p.notes, 1000),
    history: Array.isArray(p.history) ? p.history.slice(0, 200) : [],
    clientUpdatedAt: optStr(p.updatedAt, 40),
  });
}

export function serializeBusinessInventory(uid: string, item: BusinessInventoryItem) {
  return stripUndefinedDeep({
    id: toSafeId(item.id, 'binv'),
    userId: uid,
    businessId: optStr(item.businessId, 128),
    businessName: optStr(item.businessName, 120),
    itemName: clampStr(item.itemName || 'Item', 120, 'Item'),
    unit: clampStr(item.unit || 'pcs', 30, 'pcs'),
    quantityOnHand: finiteNum(item.quantityOnHand, 0),
    reorderLevel: finiteNum(item.reorderLevel, 0),
    unitCost: nonNegNum(item.unitCost, 0),
    sellingPrice: nonNegNum(item.sellingPrice, 0),
    notes: optStr(item.notes, 1000),
    clientUpdatedAt: optStr(item.updatedAt, 40),
  });
}

export function serializeCreditCard(uid: string, cc: CreditCardRecord) {
  const rawLast4 = String(cc.last4 || '0000').replace(/\D/g, '').slice(-4).padStart(4, '0');
  return stripUndefinedDeep({
    id: toSafeId(cc.id, 'cc'),
    userId: uid,
    cardName: clampStr(cc.cardName || 'Credit Card', 120, 'Credit Card'),
    issuerBank: clampStr(cc.issuerBank || 'Bank', 120, 'Bank'),
    last4: /^\d{4}$/.test(rawLast4) ? rawLast4 : '0000',
    creditLimit: nonNegNum(cc.creditLimit, 0),
    currentOutstanding: nonNegNum(cc.currentOutstanding, 0),
    billingCycleDay: cClampDay(cc.billingCycleDay, 15),
    paymentDueDay: cClampDay(cc.paymentDueDay, 5),
    rewardPoints: cc.rewardPoints !== undefined ? nonNegNum(cc.rewardPoints, 0) : undefined,
    defaultBankAccountId: optStr(cc.defaultBankAccountId, 128),
    status: cc.status === 'inactive' ? 'inactive' : 'active',
    notes: optStr(cc.notes, 1000),
    visibility: cc.visibility === 'personal' ? 'personal' : 'family',
    ownerMemberId: optStr(cc.ownerMemberId, 128),
    clientUpdatedAt: optStr(cc.updatedAt, 40),
  });
}

function cClampDay(val: unknown, fallback: number): number {
  const n = Math.round(finiteNum(val, fallback));
  return Math.min(31, Math.max(1, n));
}

export function serializeCreditCardTx(uid: string, tx: CreditCardTransaction) {
  return stripUndefinedDeep({
    id: toSafeId(tx.id, 'cctx'),
    userId: uid,
    cardId: clampStr(tx.cardId || 'cc-1', 128),
    date: clampStr(tx.date || getISTDateString(), 20),
    amount: Math.max(0.01, nonNegNum(tx.amount, 0.01)),
    categoryId: optStr(tx.categoryId, 128),
    categoryName: clampStr(tx.categoryName || 'Shopping', 120, 'Shopping'),
    merchant: clampStr(tx.merchant || 'Merchant', 120, 'Merchant'),
    description: optStr(tx.description, 500),
    isEmi: tx.isEmi !== undefined ? Boolean(tx.isEmi) : undefined,
    emiMonths: tx.emiMonths !== undefined ? finiteNum(tx.emiMonths, 3) : undefined,
    notes: optStr(tx.notes, 1000),
    visibility: tx.visibility === 'personal' ? 'personal' : 'family',
    ownerMemberId: optStr(tx.ownerMemberId, 128),
    clientUpdatedAt: optStr(tx.updatedAt, 40),
  });
}

export function serializeCreditCardPayment(uid: string, p: CreditCardPayment) {
  return stripUndefinedDeep({
    id: toSafeId(p.id, 'ccpay'),
    userId: uid,
    cardId: clampStr(p.cardId || 'cc-1', 128),
    date: clampStr(p.date || getISTDateString(), 20),
    amount: Math.max(0.01, nonNegNum(p.amount, 0.01)),
    bankAccountId: clampStr(p.bankAccountId || 'acc-cash', 128),
    paymentMethod: optStr(p.paymentMethod, 60),
    notes: optStr(p.notes, 1000),
    clientUpdatedAt: optStr(p.updatedAt, 40),
  });
}

export function serializeBudget(uid: string, b: BudgetRule) {
  return stripUndefinedDeep({
    id: toSafeId(b.id, 'bgt'),
    userId: uid,
    monthKey: clampStr(b.monthKey || getISTYearMonth(), 20),
    categoryId: clampStr(b.categoryId || 'cat-other-expense', 128),
    categoryName: clampStr(b.categoryName || 'Other Expenses', 120),
    limitAmount: Math.max(0.01, nonNegNum(b.limitAmount, 0.01)),
    alertThresholdPercent:
      b.alertThresholdPercent !== undefined ? finiteNum(b.alertThresholdPercent, 80) : 80,
    notes: optStr(b.notes, 500),
    visibility: b.visibility === 'personal' ? 'personal' : 'family',
    ownerMemberId: optStr(b.ownerMemberId, 128),
    clientUpdatedAt: optStr(b.updatedAt, 40),
  });
}

export function serializeVehicle(uid: string, v: VehicleProfile) {
  const validTypes = ['motorcycle', 'scooter', 'car', 'other'];
  const validFuels = ['petrol', 'diesel', 'electric', 'cng', 'hybrid'];
  const validStatuses = ['active', 'inactive', 'sold'];
  return stripUndefinedDeep({
    id: toSafeId(v.id, 'veh'),
    userId: uid,
    name: clampStr((v.name || '').trim() || 'Vehicle', 120, 'Vehicle'),
    vehicleType: validTypes.includes(v.vehicleType) ? v.vehicleType : 'motorcycle',
    registrationNumber: clampStr((v.registrationNumber || '').trim() || 'NA', 40, 'NA'),
    brand: clampStr(v.brand || '', 80, ''),
    model: clampStr(v.model || '', 80, ''),
    purchaseDate: clampStr(v.purchaseDate || getISTDateString(), 20),
    purchasePrice: v.purchasePrice !== undefined ? nonNegNum(v.purchasePrice, 0) : undefined,
    fuelType: validFuels.includes(v.fuelType) ? v.fuelType : 'petrol',
    initialOdometer: nonNegNum(v.initialOdometer, 0),
    currentOdometer: nonNegNum(v.currentOdometer, 0),
    photoUrl: optStr(v.photoUrl, 500),
    notes: optStr(v.notes, 1000),
    status: validStatuses.includes(v.status) ? v.status : 'active',
    saleDate: optStr(v.saleDate, 20),
    salePrice: v.salePrice !== undefined ? nonNegNum(v.salePrice, 0) : undefined,
    buyerName: optStr(v.buyerName, 120),
    resaleNotes: optStr(v.resaleNotes, 1000),
    odometerAdjustments: Array.isArray(v.odometerAdjustments)
      ? v.odometerAdjustments.slice(0, 100).map((adj) => ({
          id: clampStr(adj?.id || 'adj', 128),
          date: clampStr(adj?.date || getISTDateString(), 20),
          previousOdometer: nonNegNum(adj?.previousOdometer, 0),
          newOdometer: nonNegNum(adj?.newOdometer, 0),
          reason: clampStr(adj?.reason || '', 300),
          adjustedAt: optStr(adj?.adjustedAt, 40),
        }))
      : [],
    visibility: v.visibility === 'personal' ? 'personal' : 'family',
    ownerMemberId: optStr(v.ownerMemberId, 128),
    clientUpdatedAt: optStr(v.updatedAt, 40),
  });
}

export function serializeVehicleTrip(uid: string, t: VehicleTripRecord) {
  const validMethods = ['odometer', 'direct_km', 'gps'];
  const validPurposes = ['office', 'personal', 'family', 'business', 'shopping', 'other'];
  const encodedSummary =
    t.entryMethod === 'odometer' &&
    t.time &&
    (!t.gpsRouteSummary || t.gpsRouteSummary.startsWith('odo_time:'))
      ? `odo_time:${t.time}`
      : t.gpsRouteSummary;
  return stripUndefinedDeep({
    id: toSafeId(t.id, 'vtrip'),
    userId: uid,
    vehicleId: clampStr(t.vehicleId || 'veh-1', 128),
    date: clampStr(t.date || getISTDateString(), 20),
    entryMethod: validMethods.includes(t.entryMethod) ? t.entryMethod : 'direct_km',
    startOdometer: t.startOdometer !== undefined ? nonNegNum(t.startOdometer, 0) : undefined,
    endOdometer: t.endOdometer !== undefined ? nonNegNum(t.endOdometer, 0) : undefined,
    distanceKm: nonNegNum(t.distanceKm, 0),
    purpose: validPurposes.includes(t.purpose) ? t.purpose : 'personal',
    odometerPhotoUrl: optStr(t.odometerPhotoUrl, 500),
    gpsDurationMinutes:
      t.gpsDurationMinutes !== undefined ? nonNegNum(t.gpsDurationMinutes, 0) : undefined,
    gpsStartLat: t.gpsStartLat !== undefined ? finiteNum(t.gpsStartLat, 0) : undefined,
    gpsStartLng: t.gpsStartLng !== undefined ? finiteNum(t.gpsStartLng, 0) : undefined,
    gpsEndLat: t.gpsEndLat !== undefined ? finiteNum(t.gpsEndLat, 0) : undefined,
    gpsEndLng: t.gpsEndLng !== undefined ? finiteNum(t.gpsEndLng, 0) : undefined,
    gpsRouteSummary: optStr(encodedSummary, 500),
    notes: optStr(t.notes, 1000),
    visibility: t.visibility === 'personal' ? 'personal' : 'family',
    ownerMemberId: optStr(t.ownerMemberId, 128),
    clientUpdatedAt: optStr(t.updatedAt, 40),
  });
}

export function serializeVehicleFuelLog(uid: string, f: VehicleFuelLog) {
  const validFuels = ['petrol', 'diesel', 'electric', 'cng', 'hybrid'];
  return stripUndefinedDeep({
    id: toSafeId(f.id, 'vfuel'),
    userId: uid,
    vehicleId: clampStr(f.vehicleId || 'veh-1', 128),
    date: clampStr(f.date || getISTDateString(), 20),
    time: optStr(f.time, 20),
    odometer: nonNegNum(f.odometer, 0),
    fuelType: validFuels.includes(f.fuelType) ? f.fuelType : 'petrol',
    quantity: Math.max(0.01, nonNegNum(f.quantity, 0.01)),
    pricePerUnit: nonNegNum(f.pricePerUnit, 0),
    totalAmount: nonNegNum(f.totalAmount, 0),
    stationName: optStr(f.stationName, 120),
    stationLocation: optStr(f.stationLocation, 200),
    paymentMethod: optStr(f.paymentMethod, 60),
    bankAccountId: clampStr(f.bankAccountId || 'acc-cash', 128),
    isFullTank: Boolean(f.isFullTank),
    receiptUrl: optStr(f.receiptUrl, 500),
    notes: optStr(f.notes, 1000),
    recordAsExpense: f.recordAsExpense !== undefined ? Boolean(f.recordAsExpense) : true,
    linkedExpenseId: optStr(f.linkedExpenseId, 128),
    visibility: f.visibility === 'personal' ? 'personal' : 'family',
    ownerMemberId: optStr(f.ownerMemberId, 128),
    clientUpdatedAt: optStr(f.updatedAt, 40),
  });
}

export function serializeVehicleMaintenanceLog(uid: string, m: VehicleMaintenanceLog) {
  const validKinds = ['regular', 'emergency', 'component', 'make_service'];
  const validComp = ['tyre', 'battery', 'chain_sprocket', 'brake_pad', 'air_filter', 'clutch', 'other'];
  return stripUndefinedDeep({
    id: toSafeId(m.id, 'vmaint'),
    userId: uid,
    vehicleId: clampStr(m.vehicleId || 'veh-1', 128),
    date: clampStr(m.date || getISTDateString(), 20),
    odometer: nonNegNum(m.odometer, 0),
    logKind: validKinds.includes(m.logKind) ? m.logKind : 'regular',
    categories: Array.isArray(m.categories) ? m.categories.slice(0, 40).map((c) => clampStr(c, 80)) : [],
    jobs: Array.isArray(m.jobs)
      ? m.jobs.slice(0, 50).map((j) => ({
          id: clampStr(j?.id || 'job', 128),
          category: clampStr(j?.category || 'General Service', 120),
          cost: nonNegNum(j?.cost, 0),
          description: optStr(j?.description, 300),
        }))
      : [],
    partsCost: nonNegNum(m.partsCost, 0),
    labourCost: nonNegNum(m.labourCost, 0),
    additionalCharges: nonNegNum(m.additionalCharges, 0),
    totalCost: nonNegNum(m.totalCost, 0),
    workshopName: optStr(m.workshopName, 120),
    mechanicName: optStr(m.mechanicName, 120),
    emergencyType: optStr(m.emergencyType, 120),
    componentType: m.componentType && validComp.includes(m.componentType) ? m.componentType : undefined,
    componentBrand: optStr(m.componentBrand, 120),
    componentSpec: optStr(m.componentSpec, 120),
    installDate: optStr(m.installDate, 20),
    installOdometer: m.installOdometer !== undefined ? nonNegNum(m.installOdometer, 0) : undefined,
    replaceDate: optStr(m.replaceDate, 20),
    replaceOdometer: m.replaceOdometer !== undefined ? nonNegNum(m.replaceOdometer, 0) : undefined,
    nextServiceDate: optStr(m.nextServiceDate, 20),
    nextServiceOdometer:
      m.nextServiceOdometer !== undefined ? nonNegNum(m.nextServiceOdometer, 0) : undefined,
    billUrl: optStr(m.billUrl, 500),
    paymentMethod: optStr(m.paymentMethod, 60),
    bankAccountId: clampStr(m.bankAccountId || 'acc-cash', 128),
    recordAsExpense: m.recordAsExpense !== undefined ? Boolean(m.recordAsExpense) : true,
    linkedExpenseId: optStr(m.linkedExpenseId, 128),
    completedScheduleIds: Array.isArray(m.completedScheduleIds)
      ? m.completedScheduleIds.slice(0, 50).map((id) => clampStr(id, 128))
      : undefined,
    notes: optStr(m.notes, 1000),
    visibility: m.visibility === 'personal' ? 'personal' : 'family',
    ownerMemberId: optStr(m.ownerMemberId, 128),
    clientUpdatedAt: optStr(m.updatedAt, 40),
  });
}

export function serializeVehicleServiceSchedule(uid: string, s: VehicleServiceSchedule) {
  const validModes = ['km', 'date', 'whichever_first'];
  return stripUndefinedDeep({
    id: toSafeId(s.id, 'vsched'),
    userId: uid,
    vehicleId: clampStr(s.vehicleId || 'veh-1', 128),
    itemName: clampStr(s.itemName || 'Periodic Service', 120, 'Periodic Service'),
    triggerMode: validModes.includes(s.triggerMode) ? s.triggerMode : 'whichever_first',
    intervalKm: s.intervalKm !== undefined ? nonNegNum(s.intervalKm, 0) : undefined,
    intervalDays: s.intervalDays !== undefined ? nonNegNum(s.intervalDays, 0) : undefined,
    lastDoneDate: optStr(s.lastDoneDate, 20),
    lastDoneOdometer: s.lastDoneOdometer !== undefined ? nonNegNum(s.lastDoneOdometer, 0) : undefined,
    nextDueDate: optStr(s.nextDueDate, 20),
    nextDueOdometer: s.nextDueOdometer !== undefined ? nonNegNum(s.nextDueOdometer, 0) : undefined,
    advanceKmAlerts: Array.isArray(s.advanceKmAlerts)
      ? s.advanceKmAlerts.slice(0, 10).map((n) => nonNegNum(n, 0))
      : undefined,
    advanceDayAlerts: Array.isArray(s.advanceDayAlerts)
      ? s.advanceDayAlerts.slice(0, 10).map((n) => nonNegNum(n, 0))
      : undefined,
    snoozedUntilDate: optStr(s.snoozedUntilDate, 20),
    snoozedUntilOdometer:
      s.snoozedUntilOdometer !== undefined ? nonNegNum(s.snoozedUntilOdometer, 0) : undefined,
    completedCount: s.completedCount !== undefined ? nonNegNum(s.completedCount, 0) : undefined,
    lastCompletedAt: optStr(s.lastCompletedAt, 40),
    active: s.active !== undefined ? Boolean(s.active) : true,
    notes: optStr(s.notes, 1000),
    visibility: s.visibility === 'personal' ? 'personal' : 'family',
    ownerMemberId: optStr(s.ownerMemberId, 128),
    clientUpdatedAt: optStr(s.updatedAt, 40),
  });
}

export function serializeVehicleDocument(uid: string, d: VehicleDocumentRecord) {
  const validTypes = [
    'rc',
    'insurance',
    'puc',
    'driving_licence',
    'purchase',
    'warranty',
    'service',
    'other',
  ];
  return stripUndefinedDeep({
    id: toSafeId(d.id, 'vdoc'),
    userId: uid,
    vehicleId: clampStr(d.vehicleId || 'veh-1', 128),
    documentType: validTypes.includes(d.documentType) ? d.documentType : 'other',
    title: clampStr(d.title || 'Vehicle Document', 160, 'Vehicle Document'),
    documentNumber: optStr(d.documentNumber, 80),
    providerName: optStr(d.providerName, 120),
    issueDate: optStr(d.issueDate, 20),
    expiryDate: optStr(d.expiryDate, 20),
    feeAmount: d.feeAmount !== undefined ? nonNegNum(d.feeAmount, 0) : undefined,
    paymentMethod: optStr(d.paymentMethod, 60),
    bankAccountId: optStr(d.bankAccountId, 128),
    recordAsExpense: d.recordAsExpense !== undefined ? Boolean(d.recordAsExpense) : undefined,
    linkedExpenseId: optStr(d.linkedExpenseId, 128),
    alertDaysBefore: Array.isArray(d.alertDaysBefore)
      ? d.alertDaysBefore.slice(0, 10).map((n) => nonNegNum(n, 0))
      : undefined,
    fileUrl: optStr(d.fileUrl, 500),
    fileName: optStr(d.fileName, 160),
    notes: optStr(d.notes, 1000),
    visibility: d.visibility === 'personal' ? 'personal' : 'family',
    ownerMemberId: optStr(d.ownerMemberId, 128),
    clientUpdatedAt: optStr(d.updatedAt, 40),
  });
}

export function serializeChitti(uid: string, rawChitti: ChittiRecord) {
  const c = normalizeChittiRecord(rawChitti || {});
  const totalMonthsClamped = Math.min(600, Math.max(0, Math.round(nonNegNum(c.totalMonths, 0))));
  return stripUndefinedDeep({
    id: toSafeId(c.id, 'chit'),
    userId: uid,
    name: clampStr(c.name || 'Chitty', 120, 'Chitty'),
    setupType: c.setupType === 'running' ? 'running' : 'new',
    totalPotAmount: nonNegNum(c.totalPotAmount, 0),
    monthlyInstallment: nonNegNum(c.monthlyInstallment, 0),
    totalMonths: totalMonthsClamped,
    startDate: clampStr(c.startDate || getISTDateString(), 20, getISTDateString()),
    prizeTaken: Boolean(c.prizeTaken),
    prizeReceivedDate: c.prizeTaken ? optStr(c.prizeReceivedDate, 20) : undefined,
    actualCashReceived:
      c.prizeTaken && c.actualCashReceived !== undefined
        ? nonNegNum(c.actualCashReceived, 0)
        : undefined,
    prizeBankAccountId: c.prizeTaken ? optStr(c.prizeBankAccountId, 128) : undefined,
    currentBiddingType: c.currentBiddingType === 'double' ? 'double' : 'single',
    status: c.status === 'completed' ? 'completed' : 'active',
    paymentHistory: (Array.isArray(c.paymentHistory) ? c.paymentHistory : [])
      .slice(0, 600)
      .map((p) => {
        const origin = p?.historyOrigin === 'historical' ? 'historical' : 'current';
        const status = p?.paymentStatus === 'pending' ? 'pending' : 'paid';
        const monthNum =
          typeof p?.monthNumber === 'number' && Number.isFinite(p.monthNumber) && p.monthNumber >= 1
            ? Math.min(600, Math.round(p.monthNumber))
            : undefined;
        return {
          id: toSafeId(p?.id, 'chitpay'),
          date: clampStr(p?.date || getISTDateString(), 20, getISTDateString()),
          amountPaid: nonNegNum(p?.amountPaid, 0),
          biddingType: p?.biddingType === 'double' ? 'double' : 'single',
          monthsCredited: p?.biddingType === 'double' ? 2 : 1,
          paymentMethod: clampStr(
            p?.paymentMethod || (origin === 'historical' ? 'Historical' : 'Bank Transfer'),
            60,
            origin === 'historical' ? 'Historical' : 'Bank Transfer'
          ),
          bankAccountId: clampStr(
            p?.bankAccountId || (origin === 'historical' ? 'historical' : 'acc-cash'),
            128,
            origin === 'historical' ? 'historical' : 'acc-cash'
          ),
          historyOrigin: origin,
          paymentStatus: status,
          monthNumber: monthNum,
          monthLabel: optStr(p?.monthLabel, 40),
          notes: optStr(p?.notes, 500),
          updatedAt: optStr(p?.updatedAt, 40),
        };
      }),
    notes: optStr(c.notes, 1000),
    visibility: c.visibility === 'personal' ? 'personal' : 'family',
    ownerMemberId: optStr(c.ownerMemberId, 128),
    clientUpdatedAt: optStr(c.updatedAt, 40),
  });
}

export function serializeRentLeaseEntry(uid: string, entry: RentLeaseEntry) {
  const validDirections = ['rent_paid', 'rent_received', 'lease_paid', 'lease_received'];
  const validStatuses = ['paid', 'received', 'pending'];
  const dateStr = clampStr(entry.date || getISTDateString(), 20, getISTDateString());
  return stripUndefinedDeep({
    id: toSafeId(entry.id, 'rl'),
    userId: uid,
    entryType: validDirections.includes(entry.entryType) ? entry.entryType : 'rent_paid',
    propertyName: clampStr((entry.propertyName || '').trim() || 'Property', 160, 'Property'),
    partyName: optStr(entry.partyName, 120),
    amount: Math.max(0.01, nonNegNum(entry.amount, 0.01)),
    date: dateStr,
    monthKey: optStr(entry.monthKey || dateStr.slice(0, 7), 20),
    description: optStr(entry.description, 500),
    paymentMethod: clampStr(entry.paymentMethod || 'Bank Transfer', 60, 'Bank Transfer'),
    bankAccountId: clampStr(entry.bankAccountId || 'acc-cash', 128, 'acc-cash'),
    status: entry.status && validStatuses.includes(entry.status) ? entry.status : undefined,
    enteredBy: optStr(entry.enteredBy, 80),
    visibility: entry.visibility === 'personal' ? 'personal' : 'family',
    ownerMemberId: optStr(entry.ownerMemberId, 128),
    clientUpdatedAt: optStr(entry.updatedAt, 40),
  });
}

export function serializeWorkspaceMember(
  ownerUid: string,
  member: FamilyWorkspaceMember & { inviteId?: string }
) {
  const validRoles = ['Owner', 'Family Admin', 'Family Member', 'View Only'];
  const memberUid = toSafeId(member.uid, 'member');
  const role = validRoles.includes(member.role) ? member.role : 'View Only';
  return stripUndefinedDeep({
    uid: memberUid,
    userId: ownerUid,
    email: clampStr((member.email || '').trim().toLowerCase(), 254),
    displayName: clampStr((member.displayName || '').trim() || 'Family Member', 120, 'Family Member'),
    role,
    active: member.active !== false,
    permissions: normalizePermissionsMatrix(member.permissions, role),
    invitedByUid: optStr(member.invitedByUid || ownerUid, 128),
    inviteId: optStr(member.inviteId, 128),
    joinedAt: clampStr(member.joinedAt || new Date().toISOString(), 40),
    clientUpdatedAt: optStr(member.updatedAt, 40),
  });
}

export function serializeWorkspaceInvite(invite: FamilyWorkspaceInvite) {
  const validRoles = ['Family Admin', 'Family Member', 'View Only'];
  const validStatuses = ['pending', 'accepted', 'revoked', 'expired'];
  const role = validRoles.includes(invite.role) ? invite.role : 'Family Member';
  const emailTrim = (invite.invitedEmail || '').trim();
  const emailLower = (invite.invitedEmailLower || emailTrim).trim().toLowerCase();
  return stripUndefinedDeep({
    id: toSafeId(invite.id, 'finv'),
    userId: toSafeId(invite.ownerUid, 'owner'),
    ownerUid: toSafeId(invite.ownerUid, 'owner'),
    ownerName: clampStr((invite.ownerName || '').trim() || 'Workspace Owner', 120, 'Workspace Owner'),
    ownerEmail: optStr(invite.ownerEmail, 254),
    invitedEmail: clampStr(emailTrim || emailLower, 254),
    invitedEmailLower: clampStr(emailLower, 254),
    invitedName: optStr(invite.invitedName, 120),
    role,
    permissions: normalizePermissionsMatrix(invite.permissions, role),
    status: validStatuses.includes(invite.status) ? invite.status : 'pending',
    expiresAt: clampStr(invite.expiresAt || new Date(Date.now() + 7 * 86400_000).toISOString(), 40),
    clientCreatedAt: clampStr(invite.createdAt || new Date().toISOString(), 40),
    acceptedByUid: optStr(invite.acceptedByUid, 128),
    acceptedAt: optStr(invite.acceptedAt, 40),
    revokedAt: optStr(invite.revokedAt, 40),
    clientUpdatedAt: optStr(invite.updatedAt, 40),
  });
}

export function serializeUserWorkspaceLink(link: UserWorkspaceLink) {
  const validRoles = ['Owner', 'Family Admin', 'Family Member', 'View Only'];
  const uid = toSafeId(link.uid, 'user');
  return stripUndefinedDeep({
    uid,
    userId: uid,
    activeWorkspaceOwnerUid: clampStr(link.activeWorkspaceOwnerUid || uid, 128),
    workspaceName: optStr(link.workspaceName, 120),
    role: validRoles.includes(link.role) ? link.role : 'Owner',
    clientUpdatedAt: optStr(link.updatedAt, 40),
  });
}

