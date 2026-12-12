import {
  BankAccount,
  ChittiBiddingType,
  ChittiHistoryOrigin,
  ChittiPaymentEntry,
  ChittiPaymentStatus,
  ChittiRecord,
  ChittiSetupType,
} from '../types/finance';
import { formatISTMonthLabel, getISTDateString, getISTYearMonth } from './dateIST';

export interface ChittiSummaryMetrics {
  // Core Chitty configuration metrics
  totalChittyAmount: number;
  monthlyInstallment: number;
  totalMonths: number;
  originalTotalMonths: number;
  setupType: ChittiSetupType;

  // Payment counts & Chitty type breakdown
  actualPaymentsCount: number;
  previousPaymentsCount: number;
  newPaymentsCount: number;
  singleChittyCount: number;
  doubleChittyCount: number;
  extraMonthsReduced: number;

  // Historical vs Current breakdown (15-metric dashboard support)
  previouslyPaidMonths: number;
  newlyPaidMonths: number;
  totalMonthsReduced: number;
  totalMonthsCredited: number;
  monthsCredited: number; // Alias of totalMonthsReduced for backward compatibility
  remainingMonths: number;

  previousAmountPaid: number;
  newAmountPaid: number;
  overallAmountPaid: number;
  totalAmountPaid: number; // Alias of overallAmountPaid for backward compatibility
  remainingAmountToPay: number;

  currentMonthPaymentStatus: 'Paid' | 'Pending' | 'Completed';
  currentCalendarMonthKey: string;
  nextMonthNumber: number;
  nextMonthLabel: string;

  currentBiddingType: ChittiBiddingType;
  status: 'active' | 'completed';
  paymentProgressPercent: number;
  monthProgressPercent: number;
  paymentsCount: number;
  historicalPaymentsCount: number;
  currentPaymentsCount: number;
  pendingPaymentsCount: number;
  doubleBiddingCount: number;
  singleBiddingCount: number;
}

export interface ChittiPaymentLedgerRow extends ChittiPaymentEntry {
  historyOrigin: ChittiHistoryOrigin;
  paymentStatus: ChittiPaymentStatus;
  resolvedMonthNumber: number;
  resolvedMonthLabel: string;
  monthsCreditedAfter: number;
  remainingMonthsAfter: number;
  cumulativeAmountPaidAfter: number;
  accountName: string;
  accountType: 'bank' | 'cash' | 'historical';
}

export interface ChittiPaymentValidationResult {
  valid: boolean;
  reason?: 'invalid_payload' | 'exceeds_total_months' | 'duplicate_month_payment';
  message?: string;
}

export function resolveBiddingMonthsCredited(biddingType: ChittiBiddingType | string | undefined): 1 | 2 {
  return biddingType === 'double' ? 2 : 1;
}

/**
 * Only non-historical entries with 'paid' status actually deduct from live Bank or Cash balances.
 * Historical entries (for Already Running Chitties) and 'pending' entries never modify current balances.
 */
export function isChittiBankDebitEntry(entry: Partial<ChittiPaymentEntry> | undefined | null): boolean {
  if (!entry) return false;
  const origin: ChittiHistoryOrigin = entry.historyOrigin === 'historical' ? 'historical' : 'current';
  const status: ChittiPaymentStatus = entry.paymentStatus === 'pending' ? 'pending' : 'paid';
  return origin === 'current' && status === 'paid' && Number(entry.amountPaid || 0) > 0;
}

export function isChittiPaidEntry(entry: Partial<ChittiPaymentEntry> | undefined | null): boolean {
  if (!entry) return false;
  return (entry.paymentStatus || 'paid') === 'paid';
}

/**
 * Shifts a YYYY-MM-DD date string by offsetMonths, clamping days (e.g. 31 -> 28/30).
 */
export function addMonthsISTDate(startDateStr: string, offsetMonths: number): string {
  const match = String(startDateStr || getISTDateString()).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return getISTDateString();
  const baseYear = parseInt(match[1], 10);
  const baseMonth = parseInt(match[2], 10) - 1;
  const baseDay = parseInt(match[3], 10);
  const targetZeroMonth = baseYear * 12 + baseMonth + Math.round(offsetMonths);
  const targetYear = Math.floor(targetZeroMonth / 12);
  const targetMonthIndex = ((targetZeroMonth % 12) + 12) % 12;
  const maxDaysInMonth = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  const safeDay = Math.min(baseDay, maxDaysInMonth);
  return `${targetYear}-${String(targetMonthIndex + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

/**
 * Produces a concise human label for a 1-indexed Chitty month slot, e.g. "Month 6 · Nov 2026".
 */
export function formatChittiMonthLabel(startDateStr: string, monthNumber: number): string {
  const safeNum = Math.max(1, Math.round(Number(monthNumber || 1)));
  const shiftedDate = addMonthsISTDate(startDateStr || getISTDateString(), safeNum - 1);
  const ym = shiftedDate.slice(0, 7);
  const monthText = formatISTMonthLabel(ym, 'short');
  return monthText ? `Month ${safeNum} · ${monthText}` : `Month ${safeNum}`;
}

export function normalizeChittiPaymentEntry(
  raw: Partial<ChittiPaymentEntry> & Record<string, any>
): ChittiPaymentEntry {
  const biddingType: ChittiBiddingType =
    raw.biddingType === 'double' || Number(raw.monthsCredited) === 2 ? 'double' : 'single';
  const historyOrigin: ChittiHistoryOrigin =
    raw.historyOrigin === 'historical' ? 'historical' : 'current';
  const paymentStatus: ChittiPaymentStatus =
    raw.paymentStatus === 'pending' ? 'pending' : 'paid';
  const amountCandidate = Number(raw.amountPaid ?? raw.amount ?? 0);
  const monthNumRaw = Number(raw.monthNumber);
  const monthNumber =
    Number.isFinite(monthNumRaw) && monthNumRaw >= 1 ? Math.round(monthNumRaw) : undefined;
  const defaultAccount = historyOrigin === 'historical' ? 'historical' : 'acc-cash';
  const defaultMethod =
    historyOrigin === 'historical'
      ? 'Historical'
      : raw.bankAccountId === 'acc-cash'
        ? 'Cash'
        : 'Bank Transfer';

  return {
    id: String(raw.id || `chitpay-${Date.now()}`),
    date: String(raw.date || getISTDateString()).slice(0, 20),
    amountPaid: Number.isFinite(amountCandidate) && amountCandidate >= 0 ? amountCandidate : 0,
    biddingType,
    monthsCredited: resolveBiddingMonthsCredited(biddingType),
    paymentMethod: String(raw.paymentMethod || defaultMethod).slice(0, 60),
    bankAccountId: String(raw.bankAccountId || defaultAccount).slice(0, 128),
    historyOrigin,
    paymentStatus,
    monthNumber,
    monthLabel:
      typeof raw.monthLabel === 'string' && raw.monthLabel.trim()
        ? raw.monthLabel.trim().slice(0, 40)
        : undefined,
    notes: typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim() : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export function sortChittiPaymentsChronologically(
  payments: ChittiPaymentEntry[]
): ChittiPaymentEntry[] {
  return [...payments].sort((a, b) => {
    const originWeightA = a.historyOrigin === 'historical' ? 0 : 1;
    const originWeightB = b.historyOrigin === 'historical' ? 0 : 1;
    if (originWeightA !== originWeightB) return originWeightA - originWeightB;

    const aMonth = a.monthNumber ?? 999999;
    const bMonth = b.monthNumber ?? 999999;
    if (aMonth !== bMonth) return aMonth - bMonth;

    const cmpDate = (a.date || '').localeCompare(b.date || '');
    if (cmpDate !== 0) return cmpDate;
    const cmpUpdated = (a.updatedAt || '').localeCompare(b.updatedAt || '');
    if (cmpUpdated !== 0) return cmpUpdated;
    return (a.id || '').localeCompare(b.id || '');
  });
}

export function resolveCurrentBiddingType(
  chitti: Partial<ChittiRecord>,
  paymentHistory: ChittiPaymentEntry[]
): ChittiBiddingType {
  const paidEntries = paymentHistory.filter((p) => isChittiPaidEntry(p));
  if (paidEntries.length > 0) {
    const ordered = sortChittiPaymentsChronologically(paidEntries);
    return ordered[ordered.length - 1].biddingType;
  }
  return chitti.currentBiddingType === 'double' ? 'double' : 'single';
}

/**
 * Generates editable month-wise historical payment entries for an Already Running Chitty.
 * Each entry has historyOrigin='historical' so it NEVER deducts from Bank or Cash balances.
 */
export function buildHistoricalPaymentSchedule(params: {
  startDate: string;
  totalMonths: number;
  monthlyInstallment: number;
  initialPaidMonths: number;
  initialPaidAmount?: number;
  existingEntries?: ChittiPaymentEntry[];
}): ChittiPaymentEntry[] {
  const startDate = String(params.startDate || getISTDateString()).slice(0, 20);
  const maxMonths = Math.max(0, Math.round(Number(params.totalMonths || 0)));
  const requestedMonths = Math.max(0, Math.round(Number(params.initialPaidMonths || 0)));
  const count = maxMonths > 0 ? Math.min(maxMonths, requestedMonths) : requestedMonths;
  if (count <= 0) return [];

  const defaultInstallment = Math.max(0, Number(params.monthlyInstallment || 0));
  const targetTotalAmount =
    params.initialPaidAmount !== undefined && Number.isFinite(Number(params.initialPaidAmount))
      ? Math.max(0, Number(params.initialPaidAmount))
      : count * defaultInstallment;

  // Distribute targetTotalAmount cleanly in paise/rupees so exact sum === targetTotalAmount
  const totalPaise = Math.round(targetTotalAmount * 100);
  const basePaise = Math.floor(totalPaise / count);
  const remainderPaise = totalPaise - basePaise * count;

  const existingByIndex = (params.existingEntries || []).filter(
    (e) => e.historyOrigin === 'historical'
  );
  const tsBase = Date.now();

  const rows: ChittiPaymentEntry[] = [];
  for (let i = 0; i < count; i++) {
    const monthNumber = i + 1;
    const prev = existingByIndex[i];
    const amtPaise = basePaise + (i === count - 1 ? remainderPaise : 0);
    const amountPaid = Math.round(amtPaise) / 100;
    const entryDate = addMonthsISTDate(startDate, i);
    rows.push(
      normalizeChittiPaymentEntry({
        id: prev?.id || `chitpay-hist-${tsBase}-${monthNumber}`,
        date: prev?.date || entryDate,
        amountPaid,
        biddingType: prev?.biddingType === 'double' ? 'double' : 'single',
        paymentMethod: prev?.paymentMethod || 'Historical',
        bankAccountId: prev?.bankAccountId || 'historical',
        historyOrigin: 'historical',
        paymentStatus: prev?.paymentStatus === 'pending' ? 'pending' : 'paid',
        monthNumber,
        monthLabel: formatChittiMonthLabel(startDate, monthNumber),
        notes: prev?.notes || `Previous Month ${monthNumber}`,
      })
    );
  }
  return rows;
}

export function normalizeChittiRecord(
  raw: Partial<ChittiRecord> & Record<string, any>
): ChittiRecord {
  const totalPotCandidate = Number(raw.totalPotAmount ?? raw.totalChittyAmount ?? raw.totalValue ?? 0);
  const monthlyCandidate = Number(
    raw.monthlyInstallment ?? raw.monthlyContribution ?? raw.installmentAmount ?? 0
  );
  const totalMonthsCandidate = Math.round(Number(raw.totalMonths ?? raw.durationMonths ?? 0));
  const totalPotAmount =
    Number.isFinite(totalPotCandidate) && totalPotCandidate >= 0 ? totalPotCandidate : 0;
  const monthlyInstallment =
    Number.isFinite(monthlyCandidate) && monthlyCandidate >= 0 ? monthlyCandidate : 0;
  const totalMonths =
    Number.isFinite(totalMonthsCandidate) && totalMonthsCandidate >= 0 ? totalMonthsCandidate : 0;

  const paymentHistory = Array.isArray(raw.paymentHistory)
    ? raw.paymentHistory.map((item) => normalizeChittiPaymentEntry(item || {}))
    : [];

  const totalMonthsCredited = paymentHistory
    .filter((p) => isChittiPaidEntry(p))
    .reduce((sum, p) => sum + resolveBiddingMonthsCredited(p.biddingType), 0);

  const prizeTaken = Boolean(raw.prizeTaken ?? raw.chittyAmountTaken ?? raw.amountTaken);
  const status: 'active' | 'completed' =
    totalMonths > 0 && totalMonthsCredited >= totalMonths
      ? 'completed'
      : raw.status === 'completed'
        ? 'completed'
        : 'active';

  const actualCash = Number(raw.actualCashReceived);
  const hasHistorical = paymentHistory.some((p) => p.historyOrigin === 'historical');
  const setupType: ChittiSetupType =
    raw.setupType === 'running' || hasHistorical ? 'running' : 'new';

  return {
    id: String(raw.id || `chit-${Date.now()}`),
    name: String(raw.name || 'Chitty').trim() || 'Chitty',
    setupType,
    totalPotAmount,
    monthlyInstallment,
    totalMonths,
    startDate: String(raw.startDate || getISTDateString()).slice(0, 20),
    prizeTaken,
    prizeReceivedDate:
      typeof raw.prizeReceivedDate === 'string' && raw.prizeReceivedDate.trim()
        ? raw.prizeReceivedDate.slice(0, 20)
        : undefined,
    actualCashReceived:
      Number.isFinite(actualCash) && actualCash >= 0 ? actualCash : undefined,
    prizeBankAccountId:
      typeof raw.prizeBankAccountId === 'string' && raw.prizeBankAccountId.trim()
        ? raw.prizeBankAccountId
        : undefined,
    currentBiddingType: resolveCurrentBiddingType(raw, paymentHistory),
    status,
    paymentHistory,
    notes: typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim() : undefined,
    visibility: raw.visibility === 'personal' ? 'personal' : 'family',
    ownerMemberId: typeof raw.ownerMemberId === 'string' ? raw.ownerMemberId : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

/**
 * Validates candidate Chitty payment against:
 * 1) Preventing credited months from exceeding totalMonths (unless explicitly allowed)
 * 2) Preventing duplicate monthly payments for the same target month (unless explicitly allowed)
 */
export function validateChittiPaymentCandidate(
  chitti: Pick<ChittiRecord, 'totalMonths' | 'paymentHistory'>,
  candidate: {
    paymentId?: string;
    date: string;
    biddingType: ChittiBiddingType;
    historyOrigin?: ChittiHistoryOrigin;
    paymentStatus?: ChittiPaymentStatus;
    monthNumber?: number;
    allowExceedTotalMonths?: boolean;
    allowDuplicateMonth?: boolean;
  }
): ChittiPaymentValidationResult {
  const status: ChittiPaymentStatus = candidate.paymentStatus === 'pending' ? 'pending' : 'paid';
  const origin: ChittiHistoryOrigin =
    candidate.historyOrigin === 'historical' ? 'historical' : 'current';

  if (status !== 'paid') {
    return { valid: true };
  }

  const totalMonths = Math.max(0, Math.round(Number(chitti.totalMonths || 0)));
  const others = (chitti.paymentHistory || []).filter((p) => p.id !== candidate.paymentId);
  const otherPaid = others.filter((p) => isChittiPaidEntry(p));

  const otherCreditedMonths = otherPaid.reduce(
    (sum, p) => sum + resolveBiddingMonthsCredited(p.biddingType),
    0
  );
  const deltaCredits = resolveBiddingMonthsCredited(candidate.biddingType);

  if (
    totalMonths > 0 &&
    otherCreditedMonths + deltaCredits > totalMonths &&
    !candidate.allowExceedTotalMonths
  ) {
    return {
      valid: false,
      reason: 'exceeds_total_months',
      message: `Credited months (${otherCreditedMonths + deltaCredits}) would exceed Total Months (${totalMonths}). Enable the override confirmation to proceed.`,
    };
  }

  if (!candidate.allowDuplicateMonth) {
    const candidateMonthNum =
      candidate.monthNumber && Number.isFinite(candidate.monthNumber)
        ? Math.round(candidate.monthNumber)
        : undefined;
    const candidateYM = String(candidate.date || '').slice(0, 7);

    const sameSlot = otherPaid.find((p) => {
      if (candidateMonthNum && p.monthNumber && p.monthNumber === candidateMonthNum) {
        return true;
      }
      if (origin === 'current' && (p.historyOrigin || 'current') === 'current' && candidateYM) {
        return String(p.date || '').slice(0, 7) === candidateYM;
      }
      return false;
    });

    if (sameSlot) {
      const label = candidateMonthNum
        ? `Month ${candidateMonthNum}`
        : formatISTMonthLabel(candidateYM, 'short') || candidateYM;
      return {
        valid: false,
        reason: 'duplicate_month_payment',
        message: `A paid payment for ${label} is already recorded. Edit the existing entry or confirm an extra payment.`,
      };
    }
  }

  return { valid: true };
}

/**
 * Computes all Chitty Dashboard metrics while strictly separating:
 * - Previously Paid (historical entries, no Bank/Cash impact)
 * - Newly Paid (current entries, deducts Bank/Cash when paid)
 * - Actual Payments Made vs Extra Months Reduced (+1 per Double Chitty)
 * - Remaining Months = Original Total Months - Total Months Reduced
 * - Remaining Amount = Remaining Months × Monthly Installment
 */
export function computeChittiSummary(
  chitti: ChittiRecord,
  referenceDateIST?: string
): ChittiSummaryMetrics {
  const totalChittyAmount = Math.max(0, Number(chitti.totalPotAmount || 0));
  const monthlyInstallment = Math.max(0, Number(chitti.monthlyInstallment || 0));
  const totalMonths = Math.max(0, Math.round(Number(chitti.totalMonths || 0)));
  const payments = Array.isArray(chitti.paymentHistory)
    ? chitti.paymentHistory.map((p) => normalizeChittiPaymentEntry(p))
    : [];

  let previouslyPaidMonths = 0;
  let newlyPaidMonths = 0;
  let previousAmountPaid = 0;
  let newAmountPaid = 0;
  let previousPaymentsCount = 0;
  let newPaymentsCount = 0;
  let doubleChittyCount = 0;
  let singleChittyCount = 0;
  let historicalPaymentsCount = 0;
  let currentPaymentsCount = 0;
  let pendingPaymentsCount = 0;

  for (const p of payments) {
    const isHist = p.historyOrigin === 'historical';
    if (isHist) historicalPaymentsCount += 1;
    else currentPaymentsCount += 1;

    if (!isChittiPaidEntry(p)) {
      pendingPaymentsCount += 1;
      continue;
    }

    const amt = Number(p.amountPaid || 0);
    const validAmt = Number.isFinite(amt) && amt > 0 ? amt : 0;
    const credited = resolveBiddingMonthsCredited(p.biddingType);

    if (isHist) {
      previousPaymentsCount += 1;
      previouslyPaidMonths += credited;
      previousAmountPaid += validAmt;
    } else {
      newPaymentsCount += 1;
      newlyPaidMonths += credited;
      newAmountPaid += validAmt;
    }

    if (credited === 2) doubleChittyCount += 1;
    else singleChittyCount += 1;
  }

  const actualPaymentsCount = singleChittyCount + doubleChittyCount;
  const extraMonthsReduced = doubleChittyCount;
  // Total Months Reduced = Number of actual payments + Number of Double Chitty occurrences
  const totalMonthsReduced = actualPaymentsCount + extraMonthsReduced;
  const totalMonthsCredited = totalMonthsReduced;
  const overallAmountPaid = previousAmountPaid + newAmountPaid;
  const remainingMonths = Math.max(0, totalMonths - totalMonthsReduced);
  // Remaining Amount = Remaining Months × Monthly Installment
  const remainingAmountToPay = Math.max(0, remainingMonths * monthlyInstallment);
  const currentBiddingType = resolveCurrentBiddingType(chitti, payments);

  const paymentProgressPercent =
    totalChittyAmount > 0
      ? Math.min(100, Math.round((overallAmountPaid / totalChittyAmount) * 100))
      : 0;
  const monthProgressPercent =
    totalMonths > 0 ? Math.min(100, Math.round((totalMonthsReduced / totalMonths) * 100)) : 0;

  const status: 'active' | 'completed' =
    totalMonths > 0 && totalMonthsReduced >= totalMonths
      ? 'completed'
      : chitti.status === 'completed'
        ? 'completed'
        : 'active';

  const currentCalendarMonthKey =
    referenceDateIST && /^\d{4}-\d{2}/.test(referenceDateIST)
      ? referenceDateIST.slice(0, 7)
      : getISTYearMonth();
  const nextMonthNumber =
    totalMonths > 0 ? Math.min(totalMonths, totalMonthsReduced + 1) : totalMonthsReduced + 1;
  const nextMonthLabel = formatChittiMonthLabel(chitti.startDate, nextMonthNumber);

  // Determine Current Month Payment Status:
  // 'Completed' if tenure reached, else 'Paid' if current calendar YYYY-MM has a paid current entry
  let currentMonthPaymentStatus: 'Paid' | 'Pending' | 'Completed' = 'Pending';
  if (status === 'completed') {
    currentMonthPaymentStatus = 'Completed';
  } else {
    const currentMonthEntries = payments.filter(
      (p) => String(p.date || '').slice(0, 7) === currentCalendarMonthKey
    );
    const hasPendingCurrentMonth = currentMonthEntries.some(
      (p) => (p.paymentStatus || 'paid') === 'pending'
    );
    const hasPaidCurrentMonth = currentMonthEntries.some(
      (p) => isChittiPaidEntry(p) && p.historyOrigin !== 'historical'
    );
    if (hasPaidCurrentMonth && !hasPendingCurrentMonth) {
      currentMonthPaymentStatus = 'Paid';
    }
  }

  const setupType: ChittiSetupType =
    chitti.setupType === 'running' || historicalPaymentsCount > 0 ? 'running' : 'new';

  return {
    totalChittyAmount,
    monthlyInstallment,
    totalMonths,
    originalTotalMonths: totalMonths,
    setupType,
    actualPaymentsCount,
    previousPaymentsCount,
    newPaymentsCount,
    singleChittyCount,
    doubleChittyCount,
    extraMonthsReduced,
    previouslyPaidMonths,
    newlyPaidMonths,
    totalMonthsReduced,
    totalMonthsCredited,
    monthsCredited: totalMonthsReduced,
    remainingMonths,
    previousAmountPaid,
    newAmountPaid,
    overallAmountPaid,
    totalAmountPaid: overallAmountPaid,
    remainingAmountToPay,
    currentMonthPaymentStatus,
    currentCalendarMonthKey,
    nextMonthNumber,
    nextMonthLabel,
    currentBiddingType,
    status,
    paymentProgressPercent,
    monthProgressPercent,
    paymentsCount: actualPaymentsCount,
    historicalPaymentsCount,
    currentPaymentsCount,
    pendingPaymentsCount,
    doubleBiddingCount: doubleChittyCount,
    singleBiddingCount: singleChittyCount,
  };
}

/**
 * Produces chronological ledger rows (with running months credited & remaining months after each paid entry)
 * and returns them ordered newest-first for UI display.
 */
export function computeChittiPaymentLedgerRows(
  chitti: ChittiRecord,
  bankAccounts: BankAccount[] = []
): ChittiPaymentLedgerRow[] {
  const accountById = new Map((bankAccounts || []).map((a) => [a.id, a]));
  const totalMonths = Math.max(0, Math.round(Number(chitti.totalMonths || 0)));
  const chronological = sortChittiPaymentsChronologically(
    (chitti.paymentHistory || []).map((p) => normalizeChittiPaymentEntry(p))
  );

  let runningMonths = 0;
  let runningAmount = 0;

  const rows: ChittiPaymentLedgerRow[] = chronological.map((entry) => {
    const isPaid = isChittiPaidEntry(entry);
    const credited = resolveBiddingMonthsCredited(entry.biddingType);
    const resolvedMonthNumber = entry.monthNumber ?? runningMonths + 1;
    const resolvedMonthLabel =
      entry.monthLabel || formatChittiMonthLabel(chitti.startDate, resolvedMonthNumber);

    if (isPaid) {
      runningMonths += credited;
      runningAmount += Math.max(0, Number(entry.amountPaid || 0));
    }

    const isHistorical = entry.historyOrigin === 'historical';
    const acc = !isHistorical ? accountById.get(entry.bankAccountId) : undefined;
    const isCash =
      !isHistorical &&
      (acc?.accountType === 'cash' ||
        entry.bankAccountId === 'acc-cash' ||
        String(entry.paymentMethod || '').trim().toLowerCase() === 'cash');

    return {
      ...entry,
      historyOrigin: isHistorical ? 'historical' : 'current',
      paymentStatus: isPaid ? 'paid' : 'pending',
      resolvedMonthNumber,
      resolvedMonthLabel,
      monthsCredited: credited,
      monthsCreditedAfter: runningMonths,
      remainingMonthsAfter: Math.max(0, totalMonths - runningMonths),
      cumulativeAmountPaidAfter: runningAmount,
      accountName: isHistorical
        ? 'Historical (No Bank Change)'
        : acc
          ? acc.nickname || acc.name
          : isCash
            ? 'Cash in Hand'
            : 'Bank Account',
      accountType: isHistorical ? 'historical' : isCash ? 'cash' : 'bank',
    };
  });

  return rows.reverse();
}

/**
 * Resolves the target bank/cash account ID and normalized payment method cleanly.
 */
export function resolveChittiPaymentAccount(
  bankAccounts: BankAccount[] = [],
  paymentMethod?: string,
  bankAccountId?: string
): { bankAccountId: string; paymentMethod: string } {
  const methodNorm = String(paymentMethod || '').trim();
  const isCashMethod = methodNorm.toLowerCase() === 'cash';
  const cashAccount =
    bankAccounts.find((a) => a.id === 'acc-cash' || a.accountType === 'cash') || null;
  const firstBankAccount =
    bankAccounts.find((a) => a.accountType !== 'cash' && a.accountStatus !== 'Inactive') ||
    bankAccounts.find((a) => a.accountType !== 'cash') ||
    bankAccounts[0] ||
    null;

  if (bankAccountId) {
    const chosen = bankAccounts.find((a) => a.id === bankAccountId);
    if (chosen) {
      const chosenIsCash = chosen.accountType === 'cash' || chosen.id === 'acc-cash';
      return {
        bankAccountId: chosen.id,
        paymentMethod: chosenIsCash ? 'Cash' : isCashMethod || !methodNorm ? 'Bank Transfer' : methodNorm,
      };
    }
  }

  if (isCashMethod && cashAccount) {
    return { bankAccountId: cashAccount.id, paymentMethod: 'Cash' };
  }

  if (firstBankAccount) {
    const isCash = firstBankAccount.accountType === 'cash' || firstBankAccount.id === 'acc-cash';
    return {
      bankAccountId: firstBankAccount.id,
      paymentMethod: isCash ? 'Cash' : methodNorm || 'Bank Transfer',
    };
  }

  return {
    bankAccountId: isCashMethod ? 'acc-cash' : 'acc-sbi',
    paymentMethod: isCashMethod ? 'Cash' : methodNorm || 'Bank Transfer',
  };
}
