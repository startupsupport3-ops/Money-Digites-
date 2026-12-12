import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Category } from '../types/finance';
import { CATEGORY_COLOR_PALETTE, getEnabledCategories } from '../utils/expenseHelpers';
import { formatINR } from '../utils/finance';
import { getISTYearMonth } from '../utils/dateIST';
import { ResponsiveModal } from './ResponsiveModal';
import { AdminDeleteModal, DeleteTargetInfo } from './AdminDeleteModal';
import { useFinance } from '../context/FinanceContext';
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  Briefcase,
  Car,
  Check,
  ChevronDown,
  Coffee,
  Droplet,
  Droplets,
  Edit2,
  Flame,
  FolderPlus,
  Fuel,
  GraduationCap,
  Heart,
  Home,
  Package,
  Plus,
  Receipt,
  Salad,
  Search,
  Settings2,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Tag,
  Trash2,
  Users,
  Utensils,
  Wifi,
  X,
  Zap,
} from 'lucide-react';

export interface CategoryIconOption {
  id: string;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}

export const CATEGORY_ICON_OPTIONS: CategoryIconOption[] = [
  { id: 'ShoppingCart', label: 'Groceries', Icon: ShoppingCart },
  { id: 'ShoppingBag', label: 'Shopping', Icon: ShoppingBag },
  { id: 'Home', label: 'Home', Icon: Home },
  { id: 'Salad', label: 'Vegetables', Icon: Salad },
  { id: 'Package', label: 'Basic Needs', Icon: Package },
  { id: 'Car', label: 'Transport', Icon: Car },
  { id: 'Heart', label: 'Medical', Icon: Heart },
  { id: 'Zap', label: 'Electricity', Icon: Zap },
  { id: 'Fuel', label: 'Fuel / Petrol', Icon: Fuel },
  { id: 'Droplet', label: 'Milk / Dairy', Icon: Droplet },
  { id: 'Droplets', label: 'Water', Icon: Droplets },
  { id: 'Flame', label: 'LPG / Gas', Icon: Flame },
  { id: 'Utensils', label: 'Meals', Icon: Utensils },
  { id: 'Coffee', label: 'Bakery', Icon: Coffee },
  { id: 'BookOpen', label: 'Tuition', Icon: BookOpen },
  { id: 'GraduationCap', label: 'School', Icon: GraduationCap },
  { id: 'Smartphone', label: 'Mobile', Icon: Smartphone },
  { id: 'Wifi', label: 'Internet', Icon: Wifi },
  { id: 'Sparkles', label: 'Festivals', Icon: Sparkles },
  { id: 'Users', label: 'Family', Icon: Users },
  { id: 'Briefcase', label: 'Business', Icon: Briefcase },
  { id: 'Receipt', label: 'Bills', Icon: Receipt },
  { id: 'Tag', label: 'General', Icon: Tag },
];

const ICON_MAP = new Map<string, React.ComponentType<{ className?: string }>>(
  CATEGORY_ICON_OPTIONS.map((o) => [o.id.toLowerCase(), o.Icon])
);

export function resolveCategoryIcon(
  iconName?: string,
  categoryName?: string
): React.ComponentType<{ className?: string }> {
  if (iconName) {
    const clean = iconName.trim().toLowerCase();
    const direct = ICON_MAP.get(clean);
    if (direct) return direct;
    if (clean === 'shopping-cart') return ShoppingCart;
    if (clean === 'milk') return Droplet;
    if (clean === 'zap') return Zap;
    if (clean === 'briefcase') return Briefcase;
  }

  const label = String(categoryName || '').toLowerCase();
  if (label.includes('grocer') || label.includes('kirana')) return ShoppingCart;
  if (label.includes('online') || label.includes('shop')) return ShoppingBag;
  if (label.includes('home') || label.includes('house') || label.includes('rent')) return Home;
  if (label.includes('veg') || label.includes('fruit')) return Salad;
  if (label.includes('basic') || label.includes('essential')) return Package;
  if (label.includes('transport') || label.includes('travel') || label.includes('auto')) return Car;
  if (label.includes('petrol') || label.includes('fuel') || label.includes('diesel')) return Fuel;
  if (label.includes('med') || label.includes('health') || label.includes('doctor')) return Heart;
  if (label.includes('electric') || label.includes('bescom') || label.includes('power')) return Zap;
  if (label.includes('milk') || label.includes('dairy')) return Droplet;
  if (label.includes('water')) return Droplets;
  if (label.includes('lpg') || label.includes('gas')) return Flame;
  if (label.includes('meal') || label.includes('food')) return Utensils;
  if (label.includes('bakery') || label.includes('coffee')) return Coffee;
  if (label.includes('tuition')) return BookOpen;
  if (label.includes('school') || label.includes('college')) return GraduationCap;
  if (label.includes('mobile') || label.includes('recharge')) return Smartphone;
  if (label.includes('internet') || label.includes('wifi')) return Wifi;
  if (label.includes('festival')) return Sparkles;
  if (label.includes('family')) return Users;
  if (label.includes('business')) return Briefcase;
  return Tag;
}

interface ExpenseCategorySelectorProps {
  categories: Category[];
  value: string;
  fallbackName?: string;
  onChange: (categoryId: string, categoryName: string) => void;
  onSaveCategory: (cat: Partial<Category>) => Promise<boolean>;
  onOpenManageCategories?: () => void;
}

export const ExpenseCategorySelector: React.FC<ExpenseCategorySelectorProps> = ({
  categories,
  value,
  fallbackName,
  onChange,
  onSaveCategory,
  onOpenManageCategories,
}) => {
  const { translate } = useFinance();
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(CATEGORY_COLOR_PALETTE[2] || '#10B981');
  const [newIconName, setNewIconName] = useState('Tag');
  const [addError, setAddError] = useState<string | null>(null);
  const [savingNew, setSavingNew] = useState(false);
  const savingNewRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selectableCategories = useMemo(() => {
    const active = getEnabledCategories(categories);
    const current = categories.find((c) => c.id === value);
    if (current && !active.some((a) => a.id === current.id)) {
      return [current, ...active];
    }
    return active;
  }, [categories, value]);

  const categoryNameMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === value),
    [categories, value]
  );

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return selectableCategories;
    return selectableCategories.filter((c) => c.name.toLowerCase().includes(q));
  }, [selectableCategories, search]);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  const handleQuickAdd = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      setAddError('Enter a category name.');
      return;
    }
    const dup = categories.find((c) => c.name.trim().toLowerCase() === trimmed.toLowerCase());
    if (dup) {
      if (dup.isEnabled === false || dup.archived) {
        if (savingNewRef.current) return;
        savingNewRef.current = true;
        setSavingNew(true);
        const reactivated = await onSaveCategory({
          ...dup,
          isEnabled: true,
          archived: false,
          color: newColor,
          iconName: newIconName,
        });
        savingNewRef.current = false;
        setSavingNew(false);
        if (reactivated) {
          onChange(dup.id, dup.name);
          setNewName('');
          setShowQuickAdd(false);
          setIsOpen(false);
        }
        return;
      }
      setAddError(`"${dup.name}" already exists.`);
      return;
    }

    if (savingNewRef.current) return;
    savingNewRef.current = true;
    setSavingNew(true);
    setAddError(null);

    const newId = `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      const ok = await onSaveCategory({
        id: newId,
        name: trimmed,
        color: newColor,
        iconName: newIconName,
        isHouseholdExpense: true,
        isEnabled: true,
        archived: false,
      });
      if (!ok) {
        setAddError('Could not save category. Please check connection and try again.');
        return;
      }
      onChange(newId, trimmed);
      setNewName('');
      setNewIconName('Tag');
      setShowQuickAdd(false);
      setSearch('');
      setIsOpen(false);
    } finally {
      savingNewRef.current = false;
      setSavingNew(false);
    }
  };

  const SelectedIcon = resolveCategoryIcon(
    selectedCategory?.iconName,
    selectedCategory?.name || fallbackName
  );
  const selectedColor = selectedCategory?.color || '#047857';

  return (
    <div ref={containerRef} className="relative" data-testid="expense-category-selector">
      <div className="flex items-center justify-between gap-2 mb-1">
        <label className="block text-xs font-bold text-slate-700 dark:text-emerald-200">
          {translate('categories.title', 'Expense Category')}
        </label>
        {onOpenManageCategories && (
          <button
            type="button"
            onClick={onOpenManageCategories}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#047857] dark:text-emerald-300 hover:underline transition"
          >
            <Settings2 className="w-3 h-3" />
            <span>{translate('categories.manage', 'Manage & Budgets')}</span>
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        data-testid="expense-category-trigger"
        className="w-full flex items-center justify-between gap-2 rounded-xl border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#0D201A] px-3 py-2 text-sm font-semibold text-slate-800 dark:text-emerald-100 hover:border-emerald-500 focus:border-emerald-500 focus:outline-none transition"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
            style={{ backgroundColor: `${selectedColor}20`, color: selectedColor }}
          >
            <SelectedIcon className="w-4 h-4" />
          </span>
          <span className="truncate">
            {selectedCategory?.name || fallbackName || 'Select Expense Category'}
            {selectedCategory?.archived ? ' (Archived)' : ''}
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 dark:text-emerald-300 shrink-0 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div
          role="listbox"
          data-testid="expense-category-grid-panel"
          className="mt-1.5 w-full rounded-2xl border border-slate-200 dark:border-emerald-700/60 bg-white dark:bg-[#0B1B16] shadow-2xl overflow-hidden z-30"
        >
          {/* Quick Search */}
          <div className="p-2.5 border-b border-slate-100 dark:border-emerald-800/50 bg-[#FAF8F3] dark:bg-[#091511]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 dark:text-emerald-300/70 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={translate('categories.searchPlaceholder', 'Search category...')}
                className="w-full pl-8 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-emerald-800/60 bg-white dark:bg-[#10261F] text-xs text-slate-800 dark:text-emerald-100 focus:border-emerald-500 focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-emerald-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Visual Icon-Box Grid */}
          <div className="max-h-64 overflow-y-auto p-2.5">
            {filteredCategories.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-400 dark:text-emerald-300/70">
                No matching category found. Tap + Add Category below.
              </div>
            ) : (
              <div
                className="grid grid-cols-2 sm:grid-cols-3 gap-2"
                data-testid="expense-category-visual-grid"
              >
                {filteredCategories.map((cat) => {
                  const isSelected = cat.id === value;
                  const parentName = cat.parentCategoryId
                    ? categoryNameMap.get(cat.parentCategoryId)
                    : undefined;
                  const CatIcon = resolveCategoryIcon(cat.iconName, cat.name);
                  const catColor = cat.color || '#047857';

                  return (
                    <button
                      key={cat.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      data-testid={`category-grid-tile-${cat.id}`}
                      onClick={() => {
                        onChange(cat.id, cat.name);
                        setIsOpen(false);
                        setShowQuickAdd(false);
                      }}
                      className={`group flex flex-col items-start gap-1.5 rounded-xl border p-2.5 text-left transition ${
                        isSelected
                          ? 'border-[#047857] bg-[#ECFDF5] ring-2 ring-[#D4AF37]/40 dark:border-emerald-400 dark:bg-emerald-950/75'
                          : 'border-slate-200/80 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] hover:border-emerald-400/65 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/50'
                      }`}
                    >
                      <div className="w-full flex items-center justify-between gap-1.5">
                        <span
                          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 shadow-2xs"
                          style={{
                            backgroundColor: `${catColor}20`,
                            color: catColor,
                          }}
                        >
                          <CatIcon className="w-4 h-4" />
                        </span>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-[#047857] dark:text-emerald-300 shrink-0" />
                        )}
                      </div>
                      <div className="min-w-0 w-full">
                        <p className="text-xs font-bold text-[#0F172A] dark:text-emerald-100 truncate">
                          {cat.name}
                        </p>
                        {(parentName || cat.archived) && (
                          <p className="text-[10px] text-slate-500 dark:text-emerald-300/75 truncate">
                            {parentName ? `${parentName}` : 'Archived'}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}

                {!showQuickAdd && (
                  <button
                    type="button"
                    data-testid="category-grid-add-tile"
                    onClick={() => {
                      setShowQuickAdd(true);
                      setAddError(null);
                    }}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#047857]/50 dark:border-emerald-500/50 bg-[#ECFDF5]/60 dark:bg-emerald-950/40 p-2.5 text-[#047857] dark:text-emerald-300 hover:bg-[#ECFDF5] dark:hover:bg-emerald-950/70 transition min-h-[76px]"
                  >
                    <Plus className="w-4 h-4" />
                    <span className="text-[11px] font-extrabold text-center">
                      {translate('categories.addNew', 'Add Category')}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Sticky Add Category Panel / Manage Action */}
          <div className="border-t border-slate-200 dark:border-emerald-800/50 bg-[#FBF9F5] dark:bg-[#091511] p-2.5">
            {!showQuickAdd ? (
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowQuickAdd(true);
                    setAddError(null);
                  }}
                  className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#047857] px-3 py-2 text-xs font-bold text-white hover:bg-[#064E3B] transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{translate('categories.addNew', 'Add Category')}</span>
                </button>
                {onOpenManageCategories && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onOpenManageCategories();
                    }}
                    className="rounded-xl border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#10261F] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-emerald-100 hover:bg-slate-100 dark:hover:bg-emerald-900/50 transition"
                  >
                    {translate('categories.manageShort', 'Manage')}
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-emerald-100 flex items-center gap-1">
                    <FolderPlus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    New Expense Category
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowQuickAdd(false);
                      setAddError(null);
                    }}
                    className="text-[11px] font-semibold text-slate-500 dark:text-emerald-300 hover:text-slate-700"
                  >
                    Cancel
                  </button>
                </div>

                <input
                  type="text"
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    setAddError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleQuickAdd();
                    }
                  }}
                  placeholder="e.g. Medical, Petrol, Internet"
                  autoFocus
                  className="w-full rounded-xl border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#10261F] px-3 py-2 text-xs font-medium text-slate-800 dark:text-emerald-100 focus:border-emerald-500 focus:outline-none"
                />

                {/* Quick Icon Picker */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {CATEGORY_ICON_OPTIONS.slice(0, 12).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setNewIconName(id)}
                      title={label}
                      aria-label={`Icon ${label}`}
                      className={`w-7 h-7 rounded-lg flex items-center justify-center border transition ${
                        newIconName === id
                          ? 'border-[#047857] bg-[#ECFDF5] text-[#047857] dark:border-emerald-400 dark:bg-emerald-900/70 dark:text-emerald-200'
                          : 'border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] text-slate-500 dark:text-emerald-300/70'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {CATEGORY_COLOR_PALETTE.slice(0, 8).map((swatch) => (
                      <button
                        key={swatch}
                        type="button"
                        onClick={() => setNewColor(swatch)}
                        aria-label={`Select color ${swatch}`}
                        className={`w-5 h-5 rounded-full transition ${
                          newColor === swatch
                            ? 'ring-2 ring-offset-1 ring-slate-800 dark:ring-white scale-110'
                            : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: swatch }}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={savingNew}
                    onClick={() => void handleQuickAdd()}
                    className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 shrink-0"
                  >
                    {savingNew ? 'Saving...' : 'Save & Select'}
                  </button>
                </div>

                {addError && (
                  <p className="text-[11px] font-semibold text-red-600 dark:text-red-400">{addError}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface CategoryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCategoryCreatedOrSelected?: (category: Category) => void;
}

export const CategoryManagerModal: React.FC<CategoryManagerModalProps> = ({
  isOpen,
  onClose,
  onCategoryCreatedOrSelected,
}) => {
  const { db, selectedMonth, saveCategory, deleteCategory } = useFinance();
  const categories = db?.categories || [];
  const expenses = db?.expenses || [];
  const activeMonth = selectedMonth || getISTYearMonth();

  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(CATEGORY_COLOR_PALETTE[2] || '#10B981');
  const [newIconName, setNewIconName] = useState('Tag');
  const [newParentId, setNewParentId] = useState('');
  const [newMonthlyBudget, setNewMonthlyBudget] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState(CATEGORY_COLOR_PALETTE[0]);
  const [editIconName, setEditIconName] = useState('Tag');
  const [editParentId, setEditParentId] = useState('');
  const [editMonthlyBudget, setEditMonthlyBudget] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTargetInfo | null>(null);

  const usageCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const exp of expenses) {
      map.set(exp.categoryId, (map.get(exp.categoryId) || 0) + 1);
    }
    return map;
  }, [expenses]);

  const monthSpendMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const exp of expenses) {
      if (exp.date?.startsWith(activeMonth)) {
        map.set(exp.categoryId, (map.get(exp.categoryId) || 0) + Number(exp.amount || 0));
      }
    }
    return map;
  }, [expenses, activeMonth]);

  const categoryNameMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setError('Please enter a category name.');
      return;
    }
    const existingDup = categories.find(
      (c) => c.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (existingDup) {
      setError(`Category "${existingDup.name}" already exists.`);
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    setStatusMsg(null);

    const parsedBudget = Math.max(0, Number(newMonthlyBudget || 0) || 0);
    const newCat: Category = {
      id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      color: newColor,
      iconName: newIconName,
      isHouseholdExpense: true,
      isEnabled: true,
      archived: false,
      parentCategoryId: newParentId || undefined,
      monthlyBudget: parsedBudget > 0 ? parsedBudget : undefined,
    };

    try {
      const ok = await saveCategory(newCat);
      if (!ok) {
        setError('Unable to save category permanently. Check your session or connection.');
        return;
      }
      setNewName('');
      setNewIconName('Tag');
      setNewParentId('');
      setNewMonthlyBudget('');
      setStatusMsg(`Category "${trimmed}" added and saved.`);
      onCategoryCreatedOrSelected?.(newCat);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleStartEdit = (cat: Category) => {
    setEditingId(cat.id);
    setEditName(cat.name);
    setEditColor(cat.color || CATEGORY_COLOR_PALETTE[0]);
    setEditIconName(cat.iconName || 'Tag');
    setEditParentId(cat.parentCategoryId || '');
    setEditMonthlyBudget(
      cat.monthlyBudget !== undefined && cat.monthlyBudget > 0 ? String(cat.monthlyBudget) : ''
    );
    setError(null);
    setStatusMsg(null);
  };

  const handleSaveEdit = async (cat: Category) => {
    const trimmed = editName.trim();
    if (!trimmed) {
      setError('Category name cannot be empty.');
      return;
    }
    const duplicate = categories.find(
      (c) => c.id !== cat.id && c.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (duplicate) {
      setError(`Another category named "${duplicate.name}" already exists.`);
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);

    const parsedBudget = Math.max(0, Number(editMonthlyBudget || 0) || 0);

    try {
      const ok = await saveCategory({
        ...cat,
        name: trimmed,
        color: editColor,
        iconName: editIconName,
        parentCategoryId: editParentId && editParentId !== cat.id ? editParentId : undefined,
        monthlyBudget: parsedBudget,
        isEnabled: cat.archived ? false : true,
      });
      if (!ok) {
        setError('Failed to update category.');
        return;
      }
      setEditingId(null);
      setStatusMsg(`Updated "${trimmed}" permanently.`);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleToggleArchive = async (cat: Category) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    const nextArchived = !cat.archived;
    try {
      const ok = await saveCategory({
        ...cat,
        archived: nextArchived,
        isEnabled: !nextArchived,
      });
      if (ok) {
        setStatusMsg(
          nextArchived
            ? `Archived "${cat.name}" (hidden from new pickers; historical expenses preserved).`
            : `Restored "${cat.name}" for active use.`
        );
      } else {
        setError(`Could not update archive status for "${cat.name}".`);
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <>
      <ResponsiveModal
        isOpen={isOpen}
        onClose={onClose}
        maxWidthClass="max-w-lg"
        title={
          <span className="flex items-center gap-2 text-[#064E3B] dark:text-emerald-100">
            <Tag className="w-4 h-4 text-[#047857] dark:text-emerald-400" />
            <span>Manage Categories &amp; Budgets</span>
          </span>
        }
        subtitle="Add, rename, customize icons & colors, budget, archive, or safely delete categories"
        footer={
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-[#064E3B] px-5 py-2 text-xs sm:text-sm font-bold text-white hover:bg-[#047857] transition"
            >
              Done
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          {error && (
            <div className="rounded-xl border border-red-200 dark:border-red-700/60 bg-red-50 dark:bg-red-950/60 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-200">
              {error}
            </div>
          )}

          {statusMsg && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/60 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-200">
              {statusMsg}
            </div>
          )}

          {/* Existing Categories List */}
          <div className="divide-y divide-slate-100 dark:divide-emerald-800/50 rounded-2xl border border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#0D201A] overflow-hidden">
            {categories.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400 dark:text-emerald-300/70">
                No categories added yet. Use Add Category below.
              </div>
            ) : (
              categories.map((cat) => {
                const isEditing = editingId === cat.id;
                const count = usageCountMap.get(cat.id) || 0;
                const spent = monthSpendMap.get(cat.id) || 0;
                const budget = Number(cat.monthlyBudget || 0);
                const pct = budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0;
                const overBudget = budget > 0 && spent > budget;
                const parentName = cat.parentCategoryId
                  ? categoryNameMap.get(cat.parentCategoryId)
                  : undefined;
                const CatIcon = resolveCategoryIcon(cat.iconName, cat.name);
                const catColor = cat.color || '#10B981';

                return (
                  <div
                    key={cat.id}
                    className={`p-3 sm:px-4 ${cat.archived ? 'bg-slate-50/70 dark:bg-emerald-950/40 opacity-75' : ''}`}
                  >
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="flex-1 rounded-xl border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#10261F] px-3 py-1.5 text-sm font-semibold text-slate-800 dark:text-emerald-100 focus:border-emerald-500 focus:outline-none"
                            autoFocus
                          />
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleSaveEdit(cat)}
                            className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-xl border border-slate-200 dark:border-emerald-800/50 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-emerald-200 hover:bg-slate-50 dark:hover:bg-emerald-900/40"
                          >
                            Cancel
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 dark:text-emerald-300/80 mb-0.5">
                              Parent Category (Optional)
                            </label>
                            <select
                              value={editParentId}
                              onChange={(e) => setEditParentId(e.target.value)}
                              className="w-full rounded-xl border border-slate-300 dark:border-emerald-700/60 px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-[#10261F] text-slate-800 dark:text-emerald-100"
                            >
                              <option value="">Top-Level Category</option>
                              {categories
                                .filter((c) => c.id !== cat.id && !c.archived)
                                .map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 dark:text-emerald-300/80 mb-0.5">
                              Monthly Budget (₹, Optional)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="100"
                              value={editMonthlyBudget}
                              onChange={(e) => setEditMonthlyBudget(e.target.value)}
                              placeholder="e.g. 5000"
                              className="w-full rounded-xl border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#10261F] px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-emerald-100"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {CATEGORY_ICON_OPTIONS.slice(0, 14).map(({ id, label, Icon }) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setEditIconName(id)}
                              title={label}
                              className={`w-7 h-7 rounded-lg flex items-center justify-center border transition ${
                                editIconName === id
                                  ? 'border-[#047857] bg-[#ECFDF5] text-[#047857] dark:border-emerald-400 dark:bg-emerald-900/70 dark:text-emerald-200'
                                  : 'border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] text-slate-500 dark:text-emerald-300/70'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {CATEGORY_COLOR_PALETTE.map((swatch) => (
                            <button
                              key={swatch}
                              type="button"
                              onClick={() => setEditColor(swatch)}
                              className={`w-5 h-5 rounded-full transition ${
                                editColor === swatch
                                  ? 'ring-2 ring-offset-1 ring-slate-800 dark:ring-white scale-110'
                                  : 'opacity-80 hover:opacity-100'
                              }`}
                              style={{ backgroundColor: swatch }}
                            />
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                              style={{ backgroundColor: `${catColor}20`, color: catColor }}
                            >
                              <CatIcon className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-800 dark:text-emerald-100 truncate">
                                {cat.name}
                                {cat.archived && (
                                  <span className="ml-1.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                    (Archived)
                                  </span>
                                )}
                              </p>
                              <p className="text-[11px] text-slate-400 dark:text-emerald-300/70">
                                {count} {count === 1 ? 'expense' : 'expenses'}
                                {parentName ? ` · Under ${parentName}` : ''}
                                {budget > 0 ? ` · Budget ${formatINR(budget)}/mo` : ''}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleToggleArchive(cat)}
                              className="p-2 rounded-xl text-slate-400 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/50 transition"
                              title={cat.archived ? `Restore ${cat.name}` : `Archive ${cat.name}`}
                            >
                              {cat.archived ? (
                                <ArchiveRestore className="w-4 h-4" />
                              ) : (
                                <Archive className="w-4 h-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEdit(cat)}
                              className="p-2 rounded-xl text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 transition"
                              title={`Edit ${cat.name}`}
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              data-testid={`delete-category-${cat.id}`}
                              onClick={() => {
                                setDeleteTarget({
                                  id: cat.id,
                                  entityType: 'Expense Category',
                                  recordName: cat.name,
                                  balanceImpactNote:
                                    count > 0
                                      ? `Deleting removes "${cat.name}" from new selections; all ${count} past expense(s) keep their category name and bank balances stay untouched.`
                                      : 'Deleting removes this unused category permanently from your selection list.',
                                });
                              }}
                              className="p-2 rounded-xl transition text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                              title={
                                count > 0
                                  ? `Delete "${cat.name}" (${count} historical expenses stay preserved)`
                                  : `Delete unused category ${cat.name}`
                              }
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {budget > 0 && (
                          <div className="pl-10 space-y-1">
                            <div className="flex items-center justify-between text-[11px] tabular-nums">
                              <span className={overBudget ? 'font-bold text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-emerald-200/80'}>
                                {activeMonth}: {formatINR(spent)} / {formatINR(budget)}
                              </span>
                              <span className={overBudget ? 'font-bold text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-emerald-200/80'}>
                                {Math.round((spent / budget) * 100)}%
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-emerald-950 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  overBudget ? 'bg-red-500' : pct > 80 ? 'bg-amber-500' : 'bg-emerald-500'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {/* Add Category Option at the Bottom of Category List */}
            <form onSubmit={handleAddCategory} className="bg-slate-50 dark:bg-[#091511] p-3.5 space-y-2.5">
              <p className="text-xs font-bold text-slate-700 dark:text-emerald-100 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Add Category
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    setError(null);
                  }}
                  placeholder="Category name (e.g. Medicine, Vegetables, Fuel)"
                  className="flex-1 rounded-xl border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#10261F] px-3.5 py-2 text-sm text-slate-800 dark:text-emerald-100 focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>{saving ? 'Saving...' : 'Add Category'}</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={newParentId}
                  onChange={(e) => setNewParentId(e.target.value)}
                  className="rounded-xl border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#10261F] px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-emerald-100 focus:border-emerald-500 focus:outline-none"
                >
                  <option value="">Top-Level Category (No parent)</option>
                  {categories
                    .filter((c) => !c.archived)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        Subcategory of: {c.name}
                      </option>
                    ))}
                </select>
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={newMonthlyBudget}
                  onChange={(e) => setNewMonthlyBudget(e.target.value)}
                  placeholder="Monthly Budget ₹ (optional)"
                  className="rounded-xl border border-slate-300 dark:border-emerald-700/60 bg-white dark:bg-[#10261F] px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-emerald-100 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {CATEGORY_ICON_OPTIONS.slice(0, 14).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setNewIconName(id)}
                    title={label}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center border transition ${
                      newIconName === id
                        ? 'border-[#047857] bg-[#ECFDF5] text-[#047857] dark:border-emerald-400 dark:bg-emerald-900/70 dark:text-emerald-200'
                        : 'border-slate-200 dark:border-emerald-800/50 bg-white dark:bg-[#10261F] text-slate-500 dark:text-emerald-300/70'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {CATEGORY_COLOR_PALETTE.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setNewColor(swatch)}
                    aria-label={`Pick color ${swatch}`}
                    className={`w-5 h-5 rounded-full transition ${
                      newColor === swatch
                        ? 'ring-2 ring-offset-1 ring-slate-800 dark:ring-white scale-110'
                        : 'opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </div>
            </form>
          </div>
        </div>
      </ResponsiveModal>

      <AdminDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirmDelete={async (id, pw) => {
          const res = await deleteCategory(id, pw);
          if (res.success) {
            setStatusMsg('Category deleted permanently.');
          }
          return res;
        }}
      />
    </>
  );
};
