import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeVehicleOdometerTimeline } from '../src/utils/vehicleFinance';
import { VehicleFuelLog, VehicleProfile, VehicleTripRecord } from '../src/types/finance';

const rootDir = path.resolve(import.meta.dirname, '..');

test('Aurora Emerald 3.0 CSS variables, animations, glass surfaces, and accessibility rules are defined', () => {
  const indexCss = fs.readFileSync(path.join(rootDir, 'src', 'index.css'), 'utf8');

  for (const token of [
    '--aurora-turquoise',
    '--aurora-cyan',
    '--aurora-purple',
    '--aurora-blue',
  ]) {
    assert.ok(indexCss.includes(token), `src/index.css missing CSS variable ${token}`);
  }

  for (const keyframe of [
    '@keyframes auroraDrift',
    '@keyframes particleFloat',
    '@keyframes bellGentlePulse',
    '@keyframes barGrowX',
  ]) {
    assert.ok(indexCss.includes(keyframe), `src/index.css missing keyframe ${keyframe}`);
  }

  for (const utilClass of [
    '.aurora-glass-card',
    '.aurora-glass-card-subtle',
    '.aurora-hero-gradient',
    '.aurora-topbar-surface',
    '.aurora-sidebar-surface',
    '.aurora-bar-animate',
    '.aurora-interactive',
    '.aurora-bell-pulse',
  ]) {
    assert.ok(indexCss.includes(utilClass), `src/index.css missing class ${utilClass}`);
  }

  assert.ok(indexCss.includes('@media (prefers-reduced-motion: reduce)'));
  assert.ok(indexCss.includes('@media print'));
});

test('AuroraBackground is memoized, non-interactive, print-hidden, and mounted in App.tsx', () => {
  const bgTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'AuroraBackground.tsx'), 'utf8');
  assert.ok(bgTsx.includes('React.memo'));
  assert.ok(bgTsx.includes('pointer-events-none'));
  assert.ok(bgTsx.includes('select-none'));
  assert.ok(bgTsx.includes('print:hidden'));
  assert.ok(bgTsx.includes('data-testid="aurora-background"'));

  const appTsx = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');
  assert.ok(appTsx.includes('AuroraBackground'));
  assert.ok(appTsx.includes('<AuroraBackground />'));
});

test('Header and GlobalSearchModal enforce Aurora Emerald 3.0 compact navigation and date search presets', () => {
  const headerTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Header.tsx'), 'utf8');
  assert.ok(headerTsx.includes('aurora-topbar-surface'));
  assert.equal(headerTsx.includes('backdrop-blur-md'), false);
  for (const idOrClass of [
    'header-search-btn',
    'language-globe-btn',
    'header-notifications-btn',
    'aurora-bell-pulse',
    'header-quick-add-btn',
    'header-profile-btn',
    'header-profile-menu',
  ]) {
    assert.ok(headerTsx.includes(idOrClass), `Header.tsx missing ${idOrClass}`);
  }

  const searchTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'GlobalSearchModal.tsx'), 'utf8');
  assert.ok(searchTsx.includes('aurora-glass-card'));
  assert.ok(searchTsx.includes('search-instant-suggestions'));
  assert.ok(searchTsx.includes('search-date-filter-bar'));
  for (const preset of [
    "'all'",
    "'today'",
    "'this_week'",
    "'last_week'",
    "'this_month'",
    "'previous_month'",
    "'single_date'",
    "'custom_range'",
  ]) {
    assert.ok(searchTsx.includes(preset), `GlobalSearchModal.tsx missing date preset ${preset}`);
  }
});

test('DashboardView hides Vehicle Manager card when no vehicles exist and displays driven km using odometer timeline', () => {
  const dashTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'DashboardView.tsx'), 'utf8');
  assert.ok(dashTsx.includes('if (vehicles.length === 0) return null;'));
  assert.ok(dashTsx.includes('vehicleDashboardSummary.totalVehicles > 0'));
  assert.ok(dashTsx.includes('data-testid="dashboard-vehicle-manager-card"'));
  assert.ok(dashTsx.includes('computeVehicleOdometerTimeline('));
  assert.ok(dashTsx.includes('drivenKm: timeline.totalDistanceKm'));
  assert.ok(dashTsx.includes('km driven'));

  // Functional check: odometer timeline avoids double-counting matching trip & fuel readings
  const sampleVehicle: VehicleProfile = {
    id: 'veh-1',
    name: 'Innova Hycross',
    vehicleType: 'car',
    registrationNumber: 'KA01AB1234',
    brand: 'Toyota',
    model: 'Hycross',
    purchaseDate: '2025-01-10',
    fuelType: 'petrol',
    initialOdometer: 10000,
    currentOdometer: 10450,
    status: 'active',
  };

  const trips: VehicleTripRecord[] = [
    {
      id: 'trip-1',
      vehicleId: 'veh-1',
      date: '2026-11-10',
      time: '09:00',
      entryMethod: 'odometer',
      startOdometer: 10000,
      endOdometer: 10200,
      distanceKm: 200,
      purpose: 'family',
    },
    {
      id: 'trip-2',
      vehicleId: 'veh-1',
      date: '2026-11-12',
      time: '18:00',
      entryMethod: 'odometer',
      startOdometer: 10200,
      endOdometer: 10450,
      distanceKm: 250,
      purpose: 'office',
    },
  ];

  const fuels: VehicleFuelLog[] = [
    {
      id: 'fuel-1',
      vehicleId: 'veh-1',
      date: '2026-11-10',
      time: '09:00',
      odometer: 10200, // identical odometer reading to trip-1 should not double-count
      fuelType: 'petrol',
      quantity: 20,
      pricePerUnit: 102,
      totalAmount: 2040,
      bankAccountId: 'acc-1',
      isFullTank: true,
    },
  ];

  const timeline = computeVehicleOdometerTimeline(sampleVehicle, trips, fuels, '2026-11-20');
  assert.equal(timeline.totalDistanceKm, 450);

  // Fallback when vehicle only has initialOdometer and currentOdometer
  const fallbackVehicle: VehicleProfile = {
    ...sampleVehicle,
    id: 'veh-2',
    name: 'Activa 6G',
    vehicleType: 'scooter',
    initialOdometer: 5000,
    currentOdometer: 6350,
  };
  const fallbackTimeline = computeVehicleOdometerTimeline(fallbackVehicle, [], [], '2026-11-20');
  assert.equal(fallbackTimeline.totalDistanceKm, 1350);
});

test('ReportsView visual comparison charts and feature views consistently apply Aurora glass surfaces without forbidden browser dialogs', () => {
  const reportsTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'ReportsView.tsx'), 'utf8');
  assert.ok(reportsTsx.includes('aurora-hero-gradient'));
  assert.ok(reportsTsx.includes('reports-category-bars'));
  assert.ok(reportsTsx.includes('reports-visual-comparison'));
  assert.ok(reportsTsx.includes('aurora-bar-animate'));

  const auroraViews = [
    'src/views/ExpensesView.tsx',
    'src/views/CreditsView.tsx',
    'src/views/BankAccountsView.tsx',
    'src/views/BusinessFinanceView.tsx',
    'src/views/RentalHousesView.tsx',
    'src/views/BudgetsView.tsx',
    'src/views/CreditCardsView.tsx',
    'src/views/SavingsTrackerView.tsx',
    'src/views/LoanTrackerView.tsx',
    'src/views/MoneyGivenView.tsx',
    'src/views/AdminSettingsView.tsx',
    'src/views/RemindersView.tsx',
    'src/views/StatementImportView.tsx',
  ];

  for (const relPath of auroraViews) {
    const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    assert.ok(content.includes('aurora-glass-card'), `${relPath} missing aurora-glass-card styling`);
  }

  for (const relPath of [
    'src/components/AuroraBackground.tsx',
    'src/components/Header.tsx',
    'src/components/GlobalSearchModal.tsx',
    'src/views/DashboardView.tsx',
    'src/views/ReportsView.tsx',
  ]) {
    const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    assert.equal(content.includes('window.alert('), false, `${relPath} must not call window.alert`);
    assert.equal(content.includes('window.open('), false, `${relPath} must not call window.open`);
    assert.equal(/read\s+sms|sms\s+inbox|READ_SMS/i.test(content), false, `${relPath} must not reference SMS reading`);
  }
});
