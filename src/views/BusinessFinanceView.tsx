import React, { useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import {
  formatINR,
  calculateBusinessMetrics,
  computeBusinessRecordFields,
} from '../utils/finance';
import {
  formatISTDateLabel,
  formatISTMonthLabel,
  getISTDateString,
} from '../utils/dateIST';
import { DEFAULT_BUSINESS_CATEGORIES } from '../utils/migrations';
import {
  BusinessCustomField,
  BusinessIndustryType,
  BusinessInventoryItem,
  BusinessParty,
  BusinessProfile,
  BusinessRecord,
  VisibilityScope,
} from '../types/finance';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../components/AdminDeleteModal';
import { BreakdownData, BreakdownModal } from '../components/BreakdownModal';
import { AmountCalculator } from '../components/AmountCalculator';
import {
  Briefcase,
  Plus,
  Calendar,
  Building2,
  Trash2,
  Edit2,
  Clock,
  AlertCircle,
  Tag,
  TrendingUp,
  Info,
  Users,
  Package,
  Store,
  AlertTriangle,
  Lock,
} from 'lucide-react';

const BUSINESS_INDUSTRY_OPTIONS: Array<{
  value: BusinessIndustryType;
  label: string;
  defaultDeliveryPlatforms: boolean;
}> = [
  { value: 'restaurant_cloud_kitchen', label: 'Restaurant / Cloud Kitchen', defaultDeliveryPlatforms: true },
  { value: 'bakery_cafe', label: 'Bakery / Cafe', defaultDeliveryPlatforms: true },
  { value: 'grocery_kirana', label: 'Grocery / Kirana Store', defaultDeliveryPlatforms: false },
  { value: 'clothing_retail', label: 'Clothing / Retail Shop', defaultDeliveryPlatforms: false },
  { value: 'medical_pharmacy', label: 'Medical / Pharmacy', defaultDeliveryPlatforms: false },
  { value: 'hardware_electrical', label: 'Hardware / Electrical', defaultDeliveryPlatforms: false },
  { value: 'mobile_electronics', label: 'Mobile / Electronics', defaultDeliveryPlatforms: false },
  { value: 'salon_beauty', label: 'Salon / Beauty Parlour', defaultDeliveryPlatforms: false },
  { value: 'tailoring_boutique', label: 'Tailoring / Boutique', defaultDeliveryPlatforms: false },
  { value: 'freelance_consulting', label: 'Freelance / Consulting', defaultDeliveryPlatforms: false },
  { value: 'tuition_coaching', label: 'Tuition / Coaching Center', defaultDeliveryPlatforms: false },
  { value: 'transport_cab', label: 'Transport / Cab / Auto', defaultDeliveryPlatforms: false },
  { value: 'dairy_farm', label: 'Dairy / Agriculture / Farm', defaultDeliveryPlatforms: false },
  { value: 'real_estate_rental', label: 'Real Estate / Property', defaultDeliveryPlatforms: false },
  { value: 'construction_contract', label: 'Construction / Contractor', defaultDeliveryPlatforms: false },
  { value: 'repair_service', label: 'Repair / Service Workshop', defaultDeliveryPlatforms: false },
  { value: 'ecommerce_online', label: 'E-Commerce / Online Store', defaultDeliveryPlatforms: true },
  { value: 'event_catering', label: 'Event / Catering Service', defaultDeliveryPlatforms: false },
  { value: 'wholesale_trading', label: 'Wholesale / Trading', defaultDeliveryPlatforms: false },
  { value: 'custom', label: 'Other / Custom Business', defaultDeliveryPlatforms: false },
];

interface BusinessFinanceViewProps {
  onOpenQuickAdd: (tab?: 'business') => void;
}

export const BusinessFinanceView: React.FC<BusinessFinanceViewProps> = () => {
  const {
    db,
    selectedMonth,
    selectedDate,
    setSelectedDate,
    saveBusinessRecord,
    deleteBusinessRecord,
    saveBusinessProfile,
    deleteBusinessProfile,
    saveBusinessParty,
    settleBusinessParty,
    deleteBusinessParty,
    saveBusinessInventoryItem,
    deleteBusinessInventoryItem,
    upsertBusinessCategory,
    renameBusinessCategory,
    deleteBusinessCategory,
    isRecordVisible,
    canSection,
    activeMemberProfile,
  } = useFinance();

  const canAddBiz = canSection('business', 'add');
  const canEditBiz = canSection('business', 'edit');
  const canDeleteBiz = canSection('business', 'delete');

  const [activeSubTab, setActiveSubTab] = useState<'ledger' | 'parties' | 'inventory'>('ledger');
  const [viewMode, setViewMode] = useState<'monthly' | 'daily'>(
    selectedDate ? 'daily' : 'monthly'
  );
  const [selectedBusiness, setSelectedBusiness] = useState<string>('all');
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<BusinessProfile | null>(null);
  const [customBusinessesLocal, setCustomBusinessesLocal] = useState<string[]>([]);
  const [sourceFilter, setSourceFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [showAddCategory, setShowAddCategory] = useState(false);
  const [renamingCategory, setRenamingCategory] = useState<{ oldName: string; newName: string } | null>(null);
  const [categoryBusy, setCategoryBusy] = useState(false);

  const [formModal, setFormModal] = useState<{
    isOpen: boolean;
    record: Partial<BusinessRecord> | null;
  }>({ isOpen: false, record: null });
  const [partyModal, setPartyModal] = useState<Partial<BusinessParty> | null>(null);
  const [settlePartyTarget, setSettlePartyTarget] = useState<BusinessParty | null>(null);
  const [inventoryModal, setInventoryModal] = useState<Partial<BusinessInventoryItem> | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);
  const [breakdown, setBreakdown] = useState<BreakdownData | null>(null);

  const records = useMemo(
    () => (db?.businessRecords || []).filter((r) => isRecordVisible(r)),
    [db?.businessRecords, isRecordVisible]
  );
  const businessProfiles = db?.businessProfiles || [];
  const businessParties = db?.businessParties || [];
  const businessInventory = db?.businessInventory || [];
  const bankAccounts = db?.bankAccounts || [];

  const activeDailyDate = selectedDate || getISTDateString();

  const businessNames = useMemo(() => {
    const saved = db?.settings?.businessNames || ['Primary Business'];
    const fromProfiles = businessProfiles.map((p) => p.name).filter(Boolean);
    const fromRecords = records
      .map((r) => r.businessName)
      .filter((n): n is string => Boolean(n && n.trim()));
    return Array.from(
      new Set(['Primary Business', ...saved, ...fromProfiles, ...fromRecords, ...customBusinessesLocal])
    );
  }, [db?.settings?.businessNames, businessProfiles, records, customBusinessesLocal]);

  const activeSelectedProfile = useMemo(() => {
    if (selectedBusiness === 'all') return businessProfiles[0] || null;
    return businessProfiles.find((p) => p.name === selectedBusiness) || null;
  }, [businessProfiles, selectedBusiness]);

  const businessCategories = useMemo(() => {
    const saved = db?.settings?.businessCategories;
    const base =
      Array.isArray(saved) && saved.length > 0 ? saved : DEFAULT_BUSINESS_CATEGORIES;
    return Array.from(new Set(base.map((c) => c.trim()).filter(Boolean)));
  }, [db?.settings?.businessCategories]);

  const businessScopedAllRecords = useMemo(() => {
    if (selectedBusiness === 'all') return records;
    return records.filter(
      (r) => (r.businessName || 'Primary Business') === selectedBusiness
    );
  }, [records, selectedBusiness]);

  const metricsBundle = useMemo(
    () => calculateBusinessMetrics(businessScopedAllRecords, selectedMonth, activeDailyDate),
    [businessScopedAllRecords, selectedMonth, activeDailyDate]
  );

  const activeSnapshot = viewMode === 'daily' ? metricsBundle.daily : metricsBundle.monthly;

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeSnapshot.records
      .filter((b) => sourceFilter === 'all' || b.sourceName === sourceFilter)
      .filter((b) => {
        if (!q) return true;
        return (
          (b.sourceName || '').toLowerCase().includes(q) ||
          (b.businessName || '').toLowerCase().includes(q) ||
          (b.notes || '').toLowerCase().includes(q) ||
          (b.category || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [activeSnapshot.records, sourceFilter, searchQuery]);

  const filteredMetrics = useMemo(() => {
    if (sourceFilter === 'all' && !searchQuery.trim()) return activeSnapshot;
    return calculateBusinessMetrics(
      filteredRecords,
      selectedMonth,
      viewMode === 'daily' ? activeDailyDate : null
    )[viewMode];
  }, [
    sourceFilter,
    searchQuery,
    activeSnapshot,
    filteredRecords,
    selectedMonth,
    viewMode,
    activeDailyDate,
  ]);

  const periodLabel =
    viewMode === 'daily'
      ? `Daily (${formatISTDateLabel(activeDailyDate)})`
      : `Monthly (${formatISTMonthLabel(selectedMonth, 'long')})`;

  const totalBusinessExpenses =
    filteredMetrics.commission +
    filteredMetrics.advertisingExpenses +
    filteredMetrics.groceryDeductions +
    filteredMetrics.otherDeductions;

  const totalBusinessRevenue = filteredMetrics.grossSales + filteredMetrics.otherIncome;

  const handleAddCustomCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newCategoryName.trim();
    if (!cleaned || categoryBusy) return;
    setCategoryBusy(true);
    const ok = await upsertBusinessCategory(cleaned);
    setCategoryBusy(false);
    if (ok) {
      setSourceFilter(cleaned);
      setNewCategoryName('');
      setShowAddCategory(false);
    }
  };

  const handleRenameCustomCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingCategory || categoryBusy) return;
    const oldName = renamingCategory.oldName.trim();
    const newName = renamingCategory.newName.trim();
    if (!oldName || !newName || oldName.toLowerCase() === newName.toLowerCase()) {
      setRenamingCategory(null);
      return;
    }
    setCategoryBusy(true);
    const ok = await renameBusinessCategory(oldName, newName);
    setCategoryBusy(false);
    if (ok) {
      if (sourceFilter === oldName) setSourceFilter(newName);
      setRenamingCategory(null);
    }
  };

  const handleDeleteCustomCategory = async (catName: string) => {
    if (categoryBusy) return;
    setCategoryBusy(true);
    const ok = await deleteBusinessCategory(catName);
    setCategoryBusy(false);
    if (ok && sourceFilter === catName) {
      setSourceFilter('all');
    }
  };

  const scopedParties = useMemo(() => {
    if (selectedBusiness === 'all') return businessParties;
    return businessParties.filter(
      (p) => (p.businessName || 'Primary Business') === selectedBusiness
    );
  }, [businessParties, selectedBusiness]);

  const scopedInventory = useMemo(() => {
    if (selectedBusiness === 'all') return businessInventory;
    return businessInventory.filter(
      (i) => (i.businessName || 'Primary Business') === selectedBusiness
    );
  }, [businessInventory, selectedBusiness]);

  const customerReceivableTotal = scopedParties
    .filter((p) => p.partyType === 'customer')
    .reduce((s, p) => s + Number(p.balanceAmount || 0), 0);
  const supplierPayableTotal = scopedParties
    .filter((p) => p.partyType === 'supplier')
    .reduce((s, p) => s + Number(p.balanceAmount || 0), 0);
  const lowStockCount = scopedInventory.filter(
    (item) => Number(item.quantityOnHand || 0) <= Number(item.reorderLevel || 0)
  ).length;

  const openMetricBreakdown = (
    title: string,
    totalAmount: number,
    formula: string,
    rowMapper: (r: BusinessRecord) => number
  ) => {
    const relevant = filteredRecords
      .map((r) => ({
        id: r.id,
        date: r.date,
        title: `${r.sourceName}${r.category ? ` (${r.category})` : ''}`,
        subtitle: r.notes || `${r.entryType || 'settlement'} • ${r.paymentMethod || 'Bank'}`,
        amount: rowMapper(r),
        badge: r.paymentStatus === 'pending' ? 'Pending' : r.entryType || 'settlement',
        badgeClass:
          r.paymentStatus === 'pending'
            ? 'bg-amber-100 text-amber-800'
            : 'bg-purple-100 text-purple-800',
      }))
      .filter((row) => row.amount !== 0);

    setBreakdown({
      title,
      periodLabel,
      totalAmount,
      formula,
      rows: relevant,
      emptyMessage: `No ${title.toLowerCase()} entries recorded for ${periodLabel}. Starts at ₹0.`,
    });
  };

  const openCreateModal = (mode: 'settlement' | 'income' | 'expense') => {
    const defaultSource =
      sourceFilter !== 'all'
        ? sourceFilter
        : businessCategories[0] || 'Personal Business';

    setFormModal({
      isOpen: true,
      record: {
        date: activeDailyDate,
        settlementDate: activeDailyDate,
        businessName:
          selectedBusiness !== 'all' ? selectedBusiness : businessNames[0] || 'Primary Business',
        entryType: mode,
        sourceName: defaultSource,
        grossSales: 0,
        otherIncome: 0,
        platformCommission: 0,
        advertisingExpenses: 0,
        groceryDeductions: 0,
        otherExpenses: 0,
        customFields: [],
        actualBankReceived: undefined,
        paymentStatus: 'paid',
        paymentMethod: 'Bank Transfer',
        bankAccountId: bankAccounts[0]?.id || 'acc-hdfc',
        notes: '',
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* Banner — Emerald Luxury 2.0 */}
      <div className="rounded-3xl luxury-hero-emerald p-5 sm:p-7 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="text-xs font-bold text-[#F3E5AB] uppercase tracking-wider">
              Business Finance · {periodLabel}
            </span>
            <h2 className="text-xl sm:text-2xl font-black mt-1">
              Business Income, Expenses &amp; Categories
            </h2>
            <p className="text-xs sm:text-sm text-emerald-100/90 mt-1">
              Start with Personal Business or add custom business categories, parties &amp; stock ledgers
            </p>
          </div>

          {canAddBiz && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openCreateModal('income')}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] text-[#064E3B] font-extrabold rounded-xl shadow hover:bg-[#c5a02f] active:scale-95 transition text-xs"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>Business Income</span>
              </button>
              <button
                type="button"
                onClick={() => openCreateModal('expense')}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white/15 border border-white/25 text-white font-bold rounded-xl shadow hover:bg-white/25 active:scale-95 transition text-xs"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>Business Expense</span>
              </button>
              <button
                type="button"
                onClick={() => openCreateModal('settlement')}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white text-[#064E3B] font-bold rounded-xl shadow hover:bg-[#FBF9F5] active:scale-95 transition text-xs"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>Settlement</span>
              </button>
            </div>
          )}
        </div>

        {/* Daily vs Monthly Switcher + Business Selector */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/15">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex bg-black/25 p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setViewMode('monthly')}
                className={`px-3.5 py-1.5 rounded-lg transition ${
                  viewMode === 'monthly' ? 'bg-white text-[#064E3B] shadow-xs' : 'text-emerald-100'
                }`}
              >
                Monthly ({formatISTMonthLabel(selectedMonth, 'short')})
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('daily');
                  if (!selectedDate) setSelectedDate(getISTDateString());
                }}
                className={`px-3.5 py-1.5 rounded-lg transition ${
                  viewMode === 'daily' ? 'bg-white text-[#064E3B] shadow-xs' : 'text-emerald-100'
                }`}
              >
                Daily View ({activeDailyDate})
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <select
                aria-label="Filter by Business"
                value={selectedBusiness}
                onChange={(e) => setSelectedBusiness(e.target.value)}
                className="rounded-xl bg-white/15 border border-white/25 px-3 py-1.5 text-xs font-bold text-white focus:outline-none"
              >
                <option value="all" className="text-slate-900">
                  All Businesses ({businessNames.length})
                </option>
                {businessNames.map((bn) => (
                  <option key={bn} value={bn} className="text-slate-900">
                    {bn}
                  </option>
                ))}
              </select>
              {canAddBiz && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingProfile(null);
                    setProfileModalOpen(true);
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-white/15 border border-white/25 text-xs font-bold text-white hover:bg-white/25 whitespace-nowrap"
                >
                  + Business Profile
                </button>
              )}
              {canEditBiz && activeSelectedProfile && selectedBusiness !== 'all' && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingProfile(activeSelectedProfile);
                    setProfileModalOpen(true);
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-white/10 border border-white/20 text-xs font-semibold text-emerald-100 hover:bg-white/20 whitespace-nowrap"
                  title="Edit selected business profile"
                >
                  <Store className="w-3.5 h-3.5 inline mr-1" />
                  Settings
                </button>
              )}
            </div>
          </div>

          {viewMode === 'daily' && activeSubTab === 'ledger' && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-emerald-100 font-semibold">Date:</span>
              <input
                type="date"
                value={activeDailyDate}
                onChange={(e) => setSelectedDate(e.target.value || null)}
                className="rounded-lg bg-white/15 border border-white/25 px-2.5 py-1 text-white font-bold text-xs focus:outline-none"
              />
            </div>
          )}
        </div>
      </div>

      {/* Sub-Tabs: Ledger & Analytics | Customers & Suppliers | Inventory & Stock */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl aurora-glass-card p-2 shadow-2xs">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'ledger' as const, label: `Ledger & Categories (${filteredRecords.length})`, icon: Briefcase },
            { id: 'parties' as const, label: `Parties Ledger (${scopedParties.length})`, icon: Users },
            {
              id: 'inventory' as const,
              label: `Inventory (${scopedInventory.length})${lowStockCount > 0 ? ` · ${lowStockCount} Low` : ''}`,
              icon: Package,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                  active
                    ? 'bg-[#047857] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-[#FBF9F5]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 px-2 tabular-nums">
          <span>
            Receivables: <strong className="text-[#047857]">{formatINR(customerReceivableTotal)}</strong>
          </span>
          <span>·</span>
          <span>
            Payables: <strong className="text-rose-700">{formatINR(supplierPayableTotal)}</strong>
          </span>
        </div>
      </div>

      {activeSubTab === 'ledger' && (
        <>

      {/* Top Scoped Business Overview (Separate from Household Totals) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl aurora-glass-card aurora-interactive border-emerald-200/80 p-4">
          <p className="text-xs font-semibold text-slate-500">Business Revenue</p>
          <p className="text-lg sm:text-xl font-black text-emerald-700 mt-1 tabular-nums">
            {formatINR(totalBusinessRevenue)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {selectedBusiness === 'all' ? 'All Businesses' : selectedBusiness} · Separate from household
          </p>
        </div>
        <div className="rounded-2xl aurora-glass-card aurora-interactive border-rose-200/80 p-4">
          <p className="text-xs font-semibold text-slate-500">Business Expenses</p>
          <p className="text-lg sm:text-xl font-black text-rose-600 mt-1 tabular-nums">
            {formatINR(totalBusinessExpenses)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Commission, ads, stock &amp; deductions
          </p>
        </div>
        <div className="rounded-2xl aurora-glass-card aurora-interactive border-purple-200/80 p-4">
          <p className="text-xs font-semibold text-slate-500">Business Net Profit</p>
          <p
            className={`text-lg sm:text-xl font-black mt-1 tabular-nums ${
              filteredMetrics.netProfit >= 0 ? 'text-purple-800' : 'text-red-700'
            }`}
          >
            {formatINR(filteredMetrics.netProfit)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Revenue minus business deductions</p>
        </div>
        <div className="rounded-2xl aurora-glass-card aurora-interactive border-amber-200/80 p-4">
          <p className="text-xs font-semibold text-slate-500">Pending Payout</p>
          <p className="text-lg sm:text-xl font-black text-amber-700 mt-1 tabular-nums">
            {formatINR(filteredMetrics.pendingSettlement)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">Awaiting settlement to bank</p>
        </div>
      </div>

      {/* All 10 Traceable Metrics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          {
            label: '1. Gross Sales',
            value: filteredMetrics.grossSales,
            color: 'text-slate-900',
            bg: 'bg-white border-slate-200',
            formula: 'Sum of Gross Sales entered across settlements & income records',
            mapper: (r: BusinessRecord) => Number(r.grossSales || 0),
          },
          {
            label: '2. Revenue Received',
            value: filteredMetrics.revenueReceived,
            color: 'text-emerald-700',
            bg: 'bg-emerald-50/40 border-emerald-200',
            formula: 'Total revenue actually received in bank/cash',
            mapper: (r: BusinessRecord) => Number(r.actualBankReceived || 0),
          },
          {
            label: '3. Commission',
            value: filteredMetrics.commission,
            color: 'text-red-600',
            bg: 'bg-white border-slate-200',
            formula: 'Platform commissions & service fee deductions',
            mapper: (r: BusinessRecord) => Number(r.platformCommission || 0),
          },
          {
            label: '4. Advertising Exp.',
            value: filteredMetrics.advertisingExpenses,
            color: 'text-rose-600',
            bg: 'bg-white border-slate-200',
            formula: 'Advertising & promotional spend deducted from business',
            mapper: (r: BusinessRecord) => Number(r.advertisingExpenses || 0),
          },
          {
            label: '5. Grocery Deductions',
            value: filteredMetrics.groceryDeductions,
            color: 'text-orange-600',
            bg: 'bg-white border-slate-200',
            formula: 'Ingredient & grocery purchases tied to commercial orders',
            mapper: (r: BusinessRecord) => Number(r.groceryDeductions || 0),
          },
          {
            label: '6. Other Deductions',
            value: filteredMetrics.otherDeductions,
            color: 'text-red-700',
            bg: 'bg-white border-slate-200',
            formula: 'Packaging, delivery fuel & custom deduction fields',
            mapper: (r: BusinessRecord) =>
              Number(r.otherExpenses || 0) +
              (r.customFields || [])
                .filter((f) => f.type === 'deduction')
                .reduce((s, f) => s + Number(f.amount || 0), 0),
          },
          {
            label: '7. Other Income',
            value: filteredMetrics.otherIncome,
            color: 'text-teal-700',
            bg: 'bg-white border-slate-200',
            formula: 'Tips, consulting fees & custom income additions',
            mapper: (r: BusinessRecord) =>
              Number(r.otherIncome || 0) +
              (r.customFields || [])
                .filter((f) => f.type === 'income')
                .reduce((s, f) => s + Number(f.amount || 0), 0),
          },
          {
            label: '8. Actual Bank Recv.',
            value: filteredMetrics.actualBankReceived,
            color: 'text-indigo-700',
            bg: 'bg-indigo-50/40 border-indigo-200',
            formula: 'Actual payouts credited to SBI/HDFC/Canara/Cash accounts',
            mapper: (r: BusinessRecord) => Number(r.actualBankReceived || 0),
          },
          {
            label: '9. Pending Settlement',
            value: filteredMetrics.pendingSettlement,
            color: 'text-amber-700',
            bg: 'bg-amber-50/50 border-amber-200',
            formula: 'Net Settlement − Actual Bank Received across unsettled payouts',
            mapper: (r: BusinessRecord) => Number(r.pendingPayout || 0),
          },
          {
            label: '10. Net Profit',
            value: filteredMetrics.netProfit,
            color: filteredMetrics.netProfit >= 0 ? 'text-purple-800' : 'text-red-700',
            bg: 'bg-purple-50 border-purple-200',
            formula:
              'Gross Sales + Other Income − (Commission + Advertising + Grocery + Other Deductions)',
            mapper: (r: BusinessRecord) =>
              Number(r.grossSales || 0) +
              Number(r.otherIncome || 0) -
              (Number(r.platformCommission || 0) +
                Number(r.advertisingExpenses || 0) +
                Number(r.groceryDeductions || 0) +
                Number(r.otherExpenses || 0)),
          },
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => openMetricBreakdown(card.label, card.value, card.formula, card.mapper)}
            className={`text-left rounded-2xl aurora-glass-card-subtle aurora-interactive p-3.5 shadow-2xs transition cursor-pointer ${card.bg}`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-tight truncate">
                {card.label}
              </span>
              <Info className="w-3 h-3 text-slate-400 shrink-0" />
            </div>
            <p className={`text-base sm:text-lg font-black mt-1 ${card.color}`}>
              {formatINR(card.value)}
            </p>
          </button>
        ))}
      </div>

      {/* Category Manager + Search + Custom Category Creator */}
      <div className="rounded-2xl aurora-glass-card p-4 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <AlertCircle className="w-4 h-4 text-[#047857] shrink-0" />
            <span>
              <strong>Business Categories:</strong> Personal Business is ready by default. Add, rename, or delete custom business categories anytime without losing historical transactions.
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search business entries..."
              aria-label="Search business records"
              className="rounded-xl border border-[#E5E7EB] bg-[#FBF9F5] px-3 py-1.5 text-xs focus:border-[#047857] focus:outline-none"
            />
            {canAddBiz && (
              <button
                type="button"
                onClick={() => setShowAddCategory((v) => !v)}
                data-testid="add-business-category-toggle"
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#047857]/30 bg-[#EBF5F0] text-[#064E3B] text-xs font-bold hover:bg-[#d8ebe1] transition whitespace-nowrap"
              >
                <Tag className="w-3.5 h-3.5" />
                <span>+ Add Category</span>
              </button>
            )}
          </div>
        </div>

        {showAddCategory && canAddBiz && (
          <form
            onSubmit={handleAddCustomCategory}
            className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-[#FBF9F5] border border-[#E5E7EB]"
          >
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="New business category (e.g. Retail Shop, Catering, Packaging)"
              data-testid="new-business-category-input"
              className="flex-1 min-w-[200px] rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs sm:text-sm focus:border-[#047857] focus:outline-none"
            />
            <button
              type="submit"
              disabled={categoryBusy || !newCategoryName.trim()}
              data-testid="create-business-category-btn"
              className="px-4 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#064E3B] disabled:opacity-50"
            >
              {categoryBusy ? 'Saving...' : 'Create Category'}
            </button>
          </form>
        )}

        {renamingCategory && canEditBiz && (
          <form
            onSubmit={handleRenameCustomCategory}
            className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-[#FDF8EC] border border-[#D4AF37]/50"
          >
            <span className="text-xs font-bold text-[#064E3B]">
              Rename &ldquo;{renamingCategory.oldName}&rdquo;:
            </span>
            <input
              type="text"
              value={renamingCategory.newName}
              onChange={(e) =>
                setRenamingCategory({ ...renamingCategory, newName: e.target.value })
              }
              data-testid="rename-business-category-input"
              className="flex-1 min-w-[180px] rounded-xl border border-[#D4AF37]/60 bg-white px-3 py-1.5 text-xs focus:border-[#047857] focus:outline-none"
              required
            />
            <button
              type="submit"
              disabled={categoryBusy}
              className="px-3.5 py-1.5 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#064E3B] disabled:opacity-50"
            >
              Save Name
            </button>
            <button
              type="button"
              onClick={() => setRenamingCategory(null)}
              className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] bg-white text-slate-600 text-xs font-bold"
            >
              Cancel
            </button>
          </form>
        )}

        {/* Category Filter Tabs + Edit/Delete Controls */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSourceFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
              sourceFilter === 'all'
                ? 'bg-[#064E3B] text-white'
                : 'bg-[#FBF9F5] border border-[#E5E7EB] text-slate-700 hover:bg-[#EBF5F0]'
            }`}
          >
            All Categories ({activeSnapshot.recordCount})
          </button>
          {businessCategories.map((cat) => {
            const summary = activeSnapshot.byChannel[cat];
            const count = summary?.count || 0;
            const active = sourceFilter === cat;
            return (
              <div
                key={cat}
                className={`inline-flex items-center rounded-xl border text-xs font-bold transition ${
                  active
                    ? 'bg-[#047857] border-[#047857] text-white'
                    : 'bg-[#FBF9F5] border-[#E5E7EB] text-[#111827] hover:bg-[#EBF5F0]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSourceFilter(cat)}
                  className="px-3 py-1.5 flex items-center gap-1.5"
                >
                  <span>{cat}</span>
                  {count > 0 && (
                    <span className={`tabular-nums text-[11px] ${active ? 'text-[#F3E5AB]' : 'text-[#047857]'}`}>
                      ({count})
                    </span>
                  )}
                </button>
                {canEditBiz && (
                  <button
                    type="button"
                    onClick={() => setRenamingCategory({ oldName: cat, newName: cat })}
                    className={`p-1.5 rounded-lg transition ${
                      active ? 'hover:bg-white/15 text-white/80' : 'hover:bg-white text-slate-400 hover:text-[#047857]'
                    }`}
                    title={`Rename ${cat}`}
                    aria-label={`Rename business category ${cat}`}
                  >
                    <Edit2 className="w-3 h-3" />
                  </button>
                )}
                {canDeleteBiz && businessCategories.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteCustomCategory(cat)}
                    className={`p-1.5 pr-2 rounded-lg transition ${
                      active ? 'hover:bg-white/15 text-white/80' : 'hover:bg-white text-slate-400 hover:text-rose-600'
                    }`}
                    title={`Delete ${cat}`}
                    aria-label={`Delete business category ${cat}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Records List */}
      <div className="rounded-2xl aurora-glass-card shadow-2xs overflow-hidden">
        {filteredRecords.length === 0 ? (
          <div className="p-12 text-center text-slate-400">
            <Briefcase className="w-12 h-12 mx-auto mb-2 opacity-30 text-slate-400" />
            <p className="font-semibold text-slate-700 text-sm">
              No business entries for {periodLabel}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              {viewMode === 'daily'
                ? 'Daily view starts at ₹0. Use Settlement, Daily Income, or Biz Expense above to add an entry.'
                : 'Log settlements, daily business income, advertising or grocery expenses.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredRecords.map((record) => {
              const bank = bankAccounts.find((b) => b.id === record.bankAccountId);
              const isExpense = record.entryType === 'expense';
              const expenseOutflow =
                Number(record.advertisingExpenses || 0) +
                Number(record.groceryDeductions || 0) +
                Number(record.otherExpenses || 0) +
                (record.customFields || [])
                  .filter((f) => f.type === 'deduction')
                  .reduce((s, f) => s + Number(f.amount || 0), 0);

              return (
                <div
                  key={record.id}
                  className="p-5 hover:bg-slate-50/80 transition flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 mt-0.5 ${
                        isExpense
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-purple-100 text-purple-700'
                      }`}
                    >
                      {isExpense ? (
                        <TrendingUp className="w-5 h-5 rotate-180" />
                      ) : (
                        <Briefcase className="w-5 h-5" />
                      )}
                    </div>

                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-extrabold text-slate-800 text-base">
                          {record.sourceName}
                        </h4>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                            isExpense
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-purple-50 text-purple-700 border-purple-200'
                          }`}
                        >
                          {isExpense
                            ? `Expense (${record.paymentStatus || 'paid'})`
                            : `Net: ${formatINR(record.netSettlement)}`}
                        </span>
                        {record.visibility === 'personal' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            <Lock className="w-3 h-3" /> Private
                          </span>
                        )}
                        {record.transferDirection && record.transferDirection !== 'none' && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            {record.transferDirection === 'owner_contribution'
                              ? 'Family → Business Capital'
                              : 'Business → Owner Withdrawal'}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 mt-1">
                        {!isExpense && (
                          <span>
                            Gross: <strong>{formatINR(record.grossSales)}</strong>
                          </span>
                        )}
                        {record.otherIncome ? (
                          <span>
                            Other Inc: <strong className="text-emerald-600">+{formatINR(record.otherIncome)}</strong>
                          </span>
                        ) : null}
                        {record.platformCommission > 0 && (
                          <span>
                            Comm: <strong className="text-red-500">-{formatINR(record.platformCommission)}</strong>
                          </span>
                        )}
                        {(record.advertisingExpenses || 0) > 0 && (
                          <span>
                            Adv: <strong className="text-rose-600">-{formatINR(record.advertisingExpenses)}</strong>
                          </span>
                        )}
                        {(record.groceryDeductions || 0) > 0 && (
                          <span>
                            Grocery: <strong className="text-orange-600">-{formatINR(record.groceryDeductions)}</strong>
                          </span>
                        )}
                        {record.otherExpenses > 0 && (
                          <span>
                            Other Ded: <strong className="text-red-500">-{formatINR(record.otherExpenses)}</strong>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] text-slate-400">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" /> {record.date}
                        </span>
                        <span>· {record.businessName || 'Primary Business'}</span>
                        {bank && (
                          <span className="flex items-center gap-1">
                            · <Building2 className="w-3.5 h-3.5" /> {bank.name}
                          </span>
                        )}
                        {record.notes && <span className="italic">· &ldquo;{record.notes}&rdquo;</span>}
                      </div>
                    </div>
                  </div>

                  {/* Right side status */}
                  <div className="flex items-center justify-between lg:justify-end gap-4 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                    <div>
                      <p className="text-[11px] text-slate-400 text-left lg:text-right font-medium">
                        {isExpense ? 'Expense Amount' : 'Received in Account'}
                      </p>
                      <p
                        className={`text-base sm:text-lg font-black text-left lg:text-right ${
                          isExpense ? 'text-rose-600' : 'text-emerald-600'
                        }`}
                      >
                        {isExpense ? `-${formatINR(expenseOutflow)}` : formatINR(record.actualBankReceived)}
                      </p>
                      {!isExpense && record.pendingPayout > 0 && (
                        <p className="text-[11px] text-amber-600 font-bold text-left lg:text-right flex items-center gap-1">
                          <Clock className="w-3 h-3" /> Pending: {formatINR(record.pendingPayout)}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1">
                      {canEditBiz && (
                        <button
                          type="button"
                          onClick={() => setFormModal({ isOpen: true, record })}
                          className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                          title={`Edit ${record.sourceName}`}
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                      )}
                      {canDeleteBiz && (
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              id: record.id,
                              entityType: 'Business Record',
                              recordName: `${record.sourceName} (${record.date})`,
                              amount: isExpense ? expenseOutflow : record.actualBankReceived || record.grossSales,
                              balanceImpactNote: bank
                                ? `Deleting automatically reverses its impact on ${bank.name}.`
                                : undefined,
                            })
                          }
                          className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50"
                          title={`Delete ${record.sourceName}`}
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
        </>
      )}

      {/* PARTIES TAB (Customers & Suppliers) */}
      {activeSubTab === 'parties' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl aurora-glass-card p-4">
            <div>
              <h3 className="text-sm font-extrabold text-slate-800">
                Customers &amp; Suppliers Khata
              </h3>
              <p className="text-xs text-slate-500">
                Track credit sales owed by customers and pending invoices payable to suppliers.
              </p>
            </div>
            {canAddBiz && (
              <button
                type="button"
                onClick={() =>
                  setPartyModal({
                    partyType: 'customer',
                    businessName:
                      selectedBusiness !== 'all' ? selectedBusiness : businessNames[0] || 'Primary Business',
                    balanceAmount: 0,
                  })
                }
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#064E3B]"
              >
                <Plus className="w-3.5 h-3.5" /> Add Customer / Supplier
              </button>
            )}
          </div>

          {scopedParties.length === 0 ? (
            <div className="rounded-2xl aurora-glass-card p-10 text-center text-slate-400">
              <Users className="w-10 h-10 mx-auto mb-2 opacity-30" />
              <p className="text-sm font-semibold text-slate-700">No customers or suppliers added yet</p>
              <p className="text-xs mt-1">Add a party to track credit sales, advances &amp; due dates.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {scopedParties.map((party) => {
                const isCust = party.partyType === 'customer';
                return (
                  <div
                    key={party.id}
                    className="rounded-2xl aurora-glass-card aurora-interactive p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              isCust ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {isCust ? 'Customer' : 'Supplier'}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {party.businessName || 'Primary Business'}
                          </span>
                        </div>
                        <h4 className="text-base font-extrabold text-slate-800 mt-1">{party.name}</h4>
                        <p className="text-xs text-slate-500">
                          {party.phone ? `${party.phone} · ` : ''}
                          {party.dueDate ? `Due: ${party.dueDate}` : 'No due date set'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        {canEditBiz && (
                          <button
                            type="button"
                            onClick={() => setPartyModal(party)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                            title={`Edit ${party.name}`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDeleteBiz && (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                id: party.id,
                                entityType: 'Business Party',
                                recordName: party.name,
                                amount: party.balanceAmount,
                              })
                            }
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                            title={`Delete ${party.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#FBF9F5] border border-[#E5E7EB] p-3 flex items-center justify-between">
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">
                          {isCust ? 'Receivable Balance' : 'Payable Balance'}
                        </p>
                        <p
                          className={`text-lg font-black tabular-nums ${
                            isCust ? 'text-[#047857]' : 'text-rose-700'
                          }`}
                        >
                          {formatINR(party.balanceAmount)}
                        </p>
                      </div>
                      {canAddBiz && (
                        <button
                          type="button"
                          onClick={() => setSettlePartyTarget(party)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                            isCust
                              ? 'bg-[#047857] text-white hover:bg-[#064E3B]'
                              : 'bg-rose-600 text-white hover:bg-rose-700'
                          }`}
                        >
                          {isCust ? 'Receive / Add Sale' : 'Pay / Add Bill'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* INVENTORY & STOCK TAB */}
      {activeSubTab === 'inventory' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl aurora-glass-card p-4">
            <div>
              <h3 className="text-sm font-extrabold text-slate-800">
                Inventory &amp; Stock Levels
              </h3>
              <p className="text-xs text-slate-500">
                Track items, reorder alerts, purchase cost &amp; selling prices across your businesses.
              </p>
            </div>
            {canAddBiz && (
              <button
                type="button"
                onClick={() =>
                  setInventoryModal({
                    businessName:
                      selectedBusiness !== 'all' ? selectedBusiness : businessNames[0] || 'Primary Business',
                    unit: 'pcs',
                    quantityOnHand: 0,
                    reorderLevel: 5,
                    unitCost: 0,
                    sellingPrice: 0,
                  })
                }
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#064E3B]"
              >
                <Plus className="w-3.5 h-3.5" /> Add Stock Item
              </button>
            )}
          </div>

          {scopedInventory.length === 0 ? (
            <div className="rounded-2xl aurora-glass-card p-10 text-center text-slate-400">
              <Package className="w-10 h-10 mx-auto mb-2 opacity-30" />
              <p className="text-sm font-semibold text-slate-700">No stock items added yet</p>
              <p className="text-xs mt-1">Track products, raw materials, or ingredients with reorder alerts.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {scopedInventory.map((item) => {
                const isLow = Number(item.quantityOnHand || 0) <= Number(item.reorderLevel || 0);
                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl aurora-glass-card aurora-interactive p-4 space-y-3 ${
                      isLow ? 'border-amber-300 bg-amber-50/35' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h4 className="text-sm font-extrabold text-slate-800">{item.itemName}</h4>
                          {isLow && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                              <AlertTriangle className="w-2.5 h-2.5" /> Low Stock
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {item.businessName || 'Primary Business'} · Unit: {item.unit}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        {canEditBiz && (
                          <button
                            type="button"
                            onClick={() => setInventoryModal(item)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                            title={`Edit ${item.itemName}`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDeleteBiz && (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                id: item.id,
                                entityType: 'Business Inventory',
                                recordName: item.itemName,
                                amount: item.quantityOnHand * item.unitCost,
                              })
                            }
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                            title={`Delete ${item.itemName}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#FBF9F5] p-2.5 text-xs">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400">On Hand</span>
                        <p className="font-black text-slate-900 tabular-nums">
                          {item.quantityOnHand} {item.unit}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400">Cost</span>
                        <p className="font-bold text-slate-700 tabular-nums">{formatINR(item.unitCost)}</p>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-400">Sell Price</span>
                        <p className="font-bold text-[#047857] tabular-nums">{formatINR(item.sellingPrice)}</p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Reorder at: {item.reorderLevel} {item.unit}</span>
                      {canEditBiz && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              void saveBusinessInventoryItem({
                                ...item,
                                quantityOnHand: Math.max(0, Number(item.quantityOnHand || 0) - 1),
                              })
                            }
                            className="px-2 py-0.5 rounded border border-[#E5E7EB] bg-white font-bold hover:bg-slate-100"
                          >
                            -1
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void saveBusinessInventoryItem({
                                ...item,
                                quantityOnHand: Number(item.quantityOnHand || 0) + 1,
                              })
                            }
                            className="px-2 py-0.5 rounded border border-[#E5E7EB] bg-white font-bold hover:bg-slate-100"
                          >
                            +1
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Business Profile Manager Modal */}
      {profileModalOpen && (
        <BusinessProfileModal
          initial={editingProfile}
          bankAccounts={bankAccounts}
          onClose={() => {
            setProfileModalOpen(false);
            setEditingProfile(null);
          }}
          onSave={async (profilePayload) => {
            const ok = await saveBusinessProfile(profilePayload);
            if (ok) {
              if (profilePayload.name) {
                setCustomBusinessesLocal((prev) =>
                  Array.from(new Set([...prev, profilePayload.name as string]))
                );
                setSelectedBusiness(profilePayload.name);
              }
              setProfileModalOpen(false);
              setEditingProfile(null);
            }
          }}
          onRequestDelete={
            editingProfile
              ? () => {
                  setProfileModalOpen(false);
                  setDeleteTarget({
                    id: editingProfile.id,
                    entityType: 'Business Profile',
                    recordName: editingProfile.name,
                  });
                }
              : undefined
          }
        />
      )}

      {/* Party Add/Edit Modal */}
      {partyModal && (
        <BusinessPartyModal
          initial={partyModal}
          businessNames={businessNames}
          onClose={() => setPartyModal(null)}
          onSave={async (payload) => {
            const ok = await saveBusinessParty(payload);
            if (ok) setPartyModal(null);
          }}
        />
      )}

      {/* Party Settle / Credit Entry Modal */}
      {settlePartyTarget && (
        <SettlePartyModal
          party={settlePartyTarget}
          bankAccounts={bankAccounts}
          onClose={() => setSettlePartyTarget(null)}
          onSubmit={async (params) => {
            const ok = await settleBusinessParty(settlePartyTarget.id, params);
            if (ok) setSettlePartyTarget(null);
          }}
        />
      )}

      {/* Inventory Add/Edit Modal */}
      {inventoryModal && (
        <BusinessInventoryModal
          initial={inventoryModal}
          businessNames={businessNames}
          onClose={() => setInventoryModal(null)}
          onSave={async (payload) => {
            const ok = await saveBusinessInventoryItem(payload);
            if (ok) setInventoryModal(null);
          }}
        />
      )}

      {/* Add / Edit Business Modal */}
      {formModal.isOpen && formModal.record && (
        <BusinessRecordFormModal
          initial={formModal.record}
          businessNames={businessNames}
          businessProfiles={businessProfiles}
          categories={businessCategories}
          bankAccounts={bankAccounts}
          defaultOwnerMemberId={activeMemberProfile?.id}
          onClose={() => setFormModal({ isOpen: false, record: null })}
          onSave={async (payload) => {
            const ok = await saveBusinessRecord(payload);
            if (ok) {
              setFormModal({ isOpen: false, record: null });
            }
          }}
        />
      )}

      {/* Breakdown Modal */}
      <BreakdownModal data={breakdown} onClose={() => setBreakdown(null)} />

      {/* Admin Password Protected Delete Modal */}
      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={async (id, pw) => {
          if (deleteTarget?.entityType === 'Business Party') {
            return deleteBusinessParty(id, pw);
          }
          if (deleteTarget?.entityType === 'Business Inventory') {
            return deleteBusinessInventoryItem(id, pw);
          }
          if (deleteTarget?.entityType === 'Business Profile') {
            setSelectedBusiness('all');
            return deleteBusinessProfile(id, pw);
          }
          return deleteBusinessRecord(id, pw);
        }}
      />
    </div>
  );
};

interface BusinessRecordFormModalProps {
  initial: Partial<BusinessRecord>;
  businessNames: string[];
  businessProfiles: BusinessProfile[];
  categories: string[];
  bankAccounts: { id: string; name: string; currentBalance: number }[];
  defaultOwnerMemberId?: string;
  onClose: () => void;
  onSave: (payload: Partial<BusinessRecord>) => Promise<void>;
}

const BusinessRecordFormModal: React.FC<BusinessRecordFormModalProps> = ({
  initial,
  businessNames,
  businessProfiles,
  categories,
  bankAccounts,
  defaultOwnerMemberId,
  onClose,
  onSave,
}) => {
  const [entryType, setEntryType] = useState<'settlement' | 'income' | 'expense'>(
    initial.entryType || 'settlement'
  );
  const [businessName, setBusinessName] = useState(
    initial.businessName || businessNames[0] || 'Primary Business'
  );
  const [sourceName, setSourceName] = useState(initial.sourceName || categories[0] || 'Swiggy');
  const [customSource, setCustomSource] = useState('');
  const [transferDirection, setTransferDirection] = useState<
    'none' | 'owner_contribution' | 'owner_withdrawal'
  >(initial.transferDirection || 'none');
  const [date, setDate] = useState(initial.date || getISTDateString());
  const [quantity, setQuantity] = useState(initial.quantity !== undefined ? String(initial.quantity) : '');
  const [unitPrice, setUnitPrice] = useState(initial.unitPrice !== undefined ? String(initial.unitPrice) : '');
  const [grossSales, setGrossSales] = useState(String(initial.grossSales ?? 0));
  const [otherIncome, setOtherIncome] = useState(String(initial.otherIncome ?? 0));
  const [platformCommission, setPlatformCommission] = useState(
    String(initial.platformCommission ?? 0)
  );
  const [advertisingExpenses, setAdvertisingExpenses] = useState(
    String(initial.advertisingExpenses ?? 0)
  );
  const [groceryDeductions, setGroceryDeductions] = useState(
    String(initial.groceryDeductions ?? 0)
  );
  const [otherExpenses, setOtherExpenses] = useState(String(initial.otherExpenses ?? 0));
  const [actualBankReceived, setActualBankReceived] = useState(
    initial.actualBankReceived !== undefined ? String(initial.actualBankReceived) : ''
  );
  const [paymentStatus, setPaymentStatus] = useState<'paid' | 'pending'>(
    initial.paymentStatus || 'paid'
  );
  const [bankAccountId, setBankAccountId] = useState(
    initial.bankAccountId || bankAccounts[0]?.id || 'acc-hdfc'
  );
  const [paymentMethod, setPaymentMethod] = useState(initial.paymentMethod || 'Bank Transfer');
  const [notes, setNotes] = useState(initial.notes || '');
  const [visibility, setVisibility] = useState<VisibilityScope>(initial.visibility || 'family');
  const [customFields, setCustomFields] = useState<BusinessCustomField[]>(
    initial.customFields || []
  );
  const [saving, setSaving] = useState(false);

  const selectedProfile = useMemo(
    () => businessProfiles.find((p) => p.name === businessName) || null,
    [businessProfiles, businessName]
  );

  // Hide food/delivery platform deduction inputs for non-delivery business profiles unless explicitly entered
  const showDeliveryFields = useMemo(() => {
    const isDeliverySource = ['Swiggy', 'Zomato', 'OWNLY'].includes(sourceName);
    if (isDeliverySource) return true;
    if (selectedProfile && selectedProfile.usesOnlineDeliveryPlatforms === false) return false;
    return entryType === 'settlement';
  }, [sourceName, selectedProfile, entryType]);

  const previewComputed = useMemo(
    () =>
      computeBusinessRecordFields({
        entryType,
        grossSales: parseFloat(grossSales) || 0,
        otherIncome: parseFloat(otherIncome) || 0,
        platformCommission: parseFloat(platformCommission) || 0,
        advertisingExpenses: parseFloat(advertisingExpenses) || 0,
        groceryDeductions: parseFloat(groceryDeductions) || 0,
        otherExpenses: parseFloat(otherExpenses) || 0,
        customFields,
        actualBankReceived:
          actualBankReceived.trim() === '' ? undefined : parseFloat(actualBankReceived) || 0,
        paymentStatus,
      }),
    [
      entryType,
      grossSales,
      otherIncome,
      platformCommission,
      advertisingExpenses,
      groceryDeductions,
      otherExpenses,
      customFields,
      actualBankReceived,
      paymentStatus,
    ]
  );

  const addCustomField = () => {
    setCustomFields((prev) => [
      ...prev,
      { id: `cf-${Date.now()}`, label: '', type: 'deduction', amount: 0 },
    ]);
  };

  return (
    <ResponsiveModal
      isOpen={true}
      onClose={onClose}
      maxWidthClass="max-w-xl"
      headerBgClass="bg-[#FBF9F5]"
      title={initial.id ? `Edit Business Record (${initial.sourceName})` : 'Record Business Entry'}
      subtitle="Strict formula calculation — zero phantom values"
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs font-semibold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="biz-record-form"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-[#047857] text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Business Record'}
          </button>
        </div>
      }
    >
      <form
        id="biz-record-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          const resolvedSource =
            sourceName === '__custom__' ? customSource.trim() || 'Custom Business' : sourceName;
          const qNum = parseFloat(quantity);
          const uNum = parseFloat(unitPrice);
          await onSave({
            id: initial.id,
            date,
            settlementDate: date,
            businessId: selectedProfile?.id || initial.businessId,
            businessName,
            entryType,
            transferDirection,
            quantity: Number.isFinite(qNum) && qNum > 0 ? qNum : undefined,
            unitPrice: Number.isFinite(uNum) && uNum > 0 ? uNum : undefined,
            sourceName: resolvedSource,
            grossSales: previewComputed.grossSales,
            otherIncome: previewComputed.otherIncome,
            platformCommission: previewComputed.platformCommission,
            advertisingExpenses: previewComputed.advertisingExpenses,
            groceryDeductions: previewComputed.groceryDeductions,
            otherExpenses: previewComputed.otherExpenses,
            customFields: customFields.filter((f) => f.label.trim() && f.amount > 0),
            netSettlement: previewComputed.netSettlement,
            actualBankReceived: previewComputed.actualBankReceived,
            pendingPayout: previewComputed.pendingPayout,
            paymentStatus: previewComputed.paymentStatus,
            paymentMethod,
            bankAccountId,
            notes,
            visibility,
            ownerMemberId:
              visibility === 'personal'
                ? initial.ownerMemberId || defaultOwnerMemberId || 'default'
                : undefined,
          });
          setSaving(false);
        }}
        className="space-y-4"
      >
        {/* Entry Mode Tabs */}
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-bold">
          {[
            { id: 'settlement' as const, label: 'Sales / Settlement' },
            { id: 'income' as const, label: 'Daily Biz Income' },
            { id: 'expense' as const, label: 'Biz Expense' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setEntryType(m.id)}
              className={`py-2 rounded-lg transition ${
                entryType === m.id ? 'bg-white text-purple-800 shadow-xs' : 'text-slate-600'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Business Profile
            </label>
            <select
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-purple-500 focus:outline-none"
            >
              {businessNames.map((bn) => (
                <option key={bn} value={bn}>
                  {bn}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Channel / Category
            </label>
            <select
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-purple-500 focus:outline-none"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
              <option value="__custom__">+ Enter New Custom Category...</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-purple-500 focus:outline-none"
            />
          </div>
        </div>

        {sourceName === '__custom__' && (
          <div>
            <label className="block text-xs font-bold text-purple-700 mb-1">
              New Custom Category Name
            </label>
            <input
              type="text"
              value={customSource}
              onChange={(e) => setCustomSource(e.target.value)}
              placeholder="e.g. Promotional Flyers / Catering / Walk-in Sales"
              required
              className="w-full rounded-xl border border-purple-300 px-3 py-2 text-sm focus:outline-none"
            />
          </div>
        )}

        {entryType !== 'expense' ? (
          <>
            {/* Optional Quantity × Unit Price */}
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Quantity (Optional)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={quantity}
                  onChange={(e) => {
                    const q = e.target.value;
                    setQuantity(q);
                    const qn = parseFloat(q) || 0;
                    const up = parseFloat(unitPrice) || 0;
                    if (qn > 0 && up > 0) setGrossSales(String(Math.round(qn * up * 100) / 100));
                  }}
                  placeholder="e.g. 10"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Unit Price ₹ (Optional)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={unitPrice}
                  onChange={(e) => {
                    const up = e.target.value;
                    setUnitPrice(up);
                    const qn = parseFloat(quantity) || 0;
                    const upn = parseFloat(up) || 0;
                    if (qn > 0 && upn > 0) setGrossSales(String(Math.round(qn * upn * 100) / 100));
                  }}
                  placeholder="e.g. 250"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Gross Sales (₹)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    step="0.01"
                    value={grossSales}
                    onChange={(e) => setGrossSales(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold focus:outline-none"
                  />
                  <AmountCalculator
                    currentAmount={grossSales}
                    onApply={(val) => setGrossSales(val)}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Other Business Income (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={otherIncome}
                  onChange={(e) => setOtherIncome(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-emerald-700 focus:outline-none"
                />
              </div>
            </div>

            <div className={`grid grid-cols-2 ${showDeliveryFields ? 'sm:grid-cols-4' : 'sm:grid-cols-2'} gap-2.5`}>
              {showDeliveryFields && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Commission (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={platformCommission}
                    onChange={(e) => setPlatformCommission(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-bold text-red-600"
                  />
                </div>
              )}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Advertising (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={advertisingExpenses}
                  onChange={(e) => setAdvertisingExpenses(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-bold text-rose-600"
                />
              </div>
              {showDeliveryFields && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Grocery Ded. (₹)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={groceryDeductions}
                    onChange={(e) => setGroceryDeductions(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-bold text-orange-600"
                  />
                </div>
              )}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Other Ded. (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={otherExpenses}
                  onChange={(e) => setOtherExpenses(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-bold text-red-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Actual Bank / Cash Received (₹) — leave blank to match Net Settlement
              </label>
              <input
                type="number"
                step="0.01"
                value={actualBankReceived}
                onChange={(e) => setActualBankReceived(e.target.value)}
                placeholder={String(previewComputed.netSettlement)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-emerald-700"
              />
            </div>
          </>
        ) : (
          <div className={`grid grid-cols-1 ${showDeliveryFields ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-3`}>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Advertising Expense (₹)
              </label>
              <input
                type="number"
                step="0.01"
                value={advertisingExpenses}
                onChange={(e) => setAdvertisingExpenses(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-rose-600"
              />
            </div>
            {showDeliveryFields && (
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Grocery Purchase (₹)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={groceryDeductions}
                  onChange={(e) => setGroceryDeductions(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-orange-600"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Other Biz Expense (₹)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  step="0.01"
                  value={otherExpenses}
                  onChange={(e) => setOtherExpenses(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-red-600"
                />
                <AmountCalculator
                  currentAmount={otherExpenses}
                  onApply={(val) => setOtherExpenses(val)}
                />
              </div>
            </div>
          </div>
        )}

        {/* Custom Fields */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600">Optional Custom Line Items</span>
            <button
              type="button"
              onClick={addCustomField}
              className="text-xs font-bold text-purple-700 hover:underline"
            >
              + Add Custom Field
            </button>
          </div>
          {customFields.map((cf, i) => (
            <div key={cf.id} className="grid grid-cols-12 gap-2 items-center">
              <input
                type="text"
                placeholder="Label"
                value={cf.label}
                onChange={(e) => {
                  const next = [...customFields];
                  next[i] = { ...cf, label: e.target.value };
                  setCustomFields(next);
                }}
                className="col-span-5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <select
                value={cf.type}
                onChange={(e) => {
                  const next = [...customFields];
                  next[i] = { ...cf, type: e.target.value as 'income' | 'deduction' };
                  setCustomFields(next);
                }}
                className="col-span-3 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="deduction">Deduction</option>
                <option value="income">Income</option>
              </select>
              <input
                type="number"
                placeholder="₹"
                value={cf.amount || ''}
                onChange={(e) => {
                  const next = [...customFields];
                  next[i] = { ...cf, amount: parseFloat(e.target.value) || 0 };
                  setCustomFields(next);
                }}
                className="col-span-3 rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-bold"
              />
              <button
                type="button"
                onClick={() => setCustomFields((prev) => prev.filter((_, idx) => idx !== i))}
                className="col-span-1 text-red-500 text-xs font-bold"
              >
                ✕
              </button>
            </div>
          ))}
        </div>

        {/* Account, Payment Method, Capital Transfer & Visibility */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              {entryType === 'expense' ? 'Paid From Account' : 'Deposited Account'}
            </label>
            <select
              value={bankAccountId}
              onChange={(e) => setBankAccountId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm"
            >
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({formatINR(b.currentBalance)})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => {
                setPaymentMethod(e.target.value);
                if (e.target.value === 'Cash') setBankAccountId('acc-cash');
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm"
            >
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="UPI">UPI</option>
              <option value="Cash">Cash</option>
              <option value="Debit Card">Debit Card</option>
            </select>
          </div>
          {entryType === 'expense' ? (
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Status</label>
              <select
                value={paymentStatus}
                onChange={(e) => setPaymentStatus(e.target.value as 'paid' | 'pending')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm"
              >
                <option value="paid">Paid (Deduct Balance)</option>
                <option value="pending">Pending</option>
              </select>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Capital Tag</label>
              <select
                value={transferDirection}
                onChange={(e) =>
                  setTransferDirection(
                    e.target.value as 'none' | 'owner_contribution' | 'owner_withdrawal'
                  )
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm"
              >
                <option value="none">Standard Business Entry</option>
                <option value="owner_contribution">Owner Capital Added</option>
                <option value="owner_withdrawal">Owner Withdrawal</option>
              </select>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Settlement period, invoice or supplier details"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Visibility</label>
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as VisibilityScope)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="family">Family / Business Shared</option>
              <option value="personal">Personal Only</option>
            </select>
          </div>
        </div>

        {/* Live Calculation Summary */}
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span>
            Computed Net Settlement: <strong>{formatINR(previewComputed.netSettlement)}</strong>
          </span>
          <span>
            Pending Payout: <strong className="text-amber-700">{formatINR(previewComputed.pendingPayout)}</strong>
          </span>
        </div>
      </form>
    </ResponsiveModal>
  );
};

/* --- Helper Modals for Business Profiles, Parties & Inventory --- */

const BusinessProfileModal: React.FC<{
  initial: BusinessProfile | null;
  bankAccounts: { id: string; name: string }[];
  onClose: () => void;
  onSave: (payload: Partial<BusinessProfile>) => Promise<void>;
  onRequestDelete?: () => void;
}> = ({ initial, bankAccounts, onClose, onSave, onRequestDelete }) => {
  const [name, setName] = useState(initial?.name || '');
  const [industryType, setIndustryType] = useState<BusinessIndustryType>(
    initial?.industryType || 'custom'
  );
  const [usesOnlineDeliveryPlatforms, setUsesOnlineDeliveryPlatforms] = useState(
    initial?.usesOnlineDeliveryPlatforms ?? false
  );
  const [defaultBankAccountId, setDefaultBankAccountId] = useState(
    initial?.defaultBankAccountId || bankAccounts[0]?.id || ''
  );
  const [notes, setNotes] = useState(initial?.notes || '');
  const [saving, setSaving] = useState(false);

  return (
    <ResponsiveModal
      isOpen={true}
      onClose={onClose}
      maxWidthClass="max-w-md"
      headerBgClass="bg-[#FBF9F5]"
      title={initial ? `Edit Business: ${initial.name}` : 'Create Business Profile'}
      subtitle="Supports shops, restaurants, clinics, services, freelancing & more"
      footer={
        <div className="flex items-center justify-between gap-2">
          {onRequestDelete ? (
            <button
              type="button"
              onClick={onRequestDelete}
              className="px-3 py-2 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50"
            >
              Delete Business
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="biz-profile-form"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#047857] text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save Business'}
            </button>
          </div>
        </div>
      }
    >
      <form
        id="biz-profile-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          await onSave({
            id: initial?.id,
            name: name.trim(),
            industryType,
            usesOnlineDeliveryPlatforms,
            defaultBankAccountId: defaultBankAccountId || undefined,
            notes: notes.trim(),
            active: true,
          });
          setSaving(false);
        }}
        className="space-y-4"
      >
        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">Business Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Sri Lakshmi Kirana Store or Consulting Studio"
            required
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">Business Industry</label>
          <select
            value={industryType}
            onChange={(e) => {
              const next = e.target.value as BusinessIndustryType;
              setIndustryType(next);
              const preset = BUSINESS_INDUSTRY_OPTIONS.find((opt) => opt.value === next);
              if (preset && !initial) {
                setUsesOnlineDeliveryPlatforms(preset.defaultDeliveryPlatforms);
              }
            }}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {BUSINESS_INDUSTRY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={usesOnlineDeliveryPlatforms}
            onChange={(e) => setUsesOnlineDeliveryPlatforms(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded text-purple-600"
          />
          <span className="text-xs text-slate-700">
            <strong className="block font-bold">Uses Delivery Platforms (Swiggy / Zomato / OWNLY)</strong>
            <span className="text-[11px] text-slate-500">
              Uncheck to hide food-platform commission &amp; grocery deduction fields for shops or services.
            </span>
          </span>
        </label>

        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">Default Account</label>
          <select
            value={defaultBankAccountId}
            onChange={(e) => setDefaultBankAccountId(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {bankAccounts.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="GST / licence / branch details (optional)"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </form>
    </ResponsiveModal>
  );
};

const BusinessPartyModal: React.FC<{
  initial: Partial<BusinessParty>;
  businessNames: string[];
  onClose: () => void;
  onSave: (payload: Partial<BusinessParty>) => Promise<void>;
}> = ({ initial, businessNames, onClose, onSave }) => {
  const [partyType, setPartyType] = useState<'customer' | 'supplier'>(
    initial.partyType || 'customer'
  );
  const [businessName, setBusinessName] = useState(
    initial.businessName || businessNames[0] || 'Primary Business'
  );
  const [name, setName] = useState(initial.name || '');
  const [phone, setPhone] = useState(initial.phone || '');
  const [balanceAmount, setBalanceAmount] = useState(String(initial.balanceAmount ?? 0));
  const [dueDate, setDueDate] = useState(initial.dueDate || '');
  const [notes, setNotes] = useState(initial.notes || '');
  const [saving, setSaving] = useState(false);

  return (
    <ResponsiveModal
      isOpen={true}
      onClose={onClose}
      maxWidthClass="max-w-md"
      headerBgClass="bg-[#FBF9F5]"
      title={initial.id ? `Edit Party: ${initial.name}` : 'Add Customer or Supplier'}
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs font-semibold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="biz-party-form"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-[#047857] text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Party'}
          </button>
        </div>
      }
    >
      <form
        id="biz-party-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          await onSave({
            id: initial.id,
            partyType,
            businessName,
            name: name.trim(),
            phone: phone.trim(),
            balanceAmount: parseFloat(balanceAmount) || 0,
            dueDate,
            notes: notes.trim(),
          });
          setSaving(false);
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-2 gap-2">
          {(['customer', 'supplier'] as const).map((pt) => (
            <button
              key={pt}
              type="button"
              onClick={() => setPartyType(pt)}
              className={`py-2 rounded-xl border text-xs font-bold transition capitalize ${
                partyType === pt
                  ? 'border-purple-700 bg-purple-50 text-purple-900'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              {pt === 'customer' ? 'Customer (Receivable)' : 'Supplier (Payable)'}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Party Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="e.g. Anand Traders"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Business</label>
            <select
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {businessNames.map((bn) => (
                <option key={bn} value={bn}>
                  {bn}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Pending Balance (₹)
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={balanceAmount}
              onChange={(e) => setBalanceAmount(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Due Date</label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">Phone / Contact</label>
          <input
            type="text"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+91 98450 XXXXX"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Terms, GST or invoice notes"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </form>
    </ResponsiveModal>
  );
};

const SettlePartyModal: React.FC<{
  party: BusinessParty;
  bankAccounts: { id: string; name: string; currentBalance: number }[];
  onClose: () => void;
  onSubmit: (params: {
    settlementType: 'credit_sale' | 'payment_received' | 'credit_purchase' | 'payment_made';
    amount: number;
    bankAccountId?: string;
    date?: string;
    notes?: string;
  }) => Promise<void>;
}> = ({ party, bankAccounts, onClose, onSubmit }) => {
  const isCust = party.partyType === 'customer';
  const [settlementType, setSettlementType] = useState<
    'credit_sale' | 'payment_received' | 'credit_purchase' | 'payment_made'
  >(isCust ? 'payment_received' : 'payment_made');
  const [amount, setAmount] = useState(
    Number(party.balanceAmount || 0) > 0 ? String(party.balanceAmount) : ''
  );
  const [bankAccountId, setBankAccountId] = useState(bankAccounts[0]?.id || 'acc-hdfc');
  const [date, setDate] = useState(() => getISTDateString());
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const isBankAffected = settlementType === 'payment_received' || settlementType === 'payment_made';

  return (
    <ResponsiveModal
      isOpen={true}
      onClose={onClose}
      maxWidthClass="max-w-sm"
      headerBgClass={isCust ? 'bg-[#EBF5F0]' : 'bg-rose-50/70'}
      title={`${party.name} Ledger Entry`}
      subtitle={`Current ${isCust ? 'Receivable' : 'Payable'}: ${formatINR(party.balanceAmount)}`}
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs font-semibold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="settle-party-form"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-[#047857] text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Record Entry'}
          </button>
        </div>
      }
    >
      <form
        id="settle-party-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const amt = parseFloat(amount) || 0;
          if (amt <= 0) return;
          setSaving(true);
          await onSubmit({
            settlementType,
            amount: amt,
            bankAccountId: isBankAffected ? bankAccountId : undefined,
            date,
            notes: notes.trim(),
          });
          setSaving(false);
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-2 gap-2">
          {isCust ? (
            <>
              <button
                type="button"
                onClick={() => setSettlementType('payment_received')}
                className={`py-2 rounded-xl border text-xs font-bold ${
                  settlementType === 'payment_received'
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                Payment Received
              </button>
              <button
                type="button"
                onClick={() => setSettlementType('credit_sale')}
                className={`py-2 rounded-xl border text-xs font-bold ${
                  settlementType === 'credit_sale'
                    ? 'border-amber-600 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                + Credit Sale
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setSettlementType('payment_made')}
                className={`py-2 rounded-xl border text-xs font-bold ${
                  settlementType === 'payment_made'
                    ? 'border-rose-600 bg-rose-50 text-rose-900'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                Payment Made
              </button>
              <button
                type="button"
                onClick={() => setSettlementType('credit_purchase')}
                className={`py-2 rounded-xl border text-xs font-bold ${
                  settlementType === 'credit_purchase'
                    ? 'border-amber-600 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                + Credit Bill
              </button>
            </>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Amount (₹)</label>
            <input
              type="number"
              min="0"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        {isBankAffected && (
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              {settlementType === 'payment_received' ? 'Deposit To Account' : 'Paid From Account'}
            </label>
            <select
              value={bankAccountId}
              onChange={(e) => setBankAccountId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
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
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Invoice # or payment reference"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </form>
    </ResponsiveModal>
  );
};

const BusinessInventoryModal: React.FC<{
  initial: Partial<BusinessInventoryItem>;
  businessNames: string[];
  onClose: () => void;
  onSave: (payload: Partial<BusinessInventoryItem>) => Promise<void>;
}> = ({ initial, businessNames, onClose, onSave }) => {
  const [businessName, setBusinessName] = useState(
    initial.businessName || businessNames[0] || 'Primary Business'
  );
  const [itemName, setItemName] = useState(initial.itemName || '');
  const [unit, setUnit] = useState(initial.unit || 'pcs');
  const [quantityOnHand, setQuantityOnHand] = useState(String(initial.quantityOnHand ?? 0));
  const [reorderLevel, setReorderLevel] = useState(String(initial.reorderLevel ?? 5));
  const [unitCost, setUnitCost] = useState(String(initial.unitCost ?? 0));
  const [sellingPrice, setSellingPrice] = useState(String(initial.sellingPrice ?? 0));
  const [notes, setNotes] = useState(initial.notes || '');
  const [saving, setSaving] = useState(false);

  return (
    <ResponsiveModal
      isOpen={true}
      onClose={onClose}
      maxWidthClass="max-w-md"
      headerBgClass="bg-[#FBF9F5]"
      title={initial.id ? `Edit Stock Item: ${initial.itemName}` : 'Add Stock Item'}
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs font-semibold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="biz-inventory-form"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-[#047857] text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Item'}
          </button>
        </div>
      }
    >
      <form
        id="biz-inventory-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          await onSave({
            id: initial.id,
            businessName,
            itemName: itemName.trim(),
            unit: unit.trim() || 'pcs',
            quantityOnHand: parseFloat(quantityOnHand) || 0,
            reorderLevel: parseFloat(reorderLevel) || 0,
            unitCost: parseFloat(unitCost) || 0,
            sellingPrice: parseFloat(sellingPrice) || 0,
            notes: notes.trim(),
          });
          setSaving(false);
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Item Name</label>
            <input
              type="text"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              required
              placeholder="e.g. Basmati Rice 25kg"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Business</label>
            <select
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {businessNames.map((bn) => (
                <option key={bn} value={bn}>
                  {bn}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Qty On Hand</label>
            <input
              type="number"
              min="0"
              step="any"
              value={quantityOnHand}
              onChange={(e) => setQuantityOnHand(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Unit</label>
            <input
              type="text"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="pcs / kg / L"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Reorder At</label>
            <input
              type="number"
              min="0"
              step="any"
              value={reorderLevel}
              onChange={(e) => setReorderLevel(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Unit Cost (₹)</label>
            <input
              type="number"
              min="0"
              step="any"
              value={unitCost}
              onChange={(e) => setUnitCost(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Selling Price (₹)</label>
            <input
              type="number"
              min="0"
              step="any"
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-emerald-700"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Supplier, shelf or batch notes"
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </form>
    </ResponsiveModal>
  );
};
