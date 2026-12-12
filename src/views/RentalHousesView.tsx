import React, { useMemo, useState } from 'react';
import { useFinance } from '../context/FinanceContext';
import { formatINR, getHouseForMonth } from '../utils/finance';
import { formatISTMonthLabel, getISTDateString } from '../utils/dateIST';
import {
  RentalHouse,
  DocumentPhoto,
  RentLeaseDirection,
  RentLeaseEntry,
} from '../types/finance';
import { PhotoViewerModal } from '../components/PhotoViewerModal';
import { ResponsiveModal } from '../components/ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from '../components/AdminDeleteModal';
import {
  Home,
  User,
  Phone,
  Zap,
  Check,
  Clock,
  Camera,
  Edit2,
  Trash2,
  Plus,
  CreditCard,
  History,
  Calendar,
  ArrowLeftRight,
} from 'lucide-react';

const RENT_LEASE_DIRECTION_LABELS: Record<RentLeaseDirection, { label: string; isInflow: boolean }> = {
  rent_paid: { label: 'Rent Paid', isInflow: false },
  rent_received: { label: 'Rent Received', isInflow: true },
  lease_paid: { label: 'Lease Paid', isInflow: false },
  lease_received: { label: 'Lease Received', isInflow: true },
};

export const RentalHousesView: React.FC = () => {
  const {
    db,
    selectedMonth,
    selectedDate,
    saveRentalHouse,
    recordRentalPayment,
    payHouseBescom,
    deleteRentalHouse,
    saveRentLeaseEntry,
    deleteRentLeaseEntry,
    isRecordVisible,
    canSection,
    activeMemberProfile,
  } = useFinance();

  const canAddRent = canSection('rentalHouses', 'add');
  const canEditRent = canSection('rentalHouses', 'edit');
  const canDeleteRent = canSection('rentalHouses', 'delete');

  const [activeSubTab, setActiveSubTab] = useState<'properties' | 'ledger'>('properties');
  const [directionFilter, setDirectionFilter] = useState<'all' | RentLeaseDirection>('all');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [rentLeaseModal, setRentLeaseModal] = useState<Partial<RentLeaseEntry> | null>(null);

  const [editingHouse, setEditingHouse] = useState<RentalHouse | null>(null);
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);
  const [historyHouse, setHistoryHouse] = useState<RentalHouse | null>(null);
  const [rentPayModal, setRentPayModal] = useState<{
    house: RentalHouse;
    amount: string;
    date: string;
    bankAccountId: string;
    notes: string;
  } | null>(null);
  const [bescomPayModal, setBescomPayModal] = useState<{
    house: RentalHouse;
    amount: string;
    date: string;
    bankAccountId: string;
    deductFromAccount: boolean;
    notes: string;
  } | null>(null);
  const [photoModalState, setPhotoModalState] = useState<{
    isOpen: boolean;
    title: string;
    house: RentalHouse | null;
    docType: DocumentPhoto['type'];
  }>({
    isOpen: false,
    title: '',
    house: null,
    docType: 'house',
  });

  const houses = db?.rentalHouses || [];
  const bankAccounts = db?.bankAccounts || [];
  const rentLeaseEntries = useMemo(
    () => (db?.rentLeaseEntries || []).filter((e) => isRecordVisible(e)),
    [db?.rentLeaseEntries, isRecordVisible]
  );
  const monthLabel = formatISTMonthLabel(selectedMonth, 'long');

  const filteredRentLease = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return rentLeaseEntries
      .filter((e) => directionFilter === 'all' || e.entryType === directionFilter)
      .filter((e) => {
        if (!q) return true;
        return (
          (e.propertyName || '').toLowerCase().includes(q) ||
          (e.partyName || '').toLowerCase().includes(q) ||
          (e.description || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [rentLeaseEntries, directionFilter, ledgerSearch]);

  const rentLeaseSummary = useMemo(() => {
    let rentPaid = 0;
    let rentReceived = 0;
    let leasePaid = 0;
    let leaseReceived = 0;
    for (const e of rentLeaseEntries) {
      if (e.status === 'pending') continue;
      const amt = Number(e.amount || 0);
      if (e.entryType === 'rent_paid') rentPaid += amt;
      else if (e.entryType === 'rent_received') rentReceived += amt;
      else if (e.entryType === 'lease_paid') leasePaid += amt;
      else if (e.entryType === 'lease_received') leaseReceived += amt;
    }
    return {
      rentPaid,
      rentReceived,
      leasePaid,
      leaseReceived,
      totalPaid: rentPaid + leasePaid,
      totalReceived: rentReceived + leaseReceived,
    };
  }, [rentLeaseEntries]);

  // Compute month-scoped aggregates cleanly
  const monthSnapshots = houses.map((h) => ({
    house: h,
    snap: getHouseForMonth(h, selectedMonth),
  }));

  const totalRent = monthSnapshots.reduce((sum, item) => sum + item.snap.monthlyRent, 0);
  const totalReceived = monthSnapshots.reduce(
    (sum, item) => sum + item.snap.rentReceivedAmount,
    0
  );
  const totalPending = Math.max(0, totalRent - totalReceived);
  const totalBescom = monthSnapshots.reduce((sum, item) => sum + item.snap.bescomAmount, 0);
  const totalOtherCharges = monthSnapshots.reduce(
    (sum, item) => sum + item.snap.otherCharges,
    0
  );

  // Open photo viewer
  const handleOpenPhotos = (house: RentalHouse, docType: DocumentPhoto['type'], title: string) => {
    setPhotoModalState({
      isOpen: true,
      title: `${house.name}: ${title}`,
      house,
      docType,
    });
  };

  // Save photos update
  const handleSavePhotos = async (updatedPhotos: DocumentPhoto[]): Promise<boolean> => {
    if (!photoModalState.house) return false;
    const ok = await saveRentalHouse({
      ...photoModalState.house,
      photos: updatedPhotos,
    });
    if (ok) {
      setPhotoModalState((prev) =>
        prev.house ? { ...prev, house: { ...prev.house, photos: updatedPhotos } } : prev
      );
    }
    return ok;
  };

  return (
    <div className="space-y-4">
      {/* Overview Top Card — Compact Emerald Luxury */}
      <div className="rounded-2xl luxury-hero-emerald p-4 sm:p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-bold text-[#F3E5AB] uppercase tracking-wider flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              Property, Rent &amp; Lease · {monthLabel}
            </span>
            <h2 className="text-lg sm:text-xl font-black mt-0.5">
              Rent &amp; Lease Management ({houses.length} Houses · {rentLeaseEntries.length} Entries)
            </h2>
          </div>

          {canAddRent && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setRentLeaseModal({
                    entryType: 'rent_paid',
                    date: selectedDate || getISTDateString(),
                    monthKey: selectedMonth,
                    paymentMethod: 'Bank Transfer',
                    bankAccountId: bankAccounts[0]?.id || 'acc-hdfc',
                    status: 'paid',
                  })
                }
                data-testid="add-rent-lease-entry-btn"
                className="flex items-center gap-1.5 px-3.5 py-2 bg-[#D4AF37] text-[#064E3B] font-extrabold rounded-xl shadow hover:bg-[#c5a02f] active:scale-95 transition text-xs"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>Add Rent / Lease Entry</span>
              </button>
              <button
                type="button"
                onClick={() => setIsNewModalOpen(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-white text-[#064E3B] font-bold rounded-xl shadow hover:bg-[#FBF9F5] active:scale-95 transition text-xs"
              >
                <Plus className="w-3.5 h-3.5 stroke-[3]" />
                <span>Add House</span>
              </button>
            </div>
          )}
        </div>

        {/* Metric counters for selectedMonth */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-5 mt-4 pt-3 border-t border-white/15">
          <div>
            <p className="text-[11px] sm:text-xs text-emerald-100 uppercase tracking-wider font-bold">
              Expected Rent ({selectedMonth})
            </p>
            <p className="text-base sm:text-2xl font-extrabold mt-0.5 tabular-nums">{formatINR(totalRent)}</p>
          </div>
          <div>
            <p className="text-[11px] sm:text-xs text-emerald-100 uppercase tracking-wider font-bold">
              Rent Received
            </p>
            <p className="text-base sm:text-2xl font-extrabold text-[#F3E5AB] mt-0.5 tabular-nums">
              {formatINR(totalReceived)}
            </p>
          </div>
          <div>
            <p className="text-[11px] sm:text-xs text-emerald-100 uppercase tracking-wider font-bold">
              Rent Pending
            </p>
            <p className="text-base sm:text-2xl font-extrabold text-amber-300 mt-0.5 tabular-nums">
              {formatINR(totalPending)}
            </p>
          </div>
          <div>
            <p className="text-[11px] sm:text-xs text-emerald-100 uppercase tracking-wider font-bold">
              Rental BESCOM / Charges
            </p>
            <p className="text-base sm:text-xl font-extrabold text-white mt-0.5 tabular-nums">
              {formatINR(totalBescom)}
              {totalOtherCharges > 0 ? ` (+${formatINR(totalOtherCharges)})` : ''}
            </p>
          </div>
        </div>
      </div>

      {/* Sub-Tabs: Rental Properties & BESCOM | Rent & Lease Ledger */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl aurora-glass-card p-2 shadow-2xs">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setActiveSubTab('properties')}
            data-testid="rental-subtab-properties"
            className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition ${
              activeSubTab === 'properties'
                ? 'bg-[#047857] text-white shadow-xs'
                : 'text-slate-600 hover:bg-[#FBF9F5]'
            }`}
          >
            <Home className="w-3.5 h-3.5" />
            <span>Rental Houses &amp; BESCOM ({houses.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('ledger')}
            data-testid="rental-subtab-ledger"
            className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition ${
              activeSubTab === 'ledger'
                ? 'bg-[#047857] text-white shadow-xs'
                : 'text-slate-600 hover:bg-[#FBF9F5]'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Rent &amp; Lease Ledger ({rentLeaseEntries.length})</span>
          </button>
        </div>
        <div className="flex items-center gap-3 px-2 text-[11px] font-semibold text-slate-600 tabular-nums">
          <span>
            Paid: <strong className="text-rose-700">{formatINR(rentLeaseSummary.totalPaid)}</strong>
          </span>
          <span>
            Received: <strong className="text-[#047857]">{formatINR(rentLeaseSummary.totalReceived)}</strong>
          </span>
        </div>
      </div>

      {activeSubTab === 'ledger' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
              <p className="text-xs font-bold text-slate-500">Rent Paid</p>
              <p className="text-lg font-black text-rose-700 mt-1 tabular-nums">
                {formatINR(rentLeaseSummary.rentPaid)}
              </p>
            </div>
            <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
              <p className="text-xs font-bold text-slate-500">Rent Received</p>
              <p className="text-lg font-black text-[#047857] mt-1 tabular-nums">
                {formatINR(rentLeaseSummary.rentReceived)}
              </p>
            </div>
            <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
              <p className="text-xs font-bold text-slate-500">Lease Paid</p>
              <p className="text-lg font-black text-rose-700 mt-1 tabular-nums">
                {formatINR(rentLeaseSummary.leasePaid)}
              </p>
            </div>
            <div className="rounded-2xl aurora-glass-card aurora-interactive p-4">
              <p className="text-xs font-bold text-slate-500">Lease Received</p>
              <p className="text-lg font-black text-[#047857] mt-1 tabular-nums">
                {formatINR(rentLeaseSummary.leaseReceived)}
              </p>
            </div>
          </div>

          <div className="rounded-2xl aurora-glass-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(['all', 'rent_paid', 'rent_received', 'lease_paid', 'lease_received'] as const).map(
                  (dir) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => setDirectionFilter(dir)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                        directionFilter === dir
                          ? 'bg-[#064E3B] text-white'
                          : 'bg-[#FBF9F5] border border-[#E5E7EB] text-slate-700 hover:bg-[#EBF5F0]'
                      }`}
                    >
                      {dir === 'all' ? 'All Entries' : RENT_LEASE_DIRECTION_LABELS[dir].label}
                    </button>
                  )
                )}
              </div>
              <input
                type="search"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Search property, party or notes..."
                className="rounded-xl border border-[#E5E7EB] bg-[#FBF9F5] px-3 py-1.5 text-xs focus:border-[#047857] focus:outline-none"
              />
            </div>

            {filteredRentLease.length === 0 ? (
              <div className="py-10 text-center text-slate-400">
                <p className="text-sm font-semibold text-slate-700">No Rent or Lease entries recorded yet</p>
                <p className="text-xs mt-1">
                  Track Rent Paid, Rent Received, Lease Paid, and Lease Received with automatic bank/cash updates.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-[#E5E7EB] rounded-xl overflow-hidden">
                {filteredRentLease.map((entry) => {
                  const meta = RENT_LEASE_DIRECTION_LABELS[entry.entryType];
                  const bank = bankAccounts.find((b) => b.id === entry.bankAccountId);
                  return (
                    <div
                      key={entry.id}
                      className="p-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#FBF9F5] text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              meta.isInflow
                                ? 'bg-emerald-100 text-[#064E3B]'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {meta.label}
                          </span>
                          <strong className="text-sm text-[#111827]">{entry.propertyName}</strong>
                          {entry.status === 'pending' && (
                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                              Pending
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1">
                          {entry.date}
                          {entry.partyName ? ` · ${entry.partyName}` : ''}
                          {bank ? ` · ${bank.name}` : ''}
                          {entry.paymentMethod ? ` · ${entry.paymentMethod}` : ''}
                          {entry.description ? ` · ${entry.description}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-sm font-black tabular-nums ${
                            meta.isInflow ? 'text-[#047857]' : 'text-rose-700'
                          }`}
                        >
                          {meta.isInflow ? '+' : '-'}
                          {formatINR(entry.amount)}
                        </span>
                        {canEditRent && (
                          <button
                            type="button"
                            onClick={() => setRentLeaseModal(entry)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                            title="Edit entry"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDeleteRent && (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                id: entry.id,
                                entityType: 'Rent & Lease Entry',
                                recordName: `${meta.label} — ${entry.propertyName} (${entry.date})`,
                                amount: entry.amount,
                                balanceImpactNote:
                                  entry.status !== 'pending' && bank
                                    ? `Deleting reverses its balance impact on ${bank.name}.`
                                    : undefined,
                              })
                            }
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                            title="Delete entry"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {activeSubTab === 'properties' && (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {monthSnapshots.map(({ house, snap }) => {
          const housePhotos = house.photos?.filter((p) => p.type === 'house') || [];
          const rentReceipts = house.photos?.filter((p) => p.type === 'rent_receipt') || [];
          const bescomBills = house.photos?.filter((p) => p.type === 'bescom_bill') || [];

          return (
            <div
              key={house.id}
              className="rounded-2xl aurora-glass-card aurora-interactive p-5 shadow-2xs transition flex flex-col justify-between"
            >
              <div>
                {/* Header */}
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="p-2 rounded-xl bg-blue-100 text-blue-700 shrink-0">
                      <Home className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-extrabold text-slate-800 text-base truncate">
                        {house.name}
                      </h3>
                      <p className="text-xs text-slate-500 truncate">{house.address}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setHistoryHouse(house)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-[#047857] hover:bg-[#EBF5F0] transition"
                      title="Payment History"
                    >
                      <History className="w-4 h-4" />
                    </button>
                    {canEditRent && (
                      <button
                        type="button"
                        onClick={() => setEditingHouse(house)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
                        title={`Edit ${house.name} (${monthLabel})`}
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                    )}
                    {canDeleteRent && (
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            id: house.id,
                            entityType: 'Rental House',
                            recordName: `${house.name} (${house.tenantName})`,
                            amount: snap.monthlyRent,
                          })
                        }
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                        title={`Delete ${house.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Tenant Info */}
                <div className="mt-4 p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 flex items-center gap-1">
                      <User className="w-3.5 h-3.5" /> Tenant:
                    </span>
                    <strong className="text-slate-800">{house.tenantName}</strong>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5" /> Contact:
                    </span>
                    <a
                      href={`tel:${house.tenantContact}`}
                      className="text-blue-600 font-semibold hover:underline"
                    >
                      {house.tenantContact}
                    </a>
                  </div>
                </div>

                {/* Monthly Rent Status Box (Month-Isolated) */}
                <div className="mt-3 p-3.5 rounded-xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                        Rent ({selectedMonth})
                      </span>
                      <p className="text-lg font-black text-slate-800">
                        {formatINR(snap.monthlyRent)}
                      </p>
                    </div>

                    {snap.rentStatus === 'received' ? (
                      canEditRent ? (
                        <button
                          type="button"
                          onClick={() =>
                            saveRentalHouse({
                              id: house.id,
                              monthKey: selectedMonth,
                              rentStatus: 'pending',
                              rentReceivedAmount: 0,
                              rentPaymentDate: undefined,
                            } as any)
                          }
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-100 text-emerald-800 hover:bg-emerald-200 transition"
                        >
                          <Check className="w-3.5 h-3.5" /> Received
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-100 text-emerald-800">
                          <Check className="w-3.5 h-3.5" /> Received
                        </span>
                      )
                    ) : canAddRent ? (
                      <button
                        type="button"
                        onClick={() => {
                          const canara = bankAccounts.find((b) => b.id === 'acc-canara');
                          setRentPayModal({
                            house,
                            amount: String(snap.rentPendingAmount || snap.monthlyRent),
                            date: selectedDate || getISTDateString(),
                            bankAccountId:
                              canara?.id || bankAccounts[0]?.id || 'acc-canara',
                            notes: `Rent payment from ${house.tenantName} (${house.name} - ${selectedMonth})`,
                          });
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-100 text-amber-800 hover:bg-amber-200 transition"
                      >
                        <Clock className="w-3.5 h-3.5" /> Record Rent
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-100 text-amber-800">
                        <Clock className="w-3.5 h-3.5" /> Pending
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                    <span>
                      Received: <strong>{formatINR(snap.rentReceivedAmount)}</strong> • Pending:{' '}
                      <strong>{formatINR(snap.rentPendingAmount)}</strong>
                    </span>
                    <span>{snap.rentPaymentDate ? `${snap.rentPaymentDate}` : 'Pending'}</span>
                  </div>
                </div>

                {/* BESCOM Electricity Box (Month-Isolated) */}
                <div className="mt-3 p-3.5 rounded-xl border border-slate-200 bg-amber-50/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Zap className="w-4 h-4 text-amber-500" />
                      <div>
                        <span className="text-[11px] font-bold text-slate-500">
                          BESCOM ({house.bescomAccountNumber})
                        </span>
                        <p className="text-sm font-extrabold text-slate-800">
                          {formatINR(snap.bescomAmount)}
                        </p>
                      </div>
                    </div>

                    {snap.bescomStatus === 'paid' ? (
                      canEditRent ? (
                        <button
                          type="button"
                          onClick={() =>
                            saveRentalHouse({
                              id: house.id,
                              monthKey: selectedMonth,
                              bescomStatus: 'unpaid',
                              bescomPaymentDate: undefined,
                            })
                          }
                          className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-800 hover:bg-emerald-200 transition"
                        >
                          Paid
                        </button>
                      ) : (
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-100 text-emerald-800">
                          Paid
                        </span>
                      )
                    ) : canAddRent ? (
                      <button
                        type="button"
                        onClick={() =>
                          setBescomPayModal({
                            house,
                            amount: String(snap.bescomAmount || house.bescomAmount || 0),
                            date: selectedDate || getISTDateString(),
                            bankAccountId: bankAccounts[0]?.id || 'acc-sbi',
                            deductFromAccount: true,
                            notes: `BESCOM paid for ${house.name} (${selectedMonth})`,
                          })
                        }
                        className="px-2.5 py-1 rounded-lg text-xs font-bold bg-red-100 text-red-700 hover:bg-red-200 transition"
                      >
                        Pay BESCOM
                      </button>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-red-100 text-red-700">
                        Unpaid
                      </span>
                    )}
                  </div>

                  {snap.otherCharges > 0 && (
                    <div className="text-[11px] text-slate-600 pt-1 border-t border-amber-100">
                      Other Charges: <strong>{formatINR(snap.otherCharges)}</strong>
                      {snap.otherChargesNotes ? ` (${snap.otherChargesNotes})` : ''}
                    </div>
                  )}
                </div>

                {house.notes && (
                  <p className="mt-3 text-xs text-slate-500 italic bg-slate-50 p-2.5 rounded-lg border border-slate-100">
                    "{house.notes}"
                  </p>
                )}
              </div>

              {/* Photo & Document Attachments Button Strip */}
              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => handleOpenPhotos(house, 'house', 'House Photos')}
                  className="flex-1 flex items-center justify-center gap-1 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-[11px] font-semibold text-slate-700 transition"
                >
                  <Camera className="w-3.5 h-3.5 text-blue-600" />
                  <span>Photos ({housePhotos.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenPhotos(house, 'rent_receipt', 'Rent Receipts')}
                  className="flex-1 flex items-center justify-center gap-1 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-[11px] font-semibold text-slate-700 transition"
                >
                  <CreditCard className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Receipts ({rentReceipts.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenPhotos(house, 'bescom_bill', 'BESCOM Bills')}
                  className="flex-1 flex items-center justify-center gap-1 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-[11px] font-semibold text-slate-700 transition"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-600" />
                  <span>BESCOM ({bescomBills.length})</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* RECORD RENT PAYMENT MODAL */}
      {rentPayModal && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => setRentPayModal(null)}
          maxWidthClass="max-w-sm"
          headerBgClass="bg-blue-50/70"
          title={`Record Rent — ${rentPayModal.house.name}`}
          subtitle={`Month: ${monthLabel}`}
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRentPayModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="rent-pay-form"
                className="px-5 py-2 rounded-xl bg-blue-600 text-xs font-bold text-white hover:bg-blue-700"
              >
                Confirm Rent Received
              </button>
            </div>
          }
        >
          <form
            id="rent-pay-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await recordRentalPayment(rentPayModal.house.id, {
                amount: parseFloat(rentPayModal.amount) || 0,
                date: rentPayModal.date,
                monthKey: selectedMonth,
                bankAccountId: rentPayModal.bankAccountId,
                notes: rentPayModal.notes,
              });
              if (ok) setRentPayModal(null);
            }}
            className="space-y-3"
          >
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Amount (₹)</label>
              <input
                type="number"
                value={rentPayModal.amount}
                onChange={(e) => setRentPayModal({ ...rentPayModal, amount: e.target.value })}
                required
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-emerald-700"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Payment Date</label>
              <input
                type="date"
                value={rentPayModal.date}
                onChange={(e) => setRentPayModal({ ...rentPayModal, date: e.target.value })}
                required
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                Credit To Account
              </label>
              <select
                value={rentPayModal.bankAccountId}
                onChange={(e) =>
                  setRentPayModal({ ...rentPayModal, bankAccountId: e.target.value })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({formatINR(b.currentBalance)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Notes</label>
              <input
                type="text"
                value={rentPayModal.notes}
                onChange={(e) => setRentPayModal({ ...rentPayModal, notes: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </form>
        </ResponsiveModal>
      )}

      {/* PAY BESCOM MODAL */}
      {bescomPayModal && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => setBescomPayModal(null)}
          maxWidthClass="max-w-sm"
          headerBgClass="bg-amber-50/70"
          title={`Pay BESCOM — ${bescomPayModal.house.name}`}
          subtitle={`Month: ${monthLabel} • Acc: ${bescomPayModal.house.bescomAccountNumber}`}
          footer={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBescomPayModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="bescom-pay-form"
                className="px-5 py-2 rounded-xl bg-amber-600 text-xs font-bold text-white hover:bg-amber-700"
              >
                Mark BESCOM Paid
              </button>
            </div>
          }
        >
          <form
            id="bescom-pay-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await payHouseBescom(bescomPayModal.house.id, {
                amount: parseFloat(bescomPayModal.amount) || 0,
                date: bescomPayModal.date,
                monthKey: selectedMonth,
                bankAccountId: bescomPayModal.bankAccountId,
                deductFromAccount: bescomPayModal.deductFromAccount,
                notes: bescomPayModal.notes,
              });
              if (ok) setBescomPayModal(null);
            }}
            className="space-y-3"
          >
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                BESCOM Bill Amount (₹)
              </label>
              <input
                type="number"
                value={bescomPayModal.amount}
                onChange={(e) => setBescomPayModal({ ...bescomPayModal, amount: e.target.value })}
                required
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-amber-700"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Payment Date</label>
              <input
                type="date"
                value={bescomPayModal.date}
                onChange={(e) => setBescomPayModal({ ...bescomPayModal, date: e.target.value })}
                required
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 pt-1">
              <input
                type="checkbox"
                checked={bescomPayModal.deductFromAccount}
                onChange={(e) =>
                  setBescomPayModal({
                    ...bescomPayModal,
                    deductFromAccount: e.target.checked,
                  })
                }
              />
              <span>Deduct payment from selected Bank/Cash account</span>
            </label>
            {bescomPayModal.deductFromAccount && (
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">
                  Pay From Account
                </label>
                <select
                  value={bescomPayModal.bankAccountId}
                  onChange={(e) =>
                    setBescomPayModal({ ...bescomPayModal, bankAccountId: e.target.value })
                  }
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
          </form>
        </ResponsiveModal>
      )}

      {/* PAYMENT HISTORY MODAL */}
      {historyHouse && (
        <ResponsiveModal
          isOpen={true}
          onClose={() => setHistoryHouse(null)}
          maxWidthClass="max-w-lg"
          headerBgClass="bg-slate-50"
          title={`Payment History — ${historyHouse.name}`}
          subtitle={`${historyHouse.paymentHistory?.length || 0} recorded payments`}
          footer={
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setHistoryHouse(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
          }
        >
          {!historyHouse.paymentHistory || historyHouse.paymentHistory.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No payment history recorded for this property yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {historyHouse.paymentHistory.map((ph) => (
                <div key={ph.id} className="p-3 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold text-slate-800 capitalize">
                      {ph.type} {ph.monthKey ? `(${ph.monthKey})` : ''}
                    </p>
                    <p className="text-slate-500">
                      {ph.date} • {ph.notes || 'Payment'}
                    </p>
                  </div>
                  <strong className="text-sm text-emerald-700">{formatINR(ph.amount)}</strong>
                </div>
              ))}
            </div>
          )}
        </ResponsiveModal>
      )}

      {/* EDIT / ADD HOUSE MODAL */}
      {(editingHouse || isNewModalOpen) && (
        <HouseFormModal
          house={editingHouse}
          selectedMonth={selectedMonth}
          onClose={() => {
            setEditingHouse(null);
            setIsNewModalOpen(false);
          }}
          onSave={async (houseData) => {
            const ok = await saveRentalHouse(houseData);
            if (ok) {
              setEditingHouse(null);
              setIsNewModalOpen(false);
            }
          }}
        />
      )}

      {/* PHOTO VIEWER MODAL */}
      {photoModalState.isOpen && photoModalState.house && (
        <PhotoViewerModal
          isOpen={true}
          title={photoModalState.title}
          photos={photoModalState.house.photos || []}
          documentType={photoModalState.docType}
          onClose={() =>
            setPhotoModalState({ isOpen: false, title: '', house: null, docType: 'house' })
          }
          onSavePhotos={handleSavePhotos}
        />
      )}

      {/* ADD / EDIT RENT & LEASE ENTRY MODAL */}
      {rentLeaseModal && (
        <RentLeaseFormModal
          initial={rentLeaseModal}
          bankAccounts={bankAccounts}
          defaultOwnerMemberId={activeMemberProfile?.id}
          onClose={() => setRentLeaseModal(null)}
          onSave={async (payload) => {
            const ok = await saveRentLeaseEntry(payload);
            if (ok) setRentLeaseModal(null);
          }}
        />
      )}

      {/* PASSWORD-VERIFIED DELETE MODAL */}
      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={(id, pw) =>
          deleteTarget?.entityType === 'Rent & Lease Entry'
            ? deleteRentLeaseEntry(id, pw)
            : deleteRentalHouse(id, pw)
        }
      />
    </div>
  );
};

interface HouseFormModalProps {
  house: RentalHouse | null;
  selectedMonth: string;
  onClose: () => void;
  onSave: (data: Partial<RentalHouse> & { monthKey?: string }) => Promise<void>;
}

const HouseFormModal: React.FC<HouseFormModalProps> = ({
  house,
  selectedMonth,
  onClose,
  onSave,
}) => {
  const monthSnap = house ? getHouseForMonth(house, selectedMonth) : null;

  const [name, setName] = useState(house?.name || '');
  const [address, setAddress] = useState(house?.address || '');
  const [tenantName, setTenantName] = useState(house?.tenantName || '');
  const [tenantContact, setTenantContact] = useState(house?.tenantContact || '');
  const [monthlyRent, setMonthlyRent] = useState(
    String(monthSnap?.monthlyRent ?? house?.monthlyRent ?? '')
  );
  const [rentDueDate, setRentDueDate] = useState(String(house?.rentDueDate ?? 5));
  const [bescomAccountNumber, setBescomAccountNumber] = useState(
    house?.bescomAccountNumber || ''
  );
  const [bescomAmount, setBescomAmount] = useState(
    String(monthSnap?.bescomAmount ?? house?.bescomAmount ?? 0)
  );
  const [bescomDueDate, setBescomDueDate] = useState(house?.bescomDueDate || '');
  const [otherCharges, setOtherCharges] = useState(String(monthSnap?.otherCharges ?? 0));
  const [otherChargesNotes, setOtherChargesNotes] = useState(
    monthSnap?.otherChargesNotes || ''
  );
  const [notes, setNotes] = useState(house?.notes || '');
  const [saving, setSaving] = useState(false);

  return (
    <ResponsiveModal
      isOpen={true}
      onClose={onClose}
      maxWidthClass="max-w-lg"
      headerBgClass="bg-blue-50/70"
      title={house ? `Edit ${house.name}` : 'Add New Rental House'}
      subtitle={`Month-scoped values apply strictly to ${selectedMonth} (history stays intact)`}
      footer={
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="house-edit-form"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-blue-600 text-xs sm:text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save House'}
          </button>
        </div>
      }
    >
      <form
        id="house-edit-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          await onSave({
            id: house?.id,
            monthKey: selectedMonth,
            name,
            address,
            tenantName,
            tenantContact,
            monthlyRent: parseFloat(monthlyRent) || 0,
            rentDueDate: parseInt(rentDueDate, 10) || 5,
            bescomAccountNumber,
            bescomAmount: parseFloat(bescomAmount) || 0,
            bescomDueDate,
            otherCharges: parseFloat(otherCharges) || 0,
            otherChargesNotes,
            notes,
          });
          setSaving(false);
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">House Name / No.</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. House 4"
              required
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Rent ({selectedMonth}) (₹)
            </label>
            <input
              type="number"
              value={monthlyRent}
              onChange={(e) => setMonthlyRent(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-bold text-blue-700"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">Property Address</label>
          <input
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Tenant Name</label>
            <input
              type="text"
              value={tenantName}
              onChange={(e) => setTenantName(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Tenant Contact</label>
            <input
              type="text"
              value={tenantContact}
              onChange={(e) => setTenantContact(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Rent Due Day</label>
            <input
              type="number"
              min="1"
              max="31"
              value={rentDueDate}
              onChange={(e) => setRentDueDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">BESCOM Acc No.</label>
            <input
              type="text"
              value={bescomAccountNumber}
              onChange={(e) => setBescomAccountNumber(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              BESCOM Bill ({selectedMonth}) (₹)
            </label>
            <input
              type="number"
              value={bescomAmount}
              onChange={(e) => setBescomAmount(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">BESCOM Due Date</label>
            <input
              type="date"
              value={bescomDueDate}
              onChange={(e) => setBescomDueDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Other Charges ({selectedMonth}) (₹)
            </label>
            <input
              type="number"
              value={otherCharges}
              onChange={(e) => setOtherCharges(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              Other Charges Note
            </label>
            <input
              type="text"
              value={otherChargesNotes}
              onChange={(e) => setOtherChargesNotes(e.target.value)}
              placeholder="e.g. Water / maintenance"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">Property Notes</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
          />
        </div>
      </form>
    </ResponsiveModal>
  );
};

interface RentLeaseFormModalProps {
  initial: Partial<RentLeaseEntry>;
  bankAccounts: { id: string; name: string; currentBalance: number }[];
  defaultOwnerMemberId?: string;
  onClose: () => void;
  onSave: (payload: Partial<RentLeaseEntry>) => Promise<void>;
}

const RentLeaseFormModal: React.FC<RentLeaseFormModalProps> = ({
  initial,
  bankAccounts,
  defaultOwnerMemberId,
  onClose,
  onSave,
}) => {
  const [entryType, setEntryType] = useState<RentLeaseDirection>(initial.entryType || 'rent_paid');
  const [propertyName, setPropertyName] = useState(initial.propertyName || '');
  const [partyName, setPartyName] = useState(initial.partyName || '');
  const [amount, setAmount] = useState(initial.amount ? String(initial.amount) : '');
  const [date, setDate] = useState(initial.date || getISTDateString());
  const [paymentMethod, setPaymentMethod] = useState(initial.paymentMethod || 'Bank Transfer');
  const [bankAccountId, setBankAccountId] = useState(
    initial.bankAccountId || bankAccounts[0]?.id || 'acc-hdfc'
  );
  const [status, setStatus] = useState<'paid' | 'received' | 'pending'>(
    initial.status ||
      (entryType === 'rent_received' || entryType === 'lease_received' ? 'received' : 'paid')
  );
  const [description, setDescription] = useState(initial.description || '');
  const [saving, setSaving] = useState(false);

  const isInflow = entryType === 'rent_received' || entryType === 'lease_received';

  return (
    <ResponsiveModal
      isOpen={true}
      onClose={onClose}
      maxWidthClass="max-w-md"
      headerBgClass="bg-[#FBF9F5]"
      title={initial.id ? 'Edit Rent / Lease Entry' : 'Record Rent / Lease Entry'}
      subtitle="Supports Rent Paid, Rent Received, Lease Paid & Lease Received"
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
            form="rent-lease-entry-form"
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-[#047857] text-xs font-bold text-white hover:bg-[#064E3B] disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Entry'}
          </button>
        </div>
      }
    >
      <form
        id="rent-lease-entry-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const amt = parseFloat(amount) || 0;
          if (!propertyName.trim() || amt <= 0) return;
          setSaving(true);
          await onSave({
            id: initial.id,
            entryType,
            propertyName: propertyName.trim(),
            partyName: partyName.trim() || undefined,
            amount: amt,
            date,
            monthKey: date.slice(0, 7),
            paymentMethod,
            bankAccountId,
            status: status === 'pending' ? 'pending' : isInflow ? 'received' : 'paid',
            description: description.trim() || undefined,
            ownerMemberId: initial.ownerMemberId || defaultOwnerMemberId,
          });
          setSaving(false);
        }}
        className="space-y-3.5"
      >
        <div className="grid grid-cols-2 gap-2">
          {(['rent_paid', 'rent_received', 'lease_paid', 'lease_received'] as const).map((dir) => {
            const meta = RENT_LEASE_DIRECTION_LABELS[dir];
            const active = entryType === dir;
            return (
              <button
                key={dir}
                type="button"
                onClick={() => {
                  setEntryType(dir);
                  if (status !== 'pending') {
                    setStatus(meta.isInflow ? 'received' : 'paid');
                  }
                }}
                className={`py-2 px-2 rounded-xl border text-xs font-bold transition ${
                  active
                    ? 'bg-[#047857] text-white border-[#047857]'
                    : 'bg-[#FBF9F5] text-slate-700 border-[#E5E7EB]'
                }`}
              >
                {meta.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Property Name</label>
            <input
              type="text"
              value={propertyName}
              onChange={(e) => setPropertyName(e.target.value)}
              placeholder="e.g. Shop No. 2 / Home Rent"
              required
              className="w-full rounded-xl border border-[#E5E7EB] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">
              {isInflow ? 'Tenant / Payer' : 'Landlord / Owner'}
            </label>
            <input
              type="text"
              value={partyName}
              onChange={(e) => setPartyName(e.target.value)}
              placeholder="Optional party name"
              className="w-full rounded-xl border border-[#E5E7EB] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Amount (₹)</label>
            <input
              type="number"
              min="1"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
              className="w-full rounded-xl border border-[#E5E7EB] px-3 py-2 text-sm font-bold text-[#064E3B]"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              className="w-full rounded-xl border border-[#E5E7EB] px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => {
                setPaymentMethod(e.target.value);
                if (e.target.value === 'Cash') setBankAccountId('acc-cash');
              }}
              className="w-full rounded-xl border border-[#E5E7EB] px-3 py-2 text-xs sm:text-sm"
            >
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="UPI">UPI</option>
              <option value="Cash">Cash</option>
              <option value="Cheque">Cheque</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Account</label>
            <select
              value={bankAccountId}
              onChange={(e) => setBankAccountId(e.target.value)}
              className="w-full rounded-xl border border-[#E5E7EB] px-3 py-2 text-xs sm:text-sm"
            >
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({formatINR(b.currentBalance)})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Status</label>
            <select
              value={status === 'pending' ? 'pending' : 'settled'}
              onChange={(e) =>
                setStatus(e.target.value === 'pending' ? 'pending' : isInflow ? 'received' : 'paid')
              }
              className="w-full rounded-xl border border-[#E5E7EB] px-3 py-2 text-xs sm:text-sm"
            >
              <option value="settled">{isInflow ? 'Received' : 'Paid'}</option>
              <option value="pending">Pending</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-600 mb-1">Description / Notes</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Agreement period, deposit, or monthly note"
            className="w-full rounded-xl border border-[#E5E7EB] px-3 py-2 text-sm"
          />
        </div>
      </form>
    </ResponsiveModal>
  );
};
