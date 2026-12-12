import React, { useEffect, useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { formatINR, calculateOutstandingMoney } from '../utils/finance';
import { getISTDateString } from '../utils/dateIST';
import { MoneyGivenRecord, VisibilityScope } from '../types/finance';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../components/AdminDeleteModal';
import { AmountCalculator } from '../components/AmountCalculator';
import {
  HandCoins,
  Plus,
  CheckCircle2,
  Phone,
  Trash2,
  Edit2,
  History,
  RotateCcw,
  ArrowDownLeft,
  ArrowUpRight,
  Lock,
  Users,
} from 'lucide-react';

interface MoneyGivenViewProps {
  initialDirection?: 'given' | 'borrowed' | 'all';
}

export const MoneyGivenView: React.FC<MoneyGivenViewProps> = ({ initialDirection }) => {
  const {
    db,
    saveMoneyGiven,
    returnMoneyGiven,
    deleteMoneyGiven,
    isRecordVisible,
    activeMemberProfile,
    canSection,
  } = useFinance();
  const canAddMG = canSection('moneyGiven', 'add');
  const canEditMG = canSection('moneyGiven', 'edit');
  const canDeleteMG = canSection('moneyGiven', 'delete');
  const [directionFilter, setDirectionFilter] = useState<'all' | 'given' | 'borrowed'>(
    initialDirection || 'all'
  );

  useEffect(() => {
    if (initialDirection) {
      setDirectionFilter(initialDirection);
    }
  }, [initialDirection]);

  const [editingRecord, setEditingRecord] = useState<MoneyGivenRecord | null>(null);
  const [isNewRecordModal, setIsNewRecordModal] = useState(false);
  const [formDirection, setFormDirection] = useState<'given' | 'borrowed'>(
    initialDirection === 'borrowed' ? 'borrowed' : 'given'
  );
  const [repayModal, setRepayModal] = useState<MoneyGivenRecord | null>(null);
  const [historyRecord, setHistoryRecord] = useState<MoneyGivenRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);

  const [repayAmount, setRepayAmount] = useState('');
  const [repayDate, setRepayDate] = useState(() => getISTDateString());
  const [bankAccountId, setBankAccountId] = useState(db?.bankAccounts[0]?.id || 'acc-sbi');
  const [repayNotes, setRepayNotes] = useState('');

  // Controlled state for Add/Edit Money Given/Borrowed modal (includes split calculator & account impact)
  const [formPersonName, setFormPersonName] = useState('');
  const [formContact, setFormContact] = useState('');
  const [formAmountGiven, setFormAmountGiven] = useState('');
  const [formAmountReturned, setFormAmountReturned] = useState('0');
  const [formDateGiven, setFormDateGiven] = useState(() => getISTDateString());
  const [formExpectedReturnDate, setFormExpectedReturnDate] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formAffectAccount, setFormAffectAccount] = useState(false);
  const [formLinkedAccountId, setFormLinkedAccountId] = useState(db?.bankAccounts[0]?.id || 'acc-sbi');
  const [formUseSplit, setFormUseSplit] = useState(false);
  const [formTotalBill, setFormTotalBill] = useState('');
  const [formParticipantCount, setFormParticipantCount] = useState('2');
  const [formVisibility, setFormVisibility] = useState<VisibilityScope>('family');

  const records = useMemo(
    () => (db?.moneyGiven || []).filter((r) => isRecordVisible(r)),
    [db?.moneyGiven, isRecordVisible]
  );
  const bankAccounts = db?.bankAccounts || [];

  const givenRecords = useMemo(
    () => records.filter((r) => r.direction !== 'borrowed'),
    [records]
  );
  const borrowedRecords = useMemo(
    () => records.filter((r) => r.direction === 'borrowed'),
    [records]
  );

  const visibleRecords = useMemo(() => {
    if (directionFilter === 'given') return givenRecords;
    if (directionFilter === 'borrowed') return borrowedRecords;
    return records;
  }, [records, givenRecords, borrowedRecords, directionFilter]);

  const totalGiven = givenRecords.reduce((sum, r) => sum + Number(r.amountGiven || 0), 0);
  const totalToCollect = givenRecords.reduce((sum, r) => sum + Number(r.remainingAmount || 0), 0);
  const totalBorrowed = borrowedRecords.reduce((sum, r) => sum + Number(r.amountGiven || 0), 0);
  const totalToRepay = borrowedRecords.reduce((sum, r) => sum + Number(r.remainingAmount || 0), 0);

  const openNewModal = (defaultDir: 'given' | 'borrowed' = 'given') => {
    setEditingRecord(null);
    setFormDirection(defaultDir);
    setFormPersonName('');
    setFormContact('');
    setFormAmountGiven('');
    setFormAmountReturned('0');
    setFormDateGiven(getISTDateString());
    setFormExpectedReturnDate('');
    setFormNotes('');
    setFormAffectAccount(false);
    setFormLinkedAccountId(bankAccounts[0]?.id || 'acc-sbi');
    setFormUseSplit(false);
    setFormTotalBill('');
    setFormParticipantCount('2');
    setFormVisibility('family');
    setIsNewRecordModal(true);
  };

  const openEditModal = (rec: MoneyGivenRecord) => {
    setIsNewRecordModal(false);
    setEditingRecord(rec);
    setFormDirection(rec.direction === 'borrowed' ? 'borrowed' : 'given');
    setFormPersonName(rec.personName || '');
    setFormContact(rec.contact || '');
    setFormAmountGiven(String(rec.amountGiven ?? ''));
    setFormAmountReturned(String(rec.amountReturned ?? 0));
    setFormDateGiven(rec.dateGiven || getISTDateString());
    setFormExpectedReturnDate(rec.expectedReturnDate || '');
    setFormNotes(rec.notes || '');
    setFormAffectAccount(Boolean(rec.affectAccountOnCreate));
    setFormLinkedAccountId(rec.linkedAccountId || bankAccounts[0]?.id || 'acc-sbi');
    setFormUseSplit(Boolean(rec.splitDetails?.totalExpenseAmount));
    setFormTotalBill(
      rec.splitDetails?.totalExpenseAmount ? String(rec.splitDetails.totalExpenseAmount) : ''
    );
    setFormParticipantCount(
      rec.splitDetails?.participantCount ? String(rec.splitDetails.participantCount) : '2'
    );
    setFormVisibility(rec.visibility || 'family');
  };

  const handleRecordRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayModal) return;
    const amt = parseFloat(repayAmount) || 0;
    const isBorrowed = repayModal.direction === 'borrowed';
    const ok = await returnMoneyGiven(
      repayModal.id,
      amt,
      bankAccountId,
      repayNotes || (isBorrowed ? 'Debt repayment paid' : 'Repayment received'),
      repayDate
    );
    if (ok) {
      setRepayModal(null);
      setRepayAmount('');
      setRepayNotes('');
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Banner */}
      <div className="luxury-hero-emerald rounded-2xl p-4 sm:p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-[#D4AF37] uppercase tracking-wider">
              {directionFilter === 'given'
                ? 'Money Lent / Receivables'
                : directionFilter === 'borrowed'
                  ? 'Money Borrowed / Payables'
                  : 'Receivables & Payables'}
            </span>
            <h2 className="text-lg sm:text-xl font-extrabold font-display mt-0.5">
              {directionFilter === 'given'
                ? 'Money Given Tracker'
                : directionFilter === 'borrowed'
                  ? 'Money Borrowed Tracker'
                  : 'Money Given & Borrowed Tracker'}
            </h2>
          </div>

          {canAddMG && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openNewModal('given')}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] text-[#064E3B] font-bold rounded-xl shadow hover:bg-[#c59f2c] active:scale-95 transition text-xs whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>Record Money Given</span>
              </button>
              <button
                type="button"
                onClick={() => openNewModal('borrowed')}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white/10 border border-white/25 text-white font-bold rounded-xl hover:bg-white/20 active:scale-95 transition text-xs whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>Record Borrowed</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5 mt-4 pt-3 border-t border-white/15">
          <div>
            <p className="text-[10px] sm:text-[11px] text-emerald-200 uppercase tracking-wider font-bold">
              Total Given Out
            </p>
            <p className="text-sm sm:text-lg font-extrabold mt-0.5 tabular-nums">
              {formatINR(totalGiven)}
            </p>
          </div>
          <div>
            <p className="text-[10px] sm:text-[11px] text-emerald-200 uppercase tracking-wider font-bold">
              To Collect (Pending)
            </p>
            <p className="text-sm sm:text-lg font-extrabold text-emerald-300 mt-0.5 tabular-nums">
              {formatINR(totalToCollect)}
            </p>
          </div>
          <div>
            <p className="text-[10px] sm:text-[11px] text-emerald-200 uppercase tracking-wider font-bold">
              Total Borrowed
            </p>
            <p className="text-sm sm:text-lg font-extrabold mt-0.5 tabular-nums">
              {formatINR(totalBorrowed)}
            </p>
          </div>
          <div>
            <p className="text-[10px] sm:text-[11px] text-emerald-200 uppercase tracking-wider font-bold">
              To Repay (Remaining)
            </p>
            <p className="text-sm sm:text-lg font-extrabold text-[#D4AF37] mt-0.5 tabular-nums">
              {formatINR(totalToRepay)}
            </p>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2" data-testid="money-given-direction-tabs">
        {[
          { id: 'all' as const, label: `All (${records.length})` },
          { id: 'given' as const, label: `Money Given (${givenRecords.length})` },
          { id: 'borrowed' as const, label: `Money Borrowed (${borrowedRecords.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            data-testid={`money-direction-tab-${tab.id}`}
            onClick={() => setDirectionFilter(tab.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition border whitespace-nowrap ${
              directionFilter === tab.id
                ? 'bg-[#047857] text-white border-[#047857]'
                : 'bg-white dark:bg-[#10261F] text-[#064E3B] dark:text-emerald-200 border-[#E5E7EB] dark:border-emerald-800/50 hover:bg-emerald-50 dark:hover:bg-emerald-900/45'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Cards List */}
      {visibleRecords.length === 0 ? (
        <div className="rounded-2xl aurora-glass-card p-10 text-center text-slate-400 dark:text-emerald-300/75">
          <HandCoins className="w-10 h-10 mx-auto mb-2 opacity-30" />
          <p className="font-semibold text-slate-700 dark:text-emerald-100 text-sm">
            No {directionFilter === 'borrowed' ? 'borrowed money' : directionFilter === 'given' ? 'money given' : 'receivable or borrowed'} records yet
          </p>
          <p className="text-xs text-slate-400 mt-1">
            Use the buttons above to track money given to others or borrowed from someone.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {visibleRecords.map((record) => {
            const isBorrowed = record.direction === 'borrowed';
            const { remaining, percentage, status } = calculateOutstandingMoney(
              record.amountGiven,
              record.amountReturned
            );

            return (
              <div
                key={record.id}
                className="rounded-2xl aurora-glass-card aurora-interactive p-5 transition flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div
                        className={`p-2.5 rounded-xl ${
                          isBorrowed ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {isBorrowed ? (
                          <ArrowDownLeft className="w-5 h-5" />
                        ) : (
                          <ArrowUpRight className="w-5 h-5" />
                        )}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-extrabold text-slate-800 dark:text-emerald-100 text-base">
                            {record.personName}
                          </h3>
                          {record.visibility === 'personal' && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-emerald-950/60 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:text-emerald-200">
                              <Lock className="w-2.5 h-2.5" /> Private
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-emerald-300/75">
                          {isBorrowed ? 'Borrowed (To Repay)' : 'Given (To Collect)'}
                          {record.contact ? ` · ${record.contact}` : ''}
                          {record.splitDetails?.participantCount
                            ? ` · Split ${record.splitDetails.participantCount} ways`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          status === 'returned'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/75 dark:text-emerald-300'
                            : status === 'partial'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/75 dark:text-amber-300'
                              : 'bg-red-100 text-red-700 dark:bg-rose-950/75 dark:text-rose-300'
                        }`}
                      >
                        {status === 'returned'
                          ? isBorrowed
                            ? 'Fully Repaid'
                            : 'Fully Returned'
                          : status === 'partial'
                            ? 'Partial'
                            : 'Pending'}
                      </span>

                      <button
                        type="button"
                        onClick={() => setHistoryRecord(record)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#047857] hover:bg-emerald-50 dark:hover:bg-emerald-900/45 ml-1"
                        title="Repayment history"
                      >
                        <History className="w-3.5 h-3.5" />
                      </button>
                      {canEditMG && (
                        <button
                          type="button"
                          onClick={() => openEditModal(record)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-[#064E3B] hover:bg-emerald-50 dark:hover:text-emerald-200 dark:hover:bg-emerald-900/45"
                          title={`Edit ${record.personName}`}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDeleteMG && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              id: record.id,
                              entityType: isBorrowed ? 'Money Borrowed Record' : 'Money Receivable Record',
                              recordName: record.personName,
                              amount: remaining,
                              balanceImpactNote:
                                record.returnHistory?.length > 0
                                  ? isBorrowed
                                    ? 'Deleting automatically reverses debt repayment debits from linked accounts.'
                                    : 'Deleting automatically reverses returned credits previously added to linked accounts.'
                                  : undefined,
                            })
                          }
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-rose-950/45"
                          title={`Delete ${record.personName}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 mt-4 p-3 bg-slate-50 dark:bg-[#10261F] rounded-xl border border-slate-100 dark:border-emerald-800/45">
                    <div>
                      <span className="text-[11px] font-bold text-slate-400 dark:text-emerald-300/75 uppercase tracking-wider">
                        {isBorrowed ? 'Amount Borrowed' : 'Amount Given'}
                      </span>
                      <p className="text-base font-bold text-slate-800 dark:text-emerald-100 tabular-nums">
                        {formatINR(record.amountGiven)}
                      </p>
                      <span className="text-[10px] text-slate-500 dark:text-emerald-300/70">
                        Date: {record.dateGiven}
                      </span>
                    </div>
                    <div>
                      <span className="text-[11px] font-bold text-slate-400 dark:text-emerald-300/75 uppercase tracking-wider">
                        {isBorrowed ? 'Remaining To Repay' : 'Outstanding To Collect'}
                      </span>
                      <p
                        className={`text-base font-black tabular-nums ${
                          isBorrowed ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-300'
                        }`}
                      >
                        {formatINR(remaining)}
                      </p>
                      <span className="text-[10px] text-slate-500 dark:text-emerald-300/70">
                        {isBorrowed ? 'Due:' : 'Expected:'}{' '}
                        {record.expectedReturnDate || 'Not set'}
                      </span>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="mt-3">
                    <div className="flex justify-between text-xs font-bold text-slate-600 dark:text-emerald-200/80 mb-1">
                      <span>
                        {percentage}% {isBorrowed ? 'Repaid' : 'Returned'}
                      </span>
                      <span className="text-slate-400 dark:text-emerald-300/70 tabular-nums">
                        {isBorrowed ? 'Paid back' : 'Received'} {formatINR(record.amountReturned)}
                      </span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 dark:bg-[#091813] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#047857] to-[#0D9488] rounded-full aurora-bar-animate transition-all duration-500"
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                  </div>

                  {record.notes && (
                    <p className="mt-3 text-xs text-slate-500 dark:text-emerald-200/80 italic bg-slate-50 dark:bg-[#10261F] p-2.5 rounded-lg border border-slate-100 dark:border-emerald-800/45">
                      &ldquo;{record.notes}&rdquo;
                    </p>
                  )}
                </div>

                {/* Repayment Trigger */}
                <div className="mt-4 pt-3 border-t border-[#E5E7EB] flex items-center gap-2">
                  {remaining > 0 ? (
                    canAddMG ? (
                      <button
                        type="button"
                        onClick={() => {
                          setRepayModal(record);
                          setRepayAmount(remaining.toString());
                          setRepayDate(getISTDateString());
                        }}
                        className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold transition ${
                          isBorrowed
                            ? 'bg-rose-50 hover:bg-rose-100 text-rose-800'
                            : 'bg-emerald-50 hover:bg-emerald-100 text-[#064E3B]'
                        }`}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>
                          {isBorrowed ? 'Pay Repayment (Bank -)' : 'Record Repayment (Bank +)'}
                        </span>
                      </button>
                    ) : null
                  ) : (
                    <div className="flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold text-[#047857]">
                      <CheckCircle2 className="w-4 h-4" /> Debt Fully Cleared
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setHistoryRecord(record)}
                    className="py-2 px-3 rounded-xl border border-[#E5E7EB] hover:bg-[#FBF9F5] text-xs font-bold text-[#064E3B] transition whitespace-nowrap"
                  >
                    History ({record.returnHistory?.length || 0})
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Record Repayment Modal */}
      {repayModal && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => setRepayModal(null)}
          maxWidthClass="max-w-sm"
          headerBgClass={repayModal.direction === 'borrowed' ? 'bg-rose-50/70' : 'bg-amber-50/70'}
          title={
            repayModal.direction === 'borrowed'
              ? `Pay Debt to ${repayModal.personName}`
              : `Repayment from ${repayModal.personName}`
          }
          subtitle={
            repayModal.direction === 'borrowed'
              ? 'Deducts repaid amount from selected account'
              : 'Credits received amount into selected account'
          }
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRepayModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="repay-money-form"
                className={`px-5 py-2 rounded-xl text-xs font-bold text-white ${
                  repayModal.direction === 'borrowed'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                {repayModal.direction === 'borrowed' ? 'Confirm Repayment Paid' : 'Record Repayment'}
              </button>
            </div>
          }
        >
          <form id="repay-money-form" onSubmit={handleRecordRepayment} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {repayModal.direction === 'borrowed' ? 'Amount Paid (₹)' : 'Amount Returned (₹)'}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={repayAmount}
                    onChange={(e) => setRepayAmount(e.target.value)}
                    required
                    className={`w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold ${
                      repayModal.direction === 'borrowed' ? 'text-rose-600' : 'text-emerald-600'
                    }`}
                  />
                  <AmountCalculator
                    currentAmount={repayAmount}
                    onApply={(val) => setRepayAmount(val)}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Date</label>
                <input
                  type="date"
                  value={repayDate}
                  onChange={(e) => setRepayDate(e.target.value)}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                {repayModal.direction === 'borrowed'
                  ? 'Paid From Account (Deduct Balance)'
                  : 'Deposited Into Account (Credit Balance)'}
              </label>
              <select
                value={bankAccountId}
                onChange={(e) => setBankAccountId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
              >
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} (Bal: {formatINR(b.currentBalance)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
              <input
                type="text"
                value={repayNotes}
                onChange={(e) => setRepayNotes(e.target.value)}
                placeholder={
                  repayModal.direction === 'borrowed'
                    ? 'e.g. Paid via UPI'
                    : 'e.g. Received via GPay'
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Return History Modal */}
      {historyRecord && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => setHistoryRecord(null)}
          maxWidthClass="max-w-lg"
          headerBgClass="bg-slate-50"
          title={`Repayment History — ${historyRecord.personName}`}
          subtitle={`${historyRecord.returnHistory?.length || 0} recorded installments`}
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setHistoryRecord(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
          }
        >
          {!historyRecord.returnHistory || historyRecord.returnHistory.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No installments recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {historyRecord.returnHistory.map((rh) => {
                const bank = bankAccounts.find((b) => b.id === rh.bankAccountId);
                const isBorrowed = historyRecord.direction === 'borrowed';
                return (
                  <div key={rh.id} className="p-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-slate-800">{rh.notes || 'Repayment'}</p>
                      <p className="text-slate-500">
                        {rh.date}
                        {bank ? ` · ${isBorrowed ? 'From' : 'Into'} ${bank.name}` : ''}
                      </p>
                    </div>
                    <strong
                      className={`text-sm tabular-nums ${
                        isBorrowed ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {isBorrowed ? '-' : '+'}
                      {formatINR(rh.amount)}
                    </strong>
                  </div>
                );
              })}
            </div>
          )}
        </ResponsiveModal>
      )}

      {/* Add / Edit Money Given / Borrowed Modal */}
      {(isNewRecordModal || editingRecord) && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => {
            setIsNewRecordModal(false);
            setEditingRecord(null);
          }}
          maxWidthClass="max-w-md"
          headerBgClass={formDirection === 'borrowed' ? 'bg-rose-50/70' : 'bg-amber-50/70'}
          title={
            editingRecord
              ? `Edit Record: ${editingRecord.personName}`
              : formDirection === 'borrowed'
                ? 'Record Money Borrowed'
                : 'Record Money Given'
          }
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsNewRecordModal(false);
                  setEditingRecord(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="money-given-form"
                className="px-5 py-2 rounded-xl bg-amber-600 text-xs font-bold text-white hover:bg-amber-700"
              >
                Save Record
              </button>
            </div>
          }
        >
          <form
            id="money-given-form"
            key={editingRecord?.id || `new-${formDirection}`}
            onSubmit={async (e) => {
              e.preventDefault();
              const parsedTotal = parseFloat(formTotalBill) || 0;
              const parsedCount = Math.max(2, parseInt(formParticipantCount, 10) || 2);
              const ok = await saveMoneyGiven({
                id: editingRecord?.id,
                direction: formDirection,
                personName: formPersonName.trim(),
                contact: formContact.trim(),
                amountGiven: parseFloat(formAmountGiven) || 0,
                amountReturned: parseFloat(formAmountReturned) || 0,
                dateGiven: formDateGiven,
                expectedReturnDate: formExpectedReturnDate,
                affectAccountOnCreate: formAffectAccount,
                linkedAccountId: formAffectAccount ? formLinkedAccountId : undefined,
                splitDetails:
                  formUseSplit && parsedTotal > 0
                    ? {
                        totalExpenseAmount: parsedTotal,
                        participantCount: parsedCount,
                      }
                    : undefined,
                notes: formNotes.trim(),
                visibility: formVisibility,
                ownerMemberId:
                  formVisibility === 'personal'
                    ? editingRecord?.ownerMemberId || activeMemberProfile?.id || 'default'
                    : undefined,
              });
              if (ok) {
                setIsNewRecordModal(false);
                setEditingRecord(null);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Transaction Type
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFormDirection('given')}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold transition ${
                    formDirection === 'given'
                      ? 'border-amber-600 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  Money Given to Someone
                </button>
                <button
                  type="button"
                  onClick={() => setFormDirection('borrowed')}
                  className={`py-2 px-3 rounded-xl border text-xs font-bold transition ${
                    formDirection === 'borrowed'
                      ? 'border-rose-600 bg-rose-50 text-rose-900'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  Money Borrowed from Someone
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Person&apos;s Name
                </label>
                <input
                  value={formPersonName}
                  onChange={(e) => setFormPersonName(e.target.value)}
                  placeholder="e.g. Ramesh Uncle"
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Contact Phone (Optional)
                </label>
                <input
                  value={formContact}
                  onChange={(e) => setFormContact(e.target.value)}
                  placeholder="+91 98450 XXXXX"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            {/* Optional Group Bill-Splitting Calculator */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formUseSplit}
                  onChange={(e) => setFormUseSplit(e.target.checked)}
                />
                <Users className="w-3.5 h-3.5 text-amber-700" />
                <span>Split a Group Expense (auto-compute per-person share)</span>
              </label>

              {formUseSplit && (
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Total Group Bill (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={formTotalBill}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormTotalBill(val);
                        const total = parseFloat(val) || 0;
                        const count = Math.max(2, parseInt(formParticipantCount, 10) || 2);
                        if (total > 0) {
                          setFormAmountGiven(String(Math.round((total / count) * 100) / 100));
                        }
                      }}
                      placeholder="e.g. 2400"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Split Between (People)
                    </label>
                    <input
                      type="number"
                      min="2"
                      max="100"
                      value={formParticipantCount}
                      onChange={(e) => {
                        const val = e.target.value;
                        setFormParticipantCount(val);
                        const total = parseFloat(formTotalBill) || 0;
                        const count = Math.max(2, parseInt(val, 10) || 2);
                        if (total > 0) {
                          setFormAmountGiven(String(Math.round((total / count) * 100) / 100));
                        }
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {formDirection === 'borrowed' ? 'Amount Borrowed (₹)' : 'Amount Given (₹)'}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formAmountGiven}
                    onChange={(e) => setFormAmountGiven(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
                  />
                  <AmountCalculator
                    currentAmount={formAmountGiven}
                    onApply={(val) => setFormAmountGiven(val)}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {formDirection === 'borrowed' ? 'Already Repaid (₹)' : 'Already Returned (₹)'}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={formAmountReturned}
                  onChange={(e) => setFormAmountReturned(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold text-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {formDirection === 'borrowed' ? 'Date Borrowed' : 'Date Given'}
                </label>
                <input
                  type="date"
                  value={formDateGiven}
                  onChange={(e) => setFormDateGiven(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {formDirection === 'borrowed' ? 'Target Repay Date' : 'Expected Return'}
                </label>
                <input
                  type="date"
                  value={formExpectedReturnDate}
                  onChange={(e) => setFormExpectedReturnDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            {/* Optional Account Balance Impact on Creation */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formAffectAccount}
                  onChange={(e) => setFormAffectAccount(e.target.checked)}
                />
                <span>
                  {formDirection === 'borrowed'
                    ? 'Credit borrowed amount to Bank / Cash account'
                    : 'Deduct money given from Bank / Cash account'}
                </span>
              </label>
              {formAffectAccount && (
                <select
                  value={formLinkedAccountId}
                  onChange={(e) => setFormLinkedAccountId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm"
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nickname || b.name} ({formatINR(b.currentBalance)})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
                <input
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="e.g. Short-term support or split"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Visibility</label>
                <select
                  value={formVisibility}
                  onChange={(e) => setFormVisibility(e.target.value as VisibilityScope)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
                >
                  <option value="family">Family Shared</option>
                  <option value="personal">Personal Only</option>
                </select>
              </div>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Password Verified Delete Modal */}
      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={(id, pw) => deleteMoneyGiven(id, pw)}
      />
    </div>
  );
};

