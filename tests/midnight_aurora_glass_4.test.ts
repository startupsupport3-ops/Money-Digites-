import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');

test('Pearl Aurora Luxury 5.0 HTML & CSS tokens, light glassmorphism, animations, and print preservation', () => {
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('<html lang="en">'), 'index.html should use light luxury root without dark class');
  assert.ok(indexHtml.includes('#FBF9F5'), 'index.html should use Pearl Ivory #FBF9F5');
  assert.equal(indexHtml.includes('#030916'), false, 'index.html must not keep old Midnight Navy #030916');

  const indexCss = fs.readFileSync(path.join(rootDir, 'src', 'index.css'), 'utf8');
  for (const token of [
    '--pearl-ivory: #FAF8F3',
    '--bg-ivory: #FBF9F5',
    '@keyframes numberPop',
    '.aurora-number-animate',
    '.pearl-aurora-shell',
    '.aurora-glass-card',
    '.aurora-topbar-surface',
    '.aurora-sidebar-surface',
    '@media (prefers-reduced-motion: reduce)',
    '@media print',
  ]) {
    assert.ok(indexCss.includes(token), `src/index.css missing ${token}`);
  }
});

test('AuroraBackground renders Pearl Aurora curtains and is mounted in App.tsx with pearl-aurora-shell', () => {
  const bgTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'AuroraBackground.tsx'), 'utf8');
  assert.ok(bgTsx.includes('React.memo'));
  assert.ok(bgTsx.includes('pointer-events-none'));
  assert.ok(bgTsx.includes('print:hidden'));
  assert.ok(bgTsx.includes('aurora-mesh-orb-slow'));
  assert.ok(bgTsx.includes('aurora-mesh-orb'));

  const appTsx = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');
  assert.ok(appTsx.includes('pearl-aurora-shell'), 'App.tsx should wrap app in pearl-aurora-shell');
  assert.ok(appTsx.includes('<AuroraBackground />'), 'App.tsx should render AuroraBackground');
});

test('Header includes simplified Pearl Aurora utility controls and respects clean rules', () => {
  const headerTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Header.tsx'), 'utf8');
  for (const token of [
    'aurora-topbar-surface',
    'header-search-btn',
    'language-globe-btn',
    'header-notifications-btn',
    'aurora-bell-pulse',
    'header-quick-add-btn',
    'header-profile-btn',
  ]) {
    assert.ok(headerTsx.includes(token), `Header.tsx missing ${token}`);
  }
  assert.equal(headerTsx.includes('header-info-btn'), false, 'Header.tsx must not keep duplicate info button');
  assert.equal(headerTsx.includes('backdrop-blur-md'), false, 'Header.tsx must not use backdrop-blur-md');
  assert.equal(headerTsx.includes('Admin Mode'), false, 'Header.tsx must not expose Admin Mode');
});

test('Navigation, DashboardView, CircularIndicatorCard, InteractiveDonutChart & ReportsView implement Pearl Aurora light glass UI and conditional vehicle card', () => {
  const navTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Navigation.tsx'), 'utf8');
  assert.ok(navTsx.includes('aurora-sidebar-surface'));
  assert.ok(navTsx.includes('desktop-more-menu'));
  assert.ok(navTsx.includes('mobile-more-drawer'));

  const dashTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'DashboardView.tsx'), 'utf8');
  assert.ok(dashTsx.includes('aurora-hero-gradient'));
  assert.ok(dashTsx.includes('hero-available-balance'));
  assert.ok(dashTsx.includes('aurora-number-animate'));
  assert.ok(dashTsx.includes('if (vehicles.length === 0) return null;'));
  assert.ok(dashTsx.includes('dashboard-vehicle-manager-card'));
  assert.ok(dashTsx.includes('computeVehicleOdometerTimeline('));
  assert.ok(dashTsx.includes('km driven'));

  const circularTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'CircularIndicatorCard.tsx'), 'utf8');
  assert.ok(circularTsx.includes('aurora-number-animate'));
  assert.ok(circularTsx.includes('rgba(148, 163, 184, 0.24)'));

  const donutTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'InteractiveDonutChart.tsx'), 'utf8');
  assert.ok(donutTsx.includes('aurora-glass-card'));
  assert.ok(donutTsx.includes('rgba(148, 163, 184, 0.24)'));

  const reportsTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'ReportsView.tsx'), 'utf8');
  assert.ok(reportsTsx.includes('aurora-glass-card'));
  assert.ok(reportsTsx.includes('print:bg-white'));
  assert.ok(reportsTsx.includes('print:text-slate-900'));
});

test('Aurora modified modules avoid forbidden browser dialogs', () => {
  const files = [
    'src/App.tsx',
    'src/components/AuroraBackground.tsx',
    'src/components/Header.tsx',
    'src/components/PWAInstallButton.tsx',
    'src/components/Navigation.tsx',
    'src/components/GlobalSearchModal.tsx',
    'src/components/ResponsiveModal.tsx',
    'src/components/CircularIndicatorCard.tsx',
    'src/components/InteractiveDonutChart.tsx',
    'src/components/DashboardChartsPanel.tsx',
    'src/components/DashboardExpenseAnalysisPanel.tsx',
    'src/components/DashboardExpenseFilterPanel.tsx',
    'src/components/vehicle/VehicleReportsTab.tsx',
    'src/views/DashboardView.tsx',
    'src/views/ReportsView.tsx',
  ];

  for (const relPath of files) {
    const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    assert.equal(content.includes('window.alert('), false, `${relPath} must not call window.alert`);
    assert.equal(content.includes('window.open('), false, `${relPath} must not call window.open`);
  }
});
