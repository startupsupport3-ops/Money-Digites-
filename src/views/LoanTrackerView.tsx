import React, { useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { formatINR, calculateLoanProgress } from '../utils/finance';
import { getISTDateString } from '../utils/dateIST';
import { LoanRecord, VisibilityScope } from '../types/finance';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../components/AdminDeleteModal';
import { AmountCalculator } from '../components/AmountCalculator';
import {
  Landmark,
  Plus,
  Trash2,
  Edit2,
  CreditCard,
  History,
  Lock,
} from 'lucide-react';

export const LoanTrackerView: React.FC = () => {
  const { db, saveLoan, payLoanEMI, deleteLoan, isRecordVisible, activeMemberProfile, canSection } = useFinance();
  const canAddLoan = canSection('loans', 'add');
  const canEditLoan = canSection('loans', 'edit');
  const canDeleteLoan = canSection('loans', 'delete');
  const [editingLoan, setEditingLoan] = useState<LoanRecord | null>(null);
  const [isNewLoanModal, setIsNewLoanModal] = useState(false);
  const [payEmiModal, setPayEmiModal] = useState<LoanRecord | null>(null);
  const [historyLoan, setHistoryLoan] = useState<LoanRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);

  const [emiAmount, setEmiAmount] = useState('');
  const [emiDate, setEmiDate] = useState(() => getISTDateString());
  const [bankAccountId, setBankAccountId] = useState(db?.bankAccounts[0]?.id || 'acc-canara');
  const [paymentNotes, setPaymentNotes] = useState('');

  const loans = (db?.loans || []).filter((l) => isRecordVisible(l));
  const bankAccounts = db?.bankAccounts || [];
  const totalOriginal = loans.reduce((sum, l) => sum + Number(l.originalAmount || 0), 0);
  const totalPaid = loans.reduce((sum, l) => sum + Number(l.amountPaid || 0), 0);
  const totalRemaining = loans.reduce((sum, l) => sum + Number(l.remainingBalance || 0), 0);

  const handlePayEMI = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payEmiModal) return;
    const amt = parseFloat(emiAmount) || payEmiModal.emiAmount;
    const ok = await payLoanEMI(
      payEmiModal.id,
      amt,
      bankAccountId,
      paymentNotes || 'EMI Payment',
      emiDate
    );
    if (ok) {
      setPayEmiModal(null);
      setEmiAmount('');
      setPaymentNotes('');
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Banner */}
      <div className="luxury-hero-emerald rounded-2xl p-4 sm:p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-[#D4AF37] uppercase tracking-wider">
              Liabilities &amp; EMIs
            </span>
            <h2 className="text-lg sm:text-xl font-extrabold font-display mt-0.5">Loan Tracker &amp; Debt Reductions</h2>
          </div>

          {canAddLoan && (
            <button
              type="button"
              onClick={() => setIsNewLoanModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] text-[#064E3B] font-bold rounded-xl shadow hover:bg-[#c59f2c] active:scale-95 transition text-xs"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              <span>Add Loan</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3 sm:gap-6 mt-4 pt-3 border-t border-white/15">
          <div>
            <p className="text-[11px] text-emerald-200 uppercase tracking-wider font-bold">
              Original Principal
            </p>
            <p className="text-base sm:text-2xl font-extrabold mt-0.5 tabular-nums">{formatINR(totalOriginal)}</p>
          </div>
          <div>
            <p className="text-[11px] text-emerald-200 uppercase tracking-wider font-bold">
              Total Principal Paid
            </p>
            <p className="text-base sm:text-2xl font-extrabold text-emerald-300 mt-0.5 tabular-nums">
              {formatINR(totalPaid)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-emerald-200 uppercase tracking-wider font-bold">
              Remaining Balance
            </p>
            <p className="text-base sm:text-2xl font-extrabold text-[#D4AF37] mt-0.5 tabular-nums">
              {formatINR(totalRemaining)}
            </p>
          </div>
        </div>
      </div>

      {/* Loan Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {loans.map((loan) => {
          const { percentagePaid, remainingBalance } = calculateLoanProgress(
            loan.originalAmount,
            loan.amountPaid
          );

          return (
            <div
              key={loan.id}
              className="rounded-2xl aurora-glass-card aurora-interactive p-5 shadow-2xs transition flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-rose-100 text-rose-700">
                      <Landmark className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-extrabold text-slate-800 text-base">{loan.name}</h3>
                        {loan.visibility === 'personal' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                            <Lock className="w-2.5 h-2.5" /> Private
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400">
                        Lender: <strong className="text-slate-700">{loan.lender}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setHistoryLoan(loan)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-[#047857] hover:bg-emerald-50"
                      title="View EMI payment history"
                    >
                      <History className="w-4 h-4" />
                    </button>
                    {canEditLoan && (
                      <button
                        type="button"
                        onClick={() => setEditingLoan(loan)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#064E3B] hover:bg-emerald-50"
                        title={`Edit loan ${loan.name}`}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                    )}
                    {canDeleteLoan && (
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            id: loan.id,
                            entityType: 'Loan Record',
                            recordName: `${loan.name} (${loan.lender})`,
                            amount: remainingBalance,
                            balanceImpactNote:
                              loan.paymentHistory?.length > 0
                                ? 'Deleting automatically reverses recorded EMI debits back into their linked accounts.'
                                : undefined,
                          })
                        }
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                        title={`Delete loan ${loan.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Metrics */}
                <div className="grid grid-cols-2 gap-3 mt-4 p-3 bg-slate-50 rounded-xl border border-slate-100">
                  <div>
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      EMI Amount
                    </span>
                    <p className="text-lg font-black text-rose-600">
                      {formatINR(loan.emiAmount)}
                    </p>
                    <span className="text-[10px] text-slate-500">
                      Due: {loan.paymentDueDate}th of month
                    </span>
                  </div>
                  <div>
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      Remaining
                    </span>
                    <p className="text-lg font-black text-slate-800">
                      {formatINR(remainingBalance)}
                    </p>
                    <span className="text-[10px] text-slate-500">
                      Interest: {loan.interestRate}%
                    </span>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="mt-4">
                  <div className="flex justify-between text-xs font-bold text-slate-600 mb-1">
                    <span>{percentagePaid}% Repaid</span>
                    <span className="text-slate-400">Paid {formatINR(loan.amountPaid)}</span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#047857] to-[#0D9488] rounded-full aurora-bar-animate transition-all duration-500"
                      style={{ width: `${percentagePaid}%` }}
                    />
                  </div>
                </div>

                {remainingBalance > 0 && Number(loan.emiAmount || 0) > 0 && (() => {
                  const monthlyRate = Number(loan.interestRate || 0) / 1200;
                  const monthlyInterest = remainingBalance * monthlyRate;
                  const emiPrincipalPortion = Number(loan.emiAmount || 0) - monthlyInterest;
                  const emiTooSmall = monthlyRate > 0 && emiPrincipalPortion <= 0;
                  const approxEmis = emiTooSmall
                    ? null
                    : Math.max(1, Math.ceil(remainingBalance / Math.max(1, emiPrincipalPortion)));
                  const approxInterest =
                    approxEmis && monthlyRate > 0
                      ? Math.max(0, Math.round(approxEmis * Number(loan.emiAmount || 0) - remainingBalance))
                      : 0;
                  return (
                    <div className="mt-3 rounded-xl bg-rose-50/60 border border-rose-100 px-3 py-2 text-[11px] text-rose-900 flex flex-wrap items-center justify-between gap-2">
                      {emiTooSmall ? (
                        <span>EMI is below monthly interest — increase EMI to reduce principal.</span>
                      ) : (
                        <>
                          <span>
                            Est. Payoff: <strong>~{approxEmis} EMIs</strong>
                          </span>
                          {approxInterest > 0 && (
                            <span>
                              Est. Interest: <strong>{formatINR(approxInterest)}</strong>
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  );
                })()}

                {loan.notes && (
                  <p className="mt-3 text-xs text-slate-500 italic bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                    "{loan.notes}"
                  </p>
                )}
              </div>

              {/* Pay EMI Button */}
              <div className="mt-5 pt-3 border-t border-[#E5E7EB] flex items-center gap-2">
                {canAddLoan && (
                  <button
                    type="button"
                    onClick={() => {
                      setPayEmiModal(loan);
                      setEmiAmount(loan.emiAmount.toString());
                      setEmiDate(getISTDateString());
                    }}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#047857] hover:bg-[#064E3B] text-white text-xs font-bold transition tabular-nums"
                  >
                    <CreditCard className="w-3.5 h-3.5" /> Pay EMI ({formatINR(loan.emiAmount)})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setHistoryLoan(loan)}
                  className="py-2 px-3 rounded-xl border border-[#E5E7EB] hover:bg-[#FBF9F5] text-xs font-bold text-[#064E3B] transition"
                >
                  History ({loan.paymentHistory?.length || 0})
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Pay EMI Modal (ResponsiveModal) */}
      {payEmiModal && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => setPayEmiModal(null)}
          maxWidthClass="max-w-sm"
          headerBgClass="bg-rose-50/70"
          title={`Pay EMI: ${payEmiModal.name}`}
          subtitle="Automatically deducts selected Bank / Cash account"
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayEmiModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="pay-emi-form"
                className="px-5 py-2 rounded-xl bg-rose-600 text-xs font-bold text-white hover:bg-rose-700"
              >
                Confirm Payment
              </button>
            </div>
          }
        >
          <form id="pay-emi-form" onSubmit={handlePayEMI} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  EMI Amount (₹)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.01"
                    value={emiAmount}
                    onChange={(e) => setEmiAmount(e.target.value)}
                    required
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-rose-600"
                  />
                  <AmountCalculator
                    currentAmount={emiAmount}
                    onApply={(val) => setEmiAmount(val)}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Payment Date</label>
                <input
                  type="date"
                  value={emiDate}
                  onChange={(e) => setEmiDate(e.target.value)}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Debited From Account
              </label>
              <select
                value={bankAccountId}
                onChange={(e) => setBankAccountId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              >
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} (Bal: {formatINR(b.currentBalance)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Payment Notes</label>
              <input
                type="text"
                value={paymentNotes}
                onChange={(e) => setPaymentNotes(e.target.value)}
                placeholder="e.g. Paid online auto-debit"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Loan EMI Payment History Modal */}
      {historyLoan && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => setHistoryLoan(null)}
          maxWidthClass="max-w-lg"
          headerBgClass="bg-slate-50"
          title={`EMI History — ${historyLoan.name}`}
          subtitle={`${historyLoan.paymentHistory?.length || 0} recorded payments`}
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setHistoryLoan(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
          }
        >
          {!historyLoan.paymentHistory || historyLoan.paymentHistory.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No EMI payments recorded under this loan yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {historyLoan.paymentHistory.map((lp) => {
                const bank = bankAccounts.find((b) => b.id === lp.bankAccountId);
                return (
                  <div key={lp.id} className="p-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-slate-800">{lp.notes || 'EMI Payment'}</p>
                      <p className="text-slate-500">
                        {lp.date} {bank ? `• ${bank.name}` : ''}
                      </p>
                    </div>
                    <strong className="text-sm text-emerald-700">{formatINR(lp.amount)}</strong>
                  </div>
                );
              })}
            </div>
          )}
        </ResponsiveModal>
      )}

      {/* Add / Edit Loan Modal */}
      {(isNewLoanModal || editingLoan) && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => {
            setIsNewLoanModal(false);
            setEditingLoan(null);
          }}
          maxWidthClass="max-w-md"
          headerBgClass="bg-rose-50/70"
          title={editingLoan ? `Edit ${editingLoan.name}` : 'New Loan Record'}
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsNewLoanModal(false);
                  setEditingLoan(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="loan-form"
                className="px-5 py-2 rounded-xl bg-rose-600 text-xs font-bold text-white hover:bg-rose-700"
              >
                Save Loan
              </button>
            </div>
          }
        >
          <form
            id="loan-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.target as any;
              const visibility = (form.loanVisibility?.value || 'family') as VisibilityScope;
              const ok = await saveLoan({
                id: editingLoan?.id,
                name: form.loanName.value,
                lender: form.lender.value,
                originalAmount: parseFloat(form.originalAmount.value) || 0,
                interestRate: parseFloat(form.interestRate.value) || 0,
                emiAmount: parseFloat(form.emiAmount.value) || 0,
                paymentDueDate: parseInt(form.paymentDueDate.value, 10) || 5,
                startDate: form.startDate.value,
                amountPaid: parseFloat(form.amountPaid.value) || 0,
                notes: form.notes.value,
                visibility,
                ownerMemberId:
                  visibility === 'personal'
                    ? editingLoan?.ownerMemberId || activeMemberProfile?.id || 'default'
                    : undefined,
              });
              if (ok) {
                setIsNewLoanModal(false);
                setEditingLoan(null);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Loan Name</label>
              <input
                name="loanName"
                defaultValue={editingLoan?.name || ''}
                placeholder="e.g. Home Renovation Loan"
                required
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Lender / Bank</label>
              <input
                name="lender"
                defaultValue={editingLoan?.lender || ''}
                placeholder="e.g. Canara Bank"
                required
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Original Amount (₹)
                </label>
                <input
                  name="originalAmount"
                  type="number"
                  defaultValue={editingLoan?.originalAmount || ''}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Amount Paid So Far (₹)
                </label>
                <input
                  name="amountPaid"
                  type="number"
                  defaultValue={editingLoan?.amountPaid || 0}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold text-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  EMI Amount (₹)
                </label>
                <input
                  name="emiAmount"
                  type="number"
                  defaultValue={editingLoan?.emiAmount || ''}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold text-rose-600"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Payment Due Day
                </label>
                <input
                  name="paymentDueDate"
                  type="number"
                  min="1"
                  max="31"
                  defaultValue={editingLoan?.paymentDueDate || 5}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Interest Rate (%)
                </label>
                <input
                  name="interestRate"
                  type="number"
                  step="0.01"
                  defaultValue={editingLoan?.interestRate || 8.5}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Start Date</label>
                <input
                  name="startDate"
                  type="date"
                  defaultValue={editingLoan?.startDate || getISTDateString()}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
              <input
                name="notes"
                defaultValue={editingLoan?.notes || ''}
                placeholder="Loan account number or special notes"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Visibility</label>
              <select
                name="loanVisibility"
                defaultValue={editingLoan?.visibility || 'family'}
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm"
              >
                <option value="family">Family Shared</option>
                <option value="personal">Personal Only</option>
              </select>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Password Verified Delete Modal */}
      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={(id, pw) => deleteLoan(id, pw)}
      />
    </div>
  );
};
