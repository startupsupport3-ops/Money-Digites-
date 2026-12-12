import test from 'node:test';
import assert from 'node:assert/strict';
import {
  USER_ROOT_KNOWN_KEY,
  buildUserWorkspaceDiffOps,
  createFreshZeroDatabase,
} from '../src/services/userFirestoreDb';
import {
  serializeVehicle,
  serializeVehicleDocument,
  serializeVehicleFuelLog,
  serializeVehicleMaintenanceLog,
  serializeVehicleServiceSchedule,
  serializeVehicleTrip,
} from '../src/services/firestoreSerializers';
import { applyMutationToDb } from '../src/utils/syncEngine';

function hasAnyUndefined(value: unknown): boolean {
  if (value === undefined) return true;
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasAnyUndefined(item));
  }
  return Object.values(value as Record<string, unknown>).some((v) => hasAnyUndefined(v));
}

const VEHICLE_MUTABLE_KEYS = new Set([
  'name',
  'vehicleType',
  'registrationNumber',
  'brand',
  'model',
  'purchaseDate',
  'purchasePrice',
  'fuelType',
  'initialOdometer',
  'currentOdometer',
  'photoUrl',
  'notes',
  'status',
  'saleDate',
  'salePrice',
  'buyerName',
  'resaleNotes',
  'odometerAdjustments',
  'visibility',
  'ownerMemberId',
  'clientUpdatedAt',
  'updatedAt',
]);

test('buildUserWorkspaceDiffOps bootstraps missing /users/{uid} root before subcollections without prematurely mutating knownDocKeys', () => {
  const prevDb = createFreshZeroDatabase();
  const res = applyMutationToDb(prevDb, {
    mutationId: 'mut-veh-create-1',
    type: 'upsert_vehicle',
    payload: {
      id: 'veh-swift-01',
      name: 'Maruti Swift',
      vehicleType: 'car',
      registrationNumber: 'KA01AB1234',
      fuelType: 'petrol',
      initialOdometer: 1000,
      currentOdometer: 1000,
      status: 'active',
    },
    clientTimestamp: '2026-11-27T12:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(res.applied, true);

  const emptyKnown = new Set<string>();
  const plan = buildUserWorkspaceDiffOps({
    uid: 'userAlpha123',
    prevDb,
    nextDb: res.db,
    knownDocKeys: emptyKnown,
    timestampToken: 'SERVER_TS',
  });

  // Must NOT mutate knownDocKeys prior to commit completing
  assert.equal(emptyKnown.size, 0);
  assert.ok(plan.rootBootstrapOp, 'Missing root doc must generate a set bootstrap op');
  assert.equal(plan.rootBootstrapOp?.kind, 'set');
  assert.equal(plan.rootBootstrapOp?.path, 'users/userAlpha123');
  assert.equal(plan.rootBootstrapOp?.kind === 'set' && plan.rootBootstrapOp.data.role, 'user');
  assert.equal(plan.rootBootstrapOp?.kind === 'set' && plan.rootBootstrapOp.data.userId, 'userAlpha123');

  const vehOp = plan.ops.find((op) => op.path === 'users/userAlpha123/vehicles/veh-swift-01');
  assert.ok(vehOp, 'Must emit vehicle create op under owner UID path');
  assert.equal(vehOp?.kind, 'set');
  assert.equal(hasAnyUndefined(vehOp), false, 'Serialized vehicle op must contain zero undefined fields');
  assert.ok(plan.pendingAddedKeys.includes('vehicles/veh-swift-01'));
});

test('Updating an existing vehicle emits exact owner-scoped update fields preserving immutable id, userId, and createdAt', () => {
  const baseDb = createFreshZeroDatabase();
  const createdRes = applyMutationToDb(baseDb, {
    mutationId: 'mut-veh-c1',
    type: 'upsert_vehicle',
    payload: {
      id: 'veh-activa-1',
      name: 'Honda Activa',
      vehicleType: 'scooter',
      registrationNumber: '',
      fuelType: 'petrol',
      initialOdometer: 500,
      currentOdometer: 500,
      status: 'active',
    },
    clientTimestamp: '2026-11-27T12:00:00+05:30',
    retryCount: 0,
  });
  assert.equal(createdRes.applied, true);

  const knownDocKeys = new Set<string>([
    USER_ROOT_KNOWN_KEY,
    'finance/settings',
    'bankAccounts/acc-cash',
    'vehicles/veh-activa-1',
  ]);

  const updatedRes = applyMutationToDb(createdRes.db, {
    mutationId: 'mut-veh-u1',
    type: 'adjust_vehicle_odometer',
    payload: {
      vehicleId: 'veh-activa-1',
      newOdometer: 620,
      reason: 'Speedometer cable synced',
      date: '2026-11-27',
    },
    clientTimestamp: '2026-11-27T12:15:00+05:30',
    retryCount: 0,
  });
  assert.equal(updatedRes.applied, true);

  const plan = buildUserWorkspaceDiffOps({
    uid: 'uidOwner99',
    prevDb: createdRes.db,
    nextDb: updatedRes.db,
    knownDocKeys,
    timestampToken: 'SERVER_TS',
  });

  assert.equal(plan.rootBootstrapOp, null);
  const rootUpdate = plan.ops.find((op) => op.path === 'users/uidOwner99');
  assert.equal(rootUpdate?.kind, 'update');

  const vehUpdate = plan.ops.find((op) => op.path === 'users/uidOwner99/vehicles/veh-activa-1');
  assert.ok(vehUpdate, 'Expected update op for existing vehicle');
  assert.equal(vehUpdate?.kind, 'update');
  if (vehUpdate && vehUpdate.kind === 'update') {
    assert.equal('id' in vehUpdate.data, false, 'Update payload must not mutate id');
    assert.equal('userId' in vehUpdate.data, false, 'Update payload must not mutate userId');
    assert.equal('createdAt' in vehUpdate.data, false, 'Update payload must not overwrite createdAt');
    assert.equal(hasAnyUndefined(vehUpdate.data), false, 'Vehicle update must contain no undefined nested fields');
    for (const k of Object.keys(vehUpdate.data)) {
      assert.ok(VEHICLE_MUTABLE_KEYS.has(k), `Unexpected vehicle update field: ${k}`);
    }
    assert.equal(vehUpdate.data.currentOdometer, 620);
  }
});

test('Vehicle serializers strip nested undefined fields, clamp NaN numeric fields, and isolate records per userId', () => {
  const maint = serializeVehicleMaintenanceLog('uidA', {
    id: 'vmaint-1',
    vehicleId: 'veh-1',
    date: '2026-11-27',
    odometer: 1200,
    logKind: 'regular',
    categories: ['Oil Change'],
    jobs: [{ id: 'j1', category: 'Engine Oil', cost: 450, description: undefined }],
    partsCost: 450,
    labourCost: 100,
    additionalCharges: 0,
    totalCost: 550,
    bankAccountId: 'acc-cash',
    recordAsExpense: true,
    updatedAt: '2026-11-27T12:00:00+05:30',
  });
  assert.equal(hasAnyUndefined(maint), false, 'Nested jobs[].description undefined must be stripped');
  assert.equal(maint.userId, 'uidA');

  const badVeh = serializeVehicle('uidB', {
    id: 'veh/unsafe id',
    name: '   ',
    vehicleType: 'car',
    registrationNumber: '',
    brand: 'Tata',
    model: 'Nexon',
    purchaseDate: '2025-01-01',
    purchasePrice: Number.NaN,
    fuelType: 'electric',
    initialOdometer: -25,
    currentOdometer: Number.NaN,
    status: 'active',
    odometerAdjustments: [
      {
        id: 'adj1',
        date: '2026-11-27',
        previousOdometer: 100,
        newOdometer: 150,
        reason: 'Calibration',
        adjustedAt: '2026-11-27T12:00:00+05:30',
      },
    ],
    visibility: 'family',
    updatedAt: '2026-11-27T12:00:00+05:30',
  });
  assert.equal(badVeh.userId, 'uidB');
  assert.match(badVeh.id, /^[a-zA-Z0-9_-]+$/);
  assert.equal(badVeh.name, 'Vehicle');
  assert.equal(badVeh.registrationNumber, 'NA');
  assert.equal(badVeh.initialOdometer, 0);
  assert.equal(badVeh.currentOdometer, 0);
  assert.equal(badVeh.purchasePrice, 0);
  assert.equal(hasAnyUndefined(badVeh), false);

  const trip = serializeVehicleTrip('uidA', {
    id: 'vtrip-1',
    vehicleId: 'veh-1',
    date: '2026-11-27',
    entryMethod: 'direct_km',
    distanceKm: 25,
    purpose: 'office',
    updatedAt: '2026-11-27T12:00:00+05:30',
  });
  const fuel = serializeVehicleFuelLog('uidA', {
    id: 'vfuel-1',
    vehicleId: 'veh-1',
    date: '2026-11-27',
    odometer: 1200,
    fuelType: 'petrol',
    quantity: 5,
    pricePerUnit: 102,
    totalAmount: 510,
    bankAccountId: 'acc-cash',
    isFullTank: true,
    recordAsExpense: true,
    updatedAt: '2026-11-27T12:00:00+05:30',
  });
  const sched = serializeVehicleServiceSchedule('uidA', {
    id: 'vsched-1',
    vehicleId: 'veh-1',
    itemName: 'General Service',
    triggerMode: 'whichever_first',
    intervalKm: 3000,
    intervalDays: 180,
    active: true,
    updatedAt: '2026-11-27T12:00:00+05:30',
  });
  const vdoc = serializeVehicleDocument('uidA', {
    id: 'vdoc-1',
    vehicleId: 'veh-1',
    documentType: 'insurance',
    title: 'Comprehensive Policy',
    updatedAt: '2026-11-27T12:00:00+05:30',
  });

  for (const obj of [trip, fuel, sched, vdoc]) {
    assert.equal(hasAnyUndefined(obj), false);
    assert.equal(obj.userId, 'uidA');
  }
});
