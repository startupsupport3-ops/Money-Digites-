import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFinance } from '../context/FinanceContext';
import { useBackOverlay } from '../context/BackNavigationContext';
import { NavTab } from './Navigation';
import { formatINR } from '../utils/finance';
import { formatISTDateLabel, getISTDateString } from '../utils/dateIST';
import {
  DashboardFilterPreset,
  resolveDashboardDateRange,
} from '../utils/dashboardFilters';
import { AppSectionId, ModuleVisibility } from '../types/finance';
import {
  Search,
  X,
  Receipt,
  Wallet,
  Briefcase,
  Car,
  Coins,
  Home,
  Landmark,
  Building2,
  ArrowUpRight,
  Calendar,
  Sparkles,
} from 'lucide-react';

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateTo: (tab: NavTab) => void;
}

type SearchDateFilterMode =
  | 'all'
  | 'today'
  | 'last_7_days'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'previous_month'
  | 'single_date'
  | 'custom_range';

interface SearchHit {
  id: string;
  tab: NavTab;
  sectionId: AppSectionId;
  groupLabel: string;
  title: string;
  subtitle: string;
  date?: string;
  amount?: number;
  amountTone?: 'income' | 'expense' | 'neutral';
  icon: React.ComponentType<{ className?: string }>;
  badgeTone: string;
}

const DATE_PRESET_BUTTONS: Array<{ id: SearchDateFilterMode; label: string }> = [
  { id: 'all', label: 'All Dates' },
  { id: 'today', label: 'Today' },
  { id: 'last_7_days', label: 'Last 7 Days' },
  { id: 'this_week', label: 'This Week' },
  { id: 'last_week', label: 'Last Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'previous_month', label: 'Previous Month' },
  { id: 'single_date', label: 'Single Date' },
  { id: 'custom_range', label: 'Custom Range' },
];

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  onClose,
  onNavigateTo,
}) => {
  const { db, canSection, selectedMonth } = useFinance();
  const todayIST = getISTDateString();
  const [query, setQuery] = useState('');
  const [dateMode, setDateMode] = useState<SearchDateFilterMode>('all');
  const [singleDate, setSingleDate] = useState(todayIST);
  const [fromDate, setFromDate] = useState(`${selectedMonth}-01`);
  const [toDate, setToDate] = useState(todayIST);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useBackOverlay(isOpen, onClose);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setDateMode('all');
      setSingleDate(getISTDateString());
      const t = setTimeout(() => {
        inputRef.current?.focus();
      }, 30);
      return () => clearTimeout(t);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const modules: Partial<ModuleVisibility> = db?.settings?.modules || {};

  const activeRange = useMemo(() => {
    if (dateMode === 'all') return null;
    return resolveDashboardDateRange(dateMode as DashboardFilterPreset, {
      referenceDateStr: todayIST,
      selectedMonth,
      customSingleDate: singleDate,
      customFromDate: fromDate,
      customToDate: toDate,
    });
  }, [dateMode, todayIST, selectedMonth, singleDate, fromDate, toDate]);

  const instantSuggestions = useMemo(() => {
    if (!db) return [];
    const items: Array<{ label: string; queryText: string; tab?: NavTab }> = [];
    const seen = new Set<string>();
    for (const exp of db.expenses || []) {
      const label = (exp.categoryName || exp.payee || '').trim();
      if (label && !seen.has(label.toLowerCase())) {
        seen.add(label.toLowerCase());
        items.push({ label, queryText: label });
      }
      if (items.length >= 4) break;
    }
    for (const inc of db.incomes || []) {
      const label = (inc.source || '').trim();
      if (label && !seen.has(label.toLowerCase())) {
        seen.add(label.toLowerCase());
        items.push({ label, queryText: label });
      }
      if (items.length >= 6) break;
    }
    return items.slice(0, 6);
  }, [db]);

  const results = useMemo<SearchHit[]>(() => {
    if (!db) return [];
    const q = query.trim().toLowerCase();
    const hits: SearchHit[] = [];

    const matchesDate = (recordDate?: string): boolean => {
      if (!activeRange) return true;
      if (!recordDate || !/^\d{4}-\d{2}-\d{2}$/.test(recordDate)) return false;
      return recordDate >= activeRange.fromDate && recordDate <= activeRange.toDate;
    };

    const pushIfMatch = (haystack: (string | number | undefined | null)[], hit: SearchHit) => {
      if (!matchesDate(hit.date)) return;
      if (q) {
        const joined = haystack
          .filter((v) => v !== undefined && v !== null && v !== '')
          .join(' ')
          .toLowerCase();
        if (!joined.includes(q)) return;
      }
      hits.push(hit);
    };

    if (canSection('expenses', 'view')) {
      for (const exp of [...(db.expenses || [])].sort((a, b) => b.date.localeCompare(a.date))) {
        pushIfMatch(
          [
            exp.payee,
            exp.categoryName,
            exp.subcategory,
            exp.description,
            exp.notes,
            exp.paymentMethod,
            exp.amount,
            exp.date,
          ],
          {
            id: `exp-${exp.id}`,
            tab: 'expenses',
            sectionId: 'expenses',
            groupLabel: 'Expense',
            title: exp.payee || exp.categoryName || 'Expense',
            subtitle: [
              exp.categoryName,
              exp.paymentMethod || 'Payment',
              exp.date ? formatISTDateLabel(exp.date) : '',
            ]
              .filter(Boolean)
              .join(' · '),
            date: exp.date,
            amount: exp.amount,
            amountTone: 'expense',
            icon: Receipt,
            badgeTone: 'bg-rose-50 border-rose-200 text-rose-600',
          }
        );
      }
    }

    if (modules.credits !== false && canSection('income', 'view')) {
      for (const inc of [...(db.incomes || [])].sort((a, b) => b.date.localeCompare(a.date))) {
        pushIfMatch(
          [inc.source, inc.category, inc.description, inc.paymentMethod, inc.amount, inc.date],
          {
            id: `inc-${inc.id}`,
            tab: 'credits',
            sectionId: 'income',
            groupLabel: 'Income',
            title: inc.source || inc.description || 'Income',
            subtitle: [
              inc.category,
              inc.incomeStatus === 'expected' ? 'Expected' : 'Received',
              inc.date ? formatISTDateLabel(inc.date) : '',
            ]
              .filter(Boolean)
              .join(' · '),
            date: inc.date,
            amount: inc.amount,
            amountTone: 'income',
            icon: Wallet,
            badgeTone: 'bg-emerald-50 border-emerald-200 text-[#047857]',
          }
        );
      }
    }

    if (!activeRange && modules.bankAccounts !== false && canSection('bankAccounts', 'view')) {
      for (const acc of db.bankAccounts || []) {
        pushIfMatch(
          [acc.name, acc.nickname, acc.accountNumberMask, acc.accountType, acc.currentBalance],
          {
            id: `acc-${acc.id}`,
            tab: 'bankAccounts',
            sectionId: 'bankAccounts',
            groupLabel: acc.accountType === 'cash' ? 'Cash Wallet' : 'Bank Account',
            title: acc.nickname || acc.name,
            subtitle: [acc.accountNumberMask || 'Active Account', acc.accountStatus || 'Active']
              .filter(Boolean)
              .join(' · '),
            amount: acc.currentBalance,
            amountTone: 'neutral',
            icon: Building2,
            badgeTone: 'bg-blue-50 border-blue-200 text-[#2563EB]',
          }
        );
      }
    }

    if (modules.rentalHouses !== false && canSection('rentalHouses', 'view')) {
      for (const entry of [...(db.rentLeaseEntries || [])].sort((a, b) =>
        b.date.localeCompare(a.date)
      )) {
        const isIncoming = entry.entryType === 'rent_received' || entry.entryType === 'lease_received';
        pushIfMatch(
          [entry.propertyName, entry.partyName, entry.description, entry.entryType, entry.amount, entry.date],
          {
            id: `rl-${entry.id}`,
            tab: 'rentalHouses',
            sectionId: 'rentalHouses',
            groupLabel: 'Rent & Lease',
            title: entry.propertyName,
            subtitle: [
              entry.partyName,
              entry.entryType.replace('_', ' '),
              entry.date ? formatISTDateLabel(entry.date) : '',
            ]
              .filter(Boolean)
              .join(' · '),
            date: entry.date,
            amount: entry.amount,
            amountTone: isIncoming ? 'income' : 'expense',
            icon: Home,
            badgeTone: 'bg-indigo-50 border-indigo-200 text-indigo-600',
          }
        );
      }
      if (!activeRange) {
        for (const h of db.rentalHouses || []) {
          pushIfMatch([h.name, h.tenantName, h.address, h.monthlyRent], {
            id: `house-${h.id}`,
            tab: 'rentalHouses',
            sectionId: 'rentalHouses',
            groupLabel: 'Rental Property',
            title: h.name,
            subtitle: [h.tenantName, h.rentStatus === 'received' ? 'Rent Received' : 'Rent Pending']
              .filter(Boolean)
              .join(' · '),
            amount: h.monthlyRent,
            amountTone: 'income',
            icon: Home,
            badgeTone: 'bg-indigo-50 border-indigo-200 text-indigo-600',
          });
        }
      }
    }

    if (modules.business !== false && canSection('business', 'view')) {
      for (const b of [...(db.businessRecords || [])].sort((a, b) => b.date.localeCompare(a.date))) {
        const amt = b.actualBankReceived || b.netSettlement || b.grossSales || 0;
        pushIfMatch([b.sourceName, b.partyName, b.category, b.notes, amt, b.date], {
          id: `biz-${b.id}`,
          tab: 'business',
          sectionId: 'business',
          groupLabel: 'Business',
          title: b.sourceName || b.category || 'Business Record',
          subtitle: [
            b.category || b.entryType,
            b.partyName,
            b.date ? formatISTDateLabel(b.date) : '',
          ]
            .filter(Boolean)
            .join(' · '),
          date: b.date,
          amount: amt,
          amountTone: b.entryType === 'expense' ? 'expense' : 'income',
          icon: Briefcase,
          badgeTone: 'bg-teal-50 border-teal-200 text-[#0D9488]',
        });
      }
    }

    if (!activeRange && modules.vehicles !== false && canSection('vehicles', 'view')) {
      for (const v of db.vehicles || []) {
        const makeModel = `${v.brand || ''} ${v.model || ''}`.trim();
        pushIfMatch([v.name, v.registrationNumber, makeModel, v.vehicleType], {
          id: `veh-${v.id}`,
          tab: 'vehicles',
          sectionId: 'vehicles',
          groupLabel: 'Vehicle',
          title: v.name,
          subtitle: [v.registrationNumber, makeModel, `${v.currentOdometer || 0} km`]
            .filter(Boolean)
            .join(' · '),
          icon: Car,
          badgeTone: 'bg-emerald-50 border-emerald-200 text-[#047857]',
        });
      }
    }

    if (modules.chitti !== false && canSection('chitti', 'view')) {
      for (const c of db.chittis || []) {
        if (!activeRange) {
          pushIfMatch([c.name, c.totalPotAmount, c.monthlyInstallment], {
            id: `chit-${c.id}`,
            tab: 'chitti',
            sectionId: 'chitti',
            groupLabel: 'Chitty',
            title: c.name,
            subtitle: `Installment ${formatINR(c.monthlyInstallment)} · ${c.totalMonths} months`,
            amount: c.totalPotAmount,
            amountTone: 'neutral',
            icon: Coins,
            badgeTone: 'bg-amber-50 border-amber-200 text-[#B45309]',
          });
        } else {
          for (const p of c.paymentHistory || []) {
            if (!p.date) continue;
            pushIfMatch([c.name, p.date, p.amountPaid, p.monthLabel || ''], {
              id: `chitpay-${c.id}-${p.id}`,
              tab: 'chitti',
              sectionId: 'chitti',
              groupLabel: 'Chitty Payment',
              title: `${c.name}${p.monthLabel ? ` · ${p.monthLabel}` : ''}`,
              subtitle: formatISTDateLabel(p.date),
              date: p.date,
              amount: p.amountPaid,
              amountTone: 'expense',
              icon: Coins,
              badgeTone: 'bg-amber-50 border-amber-200 text-[#B45309]',
            });
          }
        }
      }
    }

    if (!activeRange && modules.loans !== false && canSection('loans', 'view')) {
      for (const l of db.loans || []) {
        pushIfMatch([l.lender, l.name, l.notes, l.remainingBalance], {
          id: `loan-${l.id}`,
          tab: 'loans',
          sectionId: 'loans',
          groupLabel: 'Loan',
          title: l.lender || l.name,
          subtitle: [l.name, `EMI ${formatINR(l.emiAmount)}`].filter(Boolean).join(' · '),
          amount: l.remainingBalance,
          amountTone: 'expense',
          icon: Landmark,
          badgeTone: 'bg-violet-50 border-violet-200 text-[#7C3AED]',
        });
      }
    }

    return hits.slice(0, q || activeRange ? 45 : 12);
  }, [db, query, canSection, modules, activeRange]);

  if (!isOpen || !db) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center bg-slate-950/60 backdrop-blur-xs p-3 pt-4 sm:p-5 sm:pt-10 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Global Search"
      data-testid="global-search-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl aurora-glass-card border border-emerald-900/15 shadow-2xl overflow-hidden animate-modal-enter">
        {/* Search Input Header */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200/80 bg-gradient-to-r from-[#FAF8F3] via-emerald-50/75 to-white">
          <Search className="w-4 h-4 text-[#047857] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search expenses, income, banks, business, vehicles, chitty, rent, loans..."
            data-testid="global-search-input"
            className="flex-1 bg-transparent text-sm font-medium text-[#0F172A] placeholder:text-slate-400 focus:outline-none border-none shadow-none!"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="p-1 rounded-lg text-slate-500 hover:text-[#0F172A] hover:bg-emerald-50 transition"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-600 hover:text-[#064E3B] hover:border-emerald-300 transition"
          >
            ESC
          </button>
        </div>

        {/* Instant Suggestions Strip */}
        {instantSuggestions.length > 0 && (
          <div
            data-testid="search-instant-suggestions"
            className="px-4 py-2 border-b border-slate-200/70 bg-white/75 flex items-center gap-1.5 flex-wrap"
          >
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#047857] mr-1">
              <Sparkles className="w-3 h-3" />
              Suggestions:
            </span>
            {instantSuggestions.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => setQuery(s.queryText)}
                className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-2 py-0.5 text-[11px] font-semibold text-[#064E3B] hover:bg-emerald-100 active:scale-95 transition"
              >
                {s.label}
              </button>
            ))}
          </div>
        )}

        {/* Compact Date Filter & Calendar Bar */}
        <div
          data-testid="search-date-filter-bar"
          className="px-4 py-2.5 border-b border-slate-200/70 bg-[#FAF8F3]/90 space-y-2"
        >
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 mr-1">
              <Calendar className="w-3.5 h-3.5 text-[#0D9488]" />
              Date Filter:
            </span>
            {DATE_PRESET_BUTTONS.map((preset) => {
              const active = dateMode === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setDateMode(preset.id)}
                  data-testid={`search-date-preset-${preset.id}`}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border active:scale-95 transition ${
                    active
                      ? 'bg-gradient-to-r from-[#064E3B] to-[#0D9488] border-[#D4AF37]/60 text-white shadow-sm'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-emerald-50 hover:border-emerald-300'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          {dateMode === 'single_date' && (
            <div className="flex items-center gap-2 pt-1">
              <label className="text-[11px] font-bold text-[#064E3B]">Pick Date:</label>
              <input
                type="date"
                value={singleDate}
                onChange={(e) => setSingleDate(e.target.value)}
                data-testid="search-single-date-input"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] focus:border-[#047857] focus:outline-none"
              />
            </div>
          )}

          {dateMode === 'custom_range' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label className="text-[11px] font-bold text-[#064E3B]">From:</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                data-testid="search-range-from-input"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] focus:border-[#047857] focus:outline-none"
              />
              <label className="text-[11px] font-bold text-[#064E3B]">To:</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                data-testid="search-range-to-input"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] focus:border-[#047857] focus:outline-none"
              />
            </div>
          )}

          {activeRange && (
            <p className="text-[11px] font-semibold text-[#047857]">
              Showing records for: {activeRange.label}
            </p>
          )}
        </div>

        {/* Search Results */}
        <div className="max-h-[52vh] overflow-y-auto divide-y divide-slate-100 bg-white/85">
          {results.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-slate-500">
              {query.trim() || activeRange
                ? 'No matching records found for your current search/date filter.'
                : 'Type to search across your entire financial workspace.'}
            </div>
          ) : (
            results.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onNavigateTo(item.tab);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-emerald-50/70 transition group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${item.badgeTone}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0F172A] truncate">{item.title}</p>
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        {item.groupLabel}
                        {item.subtitle ? ` · ${item.subtitle}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {typeof item.amount === 'number' && (
                      <span
                        className={`text-sm font-bold tabular-nums ${
                          item.amountTone === 'income'
                            ? 'text-[#047857]'
                            : item.amountTone === 'expense'
                              ? 'text-rose-600'
                              : 'text-[#0F172A]'
                        }`}
                      >
                        {formatINR(item.amount)}
                      </span>
                    )}
                    <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-[#047857] transition" />
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 bg-[#FAF8F3] border-t border-slate-200/80 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            {results.length} result{results.length === 1 ? '' : 's'} shown
          </span>
          <span className="hidden sm:inline">Shortcut: Ctrl+K / Cmd+K</span>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
};
