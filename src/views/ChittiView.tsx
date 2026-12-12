import React, { useEffect, useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { formatINR } from '../utils/finance';
import { formatISTDateLabel, formatISTMonthLabel, getISTDateString } from '../utils/dateIST';
import {
  addMonthsISTDate,
  buildHistoricalPaymentSchedule,
  computeChittiPaymentLedgerRows,
  computeChittiSummary,
  formatChittiMonthLabel,
  isChittiBankDebitEntry,
  resolveBiddingMonthsCredited,
  resolveChittiPaymentAccount,
  validateChittiPaymentCandidate,
} from '../utils/chittiFinance';
import {
  ChittiBiddingType,
  ChittiHistoryOrigin,
  ChittiPaymentEntry,
  ChittiPaymentStatus,
  ChittiRecord,
  ChittiSetupType,
  VisibilityScope,
} from '../types/finance';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../components/AdminDeleteModal';
import { AmountCalculator } from '../components/AmountCalculator';
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Edit2,
  History,
  IndianRupee,
  Lock,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react';

interface ChittiDeleteTarget extends DeleteTargetInfo {
  kind: 'chitti' | 'payment';
  chittiId: string;
  paymentId?: string;
}

type HistoryFilterTab = 'all' | 'historical' | 'current';

interface EditableHistoricalDraft {
  id: string;
  monthNumber: number;
  date: string;
  amountPaid: string;
  biddingType: ChittiBiddingType;
  paymentStatus: ChittiPaymentStatus;
  notes: string;
}

export const ChittiView: React.FC = () => {
  const {
    db,
    saveChitti,
    saveChittiPayment,
    deleteChittiPayment,
    deleteChitti,
    isRecordVisible,
    activeMemberProfile,
    actionError,
    clearActionError,
  } = useFinance();

  const chittis = useMemo(
    () => (db?.chittis || []).filter((c) => isRecordVisible(c)),
    [db?.chittis, isRecordVisible]
  );
  const bankAccounts = useMemo(
    () => (db?.bankAccounts || []).filter((a) => a.accountStatus !== 'Inactive'),
    [db?.bankAccounts]
  );
  const allBankAccounts = db?.bankAccounts || [];

  const [selectedChittiId, setSelectedChittiId] = useState<string>('');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilterTab>('all');

  // Collapsible sections — BOTH collapsed by default
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [takenExpanded, setTakenExpanded] = useState(false);
  const [editingTakenDetails, setEditingTakenDetails] = useState(false);
  const [takenDateDraft, setTakenDateDraft] = useState(() => getISTDateString());
  const [takenAmountDraft, setTakenAmountDraft] = useState('');
  const [savingTaken, setSavingTaken] = useState(false);
  const [takenFormError, setTakenFormError] = useState<string | null>(null);

  const [chittiModalOpen, setChittiModalOpen] = useState(false);
  const [editingChitti, setEditingChitti] = useState<ChittiRecord | null>(null);

  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<ChittiPaymentEntry | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ChittiDeleteTarget | null>(null);

  // Chitty Creation / Edit form state
  const [setupType, setSetupType] = useState<ChittiSetupType>('new');
  const [chittiName, setChittiName] = useState('');
  const [totalPotAmountInput, setTotalPotAmountInput] = useState('');
  const [monthlyInstallmentInput, setMonthlyInstallmentInput] = useState('');
  const [totalMonthsInput, setTotalMonthsInput] = useState('20');
  const [startDateInput, setStartDateInput] = useState(() => getISTDateString());
  const [initialPaidMonthsInput, setInitialPaidMonthsInput] = useState('0');
  const [initialPaidAmountInput, setInitialPaidAmountInput] = useState('');
  const [historicalDrafts, setHistoricalDrafts] = useState<EditableHistoricalDraft[]>([]);
  const [allowExceedMonthsOnSetup, setAllowExceedMonthsOnSetup] = useState(false);

  const [prizeTaken, setPrizeTaken] = useState(false);
  const [prizeReceivedDate, setPrizeReceivedDate] = useState(() => getISTDateString());
  const [actualCashReceivedInput, setActualCashReceivedInput] = useState('');
  const [prizeBankAccountId, setPrizeBankAccountId] = useState('');
  const [chittiNotes, setChittiNotes] = useState('');
  const [chittiVisibility, setChittiVisibility] = useState<VisibilityScope>('family');
  const [savingChitti, setSavingChitti] = useState(false);
  const [chittiFormError, setChittiFormError] = useState<string | null>(null);

  // Payment / Bidding form state
  const [paymentHistoryOrigin, setPaymentHistoryOrigin] = useState<ChittiHistoryOrigin>('current');
  const [paymentStatus, setPaymentStatus] = useState<ChittiPaymentStatus>('paid');
  const [paymentMonthNumberInput, setPaymentMonthNumberInput] = useState('1');
  const [biddingType, setBiddingType] = useState<ChittiBiddingType>('single');
  const [amountPaidInput, setAmountPaidInput] = useState('');
  const [paymentDateInput, setPaymentDateInput] = useState(() => getISTDateString());
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
  const [paymentBankAccountId, setPaymentBankAccountId] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [allowDuplicateMonthConfirm, setAllowDuplicateMonthConfirm] = useState(false);
  const [allowExceedMonthsConfirm, setAllowExceedMonthsConfirm] = useState(false);
  const [savingPayment, setSavingPayment] = useState(false);
  const [paymentFormError, setPaymentFormError] = useState<string | null>(null);

  useEffect(() => {
    if (chittis.length === 0) {
      if (selectedChittiId) setSelectedChittiId('');
      return;
    }
    if (!selectedChittiId || !chittis.some((c) => c.id === selectedChittiId)) {
      setSelectedChittiId(chittis[0].id);
    }
  }, [chittis, selectedChittiId]);

  const activeChitti = useMemo(
    () => chittis.find((c) => c.id === selectedChittiId) || chittis[0] || null,
    [chittis, selectedChittiId]
  );

  // Keep collapsible panels collapsed by default when switching Chitties
  useEffect(() => {
    setHistoryExpanded(false);
    setTakenExpanded(false);
    setEditingTakenDetails(false);
    setTakenFormError(null);
    setHistoryFilter('all');
  }, [activeChitti?.id]);

  // Sync taken draft values with activeChitti (never auto-filling full Chitty amount!)
  useEffect(() => {
    if (!activeChitti) return;
    setTakenDateDraft(activeChitti.prizeReceivedDate || getISTDateString());
    setTakenAmountDraft(
      activeChitti.actualCashReceived !== undefined && activeChitti.actualCashReceived >= 0
        ? String(activeChitti.actualCashReceived)
        : ''
    );
    setTakenFormError(null);
  }, [activeChitti?.id, activeChitti?.prizeTaken, activeChitti?.prizeReceivedDate, activeChitti?.actualCashReceived]);

  const activeSummary = useMemo(
    () => (activeChitti ? computeChittiSummary(activeChitti) : null),
    [activeChitti]
  );

  const ledgerRows = useMemo(
    () => (activeChitti ? computeChittiPaymentLedgerRows(activeChitti, allBankAccounts) : []),
    [activeChitti, allBankAccounts]
  );

  const filteredLedgerRows = useMemo(() => {
    if (historyFilter === 'all') return ledgerRows;
    return ledgerRows.filter((r) => r.historyOrigin === historyFilter);
  }, [ledgerRows, historyFilter]);

  // Historical draft totals computed live inside Create/Edit Chitty Modal
  const historicalDraftTotals = useMemo(() => {
    let actualPayments = 0;
    let singleCount = 0;
    let doubleCount = 0;
    let paidMonths = 0;
    let paidAmount = 0;
    for (const row of historicalDrafts) {
      if (row.paymentStatus === 'paid') {
        actualPayments += 1;
        if (row.biddingType === 'double') doubleCount += 1;
        else singleCount += 1;
        paidMonths += resolveBiddingMonthsCredited(row.biddingType);
        const amt = parseFloat(row.amountPaid);
        if (Number.isFinite(amt) && amt > 0) paidAmount += amt;
      }
    }
    return {
      actualPayments,
      singleCount,
      doubleCount,
      extraMonths: doubleCount,
      paidMonths,
      paidAmount,
    };
  }, [historicalDrafts]);

  const syncHistoricalDraftsFromInputs = (
    paidMonthsCountRaw?: string,
    paidAmountRaw?: string,
    overrideStartDate?: string,
    overrideMonthly?: string,
    overrideTotalMonths?: string
  ) => {
    const monthsCount = Math.max(0, parseInt(paidMonthsCountRaw ?? initialPaidMonthsInput, 10) || 0);
    const totalMonthsVal = Math.max(1, parseInt(overrideTotalMonths ?? totalMonthsInput, 10) || 20);
    const monthlyVal = Math.max(0, parseFloat(overrideMonthly ?? monthlyInstallmentInput) || 0);
    const startVal = overrideStartDate || startDateInput || getISTDateString();
    const explicitTotalAmt = (paidAmountRaw ?? initialPaidAmountInput).trim()
      ? Math.max(0, parseFloat(paidAmountRaw ?? initialPaidAmountInput) || 0)
      : undefined;

    const generated = buildHistoricalPaymentSchedule({
      startDate: startVal,
      totalMonths: totalMonthsVal,
      monthlyInstallment: monthlyVal,
      initialPaidMonths: monthsCount,
      initialPaidAmount: explicitTotalAmt,
    });

    setHistoricalDrafts(
      generated.map((entry, idx) => ({
        id: entry.id,
        monthNumber: entry.monthNumber || idx + 1,
        date: entry.date,
        amountPaid: String(entry.amountPaid),
        biddingType: entry.biddingType,
        paymentStatus: entry.paymentStatus || 'paid',
        notes: entry.notes || '',
      }))
    );
  };

  const openCreateChittiModal = () => {
    clearActionError();
    setChittiFormError(null);
    setEditingChitti(null);
    setSetupType('new');
    setChittiName('');
    setTotalPotAmountInput('');
    setMonthlyInstallmentInput('');
    setTotalMonthsInput('20');
    setStartDateInput(getISTDateString());
    setInitialPaidMonthsInput('0');
    setInitialPaidAmountInput('');
    setHistoricalDrafts([]);
    setAllowExceedMonthsOnSetup(false);
    setPrizeTaken(false);
    setPrizeReceivedDate(getISTDateString());
    setActualCashReceivedInput('');
    setPrizeBankAccountId(bankAccounts[0]?.id || 'acc-sbi');
    setChittiNotes('');
    setChittiVisibility('family');
    setChittiModalOpen(true);
  };

  const openEditChittiModal = (chitti: ChittiRecord) => {
    clearActionError();
    setChittiFormError(null);
    setEditingChitti(chitti);
    const summary = computeChittiSummary(chitti);
    const existingHistorical = (chitti.paymentHistory || []).filter(
      (p) => p.historyOrigin === 'historical'
    );
    const resolvedSetup: ChittiSetupType =
      chitti.setupType === 'running' || existingHistorical.length > 0 ? 'running' : 'new';

    setSetupType(resolvedSetup);
    setChittiName(chitti.name || '');
    setTotalPotAmountInput(String(chitti.totalPotAmount ?? ''));
    setMonthlyInstallmentInput(String(chitti.monthlyInstallment ?? ''));
    setTotalMonthsInput(String(chitti.totalMonths ?? 20));
    setStartDateInput(chitti.startDate || getISTDateString());
    setInitialPaidMonthsInput(
      String(existingHistorical.length || summary.previousPaymentsCount || 0)
    );
    setInitialPaidAmountInput(
      summary.previousAmountPaid > 0 ? String(summary.previousAmountPaid) : ''
    );
    setHistoricalDrafts(
      existingHistorical.map((entry, idx) => ({
        id: entry.id,
        monthNumber: entry.monthNumber || idx + 1,
        date: entry.date,
        amountPaid: String(entry.amountPaid),
        biddingType: entry.biddingType,
        paymentStatus: entry.paymentStatus === 'pending' ? 'pending' : 'paid',
        notes: entry.notes || '',
      }))
    );
    setAllowExceedMonthsOnSetup(summary.totalMonthsCredited > (chitti.totalMonths || 0));
    setPrizeTaken(Boolean(chitti.prizeTaken));
    setPrizeReceivedDate(chitti.prizeReceivedDate || getISTDateString());
    setActualCashReceivedInput(
      chitti.actualCashReceived !== undefined ? String(chitti.actualCashReceived) : ''
    );
    setPrizeBankAccountId(chitti.prizeBankAccountId || bankAccounts[0]?.id || 'acc-sbi');
    setChittiNotes(chitti.notes || '');
    setChittiVisibility(chitti.visibility || 'family');
    setChittiModalOpen(true);
  };

  const openAddPaymentModal = (chitti: ChittiRecord, origin: ChittiHistoryOrigin = 'current') => {
    clearActionError();
    setPaymentFormError(null);
    setEditingPayment(null);
    setAllowDuplicateMonthConfirm(false);
    setAllowExceedMonthsConfirm(false);
    const summary = computeChittiSummary(chitti);
    const targetMonthNum =
      origin === 'historical'
        ? Math.max(1, (chitti.paymentHistory || []).filter((p) => p.historyOrigin === 'historical').length + 1)
        : summary.nextMonthNumber;

    setPaymentHistoryOrigin(origin);
    setPaymentStatus('paid');
    setPaymentMonthNumberInput(String(targetMonthNum));
    setBiddingType('single');
    // Normal monthly installment stays default (e.g. ₹10,000); Double Chitty never doubles this value.
    setAmountPaidInput(chitti.monthlyInstallment > 0 ? String(chitti.monthlyInstallment) : '10000');
    setPaymentDateInput(
      origin === 'historical'
        ? addMonthsISTDate(chitti.startDate, targetMonthNum - 1)
        : getISTDateString()
    );
    const defaultAcc = resolveChittiPaymentAccount(bankAccounts, 'Bank Transfer');
    setPaymentMethod(origin === 'historical' ? 'Historical' : defaultAcc.paymentMethod);
    setPaymentBankAccountId(origin === 'historical' ? 'historical' : defaultAcc.bankAccountId);
    setPaymentNotes(origin === 'historical' ? `Previous Month ${targetMonthNum}` : '');
    setPaymentModalOpen(true);
  };

  const openEditPaymentModal = (entry: ChittiPaymentEntry) => {
    clearActionError();
    setPaymentFormError(null);
    setEditingPayment(entry);
    setAllowDuplicateMonthConfirm(false);
    setAllowExceedMonthsConfirm(false);
    const origin: ChittiHistoryOrigin =
      entry.historyOrigin === 'historical' ? 'historical' : 'current';
    setPaymentHistoryOrigin(origin);
    setPaymentStatus(entry.paymentStatus === 'pending' ? 'pending' : 'paid');
    setPaymentMonthNumberInput(entry.monthNumber ? String(entry.monthNumber) : '1');
    setBiddingType(entry.biddingType === 'double' ? 'double' : 'single');
    setAmountPaidInput(String(entry.amountPaid));
    setPaymentDateInput(entry.date || getISTDateString());
    if (origin === 'historical') {
      setPaymentMethod(entry.paymentMethod || 'Historical');
      setPaymentBankAccountId(entry.bankAccountId || 'historical');
    } else {
      const resolved = resolveChittiPaymentAccount(
        allBankAccounts,
        entry.paymentMethod,
        entry.bankAccountId
      );
      setPaymentMethod(resolved.paymentMethod);
      setPaymentBankAccountId(resolved.bankAccountId);
    }
    setPaymentNotes(entry.notes || '');
    setPaymentModalOpen(true);
  };

  const handleToggleQuickPaymentStatus = async (row: ChittiPaymentEntry) => {
    if (!activeChitti) return;
    clearActionError();
    const nextStatus: ChittiPaymentStatus =
      (row.paymentStatus || 'paid') === 'pending' ? 'paid' : 'pending';
    await saveChittiPayment(activeChitti.id, {
      paymentId: row.id,
      amountPaid: row.amountPaid > 0 ? row.amountPaid : activeChitti.monthlyInstallment,
      biddingType: row.biddingType,
      date: row.date,
      paymentMethod: row.paymentMethod,
      bankAccountId: row.bankAccountId,
      historyOrigin: row.historyOrigin === 'historical' ? 'historical' : 'current',
      paymentStatus: nextStatus,
      monthNumber: row.monthNumber,
      monthLabel: row.monthLabel,
      notes: row.notes,
      allowDuplicateMonth: false,
      allowExceedTotalMonths: false,
    });
  };

  // Dedicated Chitty Amount Taken handlers — preserves all existing paymentHistory & bank balances
  const handleMarkNotTaken = async () => {
    if (!activeChitti) return;
    setTakenFormError(null);
    if (!activeChitti.prizeTaken) {
      setEditingTakenDetails(false);
      return;
    }
    setSavingTaken(true);
    const ok = await saveChitti({
      id: activeChitti.id,
      name: activeChitti.name,
      setupType: activeChitti.setupType,
      totalPotAmount: activeChitti.totalPotAmount,
      monthlyInstallment: activeChitti.monthlyInstallment,
      totalMonths: activeChitti.totalMonths,
      startDate: activeChitti.startDate,
      allowExceedTotalMonths:
        Boolean(activeSummary && activeSummary.totalMonthsReduced > activeChitti.totalMonths),
      prizeTaken: false,
      prizeReceivedDate: undefined,
      actualCashReceived: undefined,
      prizeBankAccountId: undefined,
      notes: activeChitti.notes,
      visibility: activeChitti.visibility,
      ownerMemberId: activeChitti.ownerMemberId,
    });
    setSavingTaken(false);
    if (ok) {
      setEditingTakenDetails(false);
      setTakenAmountDraft('');
    }
  };

  const handleClickTakenOption = () => {
    if (!activeChitti) return;
    setTakenFormError(null);
    setTakenDateDraft(activeChitti.prizeReceivedDate || getISTDateString());
    // Never auto-assume full Chitty amount: only show previously saved amount or empty input
    setTakenAmountDraft(
      activeChitti.actualCashReceived !== undefined && activeChitti.actualCashReceived >= 0
        ? String(activeChitti.actualCashReceived)
        : ''
    );
    setEditingTakenDetails(true);
  };

  const handleSaveTakenDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChitti) return;
    setTakenFormError(null);

    const parsedAmount = parseFloat(takenAmountDraft);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setTakenFormError('Please enter the actual amount received (greater than ₹0).');
      return;
    }
    if (!takenDateDraft) {
      setTakenFormError('Please select the date when the Chitty amount was taken.');
      return;
    }

    setSavingTaken(true);
    const ok = await saveChitti({
      id: activeChitti.id,
      name: activeChitti.name,
      setupType: activeChitti.setupType,
      totalPotAmount: activeChitti.totalPotAmount,
      monthlyInstallment: activeChitti.monthlyInstallment,
      totalMonths: activeChitti.totalMonths,
      startDate: activeChitti.startDate,
      allowExceedTotalMonths:
        Boolean(activeSummary && activeSummary.totalMonthsReduced > activeChitti.totalMonths),
      prizeTaken: true,
      prizeReceivedDate: takenDateDraft,
      actualCashReceived: parsedAmount,
      prizeBankAccountId: activeChitti.prizeBankAccountId,
      notes: activeChitti.notes,
      visibility: activeChitti.visibility,
      ownerMemberId: activeChitti.ownerMemberId,
    });
    setSavingTaken(false);

    if (ok) {
      setEditingTakenDetails(false);
    }
  };

  const handleSaveChittiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setChittiFormError(null);
    const trimmedName = chittiName.trim();
    const totalPot = parseFloat(totalPotAmountInput);
    const monthlyInstallment = parseFloat(monthlyInstallmentInput);
    const totalMonths = parseInt(totalMonthsInput, 10);

    if (!trimmedName) {
      setChittiFormError('Please enter a Chitty name.');
      return;
    }
    if (!Number.isFinite(totalPot) || totalPot <= 0) {
      setChittiFormError('Total Chitty amount must be greater than ₹0.');
      return;
    }
    if (!Number.isFinite(monthlyInstallment) || monthlyInstallment <= 0) {
      setChittiFormError('Monthly installment must be greater than ₹0.');
      return;
    }
    if (!Number.isFinite(totalMonths) || totalMonths <= 0) {
      setChittiFormError('Total months must be at least 1.');
      return;
    }

    const effectiveStartDate = startDateInput || getISTDateString();

    let historicalEntriesPayload: ChittiPaymentEntry[] | undefined;
    if (setupType === 'running') {
      if (historicalDrafts.length > 0) {
        for (const row of historicalDrafts) {
          const amt = parseFloat(row.amountPaid || '0');
          if (!Number.isFinite(amt) || amt < 0 || (row.paymentStatus === 'paid' && amt <= 0)) {
            setChittiFormError(
              `Please enter a valid amount for historical Month ${row.monthNumber}.`
            );
            return;
          }
        }
        historicalEntriesPayload = historicalDrafts.map((row) => ({
          id: row.id,
          date: row.date || effectiveStartDate,
          amountPaid: parseFloat(row.amountPaid || '0') || 0,
          biddingType: row.biddingType,
          monthsCredited: resolveBiddingMonthsCredited(row.biddingType),
          paymentMethod: 'Historical',
          bankAccountId: 'historical',
          historyOrigin: 'historical',
          paymentStatus: row.paymentStatus,
          monthNumber: row.monthNumber,
          monthLabel: formatChittiMonthLabel(effectiveStartDate, row.monthNumber),
          notes: row.notes.trim() || undefined,
        }));
      } else {
        const initMonths = Math.max(0, parseInt(initialPaidMonthsInput, 10) || 0);
        const initAmt = initialPaidAmountInput.trim()
          ? Math.max(0, parseFloat(initialPaidAmountInput) || 0)
          : initMonths * monthlyInstallment;
        historicalEntriesPayload = buildHistoricalPaymentSchedule({
          startDate: effectiveStartDate,
          totalMonths,
          monthlyInstallment,
          initialPaidMonths: initMonths,
          initialPaidAmount: initAmt,
        });
      }

      const histCredited = historicalEntriesPayload
        .filter((p) => p.paymentStatus !== 'pending')
        .reduce((sum, p) => sum + resolveBiddingMonthsCredited(p.biddingType), 0);
      const currentCredited = editingChitti
        ? (editingChitti.paymentHistory || [])
            .filter((p) => p.historyOrigin !== 'historical' && p.paymentStatus !== 'pending')
            .reduce((sum, p) => sum + resolveBiddingMonthsCredited(p.biddingType), 0)
        : 0;
      if (histCredited + currentCredited > totalMonths && !allowExceedMonthsOnSetup) {
        setChittiFormError(
          `Credited months (${histCredited + currentCredited}) exceed Total Months (${totalMonths}). Adjust historical entries or confirm override below.`
        );
        return;
      }
    } else if (editingChitti) {
      historicalEntriesPayload = [];
    }

    const actualCash = actualCashReceivedInput.trim()
      ? parseFloat(actualCashReceivedInput)
      : undefined;

    setSavingChitti(true);
    const ok = await saveChitti({
      id: editingChitti?.id,
      name: trimmedName,
      setupType,
      totalPotAmount: totalPot,
      monthlyInstallment,
      totalMonths,
      startDate: effectiveStartDate,
      historicalEntries: historicalEntriesPayload,
      allowExceedTotalMonths: allowExceedMonthsOnSetup,
      prizeTaken,
      prizeReceivedDate: prizeTaken ? prizeReceivedDate || undefined : undefined,
      actualCashReceived:
        prizeTaken && actualCash !== undefined && Number.isFinite(actualCash) && actualCash >= 0
          ? actualCash
          : undefined,
      prizeBankAccountId: prizeTaken ? prizeBankAccountId || undefined : undefined,
      notes: chittiNotes.trim() || undefined,
      visibility: chittiVisibility,
      ownerMemberId:
        chittiVisibility === 'personal'
          ? editingChitti?.ownerMemberId || activeMemberProfile?.id || 'default'
          : undefined,
    });
    setSavingChitti(false);

    if (ok) {
      setChittiModalOpen(false);
      setEditingChitti(null);
    }
  };

  const handleBiddingTypeChange = (nextType: ChittiBiddingType) => {
    // Preserve actual entered payment amount — Double Chitty NEVER doubles money.
    setBiddingType(nextType);
  };

  const handlePaymentOriginSwitch = (origin: ChittiHistoryOrigin) => {
    setPaymentHistoryOrigin(origin);
    setPaymentFormError(null);
    if (origin === 'historical') {
      setPaymentMethod('Historical');
      setPaymentBankAccountId('historical');
    } else {
      const defaultAcc = resolveChittiPaymentAccount(bankAccounts, 'Bank Transfer');
      setPaymentMethod(defaultAcc.paymentMethod);
      setPaymentBankAccountId(defaultAcc.bankAccountId);
    }
  };

  const handlePaymentAccountChange = (accId: string) => {
    setPaymentBankAccountId(accId);
    const chosen = allBankAccounts.find((a) => a.id === accId);
    if (chosen && (chosen.accountType === 'cash' || chosen.id === 'acc-cash')) {
      setPaymentMethod('Cash');
    } else {
      setPaymentMethod('Bank Transfer');
    }
  };

  const livePaymentValidation = useMemo(() => {
    if (!activeChitti || !paymentModalOpen) return { valid: true };
    const monthNum = parseInt(paymentMonthNumberInput, 10);
    return validateChittiPaymentCandidate(activeChitti, {
      paymentId: editingPayment?.id,
      date: paymentDateInput || getISTDateString(),
      biddingType,
      historyOrigin: paymentHistoryOrigin,
      paymentStatus,
      monthNumber: Number.isFinite(monthNum) && monthNum >= 1 ? monthNum : undefined,
      allowDuplicateMonth: allowDuplicateMonthConfirm,
      allowExceedTotalMonths: allowExceedMonthsConfirm,
    });
  }, [
    activeChitti,
    paymentModalOpen,
    editingPayment?.id,
    paymentDateInput,
    biddingType,
    paymentHistoryOrigin,
    paymentStatus,
    paymentMonthNumberInput,
    allowDuplicateMonthConfirm,
    allowExceedMonthsConfirm,
  ]);

  const handleSavePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChitti) return;
    setPaymentFormError(null);

    const amt = parseFloat(amountPaidInput);
    if (!Number.isFinite(amt) || amt < 0 || (paymentStatus === 'paid' && amt <= 0)) {
      setPaymentFormError(
        paymentStatus === 'pending'
          ? 'Please enter a valid expected amount (₹0 or above).'
          : 'Please enter a valid payment amount greater than ₹0.'
      );
      return;
    }

    if (!livePaymentValidation.valid) {
      setPaymentFormError(
        livePaymentValidation.message || 'Please resolve validation warning before saving.'
      );
      return;
    }

    const monthNumParsed = parseInt(paymentMonthNumberInput, 10);
    const monthNumber =
      Number.isFinite(monthNumParsed) && monthNumParsed >= 1 ? monthNumParsed : undefined;

    setSavingPayment(true);
    const ok = await saveChittiPayment(activeChitti.id, {
      paymentId: editingPayment?.id,
      amountPaid: amt,
      biddingType,
      date: paymentDateInput || getISTDateString(),
      paymentMethod: paymentHistoryOrigin === 'historical' ? 'Historical' : paymentMethod,
      bankAccountId: paymentHistoryOrigin === 'historical' ? 'historical' : paymentBankAccountId,
      historyOrigin: paymentHistoryOrigin,
      paymentStatus,
      monthNumber,
      monthLabel: monthNumber
        ? formatChittiMonthLabel(activeChitti.startDate, monthNumber)
        : undefined,
      allowDuplicateMonth: allowDuplicateMonthConfirm,
      allowExceedTotalMonths: allowExceedMonthsConfirm,
      notes: paymentNotes.trim() || undefined,
    });
    setSavingPayment(false);

    if (ok) {
      setPaymentModalOpen(false);
      setEditingPayment(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Compact Colourful Header Bar */}
      <section className="rounded-3xl border border-[#D6B46A]/60 bg-gradient-to-r from-[#173B32] via-[#135A4A] to-[#0E7490] px-5 py-4 sm:px-6 sm:py-5 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white/15 border border-[#D6B46A]/50 flex items-center justify-center text-[#F4D98C] shrink-0">
              <Coins className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-extrabold font-display tracking-tight truncate">
                Chitty Management
              </h2>
              <p className="text-xs text-emerald-100/85 tabular-nums">
                {chittis.length === 0
                  ? 'Add your first Chitty group'
                  : `${chittis.length} Chitty ${chittis.length === 1 ? 'group' : 'groups'}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={openCreateChittiModal}
            data-testid="add-chitti-btn"
            className="inline-flex items-center gap-2 rounded-2xl bg-[#D6B46A] px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-extrabold text-[#173B32] shadow-xs hover:bg-[#E5C882] active:scale-[0.98] transition-transform duration-150 whitespace-nowrap"
          >
            <Plus className="w-4 h-4 stroke-[2.75]" />
            <span>Add Chitty</span>
          </button>
        </div>
      </section>

      {actionError && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800 flex items-center justify-between gap-3"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={clearActionError}
            className="text-rose-700 font-bold hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {chittis.length === 0 ? (
        <section
          data-testid="chitti-empty-state"
          className="rounded-3xl border border-emerald-200/80 bg-gradient-to-br from-white via-emerald-50/40 to-amber-50/40 p-8 sm:p-10 text-center shadow-xs space-y-4"
        >
          <div className="mx-auto w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-100 to-amber-100 border border-[#D6B46A]/60 flex items-center justify-center text-[#087F5B]">
            <Coins className="w-7 h-7" />
          </div>
          <div className="max-w-sm mx-auto space-y-1">
            <h3 className="text-lg font-extrabold font-display text-[#173B32]">
              No Chitty Records Yet
            </h3>
            <p className="text-xs sm:text-sm text-slate-600">
              Create a New Chitty or add an Already Running Chitty to get started.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateChittiModal}
            data-testid="empty-add-chitti-btn"
            className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#087F5B] to-[#0D9488] px-5 py-2.5 min-h-[44px] text-sm font-bold text-white shadow-xs hover:opacity-95 active:scale-[0.98] transition-transform duration-150"
          >
            <Plus className="w-4 h-4" />
            <span>Add Chitty</span>
          </button>
        </section>
      ) : (
        <>
          {/* Multiple Chitty Switcher — shown cleanly when user has 2+ Chitties */}
          {chittis.length >= 2 && (
            <section aria-label="Your Chitties" data-testid="multiple-chitty-list" className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {chittis.map((c, idx) => {
                  const s = computeChittiSummary(c);
                  const isSelected = activeChitti?.id === c.id;
                  const cardThemes = [
                    'from-emerald-50/80 via-white to-teal-50/70 border-emerald-200',
                    'from-sky-50/80 via-white to-indigo-50/70 border-sky-200',
                    'from-amber-50/75 via-white to-orange-50/60 border-[#D6B46A]/70',
                  ];
                  const cardBg = cardThemes[idx % cardThemes.length];
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedChittiId(c.id)}
                      data-testid={`chitti-selector-${c.id}`}
                      className={`text-left rounded-2xl border bg-gradient-to-br p-4 transition-transform duration-150 hover:-translate-y-0.5 ${cardBg} ${
                        isSelected
                          ? 'ring-2 ring-[#087F5B] border-[#087F5B] shadow-sm'
                          : 'hover:shadow-xs'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h4 className="font-extrabold font-display text-sm text-[#173B32] truncate">
                            {c.name}
                          </h4>
                          {c.visibility === 'personal' && (
                            <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                        </div>
                        <span
                          className={`text-[11px] font-extrabold shrink-0 ${
                            s.currentMonthPaymentStatus === 'Paid' ||
                            s.currentMonthPaymentStatus === 'Completed'
                              ? 'text-[#087F5B]'
                              : 'text-rose-600'
                          }`}
                        >
                          {s.currentMonthPaymentStatus}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs tabular-nums">
                        <div>
                          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Total
                          </span>
                          <strong className="text-[#173B32]">{formatINR(s.totalChittyAmount)}</strong>
                        </div>
                        <div>
                          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Paid
                          </span>
                          <strong className="text-[#087F5B]">{formatINR(s.overallAmountPaid)}</strong>
                        </div>
                        <div>
                          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Remaining
                          </span>
                          <strong className="text-[#8C6D23]">{formatINR(s.remainingAmountToPay)}</strong>
                        </div>
                        <div>
                          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Months Left
                          </span>
                          <strong className="text-sky-800">{s.remainingMonths} mo</strong>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Selected Chitty Simple Main Dashboard (ONLY the 7 requested details) */}
          {activeChitti && activeSummary && (
            <section
              data-testid="active-chitti-overview"
              className="rounded-3xl border border-[#E3EAE5] bg-white p-4 sm:p-6 shadow-xs space-y-5"
            >
              {/* Selected Chitty Header + Record Payment CTA */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#EEF3F0]">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg sm:text-xl font-extrabold font-display text-[#173B32] truncate">
                      {activeChitti.name}
                    </h3>
                    {activeChitti.visibility === 'personal' && (
                      <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {activeSummary.setupType === 'running' ? 'Already Running' : 'New Chitty'} ·{' '}
                    Started {formatISTDateLabel(activeChitti.startDate)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openAddPaymentModal(activeChitti, 'current')}
                    data-testid="record-chitti-payment-btn"
                    className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#087F5B] to-[#0D9488] px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-extrabold text-white shadow-sm hover:opacity-95 active:scale-[0.98] transition-transform duration-150 whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                    <span>Record Payment</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditChittiModal(activeChitti)}
                    data-testid="edit-chitti-btn"
                    aria-label="Edit Chitty Setup"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3EAE5] bg-[#FAFBF9] px-3 py-2 min-h-[44px] text-xs font-bold text-[#173B32] hover:bg-[#EEF3F0] transition"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Edit</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const refundableTotal = (activeChitti.paymentHistory || [])
                        .filter((p) => isChittiBankDebitEntry(p))
                        .reduce((s, p) => s + Number(p.amountPaid || 0), 0);
                      setDeleteTarget({
                        kind: 'chitti',
                        chittiId: activeChitti.id,
                        id: activeChitti.id,
                        entityType: 'Chitty Group',
                        recordName: activeChitti.name,
                        amount: refundableTotal,
                        balanceImpactNote:
                          refundableTotal > 0
                            ? `Deleting refunds ${formatINR(refundableTotal)} of current live payment(s) back into Bank / Cash accounts. Historical entries do not alter bank balances.`
                            : 'No current Bank / Cash deductions exist on this Chitty; deleting leaves your bank balances unchanged.',
                      });
                    }}
                    data-testid="delete-chitti-btn"
                    aria-label="Delete Chitty"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/50 px-3 py-2 min-h-[44px] text-xs font-bold text-rose-700 hover:bg-rose-100/70 transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Delete</span>
                  </button>
                </div>
              </div>

              {/* Exact 7 Colourful Dashboard Cards */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                {/* 1. Total Chitty Amount */}
                <div
                  data-testid="metric-total-chitty-amount"
                  className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50 via-[#EFF8F4] to-teal-50 p-4 transition-transform duration-150 hover:-translate-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-emerald-900/80">Total Chitty Amount</p>
                    <span className="w-8 h-8 rounded-xl bg-emerald-500/15 text-[#087F5B] flex items-center justify-center shrink-0">
                      <Coins className="w-4 h-4" />
                    </span>
                  </div>
                  <p className="text-lg sm:text-2xl font-extrabold font-display text-[#173B32] mt-2 tabular-nums">
                    {formatINR(activeSummary.totalChittyAmount)}
                  </p>
                </div>

                {/* 2. Overall Amount Paid */}
                <div
                  data-testid="metric-overall-amount-paid"
                  className="rounded-2xl border border-emerald-600/20 bg-gradient-to-br from-[#087F5B] to-[#0D9488] p-4 text-white shadow-sm transition-transform duration-150 hover:-translate-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-emerald-50">Overall Amount Paid</p>
                    <span className="w-8 h-8 rounded-xl bg-white/20 text-white flex items-center justify-center shrink-0">
                      <Wallet className="w-4 h-4" />
                    </span>
                  </div>
                  <p className="text-lg sm:text-2xl font-extrabold font-display text-white mt-2 tabular-nums">
                    {formatINR(activeSummary.overallAmountPaid)}
                  </p>
                </div>

                {/* 3. Total Months Paid */}
                <div
                  data-testid="metric-total-months-paid"
                  className="rounded-2xl border border-sky-200/80 bg-gradient-to-br from-cyan-50 via-sky-50 to-teal-50 p-4 transition-transform duration-150 hover:-translate-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-sky-900/80">Total Months Paid</p>
                    <span className="w-8 h-8 rounded-xl bg-sky-500/15 text-sky-700 flex items-center justify-center shrink-0">
                      <Calendar className="w-4 h-4" />
                    </span>
                  </div>
                  <p className="text-lg sm:text-2xl font-extrabold font-display text-sky-950 mt-2 tabular-nums">
                    {activeSummary.totalMonthsReduced}{' '}
                    <span className="text-xs font-bold text-sky-700/80">
                      / {activeSummary.originalTotalMonths}
                    </span>
                  </p>
                </div>

                {/* 4. Remaining Amount */}
                <div
                  data-testid="metric-remaining-amount-to-pay"
                  className="rounded-2xl border border-[#D6B46A] bg-gradient-to-br from-[#FDF8EC] via-[#FEF4D8] to-amber-50 p-4 transition-transform duration-150 hover:-translate-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#7C5F1B]">Remaining Amount</p>
                    <span className="w-8 h-8 rounded-xl bg-[#D6B46A]/25 text-[#8C6D23] flex items-center justify-center shrink-0">
                      <IndianRupee className="w-4 h-4" />
                    </span>
                  </div>
                  <p className="text-lg sm:text-2xl font-extrabold font-display text-[#173B32] mt-2 tabular-nums">
                    {formatINR(activeSummary.remainingAmountToPay)}
                  </p>
                </div>

                {/* 5. Remaining Months */}
                <div
                  data-testid="metric-remaining-months"
                  className="rounded-2xl border border-blue-200/80 bg-gradient-to-br from-blue-50 via-indigo-50/70 to-sky-50 p-4 transition-transform duration-150 hover:-translate-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-blue-900/80">Remaining Months</p>
                    <span className="w-8 h-8 rounded-xl bg-blue-500/15 text-blue-700 flex items-center justify-center shrink-0">
                      <Clock className="w-4 h-4" />
                    </span>
                  </div>
                  <p className="text-lg sm:text-2xl font-extrabold font-display text-blue-950 mt-2 tabular-nums">
                    {activeSummary.remainingMonths}
                  </p>
                </div>

                {/* 6. Double Chitty indicator / count */}
                <div
                  data-testid="metric-double-chitty-indicator"
                  className="rounded-2xl border border-violet-200/80 bg-gradient-to-br from-violet-50 via-purple-50/80 to-fuchsia-50/40 p-4 transition-transform duration-150 hover:-translate-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-violet-900/85">Double Chitty</p>
                    <span className="w-8 h-8 rounded-xl bg-violet-500/15 text-violet-700 flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </span>
                  </div>
                  <p className="text-lg sm:text-2xl font-extrabold font-display text-violet-950 mt-2 tabular-nums">
                    {activeSummary.doubleChittyCount}
                  </p>
                </div>

                {/* 7. This Month's Payment Status */}
                <div
                  data-testid="metric-this-month-status"
                  className={`col-span-2 sm:col-span-3 lg:col-span-2 rounded-2xl border p-4 transition-transform duration-150 hover:-translate-y-0.5 ${
                    activeSummary.currentMonthPaymentStatus === 'Paid' ||
                    activeSummary.currentMonthPaymentStatus === 'Completed'
                      ? 'border-emerald-200/90 bg-gradient-to-br from-emerald-50 via-teal-50/80 to-cyan-50/50'
                      : 'border-rose-200/90 bg-gradient-to-br from-rose-50 via-orange-50/75 to-amber-50/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p
                      className={`text-xs font-bold ${
                        activeSummary.currentMonthPaymentStatus === 'Paid' ||
                        activeSummary.currentMonthPaymentStatus === 'Completed'
                          ? 'text-emerald-900/85'
                          : 'text-rose-900/85'
                      }`}
                    >
                      This Month&apos;s Payment Status
                    </p>
                    <span
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        activeSummary.currentMonthPaymentStatus === 'Paid' ||
                        activeSummary.currentMonthPaymentStatus === 'Completed'
                          ? 'bg-emerald-500/15 text-[#087F5B]'
                          : 'bg-rose-500/15 text-rose-600'
                      }`}
                    >
                      {activeSummary.currentMonthPaymentStatus === 'Paid' ||
                      activeSummary.currentMonthPaymentStatus === 'Completed' ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : (
                        <Clock className="w-4 h-4" />
                      )}
                    </span>
                  </div>
                  <p
                    className={`text-lg sm:text-2xl font-extrabold font-display mt-2 ${
                      activeSummary.currentMonthPaymentStatus === 'Paid' ||
                      activeSummary.currentMonthPaymentStatus === 'Completed'
                        ? 'text-[#087F5B]'
                        : 'text-rose-700'
                    }`}
                  >
                    {activeSummary.currentMonthPaymentStatus}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Separate Expandable Section: Chitty Amount Taken (Collapsed by default) */}
          {activeChitti && (
            <section
              data-testid="chitty-amount-taken-section"
              className="rounded-3xl border border-[#D6B46A]/65 bg-white overflow-hidden shadow-xs"
            >
              <button
                type="button"
                onClick={() => setTakenExpanded((prev) => !prev)}
                data-testid="chitty-amount-taken-toggle"
                aria-expanded={takenExpanded}
                className="w-full px-5 py-4 min-h-[56px] bg-gradient-to-r from-[#FDF8EC] via-white to-amber-50/50 flex items-center justify-between gap-3 text-left hover:bg-[#FDF8EC]/80 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-[#D6B46A]/20 text-[#8C6D23] flex items-center justify-center shrink-0">
                    <Coins className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold font-display text-[#173B32]">
                      Chitty Amount Taken
                    </h3>
                    <p
                      data-testid="active-chitti-prize-taken"
                      className={`text-xs font-bold ${
                        activeChitti.prizeTaken ? 'text-[#087F5B]' : 'text-[#8C6D23]'
                      }`}
                    >
                      {activeChitti.prizeTaken ? 'Taken' : 'Not Taken'}
                    </p>
                  </div>
                </div>
                <span className="text-slate-500 shrink-0">
                  {takenExpanded ? (
                    <ChevronUp className="w-5 h-5" />
                  ) : (
                    <ChevronDown className="w-5 h-5" />
                  )}
                </span>
              </button>

              {takenExpanded && (
                <div
                  data-testid="chitty-amount-taken-body"
                  className="p-5 border-t border-[#EEF3F0] space-y-4"
                >
                  {/* Taken / Not Taken Selector */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-bold text-[#173B32]">Status</span>
                    <div className="inline-flex rounded-xl border border-[#E3EAE5] bg-[#FAFBF9] p-1">
                      <button
                        type="button"
                        disabled={savingTaken}
                        onClick={handleMarkNotTaken}
                        data-testid="taken-status-no-btn"
                        className={`px-4 py-2 min-h-[40px] rounded-lg text-xs font-bold transition ${
                          !activeChitti.prizeTaken && !editingTakenDetails
                            ? 'bg-[#173B32] text-white'
                            : 'text-slate-600 hover:bg-white'
                        }`}
                      >
                        Not Taken
                      </button>
                      <button
                        type="button"
                        disabled={savingTaken}
                        onClick={handleClickTakenOption}
                        data-testid="taken-status-yes-btn"
                        className={`px-4 py-2 min-h-[40px] rounded-lg text-xs font-bold transition ${
                          activeChitti.prizeTaken || editingTakenDetails
                            ? 'bg-[#087F5B] text-white'
                            : 'text-slate-600 hover:bg-white'
                        }`}
                      >
                        Taken
                      </button>
                    </div>
                  </div>

                  {/* Saved Taken Details View */}
                  {activeChitti.prizeTaken && !editingTakenDetails && (
                    <div
                      data-testid="chitty-taken-summary-card"
                      className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/70 to-teal-50/50 p-4 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 tabular-nums">
                        <div>
                          <span className="block text-[11px] font-bold uppercase tracking-wide text-emerald-800/80">
                            Amount Received
                          </span>
                          <strong
                            data-testid="chitty-taken-amount-display"
                            className="text-base sm:text-lg font-extrabold font-display text-[#173B32]"
                          >
                            {activeChitti.actualCashReceived !== undefined
                              ? formatINR(activeChitti.actualCashReceived)
                              : 'Not entered'}
                          </strong>
                        </div>
                        <div>
                          <span className="block text-[11px] font-bold uppercase tracking-wide text-emerald-800/80">
                            Month &amp; Date Taken
                          </span>
                          <strong
                            data-testid="chitty-taken-month-display"
                            className="text-sm sm:text-base font-bold text-[#173B32]"
                          >
                            {activeChitti.prizeReceivedDate
                              ? `${formatISTMonthLabel(activeChitti.prizeReceivedDate.slice(0, 7), 'short')} · ${formatISTDateLabel(activeChitti.prizeReceivedDate)}`
                              : 'Date not set'}
                          </strong>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleClickTakenOption}
                        data-testid="edit-chitty-taken-btn"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3.5 py-2 min-h-[44px] text-xs font-bold text-[#173B32] hover:bg-emerald-50 transition"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Edit Amount / Date</span>
                      </button>
                    </div>
                  )}

                  {/* Editable Taken Form (Never pre-assumes full Chitty amount!) */}
                  {editingTakenDetails && (
                    <form
                      onSubmit={handleSaveTakenDetails}
                      data-testid="chitty-taken-edit-form"
                      className="rounded-2xl border border-[#D6B46A]/60 bg-[#FDF8EC]/50 p-4 space-y-3"
                    >
                      {takenFormError && (
                        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                          {takenFormError}
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="taken-amount-input"
                            className="block text-xs font-bold text-[#173B32] mb-1"
                          >
                            Actual Amount Received (₹) *
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              id="taken-amount-input"
                              data-testid="taken-amount-input"
                              type="number"
                              min="1"
                              step="0.01"
                              value={takenAmountDraft}
                              onChange={(e) => setTakenAmountDraft(e.target.value)}
                              placeholder="Enter actual amount received"
                              required
                              className="w-full rounded-xl border border-[#E3EAE5] bg-white px-3 py-2.5 text-sm font-extrabold text-[#087F5B] tabular-nums focus:border-[#087F5B] focus:outline-none"
                            />
                            <AmountCalculator
                              currentAmount={takenAmountDraft}
                              onApply={(val) => setTakenAmountDraft(val)}
                            />
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="taken-date-input"
                            className="block text-xs font-bold text-[#173B32] mb-1"
                          >
                            Date Taken *
                          </label>
                          <input
                            id="taken-date-input"
                            data-testid="taken-date-input"
                            type="date"
                            value={takenDateDraft}
                            onChange={(e) => setTakenDateDraft(e.target.value)}
                            required
                            className="w-full rounded-xl border border-[#E3EAE5] bg-white px-3 py-2.5 text-sm focus:border-[#087F5B] focus:outline-none"
                          />
                          {takenDateDraft && (
                            <p className="text-[11px] font-semibold text-[#8C6D23] mt-1">
                              Month: {formatISTMonthLabel(takenDateDraft.slice(0, 7), 'long')}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTakenDetails(false);
                            setTakenFormError(null);
                          }}
                          className="px-4 py-2 min-h-[40px] rounded-xl border border-[#E3EAE5] bg-white text-xs font-bold text-slate-700"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingTaken}
                          data-testid="save-chitty-taken-btn"
                          className="px-5 py-2 min-h-[40px] rounded-xl bg-[#087F5B] text-xs font-bold text-white hover:bg-[#06684A] disabled:opacity-50 transition"
                        >
                          {savingTaken ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Monthly Payment History — COLLAPSED BY DEFAULT */}
          {activeChitti && activeSummary && (
            <section
              data-testid="chitti-payment-history"
              className="rounded-3xl border border-[#E3EAE5] bg-white overflow-hidden shadow-xs"
            >
              <button
                type="button"
                onClick={() => setHistoryExpanded((prev) => !prev)}
                data-testid="monthly-payment-history-toggle"
                aria-expanded={historyExpanded}
                className="w-full px-5 py-4 min-h-[56px] bg-gradient-to-r from-[#EEF3F0]/80 via-white to-sky-50/40 flex items-center justify-between gap-3 text-left hover:bg-[#EEF3F0]/60 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-[#087F5B]/15 text-[#087F5B] flex items-center justify-center shrink-0">
                    <History className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold font-display text-[#173B32]">
                      Monthly Payment History
                    </h3>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {ledgerRows.length} {ledgerRows.length === 1 ? 'entry' : 'entries'}
                    </p>
                  </div>
                </div>
                <span className="text-slate-500 shrink-0">
                  {historyExpanded ? (
                    <ChevronUp className="w-5 h-5" />
                  ) : (
                    <ChevronDown className="w-5 h-5" />
                  )}
                </span>
              </button>

              {historyExpanded && (
                <div data-testid="monthly-payment-history-body" className="border-t border-[#EEF3F0]">
                  {/* Filter Tabs + Previous Entry Action */}
                  <div className="px-5 py-2.5 border-b border-[#EEF3F0] flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-5 overflow-x-auto text-xs">
                      <button
                        type="button"
                        onClick={() => setHistoryFilter('all')}
                        className={`py-2 font-bold whitespace-nowrap border-b-2 transition ${
                          historyFilter === 'all'
                            ? 'border-[#087F5B] text-[#173B32]'
                            : 'border-transparent text-slate-500 hover:text-[#173B32]'
                        }`}
                      >
                        All ({ledgerRows.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setHistoryFilter('current')}
                        className={`py-2 font-bold whitespace-nowrap border-b-2 transition ${
                          historyFilter === 'current'
                            ? 'border-[#087F5B] text-[#173B32]'
                            : 'border-transparent text-slate-500 hover:text-[#173B32]'
                        }`}
                      >
                        Current ({activeSummary.currentPaymentsCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setHistoryFilter('historical')}
                        className={`py-2 font-bold whitespace-nowrap border-b-2 transition ${
                          historyFilter === 'historical'
                            ? 'border-[#C59B27] text-[#173B32]'
                            : 'border-transparent text-slate-500 hover:text-[#173B32]'
                        }`}
                      >
                        Previous ({activeSummary.historicalPaymentsCount})
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => openAddPaymentModal(activeChitti, 'historical')}
                      data-testid="add-historical-payment-btn"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6B46A] bg-[#FDF8EC] px-3 py-1.5 min-h-[36px] text-xs font-bold text-[#8C6D23] hover:bg-[#F7ECCF] transition"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>Add Previous Entry</span>
                    </button>
                  </div>

                  {filteredLedgerRows.length === 0 ? (
                    <div className="p-8 text-center space-y-2">
                      <p className="text-sm font-bold text-[#173B32]">No payment entries yet</p>
                      <p className="text-xs text-slate-500">
                        Use Record Payment above or add a previous entry for already-paid months.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Mobile Payment History Cards */}
                      <div className="md:hidden divide-y divide-[#EEF3F0]">
                        {filteredLedgerRows.map((row) => {
                          const isPending = row.paymentStatus === 'pending';
                          const isHist = row.historyOrigin === 'historical';
                          const hasBankImpact = isChittiBankDebitEntry(row);
                          return (
                            <div key={row.id} className="p-4 space-y-2">
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="text-xs font-extrabold text-[#173B32] tabular-nums">
                                    {formatISTDateLabel(row.date)} · {row.resolvedMonthLabel}
                                  </p>
                                  <p className="text-base font-extrabold text-[#173B32] tabular-nums mt-0.5">
                                    {formatINR(row.amountPaid)}
                                  </p>
                                  <p className="text-xs text-slate-600 mt-0.5">
                                    <span
                                      className={
                                        row.biddingType === 'double'
                                          ? 'font-bold text-violet-700'
                                          : 'font-semibold text-[#087F5B]'
                                      }
                                    >
                                      {row.biddingType === 'double'
                                        ? 'Double Chitty'
                                        : 'Single Chitty'}
                                    </span>{' '}
                                    ·{' '}
                                    <span
                                      className={
                                        isPending
                                          ? 'font-bold text-rose-600'
                                          : 'font-bold text-[#087F5B]'
                                      }
                                    >
                                      {isPending ? 'Pending' : 'Paid'}
                                    </span>
                                  </p>
                                </div>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleQuickPaymentStatus(row)}
                                    data-testid={`toggle-status-${row.id}`}
                                    className="px-2.5 py-1.5 min-h-[36px] rounded-lg border border-[#E3EAE5] bg-[#FAFBF9] text-[11px] font-bold text-[#173B32]"
                                  >
                                    {isPending ? 'Mark Paid' : 'Mark Pending'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditPaymentModal(row)}
                                    data-testid={`edit-chitti-payment-${row.id}`}
                                    className="p-2 rounded-xl text-slate-500 hover:bg-[#EEF3F0] hover:text-[#173B32]"
                                    aria-label="Edit payment"
                                  >
                                    <Edit2 className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDeleteTarget({
                                        kind: 'payment',
                                        chittiId: activeChitti.id,
                                        paymentId: row.id,
                                        id: activeChitti.id,
                                        entityType: isHist
                                          ? 'Historical Chitty Entry'
                                          : 'Chitty Payment',
                                        recordName: `${activeChitti.name} (${row.resolvedMonthLabel})`,
                                        amount: row.amountPaid,
                                        balanceImpactNote: hasBankImpact
                                          ? `Deleting refunds ${formatINR(row.amountPaid)} back into ${row.accountName} and adjusts credited months.`
                                          : 'This is a historical/pending record — deleting will NOT change any Bank or Cash balance.',
                                      })
                                    }
                                    data-testid={`delete-chitti-payment-${row.id}`}
                                    className="p-2 rounded-xl text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                                    aria-label="Delete payment"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 text-xs text-slate-600">
                                {row.accountType === 'historical' ? (
                                  <History className="w-3.5 h-3.5 text-[#8C6D23]" />
                                ) : row.accountType === 'cash' ? (
                                  <Wallet className="w-3.5 h-3.5 text-[#8C6D23]" />
                                ) : (
                                  <Building2 className="w-3.5 h-3.5 text-[#087F5B]" />
                                )}
                                <span>{row.accountName}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Desktop Payment History Table */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-[#E3EAE5] bg-[#FAFBF9] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                              <th className="py-3 px-4">Date &amp; Month</th>
                              <th className="py-3 px-4">Amount Paid</th>
                              <th className="py-3 px-4">Chitty Type</th>
                              <th className="py-3 px-4">Account</th>
                              <th className="py-3 px-4">Status</th>
                              <th className="py-3 px-4 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EEF3F0] text-xs">
                            {filteredLedgerRows.map((row) => {
                              const isPending = row.paymentStatus === 'pending';
                              const isHist = row.historyOrigin === 'historical';
                              const hasBankImpact = isChittiBankDebitEntry(row);
                              return (
                                <tr key={row.id} className="hover:bg-[#FAFBF9] transition">
                                  <td className="py-3 px-4 whitespace-nowrap">
                                    <p className="font-bold text-[#173B32] tabular-nums">
                                      {formatISTDateLabel(row.date)}
                                    </p>
                                    <p className="text-[11px] text-slate-500">
                                      {row.resolvedMonthLabel}
                                    </p>
                                  </td>
                                  <td className="py-3 px-4 font-extrabold text-[#173B32] tabular-nums whitespace-nowrap">
                                    {formatINR(row.amountPaid)}
                                  </td>
                                  <td className="py-3 px-4 whitespace-nowrap">
                                    <span
                                      className={`font-bold ${
                                        row.biddingType === 'double'
                                          ? 'text-violet-700'
                                          : 'text-[#087F5B]'
                                      }`}
                                    >
                                      {row.biddingType === 'double'
                                        ? 'Double Chitty'
                                        : 'Single Chitty'}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                                    <span className="inline-flex items-center gap-1.5">
                                      {row.accountType === 'historical' ? (
                                        <History className="w-3.5 h-3.5 text-[#8C6D23]" />
                                      ) : row.accountType === 'cash' ? (
                                        <Wallet className="w-3.5 h-3.5 text-[#8C6D23]" />
                                      ) : (
                                        <Building2 className="w-3.5 h-3.5 text-[#087F5B]" />
                                      )}
                                      <span>{row.accountName}</span>
                                    </span>
                                  </td>
                                  <td className="py-3 px-4 whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleQuickPaymentStatus(row)}
                                      data-testid={`toggle-status-${row.id}`}
                                      title="Click to toggle Paid / Pending status"
                                      className={`inline-flex items-center gap-1 font-bold hover:underline ${
                                        isPending ? 'text-rose-600' : 'text-[#087F5B]'
                                      }`}
                                    >
                                      {isPending ? (
                                        <>
                                          <Clock className="w-3.5 h-3.5" />
                                          <span>Pending</span>
                                        </>
                                      ) : (
                                        <>
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                          <span>Paid</span>
                                        </>
                                      )}
                                    </button>
                                  </td>
                                  <td className="py-3 px-4 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => openEditPaymentModal(row)}
                                        data-testid={`edit-chitti-payment-${row.id}`}
                                        className="p-1.5 rounded-lg text-slate-500 hover:bg-[#EEF3F0] hover:text-[#173B32]"
                                        title="Edit entry"
                                      >
                                        <Edit2 className="w-4 h-4" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDeleteTarget({
                                            kind: 'payment',
                                            chittiId: activeChitti.id,
                                            paymentId: row.id,
                                            id: activeChitti.id,
                                            entityType: isHist
                                              ? 'Historical Chitty Entry'
                                              : 'Chitty Payment',
                                            recordName: `${activeChitti.name} (${row.resolvedMonthLabel})`,
                                            amount: row.amountPaid,
                                            balanceImpactNote: hasBankImpact
                                              ? `Deleting refunds ${formatINR(row.amountPaid)} back into ${row.accountName} and removes ${row.monthsCredited} credited month(s).`
                                              : 'Historical/pending entry — deleting leaves your current Bank and Cash balances untouched.',
                                          })
                                        }
                                        data-testid={`delete-chitti-payment-${row.id}`}
                                        className="p-1.5 rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                                        title="Delete entry"
                                      >
                                        <Trash2 className="w-4 h-4" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* Create / Edit Chitty Modal (New Chitty vs Already Running Chitty + Editable Previous Schedule) */}
      {chittiModalOpen && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => {
            setChittiModalOpen(false);
            setEditingChitti(null);
          }}
          maxWidthClass="max-w-2xl"
          headerBgClass="bg-[#EEF3F0]"
          title={editingChitti ? `Edit ${editingChitti.name}` : 'Add Chitty'}
          subtitle="Choose New Chitty or Already Running Chitty"
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setChittiModalOpen(false);
                  setEditingChitti(null);
                }}
                className="px-4 py-2 rounded-xl border border-[#E3EAE5] bg-white text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="chitti-group-form"
                disabled={savingChitti}
                data-testid="save-chitti-btn"
                className="px-5 py-2 rounded-xl bg-[#087F5B] text-xs font-bold text-white hover:bg-[#06684A] disabled:opacity-50 transition"
              >
                {savingChitti ? 'Saving...' : editingChitti ? 'Update Chitty' : 'Save Chitty'}
              </button>
            </div>
          }
        >
          <form id="chitti-group-form" onSubmit={handleSaveChittiSubmit} className="space-y-4">
            {chittiFormError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                {chittiFormError}
              </div>
            )}

            {/* Setup Option Toggle: New Chitty vs Already Running Chitty */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#173B32]">Chitty Setup Option *</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSetupType('new')}
                  data-testid="setup-type-new-btn"
                  className={`rounded-2xl border p-3 text-left transition ${
                    setupType === 'new'
                      ? 'border-[#087F5B] bg-[#EEF3F0] text-[#173B32]'
                      : 'border-[#E3EAE5] bg-white text-slate-600 hover:bg-[#FAFBF9]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold">New Chitty</span>
                    {setupType === 'new' && (
                      <CheckCircle2 className="w-4 h-4 text-[#087F5B] shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Starts fresh from the starting date
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setSetupType('running')}
                  data-testid="setup-type-running-btn"
                  className={`rounded-2xl border p-3 text-left transition ${
                    setupType === 'running'
                      ? 'border-[#C59B27] bg-[#FDF8EC] text-[#173B32]'
                      : 'border-[#E3EAE5] bg-white text-slate-600 hover:bg-[#FAFBF9]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold">Already Running Chitty</span>
                    {setupType === 'running' && (
                      <CheckCircle2 className="w-4 h-4 text-[#8C6D23] shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Enter previous paid months without changing Bank or Cash
                  </p>
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="chitti-name-input"
                className="block text-xs font-bold text-[#173B32] mb-1"
              >
                Chitty Name *
              </label>
              <input
                id="chitti-name-input"
                type="text"
                value={chittiName}
                onChange={(e) => setChittiName(e.target.value)}
                placeholder="e.g. Family Gold Chitty 2026"
                required
                className="w-full rounded-xl border border-[#E3EAE5] px-3.5 py-2.5 text-sm focus:border-[#087F5B] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="chitti-total-input"
                  className="block text-xs font-bold text-[#173B32] mb-1"
                >
                  Total Chitty Amount (₹) *
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="chitti-total-input"
                    type="number"
                    min="1"
                    step="0.01"
                    value={totalPotAmountInput}
                    onChange={(e) => setTotalPotAmountInput(e.target.value)}
                    placeholder="e.g. 200000"
                    required
                    className="w-full rounded-xl border border-[#E3EAE5] px-3 py-2.5 text-sm font-bold tabular-nums focus:border-[#087F5B] focus:outline-none"
                  />
                  <AmountCalculator
                    currentAmount={totalPotAmountInput}
                    onApply={(val) => setTotalPotAmountInput(val)}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="chitti-installment-input"
                  className="block text-xs font-bold text-[#173B32] mb-1"
                >
                  Monthly Installment (₹) *
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="chitti-installment-input"
                    type="number"
                    min="1"
                    step="0.01"
                    value={monthlyInstallmentInput}
                    onChange={(e) => setMonthlyInstallmentInput(e.target.value)}
                    placeholder="e.g. 10000"
                    required
                    className="w-full rounded-xl border border-[#E3EAE5] px-3 py-2.5 text-sm font-bold text-[#087F5B] tabular-nums focus:border-[#087F5B] focus:outline-none"
                  />
                  <AmountCalculator
                    currentAmount={monthlyInstallmentInput}
                    onApply={(val) => setMonthlyInstallmentInput(val)}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="chitti-months-input"
                  className="block text-xs font-bold text-[#173B32] mb-1"
                >
                  Total Months *
                </label>
                <input
                  id="chitti-months-input"
                  type="number"
                  min="1"
                  max="600"
                  value={totalMonthsInput}
                  onChange={(e) => setTotalMonthsInput(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#E3EAE5] px-3 py-2.5 text-sm font-bold tabular-nums focus:border-[#087F5B] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="chitti-start-date-input"
                  className="block text-xs font-bold text-[#173B32] mb-1"
                >
                  Starting Date *
                </label>
                <input
                  id="chitti-start-date-input"
                  type="date"
                  value={startDateInput}
                  onChange={(e) => setStartDateInput(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#E3EAE5] px-3 py-2.5 text-sm focus:border-[#087F5B] focus:outline-none"
                />
              </div>
            </div>

            {/* Already Running Chitty: Previous Paid Months, Total Amount & Editable Schedule */}
            {setupType === 'running' && (
              <div
                data-testid="running-chitty-history-section"
                className="rounded-2xl border border-[#D6B46A]/65 bg-[#FDF8EC]/60 p-4 space-y-3"
              >
                <h4 className="text-xs font-extrabold text-[#173B32]">
                  Previous Payment History (No Bank / Cash Impact)
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                  <div>
                    <label
                      htmlFor="chitti-prev-months-input"
                      className="block text-[11px] font-bold text-[#173B32] mb-1"
                    >
                      Previous Payments Made
                    </label>
                    <input
                      id="chitti-prev-months-input"
                      data-testid="initial-paid-months-input"
                      type="number"
                      min="0"
                      max="600"
                      value={initialPaidMonthsInput}
                      onChange={(e) => setInitialPaidMonthsInput(e.target.value)}
                      className="w-full rounded-xl border border-[#E3EAE5] bg-white px-3 py-2 text-xs font-bold tabular-nums"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="chitti-prev-amount-input"
                      className="block text-[11px] font-bold text-[#173B32] mb-1"
                    >
                      Previous Amount Paid (₹)
                    </label>
                    <input
                      id="chitti-prev-amount-input"
                      data-testid="initial-paid-amount-input"
                      type="number"
                      min="0"
                      step="0.01"
                      value={initialPaidAmountInput}
                      onChange={(e) => setInitialPaidAmountInput(e.target.value)}
                      placeholder="Auto from installment"
                      className="w-full rounded-xl border border-[#E3EAE5] bg-white px-3 py-2 text-xs font-bold tabular-nums"
                    />
                  </div>

                  <button
                    type="button"
                    data-testid="generate-historical-schedule-btn"
                    onClick={() => syncHistoricalDraftsFromInputs()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#173B32] px-3 py-2 text-xs font-bold text-white hover:bg-[#087F5B] transition"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Build Month List</span>
                  </button>
                </div>

                {historicalDrafts.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-[#D6B46A]/40">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                      <span className="font-bold text-[#173B32]">
                        {historicalDraftTotals.actualPayments} paid ·{' '}
                        {historicalDraftTotals.singleCount} Single ·{' '}
                        {historicalDraftTotals.doubleCount} Double
                      </span>
                      <span className="text-[#087F5B] font-bold">
                        {historicalDraftTotals.paidMonths} mo reduced ·{' '}
                        {formatINR(historicalDraftTotals.paidAmount)}
                      </span>
                    </div>

                    <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                      {historicalDrafts.map((row, idx) => (
                        <div
                          key={row.id}
                          className="rounded-xl border border-[#E3EAE5] bg-white p-2.5 grid grid-cols-12 gap-2 items-center text-xs"
                        >
                          <div className="col-span-4 sm:col-span-2 font-bold text-[#173B32] tabular-nums">
                            Month {row.monthNumber}
                          </div>
                          <input
                            type="date"
                            aria-label={`Month ${row.monthNumber} date`}
                            value={row.date}
                            onChange={(e) => {
                              const next = [...historicalDrafts];
                              next[idx] = { ...row, date: e.target.value };
                              setHistoricalDrafts(next);
                            }}
                            className="col-span-8 sm:col-span-3 rounded-lg border border-[#E3EAE5] px-2 py-1 text-[11px]"
                          />
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label={`Month ${row.monthNumber} amount`}
                            value={row.amountPaid}
                            onChange={(e) => {
                              const next = [...historicalDrafts];
                              next[idx] = { ...row, amountPaid: e.target.value };
                              setHistoricalDrafts(next);
                            }}
                            className="col-span-4 sm:col-span-2 rounded-lg border border-[#E3EAE5] px-2 py-1 text-[11px] font-bold tabular-nums"
                          />
                          <select
                            aria-label={`Month ${row.monthNumber} bidding type`}
                            value={row.biddingType}
                            onChange={(e) => {
                              const next = [...historicalDrafts];
                              next[idx] = {
                                ...row,
                                biddingType: e.target.value as ChittiBiddingType,
                              };
                              setHistoricalDrafts(next);
                            }}
                            className="col-span-4 sm:col-span-2 rounded-lg border border-[#E3EAE5] bg-white px-1.5 py-1 text-[11px]"
                          >
                            <option value="single">Single Chitty (1M)</option>
                            <option value="double">Double Chitty (2M)</option>
                          </select>
                          <select
                            aria-label={`Month ${row.monthNumber} payment status`}
                            value={row.paymentStatus}
                            onChange={(e) => {
                              const next = [...historicalDrafts];
                              next[idx] = {
                                ...row,
                                paymentStatus: e.target.value as ChittiPaymentStatus,
                              };
                              setHistoricalDrafts(next);
                            }}
                            className="col-span-3 sm:col-span-2 rounded-lg border border-[#E3EAE5] bg-white px-1.5 py-1 text-[11px] font-semibold"
                          >
                            <option value="paid">Paid</option>
                            <option value="pending">Pending</option>
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              setHistoricalDrafts(historicalDrafts.filter((_, i) => i !== idx))
                            }
                            aria-label={`Remove month ${row.monthNumber}`}
                            className="col-span-1 text-slate-400 hover:text-rose-600 flex justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const nextNum =
                            historicalDrafts.length > 0
                              ? historicalDrafts[historicalDrafts.length - 1].monthNumber + 1
                              : 1;
                          setHistoricalDrafts([
                            ...historicalDrafts,
                            {
                              id: `chitpay-hist-${Date.now()}-${nextNum}`,
                              monthNumber: nextNum,
                              date: addMonthsISTDate(
                                startDateInput || getISTDateString(),
                                nextNum - 1
                              ),
                              amountPaid: monthlyInstallmentInput || '0',
                              biddingType: 'single',
                              paymentStatus: 'paid',
                              notes: `Previous Month ${nextNum}`,
                            },
                          ]);
                        }}
                        className="text-[11px] font-bold text-[#087F5B] hover:underline inline-flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" /> Add Another Row
                      </button>

                      <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allowExceedMonthsOnSetup}
                          onChange={(e) => setAllowExceedMonthsOnSetup(e.target.checked)}
                        />
                        <span>Allow exceeding Total Months</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Chitty Amount Taken: Yes / No */}
            <div className="rounded-2xl border border-[#E3EAE5] bg-[#FAFBF9] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#173B32]">Chitty Amount Taken?</p>
                <div className="inline-flex rounded-xl border border-[#E3EAE5] bg-white p-1">
                  <button
                    type="button"
                    onClick={() => setPrizeTaken(false)}
                    data-testid="prize-taken-no-btn"
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                      !prizeTaken ? 'bg-[#173B32] text-white' : 'text-slate-600 hover:bg-[#EEF3F0]'
                    }`}
                  >
                    No
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrizeTaken(true)}
                    data-testid="prize-taken-yes-btn"
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                      prizeTaken ? 'bg-[#087F5B] text-white' : 'text-slate-600 hover:bg-[#EEF3F0]'
                    }`}
                  >
                    Yes
                  </button>
                </div>
              </div>

              {prizeTaken && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#E3EAE5]">
                  <div>
                    <label
                      htmlFor="chitti-prize-date"
                      className="block text-[11px] font-bold text-slate-600 mb-1"
                    >
                      Date Taken
                    </label>
                    <input
                      id="chitti-prize-date"
                      type="date"
                      value={prizeReceivedDate}
                      onChange={(e) => setPrizeReceivedDate(e.target.value)}
                      className="w-full rounded-xl border border-[#E3EAE5] bg-white px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="chitti-cash-received"
                      className="block text-[11px] font-bold text-slate-600 mb-1"
                    >
                      Amount Received (₹)
                    </label>
                    <input
                      id="chitti-cash-received"
                      type="number"
                      min="0"
                      step="0.01"
                      value={actualCashReceivedInput}
                      onChange={(e) => setActualCashReceivedInput(e.target.value)}
                      placeholder="Enter actual amount received"
                      className="w-full rounded-xl border border-[#E3EAE5] bg-white px-3 py-2 text-xs font-bold tabular-nums"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="chitti-notes-input"
                  className="block text-xs font-bold text-[#173B32] mb-1"
                >
                  Notes (Optional)
                </label>
                <input
                  id="chitti-notes-input"
                  type="text"
                  value={chittiNotes}
                  onChange={(e) => setChittiNotes(e.target.value)}
                  placeholder="Optional notes"
                  className="w-full rounded-xl border border-[#E3EAE5] px-3.5 py-2 text-sm focus:border-[#087F5B] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="chitti-visibility-select"
                  className="block text-xs font-bold text-[#173B32] mb-1"
                >
                  Visibility
                </label>
                <select
                  id="chitti-visibility-select"
                  value={chittiVisibility}
                  onChange={(e) => setChittiVisibility(e.target.value as VisibilityScope)}
                  className="w-full rounded-xl border border-[#E3EAE5] bg-white px-3.5 py-2 text-sm focus:border-[#087F5B] focus:outline-none"
                >
                  <option value="family">Family Shared</option>
                  <option value="personal">Personal Only</option>
                </select>
              </div>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Compact Monthly Payment Modal */}
      {paymentModalOpen && activeChitti && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => {
            setPaymentModalOpen(false);
            setEditingPayment(null);
          }}
          maxWidthClass="max-w-md"
          headerBgClass="bg-[#EEF3F0]"
          title={
            editingPayment
              ? `Edit Payment — ${activeChitti.name}`
              : `Record Payment — ${activeChitti.name}`
          }
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPaymentModalOpen(false);
                  setEditingPayment(null);
                }}
                className="px-4 py-2 min-h-[44px] rounded-xl border border-[#E3EAE5] bg-white text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="chitti-payment-form"
                disabled={savingPayment}
                data-testid="confirm-chitti-payment-btn"
                className="px-5 py-2 min-h-[44px] rounded-xl bg-gradient-to-r from-[#087F5B] to-[#0D9488] text-xs font-extrabold text-white hover:opacity-95 disabled:opacity-50 transition"
              >
                {savingPayment
                  ? 'Saving...'
                  : editingPayment
                    ? 'Update Payment'
                    : 'Confirm Payment'}
              </button>
            </div>
          }
        >
          <form id="chitti-payment-form" onSubmit={handleSavePaymentSubmit} className="space-y-4">
            {paymentFormError && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
                {paymentFormError}
              </div>
            )}

            {/* 1. Payment Date & Amount */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="chitti-payment-date-input"
                  className="block text-xs font-bold text-[#173B32] mb-1"
                >
                  Payment Date *
                </label>
                <input
                  id="chitti-payment-date-input"
                  type="date"
                  value={paymentDateInput}
                  onChange={(e) => setPaymentDateInput(e.target.value)}
                  required
                  className="w-full rounded-xl border border-[#E3EAE5] px-3 py-2.5 text-sm focus:border-[#087F5B] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="chitti-payment-amount-input"
                  className="block text-xs font-bold text-[#173B32] mb-1"
                >
                  Payment Amount (₹) *
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="chitti-payment-amount-input"
                    type="number"
                    min={paymentStatus === 'pending' ? '0' : '0.01'}
                    step="0.01"
                    value={amountPaidInput}
                    onChange={(e) => setAmountPaidInput(e.target.value)}
                    required
                    className="w-full rounded-xl border border-[#E3EAE5] px-3 py-2.5 text-sm font-extrabold text-[#087F5B] tabular-nums focus:border-[#087F5B] focus:outline-none"
                  />
                  <AmountCalculator
                    currentAmount={amountPaidInput}
                    onApply={(val) => setAmountPaidInput(val)}
                  />
                </div>
              </div>
            </div>

            {/* 2. Single Chitty / Double Chitty */}
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#173B32]">Chitty Type *</label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleBiddingTypeChange('single')}
                  data-testid="bidding-single-btn"
                  className={`rounded-2xl border p-3 text-left transition min-h-[56px] ${
                    biddingType === 'single'
                      ? 'border-[#087F5B] bg-emerald-50 text-[#173B32] ring-1 ring-[#087F5B]/30'
                      : 'border-[#E3EAE5] bg-white text-slate-600 hover:bg-[#FAFBF9]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold">Single Chitty</span>
                    {biddingType === 'single' && (
                      <CheckCircle2 className="w-4 h-4 text-[#087F5B] shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">Reduces 1 month</p>
                </button>

                <button
                  type="button"
                  onClick={() => handleBiddingTypeChange('double')}
                  data-testid="bidding-double-btn"
                  className={`rounded-2xl border p-3 text-left transition min-h-[56px] ${
                    biddingType === 'double'
                      ? 'border-violet-400 bg-violet-50 text-[#173B32] ring-1 ring-violet-300'
                      : 'border-[#E3EAE5] bg-white text-slate-600 hover:bg-[#FAFBF9]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold">Double Chitty</span>
                    {biddingType === 'double' && (
                      <CheckCircle2 className="w-4 h-4 text-violet-700 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5">Reduces 2 months</p>
                </button>
              </div>
              {biddingType === 'double' && (
                <p
                  data-testid="double-bidding-note"
                  className="text-[11px] font-medium text-violet-900 bg-violet-50 border border-violet-200 rounded-xl px-3 py-2"
                >
                  Double Chitty counts 1 installment payment and reduces 2 months in total.
                </p>
              )}
            </div>

            {/* 3. Bank Account / Cash Selection */}
            {paymentHistoryOrigin === 'current' && paymentStatus === 'paid' && (
              <div>
                <label
                  htmlFor="chitti-payment-account-select"
                  className="block text-xs font-bold text-[#173B32] mb-1"
                >
                  Bank Account / Cash *
                </label>
                <select
                  id="chitti-payment-account-select"
                  value={paymentBankAccountId}
                  onChange={(e) => handlePaymentAccountChange(e.target.value)}
                  className="w-full rounded-xl border border-[#E3EAE5] bg-white px-3 py-2.5 text-sm focus:border-[#087F5B] focus:outline-none"
                >
                  {allBankAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.nickname || acc.name} (Bal: {formatINR(acc.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Compact Entry Type & Status Row (supports Historical & Pending cleanly) */}
            <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-[#EEF3F0]">
              <div>
                <label
                  htmlFor="chitti-payment-origin-select"
                  className="block text-[11px] font-bold text-slate-500 mb-1"
                >
                  Entry Type
                </label>
                <select
                  id="chitti-payment-origin-select"
                  data-testid="payment-origin-select"
                  value={paymentHistoryOrigin}
                  onChange={(e) =>
                    handlePaymentOriginSwitch(e.target.value as ChittiHistoryOrigin)
                  }
                  className="w-full rounded-xl border border-[#E3EAE5] bg-[#FAFBF9] px-2.5 py-2 text-xs font-semibold text-[#173B32]"
                >
                  <option value="current">Current Payment</option>
                  <option value="historical">Previous History</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="chitti-payment-status-select"
                  className="block text-[11px] font-bold text-slate-500 mb-1"
                >
                  Status
                </label>
                <select
                  id="chitti-payment-status-select"
                  data-testid="payment-status-select"
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value as ChittiPaymentStatus)}
                  className="w-full rounded-xl border border-[#E3EAE5] bg-[#FAFBF9] px-2.5 py-2 text-xs font-semibold text-[#173B32]"
                >
                  <option value="paid">Paid</option>
                  <option value="pending">Pending</option>
                </select>
              </div>
            </div>

            {paymentHistoryOrigin === 'historical' && (
              <p className="text-[11px] font-medium text-[#8C6D23] bg-[#FDF8EC] border border-[#D6B46A]/50 rounded-xl px-3 py-2">
                Previous History entries do not change Bank or Cash balances.
              </p>
            )}

            {/* Duplicate Month / Exceed Total Months Guard Warning & Override */}
            {!livePaymentValidation.valid && (
              <div
                data-testid="payment-guard-warning"
                className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2 text-xs text-amber-900"
              >
                <div className="flex items-start gap-2 font-semibold">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>{livePaymentValidation.message}</span>
                </div>
                {livePaymentValidation.reason === 'duplicate_month_payment' && (
                  <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowDuplicateMonthConfirm}
                      onChange={(e) => setAllowDuplicateMonthConfirm(e.target.checked)}
                    />
                    <span>Confirm additional payment for this month</span>
                  </label>
                )}
                {livePaymentValidation.reason === 'exceeds_total_months' && (
                  <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowExceedMonthsConfirm}
                      onChange={(e) => setAllowExceedMonthsConfirm(e.target.checked)}
                    />
                    <span>Confirm exceeding Total Months ({activeChitti.totalMonths})</span>
                  </label>
                )}
              </div>
            )}
          </form>
        </ResponsiveModal>
      )}

      {/* Protected Delete Modal */}
      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={async (_id, password) => {
          if (!deleteTarget) return { success: false, error: 'Nothing selected' };
          if (deleteTarget.kind === 'payment' && deleteTarget.paymentId) {
            return deleteChittiPayment(deleteTarget.chittiId, deleteTarget.paymentId, password);
          }
          return deleteChitti(deleteTarget.chittiId, password);
        }}
      />
    </div>
  );
};
