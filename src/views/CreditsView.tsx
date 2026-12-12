import React, { useMemo, useRef, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { formatINR } from '../utils/finance';
import { formatISTDateLabel, formatISTMonthLabel, getISTDateString } from '../utils/dateIST';
import { INCOME_SOURCE_OPTIONS } from '../utils/expenseHelpers';
import { IncomeRecord, VisibilityScope } from '../types/finance';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../components/AdminDeleteModal';
import { AmountCalculator } from '../components/AmountCalculator';
import {
  Wallet,
  Plus,
  Calendar,
  Building2,
  Trash2,
  Edit2,
  Search,
  X,
  TrendingUp,
  CheckCircle2,
  Clock,
  Lock,
  Users,
} from 'lucide-react';

interface CreditsViewProps {
  onOpenQuickAdd: (tab?: 'income') => void;
}

export const CreditsView: React.FC<CreditsViewProps> = ({ onOpenQuickAdd }) => {
  const {
    db,
    selectedMonth,
    selectedDate,
    setSelectedDate,
    saveIncome,
    deleteIncome,
    isRecordVisible,
    activeMemberProfile,
    canSection,
  } = useFinance();

  const canAdd = canSection('income', 'add');
  const canEdit = canSection('income', 'edit');
  const canDelete = canSection('income', 'delete');

  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'received' | 'expected'>('all');
  const [periodFilter, setPeriodFilter] = useState<'month' | 'date'>(
    selectedDate ? 'date' : 'month'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [editingIncome, setEditingIncome] = useState<IncomeRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);
  const togglingIdsRef = useRef<Set<string>>(new Set());

  const incomes = useMemo(
    () => (db?.incomes || []).filter((inc) => isRecordVisible(inc)),
    [db?.incomes, isRecordVisible]
  );
  const bankAccounts = db?.bankAccounts || [];
  const familyMembers = db?.settings.familyMembers || [];
  const activeDailyDate = selectedDate || getISTDateString();

  const sourceOptions = useMemo(() => {
    const set = new Set<string>(INCOME_SOURCE_OPTIONS);
    for (const inc of incomes) {
      if (inc.source) set.add(inc.source);
    }
    return Array.from(set);
  }, [incomes]);

  const filteredIncomes = useMemo(() => {
    return incomes
      .filter((i) => {
        const matchesPeriod =
          periodFilter === 'date'
            ? i.date === activeDailyDate
            : !selectedMonth || i.date?.startsWith(selectedMonth);
        const matchesSource = sourceFilter === 'all' || i.source === sourceFilter;
        const incStatus = i.incomeStatus === 'expected' ? 'expected' : 'received';
        const matchesStatus = statusFilter === 'all' || incStatus === statusFilter;
        const matchesSearch =
          !searchQuery ||
          i.source?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          i.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
          i.receivedBy?.toLowerCase().includes(searchQuery.toLowerCase());
        return matchesPeriod && matchesSource && matchesStatus && matchesSearch;
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [incomes, periodFilter, activeDailyDate, selectedMonth, sourceFilter, statusFilter, searchQuery]);

  const totalReceived = filteredIncomes
    .filter((i) => i.incomeStatus !== 'expected')
    .reduce((sum, i) => sum + Number(i.amount || 0), 0);
  const totalExpected = filteredIncomes
    .filter((i) => i.incomeStatus === 'expected')
    .reduce((sum, i) => sum + Number(i.amount || 0), 0);

  const handleToggleIncomeStatus = async (income: IncomeRecord) => {
    if (togglingIdsRef.current.has(income.id)) return;
    togglingIdsRef.current.add(income.id);
    try {
      const nextStatus: 'received' | 'expected' =
        income.incomeStatus === 'expected' ? 'received' : 'expected';
      await saveIncome({
        ...income,
        incomeStatus: nextStatus,
      });
    } finally {
      togglingIdsRef.current.delete(income.id);
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Overview Top Card */}
      <div className="luxury-hero-emerald rounded-2xl p-4 sm:p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-[#F5E1A4] uppercase tracking-wider">
              Family Earnings ·{' '}
              {periodFilter === 'date'
                ? formatISTDateLabel(activeDailyDate)
                : formatISTMonthLabel(selectedMonth, 'long')}
            </span>
            <h2 className="text-lg sm:text-xl font-black font-display mt-0.5">Credits &amp; Family Income</h2>
          </div>

          {canAdd && (
            <button
              type="button"
              onClick={() => onOpenQuickAdd('income')}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] text-[#064E3B] font-extrabold rounded-xl shadow hover:bg-[#e0be53] active:scale-95 transition text-xs"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              <span>Add Income Credit</span>
            </button>
          )}
        </div>

        <div className="mt-4 pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-baseline gap-6">
            <div>
              <p className="text-xs text-emerald-200 font-bold uppercase tracking-wider">
                {periodFilter === 'date'
                  ? `Received on ${activeDailyDate}`
                  : `Received Income (${selectedMonth})`}
              </p>
              <p className="text-2xl sm:text-3xl font-extrabold font-display mt-0.5 tabular-nums">
                {formatINR(totalReceived)}
              </p>
            </div>
            {totalExpected > 0 && (
              <div>
                <p className="text-xs text-[#F5E1A4] font-bold uppercase tracking-wider">
                  Expected (Planned)
                </p>
                <p className="text-lg sm:text-xl font-bold text-[#F5E1A4] mt-0.5 tabular-nums">
                  {formatINR(totalExpected)}
                </p>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 bg-white/10 border border-white/15 px-3 py-1.5 rounded-xl text-xs font-semibold tabular-nums">
            <TrendingUp className="w-4 h-4 text-[#D4AF37]" />
            <span>{filteredIncomes.length} Entries</span>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="rounded-2xl aurora-glass-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex bg-[#EBF5F0] p-1 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setPeriodFilter('month')}
              className={`px-3 py-1.5 rounded-lg transition ${
                periodFilter === 'month' ? 'bg-white text-[#064E3B] shadow-xs' : 'text-[#064E3B]/70'
              }`}
            >
              Entire Month ({selectedMonth})
            </button>
            <button
              type="button"
              onClick={() => {
                setPeriodFilter('date');
                if (!selectedDate) setSelectedDate(getISTDateString());
              }}
              className={`px-3 py-1.5 rounded-lg transition ${
                periodFilter === 'date' ? 'bg-white text-[#047857] shadow-xs' : 'text-[#064E3B]/70'
              }`}
            >
              Specific Date ({activeDailyDate})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {periodFilter === 'date' && (
              <input
                type="date"
                value={activeDailyDate}
                onChange={(e) => setSelectedDate(e.target.value || null)}
                className="rounded-xl border border-[#E5E7EB] px-3 py-1.5 text-xs font-semibold focus:outline-none"
              />
            )}
            <div className="flex bg-[#EBF5F0] p-1 rounded-xl text-xs font-bold">
              {(['all', 'received', 'expected'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-lg transition capitalize ${
                    statusFilter === st ? 'bg-white text-[#047857] shadow-xs' : 'text-[#064E3B]/70'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 justify-between">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search income by source, member, notes..."
              className="w-full pl-9 pr-8 py-2 rounded-xl border border-[#E5E7EB] text-xs sm:text-sm focus:border-[#047857] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="rounded-xl border border-[#E5E7EB] px-3 py-2 text-xs sm:text-sm font-medium focus:border-[#047857] focus:outline-none bg-[#FBF9F5]"
          >
            <option value="all">All Income Sources</option>
            {sourceOptions.map((src) => (
              <option key={src} value={src}>
                {src}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Incomes List */}
      <div className="rounded-2xl aurora-glass-card overflow-hidden">
        {filteredIncomes.length === 0 ? (
          <div className="p-12 text-center text-slate-400">
            <Wallet className="w-12 h-12 mx-auto mb-2 opacity-30 text-slate-400" />
            <p className="font-semibold text-slate-700 text-sm">No income credits recorded</p>
            <p className="text-xs text-slate-400 mt-1">
              Add a new family income or salary credit for this selection.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredIncomes.map((income) => {
              const bank = bankAccounts.find((b) => b.id === income.bankAccountId);
              const isExpected = income.incomeStatus === 'expected';

              return (
                <div
                  key={income.id}
                  className="p-4 hover:bg-slate-50/80 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                        isExpected ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      <Wallet className="w-5 h-5" />
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-bold text-slate-800 text-sm sm:text-base">
                          {income.source}
                        </h4>
                        <span className="text-[11px] font-medium text-slate-500">
                          · {income.category || 'Income'}
                          {income.paymentMethod ? ` · ${income.paymentMethod}` : ''}
                          {income.isRecurring ? ' · Recurring' : ''}
                        </span>
                        {income.visibility === 'personal' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                            <Lock className="w-2.5 h-2.5" /> Private
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-500 mt-0.5">{income.description}</p>

                      <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] text-slate-400">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" />
                          {income.date}
                        </span>
                        {bank && (
                          <span className="flex items-center gap-1">
                            <Building2 className="w-3.5 h-3.5" />
                            {bank.nickname || bank.name}
                          </span>
                        )}
                        {income.receivedBy && <span>· By {income.receivedBy}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                    <div className="text-left sm:text-right">
                      <p
                        className={`text-base sm:text-lg font-black tabular-nums ${
                          isExpected ? 'text-amber-700' : 'text-emerald-600'
                        }`}
                      >
                        +{formatINR(income.amount)}
                      </p>
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => canEdit && void handleToggleIncomeStatus(income)}
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold transition ${
                          isExpected
                            ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                            : 'bg-[#EBF5F0] text-[#047857] hover:bg-emerald-200'
                        } ${!canEdit ? 'cursor-default' : ''}`}
                        title="Click to switch between Received and Expected"
                      >
                        {isExpected ? (
                          <>
                            <Clock className="w-3 h-3" /> Expected
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3 h-3" /> Received
                          </>
                        )}
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setEditingIncome(income)}
                          className="p-2 rounded-xl text-slate-400 hover:text-[#064E3B] hover:bg-[#EBF5F0] transition"
                          title={`Edit income ${income.source}`}
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              id: income.id,
                              entityType: 'Family Income Credit',
                              recordName: `${income.source} (${income.date})`,
                              amount: income.amount,
                              balanceImpactNote:
                                !isExpected && bank
                                  ? `Deleting automatically reverses +${formatINR(income.amount)} from ${bank.name}.`
                                  : undefined,
                            })
                          }
                          className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                          title={`Delete income ${income.source}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit Modal (ResponsiveModal) */}
      {editingIncome && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => setEditingIncome(null)}
          maxWidthClass="max-w-lg"
          headerBgClass="bg-emerald-50/70"
          title="Edit Income Credit"
          subtitle="Updates bank/cash balance, dashboard totals & reports"
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingIncome(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="edit-income-form"
                className="px-5 py-2 rounded-xl bg-emerald-600 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700"
              >
                Save Changes
              </button>
            </div>
          }
        >
          <form
            id="edit-income-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await saveIncome(editingIncome);
              if (ok) setEditingIncome(null);
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Amount (₹)</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.01"
                    value={editingIncome.amount}
                    onChange={(e) =>
                      setEditingIncome({
                        ...editingIncome,
                        amount: parseFloat(e.target.value) || 0,
                      })
                    }
                    required
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold text-emerald-600 focus:outline-none"
                  />
                  <AmountCalculator
                    currentAmount={editingIncome.amount}
                    onApply={(val) =>
                      setEditingIncome({
                        ...editingIncome,
                        amount: parseFloat(val) || 0,
                      })
                    }
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Date</label>
                <input
                  type="date"
                  value={editingIncome.date}
                  onChange={(e) =>
                    setEditingIncome({ ...editingIncome, date: e.target.value })
                  }
                  required
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Source</label>
                <select
                  value={editingIncome.source}
                  onChange={(e) =>
                    setEditingIncome({
                      ...editingIncome,
                      source: e.target.value,
                      category: e.target.value,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none"
                >
                  {sourceOptions.map((src) => (
                    <option key={src} value={src}>
                      {src}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Received By</label>
                <select
                  value={editingIncome.receivedBy || ''}
                  onChange={(e) =>
                    setEditingIncome({
                      ...editingIncome,
                      receivedBy: e.target.value || undefined,
                    })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none"
                >
                  <option value="">Default Member</option>
                  {familyMembers.map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Description</label>
              <input
                type="text"
                value={editingIncome.description}
                onChange={(e) =>
                  setEditingIncome({ ...editingIncome, description: e.target.value })
                }
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Method</label>
                <select
                  value={editingIncome.paymentMethod || 'Bank Transfer'}
                  onChange={(e) => {
                    const pm = e.target.value;
                    setEditingIncome({
                      ...editingIncome,
                      paymentMethod: pm,
                      bankAccountId:
                        pm === 'Cash' ? 'acc-cash' : editingIncome.bankAccountId,
                    });
                  }}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none"
                >
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Account (Bank / Cash)
                </label>
                <select
                  value={editingIncome.bankAccountId}
                  onChange={(e) =>
                    setEditingIncome({ ...editingIncome, bankAccountId: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none"
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.nickname || b.name} ({formatINR(b.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="editIncomeStatus"
                    checked={editingIncome.incomeStatus !== 'expected'}
                    onChange={() =>
                      setEditingIncome({ ...editingIncome, incomeStatus: 'received' })
                    }
                  />
                  <span>Received</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="editIncomeStatus"
                    checked={editingIncome.incomeStatus === 'expected'}
                    onChange={() =>
                      setEditingIncome({ ...editingIncome, incomeStatus: 'expected' })
                    }
                  />
                  <span>Expected</span>
                </label>
              </div>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editingIncome.isRecurring)}
                  onChange={(e) =>
                    setEditingIncome({ ...editingIncome, isRecurring: e.target.checked })
                  }
                />
                <span>Recurring</span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1.5">Record Visibility</label>
              <div className="grid grid-cols-2 gap-2">
                {(['family', 'personal'] as VisibilityScope[]).map((vis) => {
                  const active = (editingIncome.visibility || 'family') === vis;
                  return (
                    <button
                      key={vis}
                      type="button"
                      onClick={() =>
                        setEditingIncome({
                          ...editingIncome,
                          visibility: vis,
                          ownerMemberId:
                            vis === 'personal'
                              ? editingIncome.ownerMemberId || activeMemberProfile?.id || 'default'
                              : undefined,
                        })
                      }
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                        active
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {vis === 'personal' ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Users className="w-3.5 h-3.5" />
                      )}
                      <span>{vis === 'personal' ? 'Personal Only' : 'Family Shared'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* Password Verified Delete Modal */}
      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={(id, pw) => deleteIncome(id, pw)}
      />
    </div>
  );
};
