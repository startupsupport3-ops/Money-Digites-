import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateSafeArithmetic } from '../src/components/AmountCalculator';
import { translate } from '../src/utils/i18n';

const rootDir = path.resolve(import.meta.dirname, '..');

test('AmountCalculator renders via viewport portal centered horizontally and vertically with responsive bounds', () => {
  const calcTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'AmountCalculator.tsx'),
    'utf8'
  );

  // Must NOT use clipped absolute popover inside scrollable modal containers
  assert.equal(/\babsolute\s+right-0\b/.test(calcTsx), false);

  // Must portal into document.body so parent overflow-y-auto / overflow-hidden never clips it
  assert.ok(calcTsx.includes("from 'react-dom'"));
  assert.ok(calcTsx.includes('createPortal(calculatorDialog, document.body)'));

  // Must center horizontally & vertically inside the full viewport above ExpenseFormModal (z-50)
  assert.ok(calcTsx.includes('fixed inset-0 z-[1100] flex items-center justify-center'));
  assert.ok(calcTsx.includes('role="dialog"'));
  assert.ok(calcTsx.includes('aria-modal="true"'));

  // Responsive width & height bounded within visible viewport on mobile, tablet, laptop, desktop
  assert.ok(calcTsx.includes('max-w-[min(22.5rem,calc(100vw-1.5rem))]'));
  assert.ok(calcTsx.includes('sm:max-w-[24rem]'));
  assert.ok(calcTsx.includes('max-h-[calc(100dvh-1.5rem)]'));
  assert.ok(calcTsx.includes('overflow-y-auto overflow-x-hidden'));

  // Accessible open, close, clear, del, keypad keys, and apply controls
  assert.ok(calcTsx.includes('data-testid="calculator-open-btn"'));
  assert.ok(calcTsx.includes('data-testid="amount-calculator-modal"'));
  assert.ok(calcTsx.includes('data-testid="calculator-close-btn"'));
  assert.ok(calcTsx.includes('data-testid="calculator-cancel-btn"'));
  assert.ok(calcTsx.includes('data-testid="calculator-apply-btn"'));
  assert.ok(calcTsx.includes('data-testid="calculator-clear-btn"'));
  assert.ok(calcTsx.includes('data-testid="calculator-del-btn"'));
  assert.ok(calcTsx.includes('min-h-[44px]'));

  // Escape & backdrop close
  assert.ok(calcTsx.includes("e.key === 'Escape'"));
  assert.ok(calcTsx.includes('e.target === e.currentTarget'));

  // Preserves Emerald Luxury palette & tabular numerals
  assert.ok(calcTsx.includes('#087F5B'));
  assert.ok(calcTsx.includes('#173B32'));
  assert.ok(calcTsx.includes('#E3EAE5'));
  assert.ok(calcTsx.includes('tabular-nums'));
});

test('evaluateSafeArithmetic supports addition, subtraction, multiplication, division, and edge cases', () => {
  assert.equal(evaluateSafeArithmetic('125+375'), 500);
  assert.equal(evaluateSafeArithmetic('1000-275.5'), 724.5);
  assert.equal(evaluateSafeArithmetic('12*45'), 540);
  assert.equal(evaluateSafeArithmetic('900/4'), 225);
  assert.equal(evaluateSafeArithmetic('100+25*4-10/2'), 195);
  assert.equal(evaluateSafeArithmetic('10/0'), null);
  assert.equal(evaluateSafeArithmetic('450+'), 450);
  assert.equal(evaluateSafeArithmetic(''), null);
});

test('Calculator UI strings are localized cleanly in English and Kannada', () => {
  assert.equal(translate('en', 'action.calculator'), 'Calculator');
  assert.equal(translate('en', 'calc.title'), 'Quick Calculator');
  assert.equal(translate('en', 'calc.clear'), 'Clear');
  assert.equal(translate('en', 'calc.del'), 'Del');
  assert.equal(translate('en', 'calc.useAmount'), 'Use Amount');
  assert.equal(translate('en', 'calc.close'), 'Close');

  assert.equal(translate('kn', 'action.calculator'), 'ಕ್ಯಾಲ್ಕುಲೇಟರ್');
  assert.equal(translate('kn', 'calc.title'), 'ತ್ವರಿತ ಕ್ಯಾಲ್ಕುಲೇಟರ್');
  assert.equal(translate('kn', 'calc.clear'), 'ಅಳಿಸಿ');
  assert.equal(translate('kn', 'calc.del'), 'ಹಿಂದೆ');
  assert.equal(translate('kn', 'calc.useAmount'), 'ಮೊತ್ತ ಬಳಸಿ');
  assert.equal(translate('kn', 'calc.close'), 'ಮುಚ್ಚಿ');
});

test('ExpenseFormModal and QuickAddModal retain AmountCalculator integration cleanly', () => {
  const expenseModalTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'ExpenseFormModal.tsx'),
    'utf8'
  );
  const quickAddTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'QuickAddModal.tsx'),
    'utf8'
  );

  assert.ok(expenseModalTsx.includes('<AmountCalculator'));
  assert.ok(quickAddTsx.includes('<AmountCalculator'));
});
