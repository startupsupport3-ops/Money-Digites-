import { getISTDateString, getISTYearMonth } from './dateIST';
import {
  BankAccount,
  BudgetRule,
  BusinessRecord,
  CreditCardPayment,
  CreditCardRecord,
  CreditCardTransaction,
  ExpenseRecord,
  FamilyFinanceDB,
  IncomeRecord,
  LoanRecord,
  MoneyGivenRecord,
  RentalHouse,
  SavingsGoal,
} from '../types/finance';

export interface CsvImportCandidateRow {
  rowId: string;
  date: string; // YYYY-MM-DD
  description: string;
  amount: number;
  type: 'debit' | 'credit';
  categoryId: string;
  categoryName: string;
  payee: string;
  isDuplicate: boolean;
  duplicateReason?: string;
  selected: boolean;
}

export interface CsvParseResult {
  headers: string[];
  rows: string[][];
  suggestedColumns: {
    dateIndex: number;
    descriptionIndex: number;
    amountIndex: number;
    debitIndex: number;
    creditIndex: number;
    typeIndex: number;
  };
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function normalizeCsvDate(raw: string): string | null {
  const text = String(raw || '').trim();
  if (!text) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD-MMM-YY or DD MMM YYYY (Indian bank statement style)
  const monMap: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  };
  const dMonY = text.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{2,4})/);
  if (dMonY) {
    const [, d, mon, yRaw] = dMonY;
    const m = monMap[mon.toLowerCase()];
    if (m) {
      const y = yRaw.length === 2 ? `20${yRaw}` : yRaw;
      return `${y}-${m}-${d.padStart(2, '0')}`;
    }
  }

  return null;
}

export function parseCsvAmount(raw: string): number {
  const cleaned = String(raw || '')
    .replace(/[₹,\s]/g, '')
    .replace(/^\((.+)\)$/, '-$1');
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : 0;
}

export function parseBankCsvText(csvText: string): CsvParseResult {
  const lines = String(csvText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return {
      headers: [],
      rows: [],
      suggestedColumns: {
        dateIndex: 0,
        descriptionIndex: 1,
        amountIndex: 2,
        debitIndex: -1,
        creditIndex: -1,
        typeIndex: -1,
      },
    };
  }

  const headers = splitCsvLine(lines[0]);
  const rows = lines.slice(1).map(splitCsvLine).filter((r) => r.some((cell) => cell.length > 0));

  const lowerHeaders = headers.map((h) => h.toLowerCase());
  const findCol = (patterns: RegExp[]): number =>
    lowerHeaders.findIndex((h) => patterns.some((p) => p.test(h)));

  const dateIndex = Math.max(0, findCol([/date/, /txn/, /value\s*dt/]));
  const descriptionIndex = Math.max(
    dateIndex === 1 ? 0 : 1,
    findCol([/narration/, /description/, /particular/, /remark/, /details/, /merchant/, /payee/])
  );
  const debitIndex = findCol([/debit/, /withdrawal/, /dr\b/]);
  const creditIndex = findCol([/credit/, /deposit/, /cr\b/]);
  const typeIndex = findCol([/^type$/, /dr\/cr/, /cr\/dr/, /txn\s*type/]);
  const amountIndex =
    debitIndex === -1 && creditIndex === -1
      ? Math.max(2, findCol([/amount/, /amt/, /value/]))
      : -1;

  return {
    headers,
    rows,
    suggestedColumns: {
      dateIndex,
      descriptionIndex,
      amountIndex,
      debitIndex,
      creditIndex,
      typeIndex,
    },
  };
}

export function normalizeTextForDuplicateMatch(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function inferCategoryFromDescription(
  description: string,
  db: FamilyFinanceDB
): { categoryId: string; categoryName: string } {
  const lower = String(description || '').toLowerCase();
  const findCat = (keyword: RegExp, fallbackId: string, fallbackName: string) => {
    const matched = (db.categories || []).find(
      (c) => keyword.test(c.name.toLowerCase()) || keyword.test(lower) && c.id === fallbackId
    );
    return matched
      ? { categoryId: matched.id, categoryName: matched.name }
      : { categoryId: fallbackId, categoryName: fallbackName };
  };

  if (/bescom|electric|power\s*bill|eb\b/.test(lower)) {
    return findCat(/electric/, 'cat-home-electricity', 'Electricity');
  }
  if (/milk|nandini|dairy/.test(lower)) {
    return findCat(/milk/, 'cat-milk', 'Milk');
  }
  if (/grocer|dmart|reliance\s*fresh|bigbasket|blinkit|zepto|supermarket|kirana/.test(lower)) {
    return findCat(/grocer/, 'cat-groceries', 'Groceries');
  }
  if (/school|tuition|fee/.test(lower)) {
    return findCat(/school|tuition/, 'cat-school', 'School Fees');
  }
  if (/petrol|diesel|fuel|hpcl|bpcl|ioc/.test(lower)) {
    return findCat(/petrol/, 'cat-petrol', 'Petrol');
  }
  if (/pharma|med|apollo|clinic|hospital|doctor/.test(lower)) {
    return findCat(/medical/, 'cat-medical', 'Medical');
  }
  if (/bakery|cafe|tea|coffee|snack|restaurant|hotel|swiggy|zomato/.test(lower)) {
    return findCat(/bakery/, 'cat-bakery', 'Bakery bill');
  }
  if (/recharge|airtel|jio|vi\b|bsnl/.test(lower)) {
    return findCat(/mobile/, 'cat-mobile-recharge', 'Mobile Recharge');
  }
  if (/rent/.test(lower)) {
    return findCat(/rent/, 'cat-house-rent', 'House Rent');
  }
  return findCat(/other/, 'cat-other-expense', 'Other Expenses');
}

export function buildCsvImportPreview(
  parsed: CsvParseResult,
  columns: CsvParseResult['suggestedColumns'],
  db: FamilyFinanceDB,
  targetAccountId: string,
  targetType: 'bank' | 'credit_card' = 'bank'
): CsvImportCandidateRow[] {
  const existingSignatures = new Set<string>();

  if (targetType === 'credit_card') {
    for (const tx of db.creditCardTransactions || []) {
      if (tx.cardId === targetAccountId) {
        const descNorm = normalizeTextForDuplicateMatch(`${tx.merchant} ${tx.description || ''}`);
        existingSignatures.add(`${tx.date}|${Number(tx.amount).toFixed(2)}|debit|${descNorm.slice(0, 24)}`);
        existingSignatures.add(`${tx.date}|${Number(tx.amount).toFixed(2)}|debit`);
      }
    }
  } else {
    for (const exp of db.expenses || []) {
      if (exp.bankAccountId === targetAccountId) {
        const descNorm = normalizeTextForDuplicateMatch(`${exp.payee} ${exp.description}`);
        existingSignatures.add(`${exp.date}|${Number(exp.amount).toFixed(2)}|debit|${descNorm.slice(0, 24)}`);
        existingSignatures.add(`${exp.date}|${Number(exp.amount).toFixed(2)}|debit`);
      }
    }
    for (const inc of db.incomes || []) {
      if (inc.bankAccountId === targetAccountId) {
        const descNorm = normalizeTextForDuplicateMatch(`${inc.source} ${inc.description}`);
        existingSignatures.add(`${inc.date}|${Number(inc.amount).toFixed(2)}|credit|${descNorm.slice(0, 24)}`);
        existingSignatures.add(`${inc.date}|${Number(inc.amount).toFixed(2)}|credit`);
      }
    }
  }

  const seenInBatch = new Set<string>();
  const candidates: CsvImportCandidateRow[] = [];

  parsed.rows.forEach((row, index) => {
    const rawDate = row[columns.dateIndex] || '';
    const date = normalizeCsvDate(rawDate) || getISTDateString();
    const description = (row[columns.descriptionIndex] || '').trim() || `CSV Entry #${index + 1}`;

    let amount = 0;
    let type: 'debit' | 'credit' = 'debit';

    if (columns.debitIndex >= 0 || columns.creditIndex >= 0) {
      const dr = columns.debitIndex >= 0 ? Math.abs(parseCsvAmount(row[columns.debitIndex] || '0')) : 0;
      const cr = columns.creditIndex >= 0 ? Math.abs(parseCsvAmount(row[columns.creditIndex] || '0')) : 0;
      if (cr > 0 && dr === 0) {
        amount = cr;
        type = 'credit';
      } else {
        amount = dr > 0 ? dr : cr;
        type = dr > 0 ? 'debit' : 'credit';
      }
    } else if (columns.amountIndex >= 0) {
      const signed = parseCsvAmount(row[columns.amountIndex] || '0');
      const rawType = columns.typeIndex >= 0 ? String(row[columns.typeIndex] || '').toLowerCase() : '';
      if (rawType.includes('cr') || rawType.includes('credit') || rawType.includes('dep')) {
        type = 'credit';
      } else if (rawType.includes('dr') || rawType.includes('debit') || rawType.includes('wd')) {
        type = 'debit';
      } else if (signed > 0 && /cr\b/i.test(row[columns.amountIndex] || '')) {
        type = 'credit';
      } else if (signed < 0) {
        type = 'debit';
      } else if (/cr|salary|refund|deposit|cashback|interest/i.test(description)) {
        type = 'credit';
      }
      amount = Math.abs(signed);
    }

    if (!Number.isFinite(amount) || amount <= 0) return;

    const descNorm = normalizeTextForDuplicateMatch(description);
    const strictKey = `${date}|${amount.toFixed(2)}|${type}|${descNorm.slice(0, 24)}`;
    const looseKey = `${date}|${amount.toFixed(2)}|${type}`;

    const isExactExisting = existingSignatures.has(strictKey);
    const isLikelyExisting = !isExactExisting && existingSignatures.has(looseKey);
    const isBatchDup = seenInBatch.has(strictKey);
    seenInBatch.add(strictKey);

    const isDuplicate = isExactExisting || isLikelyExisting || isBatchDup;
    const duplicateReason = isBatchDup
      ? 'Duplicate row inside CSV file'
      : isExactExisting
        ? 'Already recorded in this account'
        : isLikelyExisting
          ? 'Same date and amount already recorded'
          : undefined;

    const inferredCat = inferCategoryFromDescription(description, db);

    candidates.push({
      rowId: `csv-row-${index + 1}`,
      date,
      description,
      amount,
      type,
      categoryId: type === 'credit' ? 'Income' : inferredCat.categoryId,
      categoryName: type === 'credit' ? 'Imported Income' : inferredCat.categoryName,
      payee: description.split(/[/-]/)[0].trim().slice(0, 48) || description.slice(0, 48),
      isDuplicate,
      duplicateReason,
      selected: !isDuplicate,
    });
  });

  return candidates;
}

// Re-export placeholder types used by callers for convenience
export type {
  BankAccount,
  BudgetRule,
  BusinessRecord,
  CreditCardPayment,
  CreditCardRecord,
  CreditCardTransaction,
  ExpenseRecord,
  IncomeRecord,
  LoanRecord,
  MoneyGivenRecord,
  RentalHouse,
  SavingsGoal,
};
export { getISTYearMonth };
