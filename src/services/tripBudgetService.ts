import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
  type WriteBatch,
} from 'firebase/firestore';
import {
  clampString,
  db,
  generateSafeId,
  handleFirestoreError,
  ID_PATTERN,
  OperationType,
} from '../lib/firebase';
import type {
  BudgetCurrency,
  ExpenseCategory,
  ExpenseSplitEntry,
  ExpenseSplitMethod,
  TripBudgetSettings,
  TripExpense,
} from '../types/trip';

const VALID_BUDGET_CURRENCIES: BudgetCurrency[] = [
  'THB',
  'JPY',
  'USD',
  'EUR',
  'GBP',
  'KRW',
  'SGD',
];

const VALID_EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'stay',
  'food',
  'transit',
  'tickets',
  'shopping',
  'other',
];

const VALID_SPLIT_METHODS = new Set<ExpenseSplitMethod>(['equal', 'selected', 'custom']);

export function sanitizeSplitMembers(members?: string[] | null): string[] {
  if (!Array.isArray(members)) return [];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of members) {
    if (typeof raw !== 'string') continue;
    const trimmed = clampString(raw.trim(), 80);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    clean.push(trimmed);
    if (clean.length >= 12) break;
  }
  return clean;
}

export function sanitizeCustomSplits(
  entries?: ExpenseSplitEntry[] | null
): ExpenseSplitEntry[] {
  if (!Array.isArray(entries)) return [];
  const seen = new Set<string>();
  const clean: ExpenseSplitEntry[] = [];
  for (const raw of entries) {
    if (!raw || typeof raw !== 'object') continue;
    const name = clampString(String(raw.name || '').trim(), 80);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const amount = Number.isFinite(raw.amount)
      ? Math.max(0, Math.min(100000000, Math.round(Number(raw.amount) * 100) / 100))
      : 0;
    clean.push({ name, amount });
    if (clean.length >= 12) break;
  }
  return clean;
}

export interface UpsertTripExpenseInput {
  title: string;
  amount: number;
  currency: BudgetCurrency;
  category: ExpenseCategory;
  dayNumber: number;
  paidBy: string;
  notes: string;
  stopId?: string;
  splitMethod?: ExpenseSplitMethod;
  splitMembers?: string[];
  customSplits?: ExpenseSplitEntry[];
}

function buildSanitizedExpenseFields(input: UpsertTripExpenseInput) {
  return {
    title: clampString(input.title.trim(), 120) || 'Expense',
    amount: Number.isFinite(input.amount)
      ? Math.max(0, Math.min(100000000, Math.round(input.amount * 100) / 100))
      : 0,
    currency: (VALID_BUDGET_CURRENCIES.includes(input.currency)
      ? input.currency
      : 'THB') as BudgetCurrency,
    category: (VALID_EXPENSE_CATEGORIES.includes(input.category)
      ? input.category
      : 'other') as ExpenseCategory,
    dayNumber: Math.max(0, Math.min(30, Math.trunc(Number(input.dayNumber) || 0))),
    paidBy: clampString((input.paidBy || '').trim(), 80),
    notes: clampString((input.notes || '').trim(), 300),
    stopId:
      input.stopId && ID_PATTERN.test(input.stopId)
        ? input.stopId.slice(0, 128)
        : '',
    splitMethod: (input.splitMethod && VALID_SPLIT_METHODS.has(input.splitMethod)
      ? input.splitMethod
      : 'equal') as ExpenseSplitMethod,
    splitMembers: sanitizeSplitMembers(input.splitMembers),
    customSplits: sanitizeCustomSplits(input.customSplits),
  };
}

function buildBudgetSettingsPayload(
  tripId: string,
  targetAmount: number,
  currency: BudgetCurrency,
  memberNames?: string[],
  settledKeys?: string[]
): Record<string, unknown> {
  const safeTarget = Number.isFinite(targetAmount)
    ? Math.max(0, Math.min(100000000, Math.round(targetAmount * 100) / 100))
    : 0;
  const safeCurrency: BudgetCurrency = VALID_BUDGET_CURRENCIES.includes(currency)
    ? currency
    : 'THB';

  const payload: Record<string, unknown> = {
    tripId,
    targetAmount: safeTarget,
    currency: safeCurrency,
    updatedAt: serverTimestamp(),
  };
  if (Array.isArray(memberNames)) {
    payload.memberNames = sanitizeSplitMembers(memberNames);
  }
  if (Array.isArray(settledKeys)) {
    payload.settledKeys = settledKeys
      .map((k) => clampString((k || '').trim(), 160))
      .filter(Boolean)
      .slice(0, 12);
  }
  return payload;
}

export function stageExpenseCreateInBatch(
  batch: WriteBatch,
  tripId: string,
  userUid: string,
  input: UpsertTripExpenseInput,
  expenseId = generateSafeId('exp')
): string {
  const fields = buildSanitizedExpenseFields(input);
  batch.set(doc(db, 'trips', tripId, 'expenses', expenseId), {
    tripId,
    ...fields,
    createdByUid: userUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return expenseId;
}

export function stageExpenseUpdateInBatch(
  batch: WriteBatch,
  tripId: string,
  expenseId: string,
  input: UpsertTripExpenseInput
): void {
  if (!ID_PATTERN.test(tripId) || !ID_PATTERN.test(expenseId)) return;
  const fields = buildSanitizedExpenseFields(input);
  batch.update(doc(db, 'trips', tripId, 'expenses', expenseId), {
    ...fields,
    updatedAt: serverTimestamp(),
  });
}

export function stageExpenseDeleteInBatch(
  batch: WriteBatch,
  tripId: string,
  expenseId: string
): void {
  if (!ID_PATTERN.test(tripId) || !ID_PATTERN.test(expenseId)) return;
  batch.delete(doc(db, 'trips', tripId, 'expenses', expenseId));
}

export function stageBudgetSettingsWriteInBatch(
  batch: WriteBatch,
  tripId: string,
  targetAmount: number,
  currency: BudgetCurrency,
  memberNames?: string[],
  settledKeys?: string[]
): void {
  const payload = buildBudgetSettingsPayload(
    tripId,
    targetAmount,
    currency,
    memberNames,
    settledKeys
  );
  batch.set(doc(db, 'trips', tripId, 'budgetSettings', 'default'), payload, {
    merge: true,
  });
}

export function subscribeTripExpenses(
  tripId: string,
  onData: (expenses: TripExpense[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `trips/${tripId}/expenses`;
  const q = query(collection(db, 'trips', tripId, 'expenses'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: TripExpense[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<TripExpense, 'id'>),
      }));
      rows.sort((a, b) => {
        const dayDiff = (a.dayNumber || 0) - (b.dayNumber || 0);
        if (dayDiff !== 0) return dayDiff;
        const aTime = a.createdAt?.toMillis?.() ?? 0;
        const bTime = b.createdAt?.toMillis?.() ?? 0;
        return bTime - aTime;
      });
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function addTripExpense(
  tripId: string,
  userUid: string,
  input: UpsertTripExpenseInput
): Promise<string> {
  const expenseId = generateSafeId('exp');
  const path = `trips/${tripId}/expenses/${expenseId}`;
  const fields = buildSanitizedExpenseFields(input);

  try {
    await setDoc(doc(db, 'trips', tripId, 'expenses', expenseId), {
      tripId,
      ...fields,
      createdByUid: userUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return expenseId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTripExpense(
  tripId: string,
  expenseId: string,
  input: UpsertTripExpenseInput
): Promise<void> {
  const path = `trips/${tripId}/expenses/${expenseId}`;
  const fields = buildSanitizedExpenseFields(input);

  try {
    await updateDoc(doc(db, 'trips', tripId, 'expenses', expenseId), {
      ...fields,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTripExpense(tripId: string, expenseId: string): Promise<void> {
  if (!ID_PATTERN.test(tripId) || !ID_PATTERN.test(expenseId)) return;
  const path = `trips/${tripId}/expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'trips', tripId, 'expenses', expenseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeTripBudgetSettings(
  tripId: string,
  onData: (settings: TripBudgetSettings | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `trips/${tripId}/budgetSettings/default`;
  return onSnapshot(
    doc(db, 'trips', tripId, 'budgetSettings', 'default'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({
        id: snap.id,
        ...(snap.data() as Omit<TripBudgetSettings, 'id'>),
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveTripBudgetSettings(
  tripId: string,
  targetAmount: number,
  currency: BudgetCurrency,
  memberNames?: string[],
  settledKeys?: string[]
): Promise<void> {
  const path = `trips/${tripId}/budgetSettings/default`;
  const payload = buildBudgetSettingsPayload(
    tripId,
    targetAmount,
    currency,
    memberNames,
    settledKeys
  );

  try {
    await setDoc(doc(db, 'trips', tripId, 'budgetSettings', 'default'), payload, {
      merge: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveTripBudgetSettledKeys(
  tripId: string,
  targetAmount: number,
  currency: BudgetCurrency,
  settledKeys: string[]
): Promise<void> {
  await saveTripBudgetSettings(tripId, targetAmount, currency, undefined, settledKeys);
}

export async function saveTripMembersAndRenameExpenses(
  tripId: string,
  targetAmount: number,
  currency: BudgetCurrency,
  memberNames: string[],
  renameMap: Record<string, string>,
  expenses: TripExpense[],
  currentSettledKeys?: string[]
): Promise<number> {
  const path = `trips/${tripId}/budgetSettings/default`;
  const safeMembers = sanitizeSplitMembers(memberNames);
  const safeMemberKeySet = new Set(safeMembers.map((m) => m.toLowerCase()));

  const normalizedRenameMap: Record<string, string> = {};
  for (const [oldKey, newName] of Object.entries(renameMap)) {
    const cleanOld = oldKey.trim().toLowerCase();
    const cleanNew = clampString((newName || '').trim(), 80);
    if (cleanOld && cleanNew) {
      normalizedRenameMap[cleanOld] = cleanNew;
    }
  }

  const mapName = (raw: string): { value: string; changed: boolean } => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return { value: '', changed: false };
    const mapped = normalizedRenameMap[trimmed.toLowerCase()];
    if (mapped && mapped !== trimmed) {
      return { value: mapped, changed: true };
    }
    return { value: trimmed, changed: false };
  };

  let nextSettledKeys: string[] | undefined;
  // Prune any settled transfer keys referencing deleted or renamed members
  if (Array.isArray(currentSettledKeys)) {
    const renamedOldKeys = new Set(
      Object.entries(normalizedRenameMap)
        .filter(([oldKey, newName]) => oldKey !== newName.toLowerCase())
        .map(([oldKey]) => oldKey)
    );
    nextSettledKeys = currentSettledKeys
      .map((k) => clampString((k || '').trim(), 160))
      .filter((k) => {
        if (!k) return false;
        const parts = k.split('|');
        if (parts.length < 2) return false;
        const fromKey = parts[0].trim().toLowerCase();
        const toKey = parts[1].trim().toLowerCase();
        if (renamedOldKeys.has(fromKey) || renamedOldKeys.has(toKey)) return false;
        if (safeMemberKeySet.size > 0) {
          return safeMemberKeySet.has(fromKey) && safeMemberKeySet.has(toKey);
        }
        return true;
      })
      .slice(0, 12);
  }

  const budgetPayload = buildBudgetSettingsPayload(
    tripId,
    targetAmount,
    currency,
    safeMembers,
    nextSettledKeys
  );

  const expenseUpdates: Array<{ id: string; data: Record<string, unknown> }> = [];

  if (expenses.length > 0) {
    for (const exp of expenses) {
      if (!ID_PATTERN.test(exp.id)) continue;
      let changed = false;

      const paidRes = mapName(exp.paidBy || '');
      let nextPaidBy = paidRes.value;
      if (paidRes.changed) changed = true;
      if (
        nextPaidBy &&
        safeMemberKeySet.size > 0 &&
        !safeMemberKeySet.has(nextPaidBy.toLowerCase())
      ) {
        nextPaidBy = '';
        changed = true;
      }

      let nextSplitMembers: string[] | undefined;
      if (Array.isArray(exp.splitMembers) && exp.splitMembers.length > 0) {
        let listChanged = false;
        const kept: string[] = [];
        for (const m of exp.splitMembers) {
          const r = mapName(m);
          if (r.changed) listChanged = true;
          const clean = r.value.trim();
          if (!clean) {
            listChanged = true;
            continue;
          }
          if (safeMemberKeySet.size > 0 && !safeMemberKeySet.has(clean.toLowerCase())) {
            listChanged = true;
            continue;
          }
          kept.push(clean);
        }
        if (listChanged) {
          changed = true;
          nextSplitMembers = sanitizeSplitMembers(kept);
        }
      }

      let nextCustomSplits: ExpenseSplitEntry[] | undefined;
      if (Array.isArray(exp.customSplits) && exp.customSplits.length > 0) {
        let customChanged = false;
        const mergedAmounts = new Map<string, { name: string; amount: number }>();
        for (const entry of exp.customSplits) {
          const r = mapName(entry.name);
          if (r.changed) customChanged = true;
          const clean = r.value.trim();
          const key = clean.toLowerCase();
          if (!clean || (safeMemberKeySet.size > 0 && !safeMemberKeySet.has(key))) {
            customChanged = true;
            continue;
          }
          const amt = Number(entry.amount) || 0;
          const existing = mergedAmounts.get(key);
          if (existing) {
            customChanged = true;
            existing.amount = Math.round((existing.amount + amt) * 100) / 100;
          } else {
            mergedAmounts.set(key, { name: clean, amount: amt });
          }
        }
        if (customChanged) {
          changed = true;
          nextCustomSplits = sanitizeCustomSplits(Array.from(mergedAmounts.values()));
        }
      }

      if (!changed) continue;

      const expenseUpdate: Record<string, unknown> = {
        paidBy: clampString(nextPaidBy, 80),
        updatedAt: serverTimestamp(),
      };
      if (nextSplitMembers !== undefined) {
        expenseUpdate.splitMembers = nextSplitMembers;
      }
      if (nextCustomSplits !== undefined) {
        expenseUpdate.customSplits = nextCustomSplits;
      }
      expenseUpdates.push({ id: exp.id, data: expenseUpdate });
    }
  }

  // Commit budgetSettings + all affected expense updates atomically in one batch
  // (splitting cleanly only if a trip ever exceeds Firestore's 500-op batch limit).
  const MAX_BATCH_OPS = 450;
  try {
    let batch = writeBatch(db);
    let ops = 0;
    batch.set(doc(db, 'trips', tripId, 'budgetSettings', 'default'), budgetPayload, {
      merge: true,
    });
    ops += 1;

    for (const upd of expenseUpdates) {
      if (ops >= MAX_BATCH_OPS) {
        await batch.commit();
        batch = writeBatch(db);
        ops = 0;
      }
      batch.update(doc(db, 'trips', tripId, 'expenses', upd.id), upd.data);
      ops += 1;
    }

    if (ops > 0) {
      await batch.commit();
    }
    return expenseUpdates.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
