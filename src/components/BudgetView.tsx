import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  BedDouble,
  Check,
  Minus,
  Pencil,
  PieChart,
  Plus,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Ticket,
  Train,
  Trash2,
  Users,
  Utensils,
  Wallet,
  X,
} from 'lucide-react';
import {
  convertCurrency,
  fetchLiveFxRates,
  formatFxRateHint,
  getCachedFxRates,
  type FxRateTable,
} from '../lib/currency';
import {
  collectTripMemberNames,
  computeMemberSettlements,
  computeMinimumTransfers,
  formatMoneyShort,
  getExpenseSplitBadgeText,
} from '../lib/expenseSplit';
import {
  addTripExpense,
  deleteTripExpense,
  saveTripBudgetSettledKeys,
  saveTripBudgetSettings,
  saveTripMembersAndRenameExpenses,
  updateTripExpense,
} from '../services/tripService';
import { ExpenseSplitEditor } from './ExpenseSplitEditor';
import {
  BUDGET_CURRENCY_META,
  EXPENSE_CATEGORY_META,
  type BudgetCurrency,
  type ExpenseCategory,
  type ExpenseSplitEntry,
  type ExpenseSplitMethod,
  type Trip,
  type TripBudgetSettings,
  type TripExpense,
} from '../types/trip';

interface BudgetViewProps {
  trip: Trip;
  expenses: TripExpense[];
  budgetSettings: TripBudgetSettings | null;
  currentUserUid: string;
  currentUserName: string;
  canEdit: boolean;
  addExpenseSignal: number;
  onNotify: (msg: string) => void;
}

const CATEGORY_ORDER: ExpenseCategory[] = [
  'stay',
  'food',
  'transit',
  'tickets',
  'shopping',
  'other',
];

const CURRENCY_ORDER: BudgetCurrency[] = ['THB', 'JPY', 'USD', 'EUR', 'GBP', 'KRW', 'SGD'];

const CATEGORY_ICON_MAP: Record<
  ExpenseCategory,
  React.ComponentType<{ className?: string }>
> = {
  stay: BedDouble,
  food: Utensils,
  transit: Train,
  tickets: Ticket,
  shopping: ShoppingBag,
  other: Sparkles,
};

function formatMoney(amount: number, currency: BudgetCurrency): string {
  const meta = BUDGET_CURRENCY_META[currency] || BUDGET_CURRENCY_META.THB;
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  });
  return `${meta.symbol}${formatted}`;
}

function getLegacyTransferSettlementKey(tr: {
  from: string;
  to: string;
  amount: number;
}): string {
  return `${tr.from.trim().toLowerCase()}|${tr.to.trim().toLowerCase()}|${Math.round(tr.amount)}`.slice(
    0,
    160
  );
}

function getTransferSettlementKey(
  tr: { from: string; to: string; amount: number },
  currency: BudgetCurrency
): string {
  return `${currency}|${getLegacyTransferSettlementKey(tr)}`.slice(0, 160);
}

function isCurrencyScopedKey(key: string): boolean {
  const parts = key.split('|');
  return parts.length >= 4 && CURRENCY_ORDER.includes(parts[0] as BudgetCurrency);
}

export const BudgetView: React.FC<BudgetViewProps> = ({
  trip,
  expenses,
  budgetSettings,
  currentUserUid,
  currentUserName,
  canEdit,
  addExpenseSignal,
  onNotify,
}) => {
  const activeCurrency: BudgetCurrency = budgetSettings?.currency || 'THB';
  const targetAmount = budgetSettings?.targetAmount || 0;

  const [filterCategory, setFilterCategory] = useState<ExpenseCategory | 'all'>('all');
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<TripExpense | null>(null);
  const [targetModalOpen, setTargetModalOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('food');
  const [currency, setCurrency] = useState<BudgetCurrency>(activeCurrency);
  const [dayNumber, setDayNumber] = useState(0);
  const [paidBy, setPaidBy] = useState('');
  const [splitMethod, setSplitMethod] = useState<ExpenseSplitMethod>('equal');
  const [splitMembers, setSplitMembers] = useState<string[]>([]);
  const [customSplits, setCustomSplits] = useState<ExpenseSplitEntry[]>([]);
  const [extraMembers, setExtraMembers] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [formError, setFormError] = useState('');

  const [draftTarget, setDraftTarget] = useState('');
  const [draftCurrency, setDraftCurrency] = useState<BudgetCurrency>(activeCurrency);
  const [savingTarget, setSavingTarget] = useState(false);

  const [membersModalOpen, setMembersModalOpen] = useState(false);
  const [draftMembers, setDraftMembers] = useState<
    Array<{ originalName: string | null; name: string }>
  >([]);
  const [savingMembers, setSavingMembers] = useState(false);

  const [fxRates, setFxRates] = useState<FxRateTable>(() => getCachedFxRates());
  const [autoConvert, setAutoConvert] = useState(true);
  const [localSettledKeys, setLocalSettledKeys] = useState<string[]>(
    () => budgetSettings?.settledKeys || []
  );

  useEffect(() => {
    setLocalSettledKeys(budgetSettings?.settledKeys || []);
  }, [budgetSettings?.settledKeys]);

  useEffect(() => {
    if (!expenseModalOpen && !targetModalOpen && !membersModalOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (expenseModalOpen) setExpenseModalOpen(false);
      else if (targetModalOpen) setTargetModalOpen(false);
      else if (membersModalOpen) setMembersModalOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [expenseModalOpen, targetModalOpen, membersModalOpen]);

  const baseTripMembers = useMemo(
    () =>
      collectTripMemberNames(
        trip,
        currentUserName,
        expenses,
        budgetSettings?.memberNames
      ),
    [trip, currentUserName, expenses, budgetSettings?.memberNames]
  );

  const tripMembers = useMemo(() => {
    const seen = new Set(baseTripMembers.map((m) => m.toLowerCase()));
    const merged = [...baseTripMembers];
    for (const extra of extraMembers) {
      const clean = extra.trim();
      if (!clean) continue;
      if (!seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        merged.push(clean);
      }
    }
    return merged.slice(0, 12);
  }, [baseTripMembers, extraMembers]);

  const savedMemberList = useMemo(() => {
    if (budgetSettings?.memberNames && budgetSettings.memberNames.length > 0) {
      return budgetSettings.memberNames;
    }
    return tripMembers;
  }, [budgetSettings?.memberNames, tripMembers]);

  const handleAddMember = (name: string) => {
    const clean = name.trim().slice(0, 80);
    if (!clean) return;
    setExtraMembers((prev) =>
      prev.some((m) => m.toLowerCase() === clean.toLowerCase()) ? prev : [...prev, clean].slice(0, 12)
    );
  };

  const openNewExpense = () => {
    const normalizedUser = currentUserName.trim().toLowerCase();
    const matchedCurrentUser = normalizedUser
      ? baseTripMembers.find((m) => m.trim().toLowerCase() === normalizedUser)
      : undefined;
    setExtraMembers([]);
    setEditingExpense(null);
    setTitle('');
    setAmountInput('');
    setCategory('food');
    setCurrency(activeCurrency);
    setDayNumber(0);
    setPaidBy(
      matchedCurrentUser || baseTripMembers[0] || (baseTripMembers.length === 0 ? currentUserName : '')
    );
    setSplitMethod('equal');
    setSplitMembers(baseTripMembers);
    setCustomSplits([]);
    setNotes('');
    setFormError('');
    setExpenseModalOpen(true);
  };

  const lastAddExpenseSignalRef = useRef(addExpenseSignal);
  const openNewExpenseRef = useRef(openNewExpense);
  openNewExpenseRef.current = openNewExpense;

  const openEditExpense = (expense: TripExpense) => {
    const allowedSet = new Set(baseTripMembers.map((m) => m.trim().toLowerCase()).filter(Boolean));
    const hasRoster = allowedSet.size > 0;
    const safePaidBy =
      expense.paidBy && (!hasRoster || allowedSet.has(expense.paidBy.trim().toLowerCase()))
        ? expense.paidBy
        : '';
    const filteredSplit = Array.isArray(expense.splitMembers)
      ? expense.splitMembers.filter((m) => m.trim() && (!hasRoster || allowedSet.has(m.trim().toLowerCase())))
      : [];
    const safeMethod = expense.splitMethod || 'equal';
    const nextSplitMembers =
      filteredSplit.length > 0
        ? filteredSplit
        : safeMethod === 'selected' && Array.isArray(expense.splitMembers) && expense.splitMembers.length > 0
          ? []
          : baseTripMembers;
    const safeCustomSplits = (expense.customSplits || []).filter(
      (entry) => entry.name.trim() && (!hasRoster || allowedSet.has(entry.name.trim().toLowerCase()))
    );

    setExtraMembers([]);
    setEditingExpense(expense);
    setTitle(expense.title);
    setAmountInput(String(expense.amount));
    setCategory(expense.category);
    setCurrency(expense.currency);
    setDayNumber(expense.dayNumber || 0);
    setPaidBy(safePaidBy);
    setSplitMethod(safeMethod);
    setSplitMembers(nextSplitMembers);
    setCustomSplits(safeCustomSplits);
    setNotes(expense.notes || '');
    setFormError('');
    setExpenseModalOpen(true);
  };

  const openTargetModal = () => {
    setDraftTarget(targetAmount > 0 ? String(targetAmount) : '');
    setDraftCurrency(activeCurrency);
    setTargetModalOpen(true);
  };

  useEffect(() => {
    setExtraMembers([]);
  }, [budgetSettings?.memberNames]);

  const openMembersModal = () => {
    const strictSaved =
      budgetSettings?.memberNames && budgetSettings.memberNames.length > 0
        ? budgetSettings.memberNames
        : savedMemberList;
    const initial =
      strictSaved.length > 0
        ? strictSaved.map((name) => ({ originalName: name, name }))
        : [{ originalName: null, name: currentUserName || 'คนที่ 1' }];
    setDraftMembers(initial);
    setMembersModalOpen(true);
  };

  const handleSetMemberCount = (nextCount: number) => {
    const clamped = Math.max(1, Math.min(12, nextCount));
    setDraftMembers((prev) => {
      if (clamped === prev.length) return prev;
      if (clamped < prev.length) return prev.slice(0, clamped);
      const next = [...prev];
      while (next.length < clamped) {
        next.push({ originalName: null, name: '' });
      }
      return next;
    });
  };

  const handleSaveMembers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || savingMembers) return;
    const seen = new Set<string>();
    const cleaned: string[] = [];
    const renameMap: Record<string, string> = {};

    draftMembers.forEach((row, idx) => {
      let name = row.name.trim().slice(0, 80);
      if (!name) name = `คนที่ ${idx + 1}`;
      let unique = name;
      let suffix = 2;
      while (seen.has(unique.toLowerCase())) {
        unique = `${name} (${suffix})`;
        suffix += 1;
      }
      seen.add(unique.toLowerCase());
      cleaned.push(unique);

      if (row.originalName && row.originalName.trim() !== unique) {
        renameMap[row.originalName.trim().toLowerCase()] = unique;
      }
    });
    if (cleaned.length === 0) return;

    setSavingMembers(true);
    try {
      const updatedCount = await saveTripMembersAndRenameExpenses(
        trip.id,
        targetAmount,
        activeCurrency,
        cleaned,
        renameMap,
        expenses,
        localSettledKeys
      );
      setExtraMembers([]);
      setMembersModalOpen(false);
      onNotify(
        updatedCount > 0
          ? `บันทึกและอัปเดตสมาชิกใน ${updatedCount} รายการแล้ว`
          : `บันทึกสมาชิก ${cleaned.length} คนแล้ว`
      );
    } catch (err) {
      console.error('Failed to save trip members:', err);
      onNotify('ไม่สามารถบันทึกสมาชิกได้ กรุณาลองใหม่');
    } finally {
      setSavingMembers(false);
    }
  };

  useEffect(() => {
    if (addExpenseSignal !== lastAddExpenseSignalRef.current) {
      lastAddExpenseSignalRef.current = addExpenseSignal;
      if (canEdit) openNewExpenseRef.current();
    }
  }, [addExpenseSignal, canEdit]);

  const foreignCurrencies = useMemo(() => {
    const set = new Set<BudgetCurrency>();
    for (const item of expenses) {
      if (item.currency && item.currency !== activeCurrency) {
        set.add(item.currency);
      }
    }
    return Array.from(set);
  }, [expenses, activeCurrency]);

  useEffect(() => {
    if (foreignCurrencies.length === 0) return;
    let active = true;
    void fetchLiveFxRates().then((table) => {
      if (active) setFxRates(table);
    });
    return () => {
      active = false;
    };
  }, [foreignCurrencies.length]);

  const effectiveExpenses = useMemo(() => {
    if (!autoConvert || foreignCurrencies.length === 0) return expenses;
    return expenses.map((item) => {
      if (item.currency === activeCurrency) return item;
      const convertedAmount = convertCurrency(
        Number(item.amount) || 0,
        item.currency,
        activeCurrency,
        fxRates
      );
      const convertedCustomSplits =
        Array.isArray(item.customSplits) && item.customSplits.length > 0
          ? item.customSplits.map((entry) => ({
              ...entry,
              amount: convertCurrency(entry.amount, item.currency, activeCurrency, fxRates),
            }))
          : item.customSplits;
      return {
        ...item,
        amount: convertedAmount,
        currency: activeCurrency,
        customSplits: convertedCustomSplits,
      };
    });
  }, [autoConvert, foreignCurrencies.length, expenses, activeCurrency, fxRates]);

  const totalSpent = useMemo(() => {
    return effectiveExpenses.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  }, [effectiveExpenses]);

  const remaining = targetAmount - totalSpent;
  const percentUsed = targetAmount > 0 ? Math.min(100, (totalSpent / targetAmount) * 100) : 0;
  const isOverBudget = targetAmount > 0 && totalSpent > targetAmount;

  const categoryTotals = useMemo(() => {
    const totals: Record<ExpenseCategory, number> = {
      stay: 0,
      food: 0,
      transit: 0,
      tickets: 0,
      shopping: 0,
      other: 0,
    };
    for (const item of effectiveExpenses) {
      totals[item.category] = (totals[item.category] || 0) + (Number(item.amount) || 0);
    }
    return totals;
  }, [effectiveExpenses]);

  const filteredExpenses = useMemo(() => {
    if (filterCategory === 'all') return expenses;
    return expenses.filter((e) => e.category === filterCategory);
  }, [expenses, filterCategory]);

  const settlements = useMemo(
    () => computeMemberSettlements(effectiveExpenses, tripMembers),
    [effectiveExpenses, tripMembers]
  );

  const minimumTransfers = useMemo(
    () => computeMinimumTransfers(settlements),
    [settlements]
  );

  const settledKeySet = useMemo(() => new Set(localSettledKeys), [localSettledKeys]);
  const isTransferSettled = (tr: { from: string; to: string; amount: number }) =>
    settledKeySet.has(getTransferSettlementKey(tr, activeCurrency)) ||
    settledKeySet.has(getLegacyTransferSettlementKey(tr));

  const settledTransferCount = useMemo(
    () =>
      minimumTransfers.filter(
        (tr) =>
          settledKeySet.has(getTransferSettlementKey(tr, activeCurrency)) ||
          settledKeySet.has(getLegacyTransferSettlementKey(tr))
      ).length,
    [minimumTransfers, settledKeySet, activeCurrency]
  );
  const unsettledTransferCount = Math.max(0, minimumTransfers.length - settledTransferCount);

  const handleToggleTransferSettled = async (tr: {
    from: string;
    to: string;
    amount: number;
  }) => {
    if (!canEdit) return;
    const targetKey = getTransferSettlementKey(tr, activeCurrency);
    const legacyKey = getLegacyTransferSettlementKey(tr);
    const currencyPrefix = `${activeCurrency}|`;
    const activeKeys = new Set(
      minimumTransfers.map((item) => getTransferSettlementKey(item, activeCurrency))
    );
    const prevKeys = localSettledKeys;
    const wasSettled = prevKeys.includes(targetKey) || prevKeys.includes(legacyKey);

    const nextKeys = prevKeys.filter((k) => {
      if (k === targetKey || k === legacyKey) return false;
      // Preserve settled entries scoped to a different currency (e.g. when toggling currency/FX)
      if (isCurrencyScopedKey(k) && !k.startsWith(currencyPrefix)) return true;
      return activeKeys.has(k);
    });
    if (!wasSettled) {
      nextKeys.push(targetKey);
    }
    const clamped = nextKeys.slice(0, 12);

    setLocalSettledKeys(clamped);
    try {
      await saveTripBudgetSettledKeys(trip.id, targetAmount, activeCurrency, clamped);
      onNotify(wasSettled ? 'ยกเลิกสถานะโอนแล้ว' : `ทำเครื่องหมายว่า ${tr.from} โอนแล้ว`);
    } catch (err) {
      console.error('Failed to save transfer settled status:', err);
      setLocalSettledKeys(prevKeys);
      onNotify('ไม่สามารถบันทึกสถานะการโอนได้ กรุณาลองใหม่');
    }
  };

  const categoryChartData = useMemo(() => {
    if (totalSpent <= 0) return [];
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    return CATEGORY_ORDER.map((cat) => {
      const value = categoryTotals[cat] || 0;
      const pct = value > 0 ? (value / totalSpent) * 100 : 0;
      const dashLength = (pct / 100) * circumference;
      const seg = {
        cat,
        meta: EXPENSE_CATEGORY_META[cat],
        value,
        pct,
        dashLength,
        dashOffset: -offset,
      };
      offset += dashLength;
      return seg;
    }).filter((seg) => seg.value > 0);
  }, [categoryTotals, totalSpent]);

  const parsedAmountPreview = Number(amountInput.replace(/,/g, '').trim()) || 0;

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving) return;

    const cleanTitle = title.trim();
    const parsedAmount = Number(amountInput.replace(/,/g, '').trim());
    if (!cleanTitle) {
      setFormError('กรุณากรอกชื่อรายการ');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount < 0) {
      setFormError('กรุณากรอกจำนวนเงินให้ถูกต้อง');
      return;
    }
    if (parsedAmount > 0 && splitMethod === 'selected' && splitMembers.length === 0) {
      setFormError('กรุณาเลือกผู้ร่วมหารอย่างน้อย 1 คน');
      return;
    }

    const effectiveSplitMembers =
      splitMethod === 'equal'
        ? splitMembers.length > 0
          ? splitMembers
          : tripMembers
        : splitMethod === 'selected'
          ? splitMembers
          : [];

    const effectiveCustomSplits =
      splitMethod === 'custom'
        ? customSplits.filter((entry) => entry.name.trim() && entry.amount > 0)
        : [];

    if (parsedAmount > 0 && splitMethod === 'custom') {
      const allowedSet = new Set(
        tripMembers.map((m) => m.trim().toLowerCase()).filter(Boolean)
      );
      const customSum = effectiveCustomSplits
        .filter((entry) => allowedSet.size === 0 || allowedSet.has(entry.name.trim().toLowerCase()))
        .reduce((sum, entry) => sum + (Number(entry.amount) || 0), 0);
      if (Math.abs(parsedAmount - customSum) >= 0.01) {
        setFormError('ยอดรวมแบบกำหนดเองต้องเท่ากับจำนวนเงินทั้งหมด');
        return;
      }
    }

    setSaving(true);
    setFormError('');
    try {
      if (parsedAmount > 0 && extraMembers.length > 0) {
        const persistedBase =
          budgetSettings?.memberNames && budgetSettings.memberNames.length > 0
            ? budgetSettings.memberNames
            : baseTripMembers;
        const existingSavedLower = new Set(
          (budgetSettings?.memberNames || []).map((m) => m.trim().toLowerCase()).filter(Boolean)
        );
        const mergedSeen = new Set<string>();
        const mergedMembers: string[] = [];
        for (const raw of [...persistedBase, ...extraMembers]) {
          const clean = raw.trim().slice(0, 80);
          if (!clean) continue;
          const key = clean.toLowerCase();
          if (mergedSeen.has(key)) continue;
          mergedSeen.add(key);
          mergedMembers.push(clean);
          if (mergedMembers.length >= 12) break;
        }
        const shouldPersistMembers =
          existingSavedLower.size === 0 ||
          mergedMembers.some((m) => !existingSavedLower.has(m.toLowerCase()));
        if (shouldPersistMembers && mergedMembers.length > 0) {
          await saveTripBudgetSettings(trip.id, targetAmount, activeCurrency, mergedMembers);
        }
      }

      const payload = {
        title: cleanTitle,
        amount: parsedAmount,
        currency,
        category,
        dayNumber,
        paidBy: paidBy.trim(),
        notes: notes.trim(),
        ...(editingExpense?.stopId ? { stopId: editingExpense.stopId } : {}),
        ...(parsedAmount > 0
          ? {
              splitMethod,
              splitMembers: effectiveSplitMembers,
              customSplits: effectiveCustomSplits,
            }
          : {}),
      };
      if (editingExpense) {
        await updateTripExpense(trip.id, editingExpense.id, payload);
        onNotify('แก้ไขค่าใช้จ่ายแล้ว');
      } else {
        await addTripExpense(trip.id, currentUserUid, payload);
        onNotify('เพิ่มค่าใช้จ่ายแล้ว');
      }
      setExtraMembers([]);
      setExpenseModalOpen(false);
    } catch (err) {
      console.error('Failed to save expense:', err);
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกค่าใช้จ่ายได้');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async () => {
    if (!editingExpense || !canEdit || deleting) return;
    setDeleting(true);
    try {
      await deleteTripExpense(trip.id, editingExpense.id);
      setExpenseModalOpen(false);
      onNotify('ลบค่าใช้จ่ายแล้ว');
    } catch (err) {
      console.error('Failed to delete expense:', err);
      setFormError(err instanceof Error ? err.message : 'ไม่สามารถลบค่าใช้จ่ายได้');
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveTarget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || savingTarget) return;
    const raw = draftTarget.replace(/,/g, '').trim();
    const parsed = raw === '' ? 0 : Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0) return;

    setSavingTarget(true);
    try {
      await saveTripBudgetSettings(trip.id, parsed, draftCurrency);
      setTargetModalOpen(false);
      onNotify('บันทึกงบแล้ว');
    } catch (err) {
      console.error('Failed to save budget target:', err);
      onNotify('ไม่สามารถบันทึกงบได้ กรุณาลองใหม่');
    } finally {
      setSavingTarget(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-white border border-[#E3DCD4] p-3.5 sm:p-4 shadow-[0_2px_12px_rgba(40,48,88,0.04)]">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1A1D46]">
              <Wallet className="w-3.5 h-3.5" />
              ใช้ไป
            </div>
            <p className="mt-0.5 text-2xl sm:text-3xl font-bold text-[#1A1D46] tabular-nums tracking-tight">
              {formatMoney(totalSpent, activeCurrency)}
            </p>
            {targetAmount > 0 ? (
              <p className="mt-0.5 text-xs text-[#3B3B5E] tabular-nums">
                จาก {formatMoney(targetAmount, activeCurrency)} ·{' '}
                <span
                  className={
                    isOverBudget
                      ? 'font-semibold text-[#A12645]'
                      : 'font-semibold text-[#176846]'
                  }
                >
                  {isOverBudget
                    ? `เกินงบ ${formatMoney(Math.abs(remaining), activeCurrency)}`
                    : `เหลือ ${formatMoney(remaining, activeCurrency)}`}
                </span>
              </p>
            ) : (
              <p className="mt-0.5 text-xs text-[#6E6C80] tabular-nums">
                {expenses.length} รายการ
              </p>
            )}
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={openTargetModal}
              className="inline-flex items-center gap-1 h-[38px] px-3 rounded-xl bg-[#F1E3E3] hover:bg-[#E4CACA] text-[#3B3B5E] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              {targetAmount > 0 ? 'ตั้งเป้า' : 'ตั้งงบ'}
            </button>
          )}
        </div>

        {(targetAmount > 0 || totalSpent > 0) && (
          <div className="mt-4 space-y-2.5">
            {targetAmount > 0 && (
              <div className="h-3 rounded-full bg-[#EFF1F8] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isOverBudget ? 'bg-[#E5839A]' : 'bg-[#73C4A0]'
                  }`}
                  style={{ width: `${percentUsed}%` }}
                />
              </div>
            )}

            {totalSpent > 0 && (
              <div className="h-2.5 rounded-full bg-[#EDE7DF] overflow-hidden flex gap-0.5">
                {CATEGORY_ORDER.map((cat) => {
                  const val = categoryTotals[cat] || 0;
                  if (val <= 0) return null;
                  const pct = (val / totalSpent) * 100;
                  return (
                    <div
                      key={cat}
                      style={{
                        width: `${pct}%`,
                        backgroundColor: EXPENSE_CATEGORY_META[cat].barColor,
                      }}
                      className="h-full first:rounded-l-full last:rounded-r-full transition-all duration-300"
                      title={`${EXPENSE_CATEGORY_META[cat].label}: ${formatMoney(val, activeCurrency)}`}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}

        {foreignCurrencies.length > 0 && (
          <div className="mt-3 pt-2.5 border-t border-[#E9E2DA] flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setAutoConvert((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 min-h-[28px] px-2.5 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                autoConvert
                  ? 'bg-[#F1E3E3] text-[#3B3B5E] border border-[#D5B0B0]'
                  : 'bg-[#EDE7DF] text-[#3B3B5E] border border-[#E3DCD4]'
              }`}
            >
              <RefreshCw className="w-3 h-3 shrink-0" />
              {autoConvert ? `แปลงเป็น ${activeCurrency} อัตโนมัติ` : 'ปิดการแปลงสกุลเงิน'}
            </button>
            {autoConvert && (
              <span className="text-[10px] font-medium text-[#6E6C80] tabular-nums">
                {foreignCurrencies
                  .slice(0, 2)
                  .map((fc) => formatFxRateHint(fc, activeCurrency, fxRates))
                  .filter(Boolean)
                  .join(' · ')}
                {fxRates.source === 'fallback' ? ' (อ้างอิง)' : ''}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Trip Members Card */}
      <div className="rounded-2xl bg-white border border-[#E3DCD4] p-3.5 sm:p-4 shadow-[0_2px_12px_rgba(40,48,88,0.03)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1A1D46] min-w-0">
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>สมาชิกในทริป</span>
            <span className="px-1.5 py-0.5 rounded-full bg-[#F1E3E3] text-[#3B3B5E] text-[10px] font-bold tabular-nums">
              {savedMemberList.length} คน
            </span>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={openMembersModal}
              className="inline-flex items-center gap-1 h-[38px] px-3 rounded-xl bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Pencil className="w-3 h-3" />
              จัดการ
            </button>
          )}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {savedMemberList.map((memberName, idx) => (
            <span
              key={`${memberName}-${idx}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#F9F6F2] border border-[#E3DCD4] text-xs font-medium text-[#1A1D46]"
            >
              <span className="w-4 h-4 rounded-full bg-[#F1E3E3] text-[#3B3B5E] text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                {idx + 1}
              </span>
              <span className="truncate max-w-[130px]">{memberName}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Category Breakdown Graph */}
      {categoryChartData.length > 0 && (
        <div className="rounded-2xl bg-white border border-[#E3DCD4] p-3.5 sm:p-4 shadow-[0_2px_12px_rgba(40,48,88,0.03)] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1A1D46]">
              <PieChart className="w-3.5 h-3.5" />
              <span>กราฟสรุปตามหมวดหมู่</span>
            </div>
            {filterCategory !== 'all' && (
              <button
                type="button"
                onClick={() => setFilterCategory('all')}
                className="text-[11px] font-semibold text-[#1A1D46] hover:underline cursor-pointer"
              >
                ดูทั้งหมด
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-4">
            <div className="relative w-32 h-32 shrink-0">
              <svg viewBox="0 0 144 144" className="w-full h-full -rotate-90" aria-label="กราฟสัดส่วนงบประมาณตามหมวดหมู่">
                <circle
                  cx="72"
                  cy="72"
                  r="56"
                  fill="none"
                  stroke="#EDE7DF"
                  strokeWidth="18"
                />
                {categoryChartData.map((seg) => {
                  const isDimmed = filterCategory !== 'all' && filterCategory !== seg.cat;
                  const circumference = 2 * Math.PI * 56;
                  return (
                    <circle
                      key={seg.cat}
                      cx="72"
                      cy="72"
                      r="56"
                      fill="none"
                      stroke={seg.meta.barColor}
                      strokeWidth={filterCategory === seg.cat ? '21' : '18'}
                      strokeDasharray={`${Math.max(1.5, seg.dashLength - (categoryChartData.length > 1 ? 1.5 : 0))} ${circumference}`}
                      strokeDashoffset={seg.dashOffset}
                      className="transition-all duration-300 cursor-pointer"
                      style={{ opacity: isDimmed ? 0.28 : 1 }}
                      onClick={() =>
                        setFilterCategory((prev) => (prev === seg.cat ? 'all' : seg.cat))
                      }
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                <span className="text-[10px] font-semibold text-[#6E6C80]">รวมทั้งหมด</span>
                <span className="text-xs font-bold text-[#1A1D46] tabular-nums leading-tight truncate max-w-full">
                  {formatMoneyShort(totalSpent, activeCurrency)}
                </span>
              </div>
            </div>

            <div className="w-full flex-1 space-y-2">
              {categoryChartData.map((seg) => {
                const Icon = CATEGORY_ICON_MAP[seg.cat] || Sparkles;
                const active = filterCategory === seg.cat;
                return (
                  <button
                    key={seg.cat}
                    type="button"
                    onClick={() =>
                      setFilterCategory((prev) => (prev === seg.cat ? 'all' : seg.cat))
                    }
                    className={`w-full text-left rounded-xl px-2 py-1 transition-colors cursor-pointer ${
                      active ? 'bg-[#F1E3E3]' : 'hover:bg-[#F8F5F1]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 min-w-0 font-semibold text-[#1A1D46]">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: seg.meta.barColor }}
                        />
                        <Icon className="w-3 h-3 shrink-0 text-[#3B3B5E]" />
                        <span className="truncate">{seg.meta.label}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0 tabular-nums">
                        <span className="text-[#6E6C80] font-medium">
                          {Math.round(seg.pct)}%
                        </span>
                        <span className="font-bold text-[#1A1D46]">
                          {formatMoney(seg.value, activeCurrency)}
                        </span>
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-[#EDE7DF] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(2, seg.pct)}%`,
                          backgroundColor: seg.meta.barColor,
                        }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {settlements.length > 0 && totalSpent > 0 && (
        <div className="rounded-2xl bg-white border border-[#E3DCD4] p-3.5 sm:p-4 shadow-[0_2px_12px_rgba(40,48,88,0.03)] space-y-3">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#1A1D46]">
              <Users className="w-3.5 h-3.5" />
              <span>สรุปยอดแต่ละคน</span>
            </div>
            <div className="space-y-1.5">
              {settlements.map((member) => {
                const isReceive = member.net > 0.01;
                const isOwe = member.net < -0.01;
                return (
                  <div
                    key={member.name}
                    className="flex items-center justify-between gap-2.5 rounded-xl bg-[#F9F6F2] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#1A1D46] truncate">{member.name}</p>
                      <p className="text-[10px] text-[#6E6C80] tabular-nums">
                        จ่าย {formatMoneyShort(member.paid, activeCurrency)} · ส่วนแบ่ง{' '}
                        {formatMoneyShort(member.share, activeCurrency)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-lg text-[10px] font-bold tabular-nums whitespace-nowrap ${
                        isReceive
                          ? 'bg-[#E5F6EE] text-[#17553B]'
                          : isOwe
                            ? 'bg-[#FDECEF] text-[#8F243E]'
                            : 'bg-[#E6DFD7] text-[#3B3B5E]'
                      }`}
                    >
                      {isReceive
                        ? `ได้รับคืน +${formatMoneyShort(member.net, activeCurrency)}`
                        : isOwe
                          ? `ต้องจ่าย -${formatMoneyShort(Math.abs(member.net), activeCurrency)}`
                          : 'พอดี'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[#E9E2DA] pt-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#31225E]">
                โอนเงินน้อยครั้งที่สุด
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                  minimumTransfers.length > 0 && unsettledTransferCount === 0
                    ? 'bg-[#E5F6EE] text-[#17553B]'
                    : 'bg-[#F1ECFF] text-[#4C328E]'
                }`}
              >
                {minimumTransfers.length > 0 && unsettledTransferCount === 0
                  ? 'ครบแล้ว'
                  : settledTransferCount > 0
                    ? `เหลือ ${unsettledTransferCount}/${minimumTransfers.length} ครั้ง`
                    : `${minimumTransfers.length} ครั้ง`}
              </span>
            </div>

            {minimumTransfers.length === 0 ? (
              <div className="rounded-xl bg-[#E5F6EE] text-[#17553B] px-3 py-2 text-[11px] font-semibold text-center">
                ยอดทุกคนลงตัวแล้ว ไม่ต้องโอน
              </div>
            ) : (
              <div className="space-y-1.5">
                {minimumTransfers.map((tr) => {
                  const trKey = getTransferSettlementKey(tr, activeCurrency);
                  const isPaid = isTransferSettled(tr);
                  return (
                    <div
                      key={trKey}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors ${
                        isPaid
                          ? 'bg-[#E5F6EE]/80 border-[#BFE6D3]'
                          : 'bg-[#F6F2FF] border-[#E4DBFA]'
                      }`}
                    >
                      <div
                        className={`flex items-center gap-1.5 min-w-0 text-xs font-semibold ${
                          isPaid
                            ? 'text-[#17553B] line-through opacity-75'
                            : 'text-[#31225E]'
                        }`}
                      >
                        <span
                          className={`truncate max-w-[90px] sm:max-w-[140px] ${
                            isPaid ? 'text-[#17553B]' : 'text-[#8F243E]'
                          }`}
                        >
                          {tr.from}
                        </span>
                        <ArrowRight
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isPaid ? 'text-[#3F9D72]' : 'text-[#7F67C2]'
                          }`}
                        />
                        <span className="truncate max-w-[90px] sm:max-w-[140px] text-[#17553B]">
                          {tr.to}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-lg bg-white border text-[11px] font-bold tabular-nums whitespace-nowrap ${
                            isPaid
                              ? 'border-[#BFE6D3] text-[#17553B] line-through opacity-75'
                              : 'border-[#DED4F7] text-[#4C328E]'
                          }`}
                        >
                          {formatMoneyShort(tr.amount, activeCurrency)}
                        </span>
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => void handleToggleTransferSettled(tr)}
                            className={`inline-flex items-center gap-1 min-h-[28px] px-2 rounded-lg text-[10px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              isPaid
                                ? 'bg-[#17553B] text-white hover:bg-[#12452F]'
                                : 'bg-white border border-[#DED4F7] text-[#4C328E] hover:bg-[#EFEAFF]'
                            }`}
                            aria-label={isPaid ? `ยกเลิกโอนแล้ว ${tr.from}` : `ทำเครื่องหมาย ${tr.from} โอนแล้ว`}
                          >
                            <Check className="w-3 h-3 shrink-0" />
                            <span>{isPaid ? 'โอนแล้ว' : 'จ่าย'}</span>
                          </button>
                        ) : (
                          isPaid && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-lg bg-[#17553B] text-white text-[10px] font-semibold whitespace-nowrap">
                              <Check className="w-2.5 h-2.5" />
                              โอนแล้ว
                            </span>
                          )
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

      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        <button
          type="button"
          onClick={() => setFilterCategory('all')}
          className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            filterCategory === 'all'
              ? 'bg-[#1A1D46] text-white shadow-xs'
              : 'bg-white border border-[#E3DCD4] text-[#3B3B5E] hover:bg-[#F9F6F2]'
          }`}
        >
          ทั้งหมด
        </button>
        {CATEGORY_ORDER.map((cat) => {
          const meta = EXPENSE_CATEGORY_META[cat];
          const active = filterCategory === cat;
          const catSum = categoryTotals[cat] || 0;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setFilterCategory(cat)}
              className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                active
                  ? `${meta.chipBg} ${meta.chipText} ring-2 ring-inset ring-current/25`
                  : 'bg-white border border-[#E3DCD4] text-[#3B3B5E] hover:bg-[#F9F6F2]'
              }`}
            >
              <span>{meta.label}</span>
              {catSum > 0 && (
                <span className="text-[10px] opacity-80 tabular-nums">
                  {formatMoney(catSum, activeCurrency)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {filteredExpenses.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E3DCD4] px-5 py-10 text-center">
          <div className="w-11 h-11 mx-auto rounded-xl bg-[#E5F6EE] text-[#17553B] flex items-center justify-center mb-2.5">
            <Wallet className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-[#1A1D46]">ยังไม่มีค่าใช้จ่าย</p>
          {canEdit && (
            <button
              type="button"
              onClick={openNewExpense}
              className="mt-3 inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-xs font-semibold shadow-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              เพิ่มค่าใช้จ่าย
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-2xl bg-white border border-[#E3DCD4] overflow-hidden divide-y divide-[#E9E2DA]">
          {filteredExpenses.map((expense) => {
            const meta = EXPENSE_CATEGORY_META[expense.category] || EXPENSE_CATEGORY_META.other;
            const Icon = CATEGORY_ICON_MAP[expense.category] || Sparkles;
            const allowedSet =
              savedMemberList.length > 0
                ? new Set(savedMemberList.map((m) => m.trim().toLowerCase()).filter(Boolean))
                : null;
            const splitBadge = getExpenseSplitBadgeText(expense, savedMemberList);
            const displayPaidBy =
              expense.paidBy && (!allowedSet || allowedSet.has(expense.paidBy.trim().toLowerCase()))
                ? expense.paidBy
                : '';
            const metaParts = [
              expense.dayNumber > 0 ? `วันที่ ${expense.dayNumber}` : 'ทั้งทริป',
              meta.label,
              displayPaidBy,
            ].filter(Boolean);

            return (
              <button
                key={expense.id}
                type="button"
                disabled={!canEdit}
                onClick={() => canEdit && openEditExpense(expense)}
                className={`w-full min-h-[56px] px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors ${
                  canEdit ? 'hover:bg-[#F8F5F1] active:bg-[#EDE7DF] cursor-pointer' : 'cursor-default'
                }`}
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${meta.chipBg} ${meta.chipText}`}
                >
                  <Icon className="w-4 h-4" />
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-semibold text-[#1A1D46] truncate">
                    {expense.title}
                  </p>
                  <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                    <span className="text-[11px] text-[#6E6C80] truncate">{metaParts.join(' · ')}</span>
                    {splitBadge && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#F1E3E3] text-[#3B3B5E] text-[10px] font-semibold whitespace-nowrap">
                        {splitBadge}
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <p className="text-xs sm:text-sm font-bold text-[#1A1D46] tabular-nums">
                    {formatMoney(expense.amount, expense.currency)}
                  </p>
                  {autoConvert && expense.currency !== activeCurrency && (
                    <p className="text-[10px] font-medium text-[#6E6C80] tabular-nums">
                      ≈{' '}
                      {formatMoney(
                        convertCurrency(expense.amount, expense.currency, activeCurrency, fxRates),
                        activeCurrency
                      )}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {expenseModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1A1D46]/35 backdrop-blur-[3px] p-0 pt-[max(1rem,env(safe-area-inset-top))] sm:p-4"
            onClick={() => setExpenseModalOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={editingExpense ? 'แก้ไขค่าใช้จ่าย' : 'เพิ่มค่าใช้จ่าย'}
              className="animate-sheet-up w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3DCD4] shadow-2xl overflow-hidden max-h-[90dvh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E9E2DA]">
              <h3 className="text-sm sm:text-base font-bold text-[#1A1D46]">
                {editingExpense ? 'แก้ไขค่าใช้จ่าย' : 'เพิ่มค่าใช้จ่าย'}
              </h3>
              <button
                type="button"
                onClick={() => setExpenseModalOpen(false)}
                className="w-9 h-9 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center cursor-pointer"
                aria-label="ปิด"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="p-4 space-y-3 overflow-y-auto">
              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">ชื่อรายการ</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="ราเมง, ตั๋วรถไฟ, ที่พัก..."
                  maxLength={120}
                  required
                  className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] font-normal font-sans text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-[1fr_104px] gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    จำนวนเงิน
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="0"
                    required
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] font-normal font-sans text-[#1A1D46] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    สกุลเงิน
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as BudgetCurrency)}
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] font-normal font-sans text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                  >
                    {CURRENCY_ORDER.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                  หมวดหมู่
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {CATEGORY_ORDER.map((cat) => {
                    const meta = EXPENSE_CATEGORY_META[cat];
                    const Icon = CATEGORY_ICON_MAP[cat];
                    const active = category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategory(cat)}
                        className={`min-h-[36px] px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                          active
                            ? `${meta.chipBg} ${meta.chipText} ring-2 ring-inset ring-current/30`
                            : 'bg-[#F9F6F2] text-[#3B3B5E] hover:bg-[#EDE7DF]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">วัน</label>
                <select
                  value={dayNumber}
                  onChange={(e) => setDayNumber(Number(e.target.value))}
                  className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] font-normal font-sans text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                >
                  <option value={0}>ทั้งทริป</option>
                  {Array.from({ length: trip.dayCount }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      วันที่ {d}
                    </option>
                  ))}
                </select>
              </div>

              {parsedAmountPreview > 0 && (
                <div className="rounded-xl bg-[#F9F6F2] border border-[#E3DCD4] p-3">
                  <ExpenseSplitEditor
                    amount={parsedAmountPreview}
                    currency={currency}
                    paidBy={paidBy}
                    onPaidByChange={setPaidBy}
                    splitMethod={splitMethod}
                    onSplitMethodChange={setSplitMethod}
                    splitMembers={splitMembers}
                    onSplitMembersChange={setSplitMembers}
                    customSplits={customSplits}
                    onCustomSplitsChange={setCustomSplits}
                    availableMembers={tripMembers}
                    onAddMember={handleAddMember}
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">โน้ต</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={300}
                  placeholder="ไม่บังคับ"
                  className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] font-normal font-sans text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                />
              </div>

              {formError && <p className="text-xs font-medium text-[#A12645]">{formError}</p>}

              <div className="flex items-center gap-2 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                {editingExpense && (
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleDeleteExpense}
                    className="h-[40px] px-3.5 rounded-xl bg-[#FDECEF] hover:bg-[#FBDCE3] text-[#8F243E] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                    aria-label="ลบค่าใช้จ่าย"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 h-[40px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-4 h-4" />
                  {saving ? 'กำลังบันทึก...' : 'บันทึก'}
                </button>
              </div>
            </form>
          </div>
        </div>,
          document.body
        )}

      {targetModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1A1D46]/35 backdrop-blur-[3px] p-0 pt-[max(1rem,env(safe-area-inset-top))] sm:p-4"
            onClick={() => setTargetModalOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="งบทริป"
              className="animate-sheet-up w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3DCD4] shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E9E2DA]">
              <h3 className="text-sm sm:text-base font-bold text-[#1A1D46]">งบทริป</h3>
              <button
                type="button"
                onClick={() => setTargetModalOpen(false)}
                className="w-9 h-9 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center cursor-pointer"
                aria-label="ปิด"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveTarget} className="p-4 space-y-3">
              <div className="grid grid-cols-[1fr_104px] gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    เป้าหมาย
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    value={draftTarget}
                    onChange={(e) => setDraftTarget(e.target.value)}
                    placeholder="30000"
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] font-normal font-sans text-[#1A1D46] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#3B3B5E] mb-1">
                    สกุลเงิน
                  </label>
                  <select
                    value={draftCurrency}
                    onChange={(e) => setDraftCurrency(e.target.value as BudgetCurrency)}
                    className="w-full h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] font-normal font-sans text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                  >
                    {CURRENCY_ORDER.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pb-[max(0.5rem,env(safe-area-inset-bottom))]">
                <button
                  type="submit"
                  disabled={savingTarget}
                  className="w-full h-[40px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-4 h-4" />
                  {savingTarget ? 'กำลังบันทึก...' : 'บันทึกงบ'}
                </button>
              </div>
            </form>
          </div>
        </div>,
          document.body
        )}
      {membersModalOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#1A1D46]/35 backdrop-blur-[3px] p-0 pt-[max(1rem,env(safe-area-inset-top))] sm:p-4"
            onClick={() => setMembersModalOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="สมาชิกในทริป"
              className="animate-sheet-up w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white border border-[#E3DCD4] shadow-2xl overflow-hidden max-h-[88dvh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-[#E9E2DA]">
                <h3 className="text-sm sm:text-base font-bold text-[#1A1D46]">สมาชิกในทริป</h3>
                <button
                  type="button"
                  onClick={() => setMembersModalOpen(false)}
                  className="w-9 h-9 rounded-full bg-[#EDE7DF] hover:bg-[#E3DCD4] text-[#3B3B5E] flex items-center justify-center cursor-pointer"
                  aria-label="ปิด"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form
                onSubmit={handleSaveMembers}
                className="p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 overflow-y-auto"
              >
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F9F6F2] border border-[#E3DCD4] px-3.5 py-2.5">
                <span className="text-xs font-semibold text-[#1A1D46]">จำนวนคน</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={draftMembers.length <= 1}
                    onClick={() => handleSetMemberCount(draftMembers.length - 1)}
                    className="w-8 h-8 rounded-lg bg-white border border-[#D9D0C6] text-[#1A1D46] hover:bg-[#F1E3E3] disabled:opacity-40 flex items-center justify-center cursor-pointer"
                    aria-label="ลดจำนวนคน"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="min-w-[32px] text-center text-sm font-bold text-[#1A1D46] tabular-nums">
                    {draftMembers.length}
                  </span>
                  <button
                    type="button"
                    disabled={draftMembers.length >= 12}
                    onClick={() => handleSetMemberCount(draftMembers.length + 1)}
                    className="w-8 h-8 rounded-lg bg-white border border-[#D9D0C6] text-[#1A1D46] hover:bg-[#F1E3E3] disabled:opacity-40 flex items-center justify-center cursor-pointer"
                    aria-label="เพิ่มจำนวนคน"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {draftMembers.map((member, idx) => (
                  <div key={member.originalName ? `orig-${member.originalName}-${idx}` : `new-${idx}`} className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#F1E3E3] text-[#3B3B5E] text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={member.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftMembers((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, name: val } : item))
                        );
                      }}
                      placeholder={`คนที่ ${idx + 1}`}
                      maxLength={80}
                      className="flex-1 h-[38px] box-border px-3 rounded-xl bg-[#F9F6F2] border border-[#DDD5CC] text-[13px] font-normal font-sans text-[#1A1D46] focus:outline-none focus:ring-2 focus:ring-[#1A1D46]/40 focus:border-[#1A1D46] focus:bg-white"
                    />
                    {draftMembers.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraftMembers((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="w-9 h-9 rounded-lg bg-[#FDECEF] hover:bg-[#FBDCE3] text-[#8F243E] flex items-center justify-center shrink-0 cursor-pointer"
                        aria-label={`ลบคนที่ ${idx + 1}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <button
                type="submit"
                disabled={savingMembers}
                className="w-full h-[40px] px-4 rounded-xl bg-[#1A1D46] hover:bg-[#2B2E59] text-white text-[13px] font-semibold shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Check className="w-4 h-4" />
                {savingMembers ? 'กำลังบันทึก...' : 'บันทึกสมาชิก'}
              </button>
            </form>
          </div>
        </div>,
          document.body
        )}
    </div>
  );
};
