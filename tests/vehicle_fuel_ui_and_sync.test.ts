import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getISTDateString, getISTTimeString } from '../src/utils/dateIST';
import { ensureDbMigrations, computeRawAccountFlows } from '../src/utils/migrations';
import { applyMutationToDb } from '../src/utils/syncEngine';
import {
  buildVehiclePeriodicReports,
  calculateFuelEntryAmounts,
  computeVehicleMileageSummary,
  computeVehicleOdometerTimeline,
  computeVehicleOverviewMetrics,
  DEFAULT_INITIAL_PETROL_PRICE,
  findPreviousOdometerReading,
  formatINRWithDecimals,
  getSavedFuelPricePreference,
  resolveFuelPriceWithSource,
  resolveRememberedFuelPrice,
} from '../src/utils/vehicleFinance';
import { getCashAccount, getRegisteredBankAccounts } from '../src/utils/expenseHelpers';
import { serializeVehicleFuelLog, serializeVehicleTrip } from '../src/services/firestoreSerializers';
import { FamilyFinanceDB, SyncMutation } from '../src/types/finance';

const rootDir = path.resolve(import.meta.dirname, '..');

function createFixtureDb(): FamilyFinanceDB {
  return ensureDbMigrations({
    version: 2,
    syncRevision: 1,
    lastUpdatedAt: '2026-11-27T10:00:00+05:30',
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
        openingBalance: 40000,
        currentBalance: 40000,
        updatedAt: '2026-11-27T10:00:00+05:30',
      },
      {
        id: 'acc-hdfc',
        name: 'HDFC Bank',
        accountType: 'bank',
        accountNumberMask: '•••• 1234',
        openingBalance: 50000,
        currentBalance: 50000,
        updatedAt: '2026-11-27T10:00:00+05:30',
      },
      {
        id: 'acc-canara',
        name: 'Canara Bank',
        accountType: 'bank',
        accountNumberMask: '•••• 9012',
        openingBalance: 30000,
        currentBalance: 30000,
        updatedAt: '2026-11-27T10:00:00+05:30',
      },
      {
        id: 'acc-cash',
        name: 'Cash in Hand',
        accountType: 'cash',
        accountNumberMask: 'CASH WALLET',
        openingBalance: 5000,
        currentBalance: 5000,
        updatedAt: '2026-11-27T10:00:00+05:30',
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
    ],
    auditLogs: [],
  });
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
    clientTimestamp: '2026-11-27T14:30:00+05:30',
    retryCount: 0,
  });
}

test('getISTDateString and getISTTimeString produce valid auto-populated IST date and HH:mm time', () => {
  const sampleUtc = new Date('2026-11-27T18:45:00.000Z'); // 00:15 next day in IST (+05:30)
  assert.equal(getISTDateString(sampleUtc), '2026-11-28');
  assert.equal(getISTTimeString(sampleUtc), '00:15');

  const nowTime = getISTTimeString();
  assert.match(nowTime, /^([01]\d|2[0-3]):[0-5]\d$/);
});

test('Fuel & Mileage lifecycle: add, partial refills, full-tank closure, edit, toggle expense sync, delete, and refresh roundtrip', () => {
  let db = createFixtureDb();
  db = mutate(db, 'upsert_vehicle', {
    id: 'veh-petrol',
    name: 'Hyundai i20',
    vehicleType: 'car',
    fuelType: 'petrol',
    initialOdometer: 10000,
    currentOdometer: 10000,
    status: 'active',
  }).db;

  // 1. Add baseline full tank: 20L @ ₹100 = ₹2,000 via UPI (HDFC)
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f-base',
    vehicleId: 'veh-petrol',
    date: '2026-11-01',
    time: '08:30',
    odometer: 10000,
    fuelType: 'petrol',
    quantity: 20,
    pricePerUnit: 100,
    totalAmount: 2000,
    paymentMethod: 'UPI',
    bankAccountId: 'acc-hdfc',
    isFullTank: true,
    recordAsExpense: true,
  }).db;

  assert.equal(db.expenses.length, 1);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-hdfc')?.currentBalance, 48000);

  // 2. Add two partial refills: must NOT generate misleading measured mileage
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f-part-1',
    vehicleId: 'veh-petrol',
    date: '2026-11-08',
    time: '11:15',
    odometer: 10200,
    fuelType: 'petrol',
    quantity: 10,
    pricePerUnit: 102,
    totalAmount: 1020,
    paymentMethod: 'Cash',
    isFullTank: false,
    recordAsExpense: true,
  }).db;

  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f-part-2',
    vehicleId: 'veh-petrol',
    date: '2026-11-15',
    time: '19:40',
    odometer: 10350,
    fuelType: 'petrol',
    quantity: 5,
    pricePerUnit: 100,
    totalAmount: 500,
    paymentMethod: 'Cash',
    isFullTank: false,
    recordAsExpense: true,
  }).db;

  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-cash')?.currentBalance, 3480);
  let car = db.vehicles!.find((v) => v.id === 'veh-petrol')!;
  let summary = computeVehicleMileageSummary(car, db.vehicleFuelLogs!, '2026-11');
  assert.equal(summary.measuredCycles.length, 0);
  assert.equal(summary.overallMeasuredMileage, null);
  assert.equal(summary.estimatedStatusLabel, 'Pending Full Tank');
  assert.equal(summary.pendingPartialFills, 2);
  assert.equal(summary.pendingPartialUnits, 15);

  // 3. Close with full tank at 10540 km with 15L -> 540 km / (10 + 5 + 15) L = 18.0 km/L
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f-close',
    vehicleId: 'veh-petrol',
    date: '2026-11-24',
    time: '17:05',
    odometer: 10540,
    fuelType: 'petrol',
    quantity: 15,
    pricePerUnit: 100,
    totalAmount: 1500,
    paymentMethod: 'UPI',
    bankAccountId: 'acc-hdfc',
    isFullTank: true,
    recordAsExpense: true,
  }).db;

  car = db.vehicles!.find((v) => v.id === 'veh-petrol')!;
  assert.equal(car.currentOdometer, 10540);
  summary = computeVehicleMileageSummary(car, db.vehicleFuelLogs!, '2026-11');
  assert.equal(summary.measuredCycles.length, 1);
  assert.equal(summary.measuredCycles[0].logId, 'f-close');
  assert.equal(summary.measuredCycles[0].mileage, 18);
  assert.equal(summary.overallMeasuredMileage, 18);
  assert.equal(summary.pendingPartialFills, 0);
  assert.equal(db.expenses.length, 4);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-hdfc')?.currentBalance, 46500);

  // 4. Edit f-close: change quantity to 12L (₹1,200) & switch payment from HDFC UPI to Cash
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f-close',
    vehicleId: 'veh-petrol',
    date: '2026-11-24',
    time: '17:05',
    odometer: 10540,
    fuelType: 'petrol',
    quantity: 12,
    pricePerUnit: 100,
    totalAmount: 1200,
    paymentMethod: 'Cash',
    isFullTank: true,
    recordAsExpense: true,
  }).db;

  // Still strictly 4 expenses (no duplicate!), HDFC refunded ₹1,500 -> 48,000, Cash deducted ₹1,200 -> 2,280
  assert.equal(db.expenses.length, 4);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-hdfc')?.currentBalance, 48000);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-cash')?.currentBalance, 2280);
  summary = computeVehicleMileageSummary(car, db.vehicleFuelLogs!, '2026-11');
  // 540 / (10 + 5 + 12 = 27) = 20.0 km/L
  assert.equal(summary.overallMeasuredMileage, 20);

  // 5. Toggle recordAsExpense OFF on edit -> removes linked expense & refunds Cash cleanly
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f-close',
    vehicleId: 'veh-petrol',
    date: '2026-11-24',
    time: '17:05',
    odometer: 10540,
    fuelType: 'petrol',
    quantity: 12,
    pricePerUnit: 100,
    totalAmount: 1200,
    paymentMethod: 'Cash',
    isFullTank: true,
    recordAsExpense: false,
  }).db;
  assert.equal(db.expenses.length, 3);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-cash')?.currentBalance, 3480);

  // Toggle recordAsExpense back ON -> recreates single linked expense & deducts Cash once
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f-close',
    vehicleId: 'veh-petrol',
    date: '2026-11-24',
    time: '17:05',
    odometer: 10540,
    fuelType: 'petrol',
    quantity: 12,
    pricePerUnit: 100,
    totalAmount: 1200,
    paymentMethod: 'Cash',
    isFullTank: true,
    recordAsExpense: true,
  }).db;
  assert.equal(db.expenses.length, 4);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-cash')?.currentBalance, 2280);

  // 6. Verify ledger flow reconciliation & Firestore serialization / DB refresh persistence
  const hdfcFlows = computeRawAccountFlows(db, 'acc-hdfc');
  const cashFlows = computeRawAccountFlows(db, 'acc-cash');
  assert.equal(50000 + hdfcFlows.credits - hdfcFlows.debits, 48000);
  assert.equal(5000 + cashFlows.credits - cashFlows.debits, 2280);

  const serializedLog = serializeVehicleFuelLog('uid-demo', db.vehicleFuelLogs![3]);
  assert.equal(serializedLog.time, '17:05');
  assert.equal(serializedLog.totalAmount, 1200);

  const rehydrated = ensureDbMigrations(JSON.parse(JSON.stringify(db)));
  assert.equal(rehydrated.vehicleFuelLogs?.length, 4);
  assert.equal(rehydrated.expenses.length, 4);

  // 7. Delete f-close -> refunds ₹1,200 cash and removes linked expense
  db = mutate(db, 'delete_vehicle_fuel', { id: 'f-close' }).db;
  assert.equal(db.vehicleFuelLogs?.length, 3);
  assert.equal(db.expenses.length, 3);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-cash')?.currentBalance, 3480);
});

test('EV charging keeps kWh, cost per kWh, and km/kWh separate from petrol/litre math', () => {
  let db = createFixtureDb();
  db = mutate(db, 'upsert_vehicle', {
    id: 'veh-ev',
    name: 'Tata Nexon EV',
    vehicleType: 'car',
    fuelType: 'electric',
    initialOdometer: 2000,
    currentOdometer: 2000,
    status: 'active',
  }).db;

  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'ev-1',
    vehicleId: 'veh-ev',
    date: '2026-11-10',
    odometer: 2000,
    fuelType: 'electric',
    quantity: 30,
    pricePerUnit: 12,
    totalAmount: 360,
    paymentMethod: 'UPI',
    bankAccountId: 'acc-hdfc',
    isFullTank: true,
    recordAsExpense: true,
  }).db;

  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'ev-2',
    vehicleId: 'veh-ev',
    date: '2026-11-18',
    odometer: 2240,
    fuelType: 'electric',
    quantity: 30,
    pricePerUnit: 12,
    totalAmount: 360,
    paymentMethod: 'UPI',
    bankAccountId: 'acc-hdfc',
    isFullTank: true,
    recordAsExpense: true,
  }).db;

  const ev = db.vehicles!.find((v) => v.id === 'veh-ev')!;
  const summary = computeVehicleMileageSummary(ev, db.vehicleFuelLogs!, '2026-11');
  assert.equal(summary.isElectric, true);
  assert.equal(summary.unitLabel, 'kWh');
  assert.equal(summary.efficiencyLabel, 'km/kWh');
  assert.equal(summary.overallMeasuredMileage, 8); // 240 km / 30 kWh = 8.0 km/kWh

  // Expense sync uses EV Charging Station payee and kWh description
  const evExpense = db.expenses.find((e) => e.vehicleSourceId === 'ev-2');
  assert.ok(evExpense);
  assert.equal(evExpense.payee, 'EV Charging Station');
  assert.ok(evExpense.description?.includes('EV Charge'));
  assert.ok(evExpense.description?.includes('kWh'));
  assert.equal(evExpense.description?.includes('Litre'), false);
});

test('Fuel entry calculation supports Enter Litres (3 L @ ₹111 = ₹333.00) and Enter Amount (₹300 @ ₹111 = 2.70 L) and rejects invalid/negative/zero values', () => {
  // Method 1: Enter Litres
  const qtyCalc = calculateFuelEntryAmounts({
    entryMethod: 'quantity',
    pricePerUnit: 111,
    quantityInput: 3,
  });
  assert.equal(qtyCalc.valid, true);
  assert.equal(qtyCalc.quantity, 3);
  assert.equal(qtyCalc.totalAmount, 333);
  assert.equal(formatINRWithDecimals(qtyCalc.totalAmount), '₹333.00');

  // Method 2: Enter Amount (₹300 @ ₹111 -> 2.70 L)
  const amtCalc = calculateFuelEntryAmounts({
    entryMethod: 'amount',
    pricePerUnit: 111,
    totalAmountInput: 300,
  });
  assert.equal(amtCalc.valid, true);
  assert.equal(amtCalc.quantity, 2.7);
  assert.equal(amtCalc.totalAmount, 300);
  assert.equal(formatINRWithDecimals(amtCalc.totalAmount), '₹300.00');

  // Zero / negative / NaN / div-by-zero checks
  assert.equal(
    calculateFuelEntryAmounts({ entryMethod: 'amount', pricePerUnit: 0, totalAmountInput: 300 })
      .valid,
    false
  );
  assert.equal(
    calculateFuelEntryAmounts({ entryMethod: 'amount', pricePerUnit: 111, totalAmountInput: -100 })
      .valid,
    false
  );
  assert.equal(
    calculateFuelEntryAmounts({ entryMethod: 'quantity', pricePerUnit: -10, quantityInput: 3 })
      .valid,
    false
  );
  assert.equal(
    calculateFuelEntryAmounts({ entryMethod: 'quantity', pricePerUnit: 111, quantityInput: 0 })
      .valid,
    false
  );
  assert.equal(
    calculateFuelEntryAmounts({
      entryMethod: 'quantity',
      pricePerUnit: Number.NaN,
      quantityInput: 3,
    }).valid,
    false
  );
});

test('Remembered fuel price persists per customer account & per vehicle/fuel-type across edits, invalid inputs, and reload roundtrips', () => {
  let customerA = createFixtureDb();
  let customerB = createFixtureDb();

  // Brand-new account with zero history starts petrol at ₹110.18 default (editable) while saved preference is empty
  assert.equal(getSavedFuelPricePreference(customerA, 'veh-bike', 'petrol').price, null);
  assert.equal(resolveRememberedFuelPrice(customerA, 'veh-bike', 'petrol'), DEFAULT_INITIAL_PETROL_PRICE);
  assert.equal(resolveFuelPriceWithSource(customerA, 'veh-bike', 'petrol').source, 'initial_default');
  assert.equal(resolveRememberedFuelPrice(customerA, 'veh-suv', 'diesel'), null);
  assert.equal(resolveRememberedFuelPrice(customerA, 'veh-scooter-ev', 'electric'), null);

  customerA = mutate(customerA, 'upsert_vehicle', {
    id: 'veh-bike',
    name: 'Hero Splendor',
    vehicleType: 'motorcycle',
    fuelType: 'petrol',
    initialOdometer: 1000,
    currentOdometer: 1000,
    status: 'active',
  }).db;
  customerA = mutate(customerA, 'upsert_vehicle', {
    id: 'veh-suv',
    name: 'Mahindra XUV',
    vehicleType: 'car',
    fuelType: 'diesel',
    initialOdometer: 5000,
    currentOdometer: 5000,
    status: 'active',
  }).db;
  customerA = mutate(customerA, 'upsert_vehicle', {
    id: 'veh-scooter-ev',
    name: 'Ather EV',
    vehicleType: 'scooter',
    fuelType: 'electric',
    initialOdometer: 100,
    currentOdometer: 100,
    status: 'active',
  }).db;

  // 1. Save ₹111 on petrol bike (3 L @ ₹111 = ₹333 via Bank Account SBI)
  customerA = mutate(customerA, 'upsert_vehicle_fuel', {
    id: 'log-1',
    vehicleId: 'veh-bike',
    date: '2026-11-20',
    time: '09:00',
    odometer: 1100,
    fuelType: 'petrol',
    quantity: 3,
    pricePerUnit: 111,
    totalAmount: 333,
    paymentMethod: 'Bank Account',
    bankAccountId: 'acc-sbi',
    isFullTank: true,
    recordAsExpense: true,
  }).db;
  assert.equal(resolveRememberedFuelPrice(customerA, 'veh-bike', 'petrol'), 111);
  assert.equal(customerA.bankAccounts.find((a) => a.id === 'acc-sbi')?.currentBalance, 39667);

  // 2. Save separate prices for Diesel SUV (₹96) & EV Scooter (₹14) without overwriting Petrol price
  customerA = mutate(customerA, 'upsert_vehicle_fuel', {
    id: 'log-d1',
    vehicleId: 'veh-suv',
    date: '2026-11-21',
    time: '10:00',
    odometer: 5100,
    fuelType: 'diesel',
    quantity: 10,
    pricePerUnit: 96,
    totalAmount: 960,
    paymentMethod: 'UPI',
    bankAccountId: 'acc-canara',
    isFullTank: true,
    recordAsExpense: true,
  }).db;
  customerA = mutate(customerA, 'upsert_vehicle_fuel', {
    id: 'log-e1',
    vehicleId: 'veh-scooter-ev',
    date: '2026-11-21',
    time: '11:00',
    odometer: 150,
    fuelType: 'electric',
    quantity: 4,
    pricePerUnit: 14,
    totalAmount: 56,
    paymentMethod: 'Cash',
    isFullTank: true,
    recordAsExpense: true,
  }).db;
  assert.equal(resolveRememberedFuelPrice(customerA, 'veh-bike', 'petrol'), 111);
  assert.equal(resolveRememberedFuelPrice(customerA, 'veh-suv', 'diesel'), 96);
  assert.equal(resolveRememberedFuelPrice(customerA, 'veh-scooter-ev', 'electric'), 14);

  // 3. Invalid/unsaved fuel entry MUST NOT overwrite remembered price
  const invalidRes = mutate(customerA, 'upsert_vehicle_fuel', {
    id: 'log-bad',
    vehicleId: 'veh-bike',
    date: '2026-11-22',
    odometer: 1200,
    fuelType: 'petrol',
    quantity: 0,
    pricePerUnit: 999,
    paymentMethod: 'Cash',
  });
  assert.equal(invalidRes.applied, false);
  assert.equal(resolveRememberedFuelPrice(invalidRes.db, 'veh-bike', 'petrol'), 111);

  // 4. Edit petrol price from ₹111 -> ₹112 using Enter Amount (₹300 @ ₹112 = 2.68 L)
  const amtCalc = calculateFuelEntryAmounts({
    entryMethod: 'amount',
    pricePerUnit: 112,
    totalAmountInput: 300,
  });
  customerA = mutate(customerA, 'upsert_vehicle_fuel', {
    id: 'log-2',
    vehicleId: 'veh-bike',
    date: '2026-11-27',
    time: '12:00',
    odometer: 1250,
    fuelType: 'petrol',
    quantity: amtCalc.quantity,
    pricePerUnit: 112,
    totalAmount: amtCalc.totalAmount,
    paymentMethod: 'UPI',
    bankAccountId: 'acc-canara',
    isFullTank: false,
    recordAsExpense: true,
  }).db;
  assert.equal(resolveRememberedFuelPrice(customerA, 'veh-bike', 'petrol'), 112);

  // Editing an older log's date/notes while keeping its old price does NOT overwrite the newer ₹112 pump rate
  customerA = mutate(customerA, 'upsert_vehicle_fuel', {
    id: 'log-1',
    vehicleId: 'veh-bike',
    date: '2026-11-20',
    time: '09:05',
    odometer: 1100,
    fuelType: 'petrol',
    quantity: 3,
    pricePerUnit: 111,
    totalAmount: 333,
    paymentMethod: 'Bank Account',
    bankAccountId: 'acc-sbi',
    notes: 'Added note on older log',
    isFullTank: true,
    recordAsExpense: true,
  }).db;
  assert.equal(resolveRememberedFuelPrice(customerA, 'veh-bike', 'petrol'), 112);

  // 5. Simulate page refresh / logout & login rehydration from JSON/Firestore settings
  const reloadedA = ensureDbMigrations(JSON.parse(JSON.stringify(customerA)));
  assert.equal(resolveRememberedFuelPrice(reloadedA, 'veh-bike', 'petrol'), 112);
  assert.equal(resolveRememberedFuelPrice(reloadedA, 'veh-suv', 'diesel'), 96);
  assert.equal(resolveRememberedFuelPrice(reloadedA, 'veh-scooter-ev', 'electric'), 14);

  // 6. Multi-customer isolation: Customer B's remembered price is independent from Customer A
  customerB = mutate(customerB, 'upsert_vehicle', {
    id: 'veh-bike',
    name: 'Customer B Bike',
    vehicleType: 'motorcycle',
    fuelType: 'petrol',
    initialOdometer: 500,
    currentOdometer: 500,
    status: 'active',
  }).db;
  assert.equal(getSavedFuelPricePreference(customerB, 'veh-bike', 'petrol').price, null);
  assert.equal(resolveRememberedFuelPrice(customerB, 'veh-bike', 'petrol'), DEFAULT_INITIAL_PETROL_PRICE);
  customerB = mutate(customerB, 'upsert_vehicle_fuel', {
    id: 'custb-1',
    vehicleId: 'veh-bike',
    date: '2026-11-27',
    odometer: 600,
    fuelType: 'petrol',
    quantity: 2,
    pricePerUnit: 106,
    totalAmount: 212,
    paymentMethod: 'Cash',
    isFullTank: true,
    recordAsExpense: true,
  }).db;
  assert.equal(resolveRememberedFuelPrice(customerB, 'veh-bike', 'petrol'), 106);
  assert.equal(resolveRememberedFuelPrice(customerA, 'veh-bike', 'petrol'), 112);
});

test('Payment selection updates registered Bank Accounts (SBI, HDFC, Canara), UPI funding bank, Cash wallet, and edit reversals accurately', () => {
  let db = createFixtureDb();
  const registeredBanks = getRegisteredBankAccounts(db.bankAccounts);
  const cashWallet = getCashAccount(db.bankAccounts);
  assert.deepEqual(
    registeredBanks.map((b) => b.name),
    ['SBI Bank', 'HDFC Bank', 'Canara Bank']
  );
  assert.equal(cashWallet?.id, 'acc-cash');

  db = mutate(db, 'upsert_vehicle', {
    id: 'veh-1',
    name: 'Honda City',
    vehicleType: 'car',
    fuelType: 'petrol',
    initialOdometer: 2000,
    currentOdometer: 2000,
    status: 'active',
  }).db;

  // 1. Bank Account -> Canara Bank (₹300 via Amount entry)
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f-canara',
    vehicleId: 'veh-1',
    date: '2026-11-25',
    odometer: 2100,
    fuelType: 'petrol',
    quantity: 2.7,
    pricePerUnit: 111,
    totalAmount: 300,
    paymentMethod: 'Bank Account',
    bankAccountId: 'acc-canara',
    isFullTank: false,
    recordAsExpense: true,
  }).db;
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-canara')?.currentBalance, 29700);
  assert.equal(db.expenses[0].paymentMethod, 'Bank Account');
  assert.equal(db.expenses[0].bankAccountId, 'acc-canara');

  // 2. Cash -> Cash wallet only, bank balances untouched
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f-cash',
    vehicleId: 'veh-1',
    date: '2026-11-26',
    odometer: 2200,
    fuelType: 'petrol',
    quantity: 3,
    pricePerUnit: 111,
    totalAmount: 333,
    paymentMethod: 'Cash',
    bankAccountId: 'acc-cash',
    isFullTank: true,
    recordAsExpense: true,
  }).db;
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-cash')?.currentBalance, 4667);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-canara')?.currentBalance, 29700);
  assert.equal(db.expenses.length, 2);

  // 3. Edit f-canara -> switch to UPI via SBI Bank and ₹444: refunds Canara (+300), deducts SBI (-444), updates same linked expense
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f-canara',
    vehicleId: 'veh-1',
    date: '2026-11-25',
    odometer: 2100,
    fuelType: 'petrol',
    quantity: 4,
    pricePerUnit: 111,
    totalAmount: 444,
    paymentMethod: 'UPI',
    bankAccountId: 'acc-sbi',
    isFullTank: false,
    recordAsExpense: true,
  }).db;
  assert.equal(db.expenses.length, 2); // zero duplicate expense
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-canara')?.currentBalance, 30000);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')?.currentBalance, 39556);
});

test('VehicleFuelTab UI implements exact 1-10 field order, dual entry methods, main-screen PAYMENT FROM, and clean Additional Details', () => {
  const fuelTabTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'vehicle', 'VehicleFuelTab.tsx'),
    'utf8'
  );

  // Auto IST date & time on initial state + reset
  assert.ok(fuelTabTsx.includes('getISTDateString'));
  assert.ok(fuelTabTsx.includes('getISTTimeString'));
  assert.equal(fuelTabTsx.includes("useState('09:00')"), false);

  // Exact ordered markers 1 -> 10 on the main screen
  const idxVehicle = fuelTabTsx.indexOf('id="fuel-vehicle-select"');
  const idxDate = fuelTabTsx.indexOf('id="fuel-date"');
  const idxTime = fuelTabTsx.indexOf('id="fuel-time"');
  const idxOdo = fuelTabTsx.indexOf('id="fuel-odometer"');
  const idxMethodQty = fuelTabTsx.indexOf('data-testid="fuel-entry-method-quantity"');
  const idxMethodAmt = fuelTabTsx.indexOf('data-testid="fuel-entry-method-amount"');
  const idxPrice = fuelTabTsx.indexOf('id="fuel-price"');
  const idxQtyInput = fuelTabTsx.indexOf('id="fuel-quantity"');
  const idxAmtInput = fuelTabTsx.indexOf('id="fuel-total-amount"');
  const idxTotalBox = fuelTabTsx.indexOf('data-testid="fuel-auto-total-box"');
  const idxPaymentFrom = fuelTabTsx.indexOf('data-testid="fuel-payment-from-section"');
  const idxPayBank = fuelTabTsx.indexOf('data-testid="fuel-payment-method-bank"');
  const idxPayUpi = fuelTabTsx.indexOf('data-testid="fuel-payment-method-upi"');
  const idxPayCash = fuelTabTsx.indexOf('data-testid="fuel-payment-method-cash"');
  const idxBankDropdown = fuelTabTsx.indexOf('id="fuel-bank-account"');
  const idxAddDetailsBtn = fuelTabTsx.indexOf('data-testid="toggle-additional-details-btn"');
  const idxAddDetailsPanel = fuelTabTsx.indexOf('data-testid="additional-details-panel"');
  const idxSaveBtn = fuelTabTsx.indexOf('data-testid="save-vehicle-fuel-btn"');

  assert.ok(idxVehicle > 0 && idxDate > idxVehicle && idxTime > idxDate && idxOdo > idxTime);
  assert.ok(idxMethodQty > idxOdo && idxMethodAmt > idxMethodQty);
  assert.ok(idxPrice > idxMethodAmt && idxQtyInput > idxPrice && idxAmtInput > idxQtyInput);
  assert.ok(idxTotalBox > idxAmtInput);
  assert.ok(
    idxPaymentFrom > idxTotalBox &&
      idxPayBank > idxPaymentFrom &&
      idxPayUpi > idxPayBank &&
      idxPayCash > idxPayUpi
  );
  assert.ok(idxBankDropdown > idxPayCash && idxBankDropdown < idxAddDetailsBtn);
  assert.ok(idxAddDetailsPanel > idxAddDetailsBtn && idxSaveBtn > idxAddDetailsPanel);

  // Payment methods must NOT be inside Additional Details panel
  const addDetailsSection = fuelTabTsx.slice(idxAddDetailsPanel, idxSaveBtn);
  assert.equal(addDetailsSection.includes('id="fuel-bank-account"'), false);
  assert.equal(addDetailsSection.includes('fuel-payment-method-'), false);

  // Previous refill summary & accessible toggles
  assert.ok(fuelTabTsx.includes('data-testid="previous-refill-summary"'));
  assert.ok(fuelTabTsx.includes('TOTAL FUEL AMOUNT:'));
  assert.ok(fuelTabTsx.includes('Save Fuel Entry'));
  assert.ok(fuelTabTsx.includes('100% Full Charge'));
  assert.ok(fuelTabTsx.includes('Full Tank'));
  assert.ok(fuelTabTsx.includes('Sync Expense &amp; Deduct Balance'));

  // Optional expandable Additional Details containing pump, location, fuel type, notes, receipt
  assert.ok(fuelTabTsx.includes('id="fuel-station-name"'));
  assert.ok(fuelTabTsx.includes('id="fuel-station-location"'));
  assert.ok(fuelTabTsx.includes('id="fuel-grade-select"'));
  assert.ok(fuelTabTsx.includes('id="fuel-notes"'));
  assert.ok(fuelTabTsx.includes('<VehicleAttachmentInput'));

  // Dynamic registered banks & remembered/default price resolver (no hardcoded 111)
  assert.ok(fuelTabTsx.includes('getRegisteredBankAccounts'));
  assert.ok(fuelTabTsx.includes('resolveFuelPriceWithSource'));
  assert.ok(fuelTabTsx.includes('Last updated price:'));
  assert.ok(fuelTabTsx.includes('Quick Undo'));
  assert.ok(fuelTabTsx.includes('Insufficient data'));
  assert.ok(fuelTabTsx.includes('savingRef'));
  assert.equal(fuelTabTsx.includes("'111'"), false);
  assert.equal(fuelTabTsx.includes('111'), false);

  // EV kWh separation & Emerald Luxury styling
  assert.ok(fuelTabTsx.includes('Price per kWh (₹) *'));
  assert.ok(fuelTabTsx.includes('Energy Charged (kWh) *'));
  assert.ok(fuelTabTsx.includes('Log EV Charge'));
  assert.ok(fuelTabTsx.includes('#087F5B'));
  assert.ok(fuelTabTsx.includes('#173B32'));
  assert.ok(fuelTabTsx.includes('#E3EAE5'));
  assert.ok(fuelTabTsx.includes('#EEF3F0'));
  assert.ok(fuelTabTsx.includes('min-h-[44px]'));
  assert.ok(fuelTabTsx.includes('tabular-nums'));
});

test('Unified Odometer Timeline: auto delta math, overlapping refuel & daily de-duplication, multiple readings/day, lower guard & typo correction recalculation', () => {
  let db = createFixtureDb();
  db = mutate(db, 'upsert_vehicle', {
    id: 'veh-car',
    name: 'Maruti Swift',
    vehicleType: 'car',
    fuelType: 'petrol',
    initialOdometer: 10000,
    currentOdometer: 10000,
    status: 'active',
  }).db;

  // 1. Morning daily odometer reading: 10025 km (+25 km from initial 10000)
  db = mutate(db, 'upsert_vehicle_trip', {
    id: 'odo-1',
    vehicleId: 'veh-car',
    date: '2026-11-24',
    time: '09:00',
    entryMethod: 'odometer',
    startOdometer: 10000,
    endOdometer: 10025,
    purpose: 'office',
  }).db;

  // Verify time persists cleanly across Firestore serialization without requiring rules changes
  const serializedTrip = serializeVehicleTrip('uid-cust', db.vehicleTrips![0]);
  assert.equal(serializedTrip.gpsRouteSummary, 'odo_time:09:00');
  const migratedDb = ensureDbMigrations(JSON.parse(JSON.stringify(db)));
  assert.equal(migratedDb.vehicleTrips![0].time, '09:00');

  // 2. Fuel refill at exact same odometer reading 10025 km -> must NOT double count (+0 km!)
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'fuel-overlap',
    vehicleId: 'veh-car',
    date: '2026-11-24',
    time: '13:00',
    odometer: 10025,
    fuelType: 'petrol',
    quantity: 10,
    pricePerUnit: 110.18,
    totalAmount: 1101.8,
    paymentMethod: 'UPI',
    bankAccountId: 'acc-sbi',
    isFullTank: true,
    recordAsExpense: true,
  }).db;

  // 3. Evening daily odometer reading same day: 10060 km (+35 km from 10025 -> day total = 60 km)
  const prevBeforeEvening = findPreviousOdometerReading(
    db.vehicles![0],
    db.vehicleTrips!,
    db.vehicleFuelLogs!,
    '2026-11-24',
    '19:30'
  );
  assert.equal(prevBeforeEvening.odometer, 10025);

  db = mutate(db, 'upsert_vehicle_trip', {
    id: 'odo-2',
    vehicleId: 'veh-car',
    date: '2026-11-24',
    time: '19:30',
    entryMethod: 'odometer',
    startOdometer: prevBeforeEvening.odometer,
    endOdometer: 10060,
    purpose: 'personal',
  }).db;

  // 4. Another day: erroneous typo 10990 instead of 10090
  db = mutate(db, 'upsert_vehicle_trip', {
    id: 'odo-3',
    vehicleId: 'veh-car',
    date: '2026-11-25',
    time: '20:00',
    entryMethod: 'odometer',
    startOdometer: 10060,
    endOdometer: 10990,
    purpose: 'personal',
  }).db;
  assert.equal(db.vehicles![0].currentOdometer, 10990);

  // Lower reading check blocks accidental regression without edit flag
  const lowerRes = mutate(db, 'upsert_vehicle_trip', {
    id: 'odo-bad',
    vehicleId: 'veh-car',
    date: '2026-11-26',
    time: '08:00',
    entryMethod: 'odometer',
    startOdometer: 10990,
    endOdometer: 10110,
    purpose: 'personal',
  });
  assert.equal(lowerRes.applied, false);

  // Edit typo odo-3 down to 10090 -> vehicle.currentOdometer & timeline automatically recalculate!
  db = mutate(db, 'upsert_vehicle_trip', {
    id: 'odo-3',
    vehicleId: 'veh-car',
    date: '2026-11-25',
    time: '20:00',
    entryMethod: 'odometer',
    startOdometer: 10060,
    endOdometer: 10090,
    allowOdometerDecrease: true,
    purpose: 'personal',
  }).db;
  assert.equal(db.vehicles![0].currentOdometer, 10090);

  const timeline = computeVehicleOdometerTimeline(
    db.vehicles![0],
    db.vehicleTrips!,
    db.vehicleFuelLogs!,
    '2026-11-26'
  );
  // Day 1 (2026-11-24) = 25 + 0 + 35 = 60 km; Day 2 (2026-11-25) = 30 km -> Total = 90 km (10000 -> 10090)
  assert.equal(timeline.totalDistanceKm, 90);
  assert.equal(timeline.weeklyDistanceKm, 90);
  assert.equal(timeline.monthlyDistanceKm, 90);
  assert.equal(
    timeline.dailyDistances.find((d) => d.date === '2026-11-24')?.totalKm,
    60
  );
  assert.equal(
    timeline.dailyDistances.find((d) => d.date === '2026-11-25')?.totalKm,
    30
  );
});

test('Overview metrics, Weekly & Monthly reports, Insufficient data honesty, duplicate-save protection, and existing data backward compatibility', () => {
  let db = createFixtureDb();
  // Seed pre-existing Kutumba income & expense to verify zero unintended impact
  db = mutate(db, 'upsert_income', {
    id: 'inc-existing',
    date: '2026-11-01',
    amount: 25000,
    source: 'Salary',
    bankAccountId: 'acc-sbi',
  }).db;
  db = mutate(db, 'upsert_vehicle', {
    id: 'veh-bike',
    name: 'Honda Shine',
    vehicleType: 'motorcycle',
    fuelType: 'petrol',
    initialOdometer: 1000,
    currentOdometer: 1000,
    status: 'active',
  }).db;

  // Week 1 partial fill -> Mileage must stay null ("Insufficient data")
  const fixedMutId = 'fixed-mut-idempotent-1';
  const firstAttempt = applyMutationToDb(db, {
    mutationId: fixedMutId,
    type: 'upsert_vehicle_fuel',
    payload: {
      id: 'f-w1',
      vehicleId: 'veh-bike',
      date: '2026-11-10',
      time: '09:00',
      odometer: 1100,
      fuelType: 'petrol',
      quantity: 2,
      pricePerUnit: 110.18,
      totalAmount: 220.36,
      paymentMethod: 'UPI',
      bankAccountId: 'acc-sbi',
      isFullTank: false,
      recordAsExpense: true,
    },
    clientTimestamp: '2026-11-27T14:30:00+05:30',
    retryCount: 0,
  });
  assert.equal(firstAttempt.applied, true);
  db = firstAttempt.db;

  // Duplicate mutation replay MUST be skipped cleanly without double deduction
  const duplicateReplay = applyMutationToDb(db, {
    mutationId: fixedMutId,
    type: 'upsert_vehicle_fuel',
    payload: {
      id: 'f-w1',
      vehicleId: 'veh-bike',
      date: '2026-11-10',
      odometer: 1100,
      quantity: 2,
      pricePerUnit: 110.18,
      totalAmount: 220.36,
      paymentMethod: 'UPI',
      bankAccountId: 'acc-sbi',
    },
    clientTimestamp: '2026-11-27T14:30:00+05:30',
    retryCount: 1,
  });
  assert.equal(duplicateReplay.applied, false);
  assert.equal(duplicateReplay.skippedReason, 'duplicate_mutation');
  assert.equal(db.expenses.length, 1);

  let overview = computeVehicleOverviewMetrics(db, db.vehicles!, 'veh-bike', '2026-11-26');
  assert.equal(overview.averageMileage, null); // Displays "Insufficient data"
  assert.equal(overview.totalDistanceKm, 100);
  assert.equal(overview.totalFuelSpend, 220.36);
  assert.equal(overview.runningCostPerKm, Math.round((220.36 / 100) * 100) / 100);

  // Add two full-tank fills in Week 3 & Week 4 (2026-11-18 @ 1200km, 2026-11-25 @ 1450km with 5L -> 50 km/L)
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f-w3',
    vehicleId: 'veh-bike',
    date: '2026-11-18',
    time: '10:00',
    odometer: 1200,
    fuelType: 'petrol',
    quantity: 3,
    pricePerUnit: 110,
    totalAmount: 330,
    paymentMethod: 'Cash',
    isFullTank: true,
    recordAsExpense: true,
  }).db;
  db = mutate(db, 'upsert_vehicle_fuel', {
    id: 'f-w4',
    vehicleId: 'veh-bike',
    date: '2026-11-25',
    time: '18:00',
    odometer: 1450,
    fuelType: 'petrol',
    quantity: 5,
    pricePerUnit: 112,
    totalAmount: 560,
    paymentMethod: 'Bank Account',
    bankAccountId: 'acc-hdfc',
    isFullTank: true,
    recordAsExpense: true,
  }).db;

  overview = computeVehicleOverviewMetrics(db, db.vehicles!, 'veh-bike', '2026-11-26');
  assert.equal(overview.totalDistanceKm, 450); // 1000 -> 1450
  assert.equal(overview.weeklyDistanceKm, 250); // 1200 -> 1450 in week of Nov 23..29
  assert.equal(overview.monthlyDistanceKm, 450);
  assert.equal(overview.averageMileage, 50); // 250 km / 5 L
  assert.equal(overview.totalFuelSpend, 1110.36);

  const reports = buildVehiclePeriodicReports(db, 'veh-bike', '2026-11-26');
  assert.ok(reports.weeklyRows.length >= 3);
  assert.equal(reports.monthlyRows[0].periodKey, '2026-11');
  assert.equal(reports.monthlyRows[0].distanceKm, 450);
  assert.equal(reports.monthlyRows[0].fuelSpend, 1110.36);
  assert.equal(reports.monthlyRows[0].measuredMileage, 50);

  // Pre-existing Kutumba Income untouched & SBI flow exact: 40000 + 25000 - 220.36 = 64779.64
  assert.equal(db.incomes[0].amount, 25000);
  assert.equal(db.bankAccounts.find((a) => a.id === 'acc-sbi')?.currentBalance, 64779.64);

  // Verify UI components contain all newly upgraded dashboard/tracker/report sections cleanly
  const viewTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'VehicleManagerView.tsx'), 'utf8');
  const dashTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'vehicle', 'VehicleDashboardTab.tsx'), 'utf8');
  const tripsTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'vehicle', 'VehicleTripsTab.tsx'), 'utf8');
  const reportsTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'vehicle', 'VehicleReportsTab.tsx'), 'utf8');

  assert.ok(viewTsx.includes('single-vehicle-auto-banner'));
  assert.ok(viewTsx.includes('multi-vehicle-selector-bar'));
  assert.ok(dashTsx.includes('computeVehicleOverviewMetrics'));
  assert.ok(dashTsx.includes('Insufficient data'));
  assert.ok(tripsTsx.includes('findPreviousOdometerReading'));
  assert.ok(tripsTsx.includes('lower-odometer-warning'));
  assert.ok(reportsTsx.includes('buildVehiclePeriodicReports'));
  assert.ok(reportsTsx.includes('Weekly Vehicle Report'));
  assert.ok(reportsTsx.includes('Monthly Vehicle Report'));
  assert.ok(reportsTsx.includes('Mileage Trend'));
});
