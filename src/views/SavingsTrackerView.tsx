import React, { useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { formatINR, calculateSavingsProgress } from '../utils/finance';
import { getISTDateString } from '../utils/dateIST';
import { SavingsGoal, VisibilityScope } from '../types/finance';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../components/AdminDeleteModal';
import { AmountCalculator } from '../components/AmountCalculator';
import { PiggyBank, Plus, Trash2, Edit2, History, Lock, ArrowDownLeft, ArrowUpRight } from 'lucide-react';

const INVESTMENT_TYPES = [
  'Emergency Fund',
  'Education',
  'Marriage',
  'Gold / Coins',
  'Fixed Deposit',
  'Recurring Deposit',
  'PPF',
  'Mutual Fund',
  'Goal',
] as const;

export const SavingsTrackerView: React.FC = () => {
  const { db, saveSavingsGoal, depositSavings, deleteSavingsGoal, isRecordVisible, activeMemberProfile, canSection } = useFinance();
  const canAddSavings = canSection('savings', 'add');
  const canEditSavings = canSection('savings', 'edit');
  const canDeleteSavings = canSection('savings', 'delete');
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [isNewGoalModal, setIsNewGoalModal] = useState(false);
  const [formInvestmentType, setFormInvestmentType] = useState<string>('Goal');
  const [formGoalCategory, setFormGoalCategory] = useState<'savings' | 'debt_repayment'>('savings');
  const [formLinkedLoanId, setFormLinkedLoanId] = useState<string>('');
  const [formGoldGrams, setFormGoldGrams] = useState<string>('');
  const [formVisibility, setFormVisibility] = useState<VisibilityScope>('family');
  const [depositModal, setDepositModal] = useState<SavingsGoal | null>(null);
  const [historyGoal, setHistoryGoal] = useState<SavingsGoal | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);

  const [entryType, setEntryType] = useState<'deposit' | 'withdrawal'>('deposit');
  const [depositAmount, setDepositAmount] = useState('');
  const [depositDate, setDepositDate] = useState(() => getISTDateString());
  const [depositBankId, setDepositBankId] = useState(db?.bankAccounts[0]?.id || 'acc-hdfc');
  const [deductFromAccount, setDeductFromAccount] = useState(false);
  const [depositNotes, setDepositNotes] = useState('');

  const goals = (db?.savingsGoals || []).filter((g) => isRecordVisible(g));
  const loans = db?.loans || [];
  const bankAccounts = db?.bankAccounts || [];
  const totalTarget = goals.reduce((sum, g) => sum + Number(g.targetAmount || 0), 0);
  const totalSaved = goals.reduce((sum, g) => sum + Number(g.currentAmount || 0), 0);
  const totalGoldGrams = goals.reduce((sum, g) => sum + Number(g.goldGrams || 0), 0);
  const overallPercentage = totalTarget > 0 ? Math.round((totalSaved / totalTarget) * 100) : 0;

  const openNewGoal = () => {
    setEditingGoal(null);
    setFormInvestmentType('Goal');
    setFormGoalCategory('savings');
    setFormLinkedLoanId('');
    setFormGoldGrams('');
    setFormVisibility('family');
    setIsNewGoalModal(true);
  };

  const openEditGoal = (goal: SavingsGoal) => {
    setIsNewGoalModal(false);
    setEditingGoal(goal);
    setFormInvestmentType(goal.investmentType || 'Goal');
    setFormGoalCategory(goal.goalCategory || 'savings');
    setFormLinkedLoanId(goal.linkedLoanId || '');
    setFormGoldGrams(goal.goldGrams ? String(goal.goldGrams) : '');
    setFormVisibility(goal.visibility || 'family');
  };

  const handleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depositModal) return;
    const added = parseFloat(depositAmount) || 0;
    if (added <= 0) return;

    const ok = await depositSavings(depositModal.id, {
      amount: added,
      date: depositDate,
      bankAccountId: depositBankId,
      deductFromAccount,
      entryType,
      notes: depositNotes || (entryType === 'withdrawal' ? 'Savings withdrawal' : 'Savings deposit'),
    });
    if (ok) {
      setDepositModal(null);
      setDepositAmount('');
      setDepositNotes('');
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Banner */}
      <div className="luxury-hero-emerald rounded-2xl p-4 sm:p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-[#D4AF37] uppercase tracking-wider">
              Future Security &amp; Gold
            </span>
            <h2 className="text-lg sm:text-xl font-extrabold font-display mt-0.5">Savings Tracker &amp; Goals</h2>
          </div>

          {canAddSavings && (
            <button
              type="button"
              onClick={openNewGoal}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] text-[#064E3B] font-bold rounded-xl shadow hover:bg-[#c59f2c] active:scale-95 transition text-xs whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              <span>New Savings Goal</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3 sm:gap-6 mt-4 pt-3 border-t border-white/15">
          <div>
            <p className="text-[11px] text-emerald-200 uppercase tracking-wider font-bold">
              Total Target
            </p>
            <p className="text-base sm:text-2xl font-extrabold mt-0.5 tabular-nums">
              {formatINR(totalTarget)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-emerald-200 uppercase tracking-wider font-bold">
              Amount Saved
            </p>
            <p className="text-base sm:text-2xl font-extrabold text-emerald-300 mt-0.5 tabular-nums">
              {formatINR(totalSaved)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-emerald-200 uppercase tracking-wider font-bold">
              {totalGoldGrams > 0 ? 'Overall / Gold' : 'Overall Progress'}
            </p>
            <p className="text-base sm:text-2xl font-extrabold text-[#D4AF37] mt-0.5 tabular-nums">
              {overallPercentage}%
              {totalGoldGrams > 0 ? ` · ${totalGoldGrams.toFixed(2)}g` : ''}
            </p>
          </div>
        </div>
      </div>

      {/* Goals Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {goals.map((goal) => {
          const { percentage, remaining } = calculateSavingsProgress(
            goal.currentAmount,
            goal.targetAmount
          );

          return (
            <div
              key={goal.id}
              className="rounded-2xl aurora-glass-card aurora-interactive p-5 shadow-2xs transition flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 rounded-xl bg-teal-100 text-teal-700">
                      <PiggyBank className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="font-extrabold text-slate-800 text-base">{goal.name}</h3>
                        {goal.visibility === 'personal' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                            <Lock className="w-2.5 h-2.5" /> Private
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        {goal.goalCategory === 'debt_repayment' ? 'Debt Payoff Goal' : goal.investmentType || 'Goal'}
                        {Number(goal.goldGrams || 0) > 0 ? ` · ${goal.goldGrams} g` : ''} · Target:{' '}
                        {goal.targetDate}
                      </p>
                      {goal.goalCategory === 'debt_repayment' && goal.linkedLoanId && (
                        <p className="text-[11px] font-semibold text-rose-700 mt-0.5">
                          Linked Loan: {loans.find((l) => l.id === goal.linkedLoanId)?.name || 'Loan'}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setHistoryGoal(goal)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-[#047857] hover:bg-emerald-50"
                      title="View deposit history"
                    >
                      <History className="w-4 h-4" />
                    </button>
                    {canEditSavings && (
                      <button
                        type="button"
                        onClick={() => openEditGoal(goal)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#064E3B] hover:bg-emerald-50"
                        title={`Edit goal ${goal.name}`}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                    )}
                    {canDeleteSavings && (
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            id: goal.id,
                            entityType: 'Savings Goal',
                            recordName: goal.name,
                            amount: goal.currentAmount,
                          })
                        }
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                        title={`Delete goal ${goal.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-4 flex items-baseline justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      Saved
                    </span>
                    <p className="text-xl font-black text-emerald-600">
                      {formatINR(goal.currentAmount)}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                      Target
                    </span>
                    <p className="text-sm font-bold text-slate-700">
                      {formatINR(goal.targetAmount)}
                    </p>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="mt-3">
                  <div className="flex justify-between text-xs font-bold text-slate-600 mb-1">
                    <span>{percentage}% Achieved</span>
                    <span className="text-slate-400">{formatINR(remaining)} to go</span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full aurora-bar-animate transition-all duration-500 ${
                        percentage >= 100
                          ? 'bg-gradient-to-r from-[#047857] to-[#10B981]'
                          : 'bg-gradient-to-r from-[#0D9488] to-[#2563EB]'
                      }`}
                      style={{ width: `${Math.min(100, percentage)}%` }}
                    />
                  </div>
                </div>

                {goal.notes && (
                  <p className="mt-3 text-xs text-slate-500 italic bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                    "{goal.notes}"
                  </p>
                )}
              </div>

              {/* Actions: Deposit / Withdraw / History */}
              <div className="mt-4 pt-3 border-t border-[#E5E7EB] flex flex-wrap items-center gap-2">
                {canAddSavings && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setDepositModal(goal);
                        setEntryType('deposit');
                        setDepositAmount('');
                        setDepositDate(getISTDateString());
                        setDepositBankId(goal.bankAccountId || bankAccounts[0]?.id || 'acc-hdfc');
                        setDeductFromAccount(false);
                      }}
                      className="flex-1 flex items-center justify-center gap-1 py-2 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#064E3B] text-xs font-bold transition whitespace-nowrap"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" /> Deposit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDepositModal(goal);
                        setEntryType('withdrawal');
                        setDepositAmount('');
                        setDepositDate(getISTDateString());
                        setDepositBankId(goal.bankAccountId || bankAccounts[0]?.id || 'acc-hdfc');
                        setDeductFromAccount(true);
                      }}
                      disabled={Number(goal.currentAmount || 0) <= 0}
                      className="flex items-center justify-center gap-1 py-2 px-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold transition disabled:opacity-40 whitespace-nowrap"
                    >
                      <ArrowDownLeft className="w-3.5 h-3.5" /> Withdraw
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setHistoryGoal(goal)}
                  className="py-2 px-2.5 rounded-xl border border-[#E5E7EB] hover:bg-[#FBF9F5] text-xs font-bold text-[#064E3B] transition whitespace-nowrap"
                >
                  History ({goal.depositHistory?.length || 0})
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Deposit / Withdraw Modal (ResponsiveModal) */}
      {depositModal && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => setDepositModal(null)}
          maxWidthClass="max-w-sm"
          headerBgClass={entryType === 'withdrawal' ? 'bg-amber-50/70' : 'bg-teal-50/70'}
          title={
            entryType === 'withdrawal'
              ? `Withdraw from ${depositModal.name}`
              : `Deposit into ${depositModal.name}`
          }
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDepositModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="savings-deposit-form"
                className={`px-5 py-2 rounded-xl text-xs font-bold text-white ${
                  entryType === 'withdrawal'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-teal-600 hover:bg-teal-700'
                }`}
              >
                {entryType === 'withdrawal' ? 'Confirm Withdrawal' : 'Confirm Deposit'}
              </button>
            </div>
          }
        >
          <form id="savings-deposit-form" onSubmit={handleDeposit} className="space-y-4">
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setEntryType('deposit')}
                className={`py-1.5 rounded-lg transition ${
                  entryType === 'deposit' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                Add Deposit (+)
              </button>
              <button
                type="button"
                onClick={() => setEntryType('withdrawal')}
                className={`py-1.5 rounded-lg transition ${
                  entryType === 'withdrawal' ? 'bg-white text-amber-800 shadow-xs' : 'text-slate-600'
                }`}
              >
                Withdraw (-)
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {entryType === 'withdrawal' ? 'Withdraw Amount (₹)' : 'Deposit Amount (₹)'}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.01"
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                    placeholder="e.g. 5000"
                    required
                    autoFocus
                    className={`w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold ${
                      entryType === 'withdrawal' ? 'text-amber-700' : 'text-emerald-600'
                    }`}
                  />
                  <AmountCalculator
                    currentAmount={depositAmount}
                    onApply={(val) => setDepositAmount(val)}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Date</label>
                <input
                  type="date"
                  value={depositDate}
                  onChange={(e) => setDepositDate(e.target.value)}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={deductFromAccount}
                onChange={(e) => setDeductFromAccount(e.target.checked)}
              />
              <span>
                {entryType === 'withdrawal'
                  ? 'Credit withdrawn amount into Bank / Cash account'
                  : 'Deduct transfer from Bank / Cash account'}
              </span>
            </label>

            {deductFromAccount && (
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  {entryType === 'withdrawal' ? 'Credit To Account' : 'Transfer From Account'}
                </label>
                <select
                  value={depositBankId}
                  onChange={(e) => setDepositBankId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({formatINR(b.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
              <input
                type="text"
                value={depositNotes}
                onChange={(e) => setDepositNotes(e.target.value)}
                placeholder={
                  entryType === 'withdrawal' ? 'e.g. Emergency withdrawal' : 'e.g. Monthly SIP contribution'
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Deposit History Modal */}
      {historyGoal && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => setHistoryGoal(null)}
          maxWidthClass="max-w-lg"
          headerBgClass="bg-slate-50"
          title={`Deposit History — ${historyGoal.name}`}
          subtitle={`${historyGoal.depositHistory?.length || 0} recorded entries`}
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setHistoryGoal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
          }
        >
          {!historyGoal.depositHistory || historyGoal.depositHistory.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No individual deposits logged under this goal yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {historyGoal.depositHistory.map((dep) => {
                const bank = bankAccounts.find((b) => b.id === dep.bankAccountId);
                const isWithdrawal = dep.entryType === 'withdrawal';
                return (
                  <div key={dep.id} className="p-3 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-slate-800">
                        {dep.notes || (isWithdrawal ? 'Savings withdrawal' : 'Savings deposit')}
                      </p>
                      <p className="text-slate-500">
                        {dep.date}
                        {dep.deductFromAccount && bank
                          ? isWithdrawal
                            ? ` • Credited ${bank.name}`
                            : ` • Debited ${bank.name}`
                          : ''}
                      </p>
                    </div>
                    <strong className={`text-sm ${isWithdrawal ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {isWithdrawal ? '-' : '+'}
                      {formatINR(dep.amount)}
                    </strong>
                  </div>
                );
              })}
            </div>
          )}
        </ResponsiveModal>
      )}

      {/* Add / Edit Goal Modal */}
      {(isNewGoalModal || editingGoal) && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => {
            setIsNewGoalModal(false);
            setEditingGoal(null);
          }}
          maxWidthClass="max-w-md"
          headerBgClass="bg-teal-50/70"
          title={editingGoal ? `Edit ${editingGoal.name}` : 'New Savings Goal'}
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsNewGoalModal(false);
                  setEditingGoal(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="savings-goal-form"
                className="px-5 py-2 rounded-xl bg-teal-600 text-xs font-bold text-white hover:bg-teal-700"
              >
                Save Goal
              </button>
            </div>
          }
        >
          <form
            id="savings-goal-form"
            key={editingGoal?.id || 'new-goal'}
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.target as HTMLFormElement & {
                goalName: HTMLInputElement;
                targetAmount: HTMLInputElement;
                currentAmount: HTMLInputElement;
                startDate: HTMLInputElement;
                targetDate: HTMLInputElement;
                notes: HTMLInputElement;
              };
              const parsedGrams =
                formInvestmentType === 'Gold / Coins' && Number(formGoldGrams) > 0
                  ? Number(formGoldGrams)
                  : undefined;
              const ok = await saveSavingsGoal({
                id: editingGoal?.id,
                name: form.goalName.value,
                investmentType: formInvestmentType,
                goalCategory: formGoalCategory,
                linkedLoanId:
                  formGoalCategory === 'debt_repayment' && formLinkedLoanId
                    ? formLinkedLoanId
                    : undefined,
                goldGrams: parsedGrams,
                targetAmount: parseFloat(form.targetAmount.value) || 0,
                currentAmount: parseFloat(form.currentAmount.value) || 0,
                startDate: form.startDate.value,
                targetDate: form.targetDate.value,
                notes: form.notes.value,
                visibility: formVisibility,
                ownerMemberId:
                  formVisibility === 'personal'
                    ? editingGoal?.ownerMemberId || activeMemberProfile?.id || 'default'
                    : undefined,
              });
              if (ok) {
                setIsNewGoalModal(false);
                setEditingGoal(null);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Goal Name</label>
              <input
                name="goalName"
                defaultValue={editingGoal?.name || ''}
                placeholder="e.g. Higher Education Fund or Prepay Home Loan"
                required
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Goal Category</label>
                <select
                  value={formGoalCategory}
                  onChange={(e) =>
                    setFormGoalCategory(e.target.value as 'savings' | 'debt_repayment')
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
                >
                  <option value="savings">Savings &amp; Investment</option>
                  <option value="debt_repayment">Debt Payoff Reserve</option>
                </select>
              </div>
              {formGoalCategory === 'debt_repayment' ? (
                <div>
                  <label className="block text-xs font-bold text-rose-700 mb-1">
                    Linked Loan (Optional)
                  </label>
                  <select
                    value={formLinkedLoanId}
                    onChange={(e) => setFormLinkedLoanId(e.target.value)}
                    className="w-full rounded-xl border border-rose-300 bg-rose-50/40 px-3 py-2 text-sm"
                  >
                    <option value="">-- Select Loan --</option>
                    {loans.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({formatINR(l.remainingBalance)})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Investment Type
                  </label>
                  <select
                    value={formInvestmentType}
                    onChange={(e) => setFormInvestmentType(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold"
                  >
                    {INVESTMENT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {formGoalCategory === 'savings' && formInvestmentType === 'Gold / Coins' && (
                <div>
                  <label className="block text-xs font-bold text-amber-700 mb-1">
                    Gold Weight (grams)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formGoldGrams}
                    onChange={(e) => setFormGoldGrams(e.target.value)}
                    placeholder="e.g. 10.5"
                    className="w-full rounded-xl border border-amber-300 bg-amber-50/40 px-3.5 py-2 text-sm font-bold text-amber-800"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Target Amount (₹)
                </label>
                <input
                  name="targetAmount"
                  type="number"
                  defaultValue={editingGoal?.targetAmount || ''}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Current Saved (₹)
                </label>
                <input
                  name="currentAmount"
                  type="number"
                  defaultValue={editingGoal?.currentAmount || 0}
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold text-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Start Date</label>
                <input
                  name="startDate"
                  type="date"
                  defaultValue={editingGoal?.startDate || getISTDateString()}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Target Date</label>
                <input
                  name="targetDate"
                  type="date"
                  defaultValue={editingGoal?.targetDate || ''}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
                <input
                  name="notes"
                  defaultValue={editingGoal?.notes || ''}
                  placeholder="e.g. Regular monthly SIP, FD, or gold"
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
        onConfirmDelete={(id, pw) => deleteSavingsGoal(id, pw)}
      />
    </div>
  );
};
