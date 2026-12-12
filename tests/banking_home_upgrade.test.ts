import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_DASHBOARD_CARDS,
  HOME_CUSTOMIZATION_SECTIONS,
  MAIN_DASHBOARD_SECTION_IDS,
  OPTIONAL_DASHBOARD_SECTION_IDS,
  SIMPLIFIED_HOME_VERSION,
} from '../src/utils/migrations';

const ROOT = path.resolve(import.meta.dirname, '..');

function read(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Home defaults include all 10 required Banking summary cards + Recent Transactions with safe migration version 3', () => {
  assert.equal(SIMPLIFIED_HOME_VERSION, 3);
  assert.deepEqual(MAIN_DASHBOARD_SECTION_IDS, [
    'availableBalance',
    'bankBalances',
    'cashBalance',
    'familyIncome',
    'totalExpenses',
    'chittiSummary',
    'monthlyExpenseLimit',
    'rentalHouses',
    'moneyGivenSummary',
    'moneyTakenSummary',
  ]);
  assert.equal(OPTIONAL_DASHBOARD_SECTION_IDS.length, 9);
  assert.equal(HOME_CUSTOMIZATION_SECTIONS.length, 19);

  for (const id of MAIN_DASHBOARD_SECTION_IDS) {
    assert.equal(DEFAULT_DASHBOARD_CARDS[id], true);
  }
  assert.equal(DEFAULT_DASHBOARD_CARDS.recentTransactions, true);
});

test('Home dashboard shows all 10 banking cards, Monthly Financial Summary, clickable Recent Transactions, and removes Household Expenses & period popups', () => {
  const dash = read('src/views/DashboardView.tsx');

  // All 10 Home financial cards
  for (const testId of [
    'banking-card-availableBalance',
    'banking-card-bankBalances',
    'banking-card-cashBalance',
    'banking-card-familyIncome',
    'banking-card-totalExpenses',
    'dashboard-chitti-card',
    'banking-card-monthlyBudget',
    'banking-card-houseRent',
    'banking-card-moneyGiven',
    'banking-card-moneyTaken',
  ]) {
    assert.ok(dash.includes(testId), `DashboardView missing card ${testId}`);
  }

  // Honest empty card labels + Monthly summary + interactive recent transactions
  assert.ok(dash.includes('No Chitty yet'));
  assert.ok(dash.includes('Set Budget'));
  assert.ok(dash.includes('No Rent Records'));
  assert.ok(dash.includes('dashboard-income-expense-comparison'));
  assert.ok(dash.includes('Monthly Financial Summary'));
  assert.ok(dash.includes('dashboard-recent-transactions'));
  assert.ok(dash.includes('handleRowClick'));

  // Removed items from Home screen
  assert.equal(dash.includes('Household Expenses'), false);
  assert.equal(dash.includes('CircularIndicatorCard'), false);
  assert.equal(dash.includes('ExpensePeriodPopup'), false);
  assert.equal(dash.includes('dashboard-period-selector-btn'), false);
  assert.equal(dash.includes('home-family-only-badge'), false);
  assert.equal(dash.includes('quick-action-calendar-btn'), false);
  assert.equal(dash.includes('branding.dashboardTitle'), false);
});

test('Header integrates clickable date filter inside digital clock and App scrolls to top on module navigation', () => {
  const header = read('src/components/Header.tsx');
  assert.ok(header.includes('data-testid="header-date-picker-btn"'));
  assert.ok(header.includes('setCalendarOpen(true)'));
  assert.ok(header.includes('<CalendarDateModal'));

  const app = read('src/App.tsx');
  assert.ok(app.includes('mainContainerRef'));
  assert.ok(app.includes('scrollTo({ top: 0'));
  assert.ok(app.includes("initialFocus={\n                    currentSubTab === 'cash' ? 'cash' : currentSubTab === 'banks' ? 'banks' : 'all'"));
  assert.ok(app.includes("initialDirection={\n                    currentSubTab === 'given'"));
});

test('Direct sub-tab routing opens Bank Accounts, Cash in Hand, Money Given, and Money Borrowed above the fold without scrolling', () => {
  const bankView = read('src/views/BankAccountsView.tsx');
  assert.ok(bankView.includes("initialFocus?: 'banks' | 'cash' | 'all'"));
  assert.ok(bankView.includes('data-testid="cash-management-focus-panel"'));
  assert.ok(bankView.includes('data-testid="manage-bank-accounts-section"'));
  assert.ok(bankView.includes("initialFocus === 'cash'"));

  const moneyView = read('src/views/MoneyGivenView.tsx');
  assert.ok(moneyView.includes("initialDirection?: 'given' | 'borrowed' | 'all'"));
  assert.ok(moneyView.includes('setDirectionFilter(initialDirection)'));
  assert.ok(moneyView.includes('money-direction-tab-'));
});

test('Customer Settings renders compact icon-only grid with ResponsiveModal popups and isolates Admin tools cleanly', () => {
  const settings = read('src/views/AdminSettingsView.tsx');
  const customerStart = settings.indexOf("if ((accountMode as string) === 'firebase_user')");
  const adminStart = settings.indexOf('  return (\n    <div className="space-y-6">', customerStart);
  assert.ok(customerStart > 0 && adminStart > customerStart);

  const customerBlock = settings.slice(customerStart, adminStart);
  assert.ok(customerBlock.includes('data-testid="customer-settings-icon-grid"'));
  assert.ok(customerBlock.includes('grid-cols-3 sm:grid-cols-4 md:grid-cols-5'));
  for (const id of [
    'settings-language-popup-btn',
    'settings-theme-popup-btn',
    'settings-clock-popup-btn',
    'settings-drive-expand-btn',
    'settings-home-layout-expand-btn',
    'settings-separate-business-toggle',
    'settings-privacy-popup-btn',
    'settings-refer-friend-btn',
    'settings-logout-btn',
  ]) {
    assert.ok(customerBlock.includes(`data-testid="${id}"`), `Customer settings missing icon button ${id}`);
  }

  // Ensure admin sections never leak into customer block
  assert.equal(customerBlock.includes('BrandingSettingsPanel'), false);
  assert.equal(customerBlock.includes('UserLoginActivityPanel'), false);
  assert.equal(customerBlock.includes('Audit Trail'), false);
});

test('Compositor-only banking icon animations, reduced motion guard, dark mode classes, and zero forbidden browser dialogs', () => {
  const css = read('src/index.css');
  assert.ok(css.includes('.banking-bank-pulse'));
  assert.ok(css.includes('.banking-wallet-float'));
  assert.ok(css.includes('prefers-reduced-motion: reduce'));

  const card = read('src/components/BankingSummaryCard.tsx');
  assert.ok(card.includes('dark:bg-[#0B1F18]'));
  assert.ok(card.includes('tabular-nums'));

  const breakdown = read('src/components/BreakdownModal.tsx');
  assert.ok(breakdown.includes('dark:bg-[#091813]'));
  assert.ok(breakdown.includes('dark:text-emerald-100'));

  for (const file of [
    'src/components/BankingSummaryCard.tsx',
    'src/components/Header.tsx',
    'src/components/BreakdownModal.tsx',
    'src/views/DashboardView.tsx',
    'src/views/BankAccountsView.tsx',
    'src/views/MoneyGivenView.tsx',
    'src/views/AdminSettingsView.tsx',
  ]) {
    const src = read(file);
    assert.equal(src.includes('window.alert('), false, `${file} must not call window.alert`);
    assert.equal(src.includes('window.open('), false, `${file} must not call window.open`);
  }
});
