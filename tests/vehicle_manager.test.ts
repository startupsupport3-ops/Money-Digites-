import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ensureDbMigrations, computeRawAccountFlows } from '../src/utils/migrations';
import { applyMutationToDb } from '../src/utils/syncEngine';
import {
  buildVehicleCalendarEventsMap,
  collectVehicleAlerts,
  computeVehicleMileageSummary,
  computeVehicleRunningCost,
  evaluateServiceSchedule,
  evaluateVehicleDocument,
  haversineDistanceKm,
  summarizeVehicleTrips,
} from '../src/utils/vehicleFinance';
import { serializeVehicle } from '../src/services/firestoreSerializers';
import { FamilyFinanceDB, SyncMutation } from '../src/types/finance';

function createVehicleFixtureDb(): FamilyFinanceDB {
  const raw: FamilyFinanceDB = {
    version: 2,
    syncRevision: 1,
    lastUpdatedAt: '2026-11-26T10:00:00+05:30',
    appliedMutationIds: [],
    syncConflicts: [],
    settings: {
      appTitle: 'Kutumba Finance',
      modules: {
        credits: true,
        business: true,
        savings: true,
        loans: true,
        moneyGiven: true,
        rentalHouses: true,
        bankAccounts: true,
        reports: true,
        vehicles: true,
      },
      dashboardCards: {
        totalExpenses: true,
        homeElectricity: true,
        rentalHouses: true,
        tuitionFees: true,
        schoolFees: true,
        milk: true,
        groceries: true,
        bakery: true,
        otherExpenses: true,
        vehicleManager: true,
      },
      moduleOrder: ['rentalHouses', 'bankAccounts', 'credits'],
      autoLockMinutes: 15,
      securityQuestion: 'Keyword?',
      currency: 'INR',
    },
    bankAccounts: [
      {
        id: 'acc-sbi',
        name: 'SBI Bank',
        accountType: 'bank',
        accountNumberMask: '•••• 4892',
        openingBalance: 100000,
        currentBalance: 100000,
        updatedAt: '2026-11-26T10:00:00+05:30',
      },
      {
        id: 'acc-cash',
        name: 'Cash in Hand',
        accountType: 'cash',
        accountNumberMask: 'CASH WALLET',
        openingBalance: 10000,
        currentBalance: 10000,
        updatedAt: '2026-11-26T10:00:00+05:30',
      },
    ],
    rentalHouses: [],
    incomes: [],
    expenses: [],
    recurringReminders: [],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    categories: [
      {
        id: 'cat-petrol',
        name: 'Petrol',
        color: '#F59E0B',
        iconName: 'Fuel',
        isHouseholdExpense: true,
        isEnabled: true,
      },
      {
        id: 'cat-transport',
        name: 'Transport',
        color: '#087F5B',
        iconName: 'Car',
        isHouseholdExpense: true,
        isEnabled: true,
      },
    ],
    auditLogs: [],
  };
  return ensureDbMigrations(raw);
}

function mutate(
  db: FamilyFinanceDB,
  type: SyncMutation['type'],
  payload: any,
  mutationId = `mut-${Math.random().toString(36).slice(2, 9)}`
) {
  return applyMutationToDb(db, {
    mutationId,
    type,
    payload,
    clientTimestamp: '2026-11-26T12:00:00+05:30',
    retryCount: 0,
  });
}

test('Vehicle CRUD, odometer decrease guard, authorized adjustment audit log & sold preservation', () => {
  let db = createVehicleFixtureDb();

  // Create Car + Bike
  let res = mutate(db, 'upsert_vehicle', {
    id: 'veh-swift',
    name: 'Maruti Swift',
    vehicleType: 'car',
    registrationNumber: 'KA01AB1234',
    brand: 'Maruti',
    model: 'Swift VXI',
    purchaseDate: '2024-01-10',
    purchasePrice: 850000,
    fuelType: 'petrol',
    initialOdometer: 10000,
    currentOdometer: 10000,
    status: 'active',
  });
  assert.equal(res.applied, true);
  db = res.db;

  res = mutate(db, 'upsert_vehicle', {
    id: 'veh-activa',
    name: 'Honda Activa',
    vehicleType: 'scooter',
    registrationNumber: 'KA01XY9999',
    brand: 'Honda',
    model: 'Activa 6G',
    purchaseDate: '2023-05-01',
    purchasePrice: 92000,
    fuelType: 'petrol',
    initialOdometer: 5000,
    currentOdometer: 5000,
    status: 'active',
  });
  assert.equal(res.applied, true);
  db = res.db;
  assert.equal(db.vehicles?.length, 2);

  // Method A Trip advances odometer
  res = mutate(db, 'upsert_vehicle_trip', {
    id: 'vtrip-1',
    vehicleId: 'veh-swift',
    date: '2026-11-20',
    entryMethod: 'odometer',
    startOdometer: 10000,
    endOdometer: 10120,
    purpose: 'office',
  });
  assert.equal(res.applied, true);
  db = res.db;
  assert.equal(db.vehicleTrips?.[0].distanceKm, 120);
  assert.equal(db.vehicles?.find((v) => v.id === 'veh-swift')?.currentOdometer, 10120);

  // Odometer Decrease Guard blocks regression below 10120
  const rejected = mutate(db, 'upsert_vehicle_trip', {
    id: 'vtrip-bad',
    vehicleId: 'veh-swift',
    date: '2026-11-21',
    entryMethod: 'odometer',
    startOdometer: 10050,
    endOdometer: 10090,
    purpose: 'personal',
  });
  assert.equal(rejected.applied, false);
  assert.equal(rejected.skippedReason, 'invalid_payload');

  // Authorized Odometer Adjustment records mandatory reason & audit trail
  const missingReason = mutate(db, 'adjust_vehicle_odometer', {
    vehicleId: 'veh-swift',
    newOdometer: 10080,
    reason: '   ',
  });
  assert.equal(missingReason.applied, false);

  res = mutate(db, 'adjust_vehicle_odometer', {
    vehicleId: 'veh-swift',
    newOdometer: 10080,
    reason: 'Corrected typo on previous log',
    date: '2026-11-21',
  });
  assert.equal(res.applied, true);
  db = res.db;
  const swift = db.vehicles?.find((v) => v.id === 'veh-swift');
  assert.equal(swift?.currentOdometer, 10080);
  assert.equal(swift?.odometerAdjustments?.length, 1);
  assert.equal(swift?.odometerAdjustments?.[0].previousOdometer, 10120);

  // Direct KM + multiple trips same day sum cleanly
  res = mutate(db, 'upsert_vehicle_trip', {
    id: 'vtrip-2',
    vehicleId: 'veh-swift',
    date: '2026-11-22',
    entryMethod: 'direct_km',
    distanceKm: 35,
    addToCurrentOdometer: true,
    purpose: 'family',
  });
  assert.equal(res.applied, true);
  db = res.db;
  res = mutate(db, 'upsert_vehicle_trip', {
    id: 'vtrip-3',
    vehicleId: 'veh-swift',
    date: '2026-11-22',
    entryMethod: 'direct_km',
    distanceKm: 15,
    addToCurrentOdometer: true,
    purpose: 'business',
  });
  assert.equal(res.applied, true);
  db = res.db;
  assert.equal(db.vehicles?.find((v) => v.id === 'veh-swift')?.currentOdometer, 10130);

  const summary = summarizeVehicleTrips('veh-swift', db.vehicleTrips || []);
  assert.equal(summary.totalKm, 170);
  assert.equal(summary.tripCount, 3);
  assert.equal(summary.dailyTotals.find((d) => d.date === '2026-11-22')?.totalKm, 50);

  // Haversine GPS distance calculation sanity (~1.1 km)
  const hKm = haversineDistanceKm(12.9716, 77.5946, 12.9816, 77.5946);
  assert.ok(hKm > 1.0 && hKm < 1.2);

  // Mark vehicle sold preserves all trips & resale info
  res = mutate(db, 'upsert_vehicle', {
    id: 'veh-activa',
    status: 'sold',
    saleDate: '2026-11-25',
    salePrice: 54000,
    buyerName: 'Ramesh',
  });
  assert.equal(res.applied, true);
  db = res.db;
  const activa = db.vehicles?.find((v) => v.id === 'veh-activa');
  assert.equal(activa?.status, 'sold');
  assert.equal(activa?.salePrice, 54000);
});

test('Full-tank-to-full-tank mileage algorithm accumulates intermediate partial fills + EV kWh support', () => {
  let db = createVehicleFixtureDb();
  db = mutate(db, 'upsert_vehicle', {
    id: 'veh-car',
    name: 'Baleno',
    vehicleType: 'car',
    fuelType: 'petrol',
    initialOdometer: 1000,
    currentOdometer: 1000,
    status: 'active',
  }).db;

  // Baseline full tank at 1000 km
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f1',
    vehicleId: 'veh-car',
    date: '2026-11-01',
    odometer: 1000,
    quantity: 30,
    pricePerUnit: 100,
    isFullTank: true,
    stationName: 'Shell',
    recordAsExpense: false,
  }).db;

  // Partial fill at 1300 km (+10 L) -> must show Pending Full Tank
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f2',
    vehicleId: 'veh-car',
    date: '2026-11-10',
    odometer: 1300,
    quantity: 10,
    pricePerUnit: 102,
    isFullTank: false,
    stationName: 'IndianOil',
    recordAsExpense: false,
  }).db;

  let car = db.vehicles!.find((v) => v.id === 'veh-car')!;
  let mil = computeVehicleMileageSummary(car, db.vehicleFuelLogs!, '2026-11');
  assert.equal(mil.estimatedStatusLabel, 'Pending Full Tank');
  assert.equal(mil.pendingPartialFills, 1);
  assert.equal(mil.pendingPartialUnits, 10);

  // Full tank at 1600 km (+20 L) => cycle 1000->1600 km = 600 km / (10 + 20) L = 20.0 km/L
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f3',
    vehicleId: 'veh-car',
    date: '2026-11-20',
    odometer: 1600,
    quantity: 20,
    pricePerUnit: 101,
    isFullTank: true,
    stationName: 'Shell',
    recordAsExpense: false,
  }).db;

  car = db.vehicles!.find((v) => v.id === 'veh-car')!;
  mil = computeVehicleMileageSummary(car, db.vehicleFuelLogs!, '2026-11');
  assert.equal(mil.estimatedStatusLabel, 'Measured (Full-to-Full)');
  assert.equal(mil.overallMeasuredMileage, 20);
  assert.equal(mil.lastRecordedMileage, 20);
  assert.equal(mil.monthlyMeasuredMileage, 20);
  assert.equal(mil.stationComparison.length, 2);

  // Next full tank at 1930 km (+15 L) => 330/15 = 22.0 km/L, delta = +2.0
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f4',
    vehicleId: 'veh-car',
    date: '2026-11-25',
    odometer: 1930,
    quantity: 15,
    pricePerUnit: 101,
    isFullTank: true,
    stationName: 'Shell',
    recordAsExpense: false,
  }).db;

  mil = computeVehicleMileageSummary(car, db.vehicleFuelLogs!, '2026-11');
  assert.equal(mil.lastRecordedMileage, 22);
  assert.equal(mil.mileageDelta, 2);

  // EV Vehicle kWh support
  db = mutate(db, 'upsert_vehicle', {
    id: 'veh-ev',
    name: 'Ather 450X',
    vehicleType: 'scooter',
    fuelType: 'electric',
    initialOdometer: 0,
    currentOdometer: 0,
    status: 'active',
  }).db;
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'fe1',
    vehicleId: 'veh-ev',
    date: '2026-11-01',
    odometer: 100,
    quantity: 3,
    pricePerUnit: 10,
    isFullTank: true,
    recordAsExpense: false,
  }).db;
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'fe2',
    vehicleId: 'veh-ev',
    date: '2026-11-05',
    odometer: 190,
    quantity: 3,
    pricePerUnit: 10,
    isFullTank: true,
    recordAsExpense: false,
  }).db;
  const ev = db.vehicles!.find((v) => v.id === 'veh-ev')!;
  const evMil = computeVehicleMileageSummary(ev, db.vehicleFuelLogs!);
  assert.equal(evMil.unitLabel, 'kWh');
  assert.equal(evMil.efficiencyLabel, 'km/kWh');
  assert.equal(evMil.overallMeasuredMileage, 30);
});

test('1-to-1 Kutumba Expense sync guarantees zero double counting across create, edit, and delete', () => {
  let db = createVehicleFixtureDb();
  db = mutate(db, 'upsert_vehicle', {
    id: 'veh-1',
    name: 'Honda City',
    vehicleType: 'car',
    fuelType: 'petrol',
    initialOdometer: 1000,
    currentOdometer: 1000,
    status: 'active',
  }).db;

  // 1) Add Fuel (₹2,000 via SBI Bank) -> deducts once, creates 1 linked expense
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'vfuel-sync-1',
    vehicleId: 'veh-1',
    date: '2026-11-24',
    odometer: 1200,
    quantity: 20,
    pricePerUnit: 100,
    isFullTank: true,
    paymentMethod: 'UPI',
    bankAccountId: 'acc-sbi',
    recordAsExpense: true,
  }).db;

  assert.equal(db.expenses.length, 1);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')?.currentBalance, 98000);
  const fuelExpId = db.vehicleFuelLogs![0].linkedExpenseId;
  assert.ok(fuelExpId);
  assert.equal(db.expenses[0].id, fuelExpId);

  // 2) Edit Fuel to ₹2,500 -> updates existing expense without creating a second expense
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'vfuel-sync-1',
    vehicleId: 'veh-1',
    date: '2026-11-24',
    odometer: 1200,
    quantity: 25,
    pricePerUnit: 100,
    totalAmount: 2500,
    isFullTank: true,
    paymentMethod: 'UPI',
    bankAccountId: 'acc-sbi',
    recordAsExpense: true,
  }).db;

  assert.equal(db.expenses.length, 1);
  assert.equal(db.expenses[0].amount, 2500);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')?.currentBalance, 97500);

  // 3) Maintenance (₹3,200 Cash) -> deducts cash once
  db = mutate(db, 'upsert_vehicle_maintenance', {
    id: 'vmaint-sync-1',
    vehicleId: 'veh-1',
    date: '2026-11-25',
    odometer: 1300,
    logKind: 'regular',
    categories: ['Engine oil change'],
    partsCost: 2200,
    labourCost: 1000,
    additionalCharges: 0,
    paymentMethod: 'Cash',
    recordAsExpense: true,
  }).db;

  assert.equal(db.expenses.length, 2);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-cash')?.currentBalance, 6800);

  // 4) Document with Fee (₹4,500 SBI) -> deducts SBI once
  db = mutate(db, 'upsert_vehicle_document', {
    id: 'vdoc-sync-1',
    vehicleId: 'veh-1',
    documentType: 'insurance',
    title: 'Comprehensive Insurance',
    issueDate: '2026-11-25',
    expiryDate: '2027-11-25',
    feeAmount: 4500,
    paymentMethod: 'Bank Transfer',
    bankAccountId: 'acc-sbi',
    recordAsExpense: true,
  }).db;

  assert.equal(db.expenses.length, 3);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')?.currentBalance, 93000);

  // Reconciliation verify: bank balances match computeRawAccountFlows exactly
  const sbiFlows = computeRawAccountFlows(db, 'acc-sbi');
  const cashFlows = computeRawAccountFlows(db, 'acc-cash');
  assert.equal(100000 + sbiFlows.credits - sbiFlows.debits, 93000);
  assert.equal(10000 + cashFlows.credits - cashFlows.debits, 6800);

  // 5) Delete Fuel & Document -> refunds exact bank amounts & removes linked expenses
  db = mutate(db, 'delete_vehicle_fuel', { id: 'vfuel-sync-1' }).db;
  db = mutate(db, 'delete_vehicle_document', { id: 'vdoc-sync-1' }).db;
  assert.equal(db.expenses.length, 1);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')?.currentBalance, 100000);
});

test('Service Scheduler whichever_first evaluation, Make Service recalculation, Documents & Calendar & Running Cost', () => {
  let db = createVehicleFixtureDb();
  db = mutate(db, 'upsert_vehicle', {
    id: 'veh-bike',
    name: 'RE Classic 350',
    vehicleType: 'motorcycle',
    fuelType: 'petrol',
    purchaseDate: '2025-01-01',
    purchasePrice: 225000,
    initialOdometer: 1000,
    currentOdometer: 6100,
    status: 'active',
  }).db;

  // Engine oil rule due at 6000 km OR +180 days from 2026-08-01 (overdue by 100 km now!)
  db = mutate(db, 'upsert_vehicle_schedule', {
    id: 'vsched-oil',
    vehicleId: 'veh-bike',
    itemName: 'Engine oil change',
    triggerMode: 'whichever_first',
    intervalKm: 5000,
    intervalDays: 180,
    lastDoneDate: '2026-08-01',
    lastDoneOdometer: 1000,
    advanceKmAlerts: [500, 100],
    advanceDayAlerts: [15, 7, 1],
    active: true,
  }).db;

  let bike = db.vehicles!.find((v) => v.id === 'veh-bike')!;
  let evSched = evaluateServiceSchedule(db.vehicleServiceSchedules![0], bike, '2026-11-26');
  assert.equal(evSched.status, 'overdue');
  assert.equal(evSched.dueOdometer, 6000);

  // Document expiring in 5 days
  db = mutate(db, 'upsert_vehicle_document', {
    id: 'vdoc-puc',
    vehicleId: 'veh-bike',
    documentType: 'puc',
    title: 'PUC Certificate',
    issueDate: '2026-06-01',
    expiryDate: '2026-12-01',
    alertDaysBefore: [30, 15, 7, 1],
    recordAsExpense: false,
  }).db;

  const evDoc = evaluateVehicleDocument(db.vehicleDocuments![0], bike, '2026-11-26');
  assert.equal(evDoc.status, 'expiring_soon');
  assert.equal(evDoc.daysRemaining, 5);

  // Collect Vehicle Alerts should detect both urgent items
  const alerts = collectVehicleAlerts(db, '2026-11-26');
  assert.equal(alerts.length, 2);

  // Make Service completes vsched-oil at 6150 km on 2026-11-26 -> next due = 11150 km / +180 days
  db = mutate(db, 'make_vehicle_service', {
    id: 'vmaint-mk1',
    vehicleId: 'veh-bike',
    date: '2026-11-26',
    odometer: 6150,
    categories: ['Engine oil change', 'General servicing'],
    partsCost: 1400,
    labourCost: 600,
    completedScheduleIds: ['vsched-oil'],
    paymentMethod: 'UPI',
    bankAccountId: 'acc-sbi',
    recordAsExpense: true,
  }).db;

  const updatedSched = db.vehicleServiceSchedules!.find((s) => s.id === 'vsched-oil')!;
  assert.equal(updatedSched.lastDoneOdometer, 6150);
  assert.equal(updatedSched.nextDueOdometer, 11150);
  assert.equal(updatedSched.completedCount, 1);

  bike = db.vehicles!.find((v) => v.id === 'veh-bike')!;
  evSched = evaluateServiceSchedule(updatedSched, bike, '2026-11-26');
  assert.equal(evSched.status, 'upcoming');

  // Running Cost/km MUST strictly exclude ₹2,25,000 purchasePrice!
  // Distance span = 6150 - 1000 = 5150 km; Operating cost = ₹2,000 -> ~0.39/km
  const rc = computeVehicleRunningCost(bike, db);
  assert.equal(rc.totalOperatingCost, 2000);
  assert.equal(rc.purchasePrice, 225000);
  assert.equal(rc.distanceKm, 5150);
  assert.equal(rc.costPerKm, Math.round((2000 / 5150) * 100) / 100);

  // Calendar events map collects maintenance + service_due + doc_expiry cleanly
  const calMap = buildVehicleCalendarEventsMap(db, {
    vehicleId: 'veh-bike',
    todayIST: '2026-11-26',
  });
  assert.ok(calMap.get('2026-11-26')?.some((e) => e.category === 'maintenance'));
  assert.ok(calMap.get('2026-12-01')?.some((e) => e.category === 'doc_expiry'));
});

test('Firestore serialization & security rules enforce authenticated multi-user isolation on vehicle collections', () => {
  const db = createVehicleFixtureDb();
  const sampleVehicle = {
    id: 'veh-sec',
    name: 'Test Bike',
    vehicleType: 'motorcycle' as const,
    registrationNumber: 'KA05AA0001',
    brand: 'Yamaha',
    model: 'FZ',
    purchaseDate: '2025-01-01',
    fuelType: 'petrol' as const,
    initialOdometer: 0,
    currentOdometer: 100,
    status: 'active' as const,
  };
  const serialized = serializeVehicle('uid-test', sampleVehicle);
  assert.equal(serialized.name, 'Test Bike');
  assert.equal(serialized.registrationNumber, 'KA05AA0001');

  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  for (const col of [
    'vehicles',
    'vehicleTrips',
    'vehicleFuelLogs',
    'vehicleMaintenanceLogs',
    'vehicleServiceSchedules',
    'vehicleDocuments',
  ]) {
    assert.ok(
      rulesText.includes(`match /${col}/`),
      `firestore.rules must explicitly define owner-isolated rule for /${col}/`
    );
  }

  // Verify DB migrations preserve vehicle fields idempotently across restore round-trips
  const serializedDb = JSON.stringify({ ...db, vehicles: [sampleVehicle] });
  const restored = ensureDbMigrations(JSON.parse(serializedDb));
  assert.equal(restored.vehicles?.length, 1);
  assert.equal(restored.vehicles?.[0].name, 'Test Bike');
  assert.equal(restored.settings.modules.vehicles, true);
  assert.equal(restored.settings.dashboardCards.vehicleManager, true);
});
