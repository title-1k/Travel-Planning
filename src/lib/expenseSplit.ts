import type {
  BudgetCurrency,
  ExpenseCategory,
  ExpenseSplitEntry,
  ExpenseSplitMethod,
  PlaceCategory,
  Trip,
  TripExpense,
} from '../types/trip';
import { BUDGET_CURRENCY_META } from '../types/trip';

export const SPLIT_METHOD_LABELS: Record<ExpenseSplitMethod, string> = {
  equal: 'หารเท่า',
  selected: 'หารเฉพาะบางคน',
  custom: 'กำหนดเอง',
};

export function formatMoneyShort(amount: number, currency: BudgetCurrency): string {
  const meta = BUDGET_CURRENCY_META[currency] || BUDGET_CURRENCY_META.THB;
  const isWhole = Math.abs(amount - Math.round(amount)) < 0.005;
  const decimals = isWhole ? 0 : Math.max(meta.decimals, 2);
  const formatted = amount.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${meta.symbol}${formatted}`;
}

export function mapPlaceCategoryToExpenseCategory(cat: PlaceCategory): ExpenseCategory {
  switch (cat) {
    case 'lodging':
      return 'stay';
    case 'dining':
      return 'food';
    case 'transit':
      return 'transit';
    case 'shopping':
      return 'shopping';
    case 'sightseeing':
    case 'activity':
      return 'tickets';
    default:
      return 'other';
  }
}

export function collectTripMemberNames(
  trip: Trip | null,
  currentUserName: string,
  expenses: TripExpense[],
  savedMemberNames?: string[] | null
): string[] {
  const seen = new Set<string>();
  const names: string[] = [];

  const push = (raw?: string | null) => {
    const trimmed = (raw || '').trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    names.push(trimmed.slice(0, 80));
  };

  const hasSavedMembers = Array.isArray(savedMemberNames) && savedMemberNames.length > 0;
  if (hasSavedMembers) {
    for (const saved of savedMemberNames) {
      push(saved);
    }
    return names.slice(0, 12);
  }

  push(currentUserName);
  if (trip) {
    push(trip.ownerName || (trip.ownerEmail ? trip.ownerEmail.split('@')[0] : ''));
    for (const email of trip.sharedEmails || []) {
      if (email && email.includes('@')) {
        push(email.split('@')[0]);
      }
    }
  }
  for (const exp of expenses) {
    push(exp.paidBy);
    for (const m of exp.splitMembers || []) {
      push(m);
    }
    for (const c of exp.customSplits || []) {
      push(c.name);
    }
  }
  return names.slice(0, 12);
}

export function getExpenseShares(
  expense: Pick<TripExpense, 'amount' | 'splitMethod' | 'splitMembers' | 'customSplits'>,
  fallbackMembers: string[],
  allowedMembers?: string[]
): ExpenseSplitEntry[] {
  const total = Number(expense.amount) || 0;
  if (total <= 0) return [];

  const allowedSet =
    Array.isArray(allowedMembers) && allowedMembers.length > 0
      ? new Set(allowedMembers.map((m) => m.trim().toLowerCase()).filter(Boolean))
      : null;

  const isAllowed = (raw: string) =>
    !allowedSet || allowedSet.has(raw.trim().toLowerCase());

  const method: ExpenseSplitMethod = expense.splitMethod || 'equal';

  if (method === 'custom' && Array.isArray(expense.customSplits) && expense.customSplits.length > 0) {
    return expense.customSplits
      .filter((e) => e.name.trim() && e.amount > 0 && isAllowed(e.name))
      .map((e) => ({ name: e.name.trim(), amount: Math.round(e.amount * 100) / 100 }));
  }

  const rawSplitMembers = Array.isArray(expense.splitMembers)
    ? expense.splitMembers.map((m) => m.trim()).filter((m) => m && isAllowed(m))
    : [];

  const members =
    rawSplitMembers.length > 0
      ? rawSplitMembers
      : method === 'selected' && Array.isArray(expense.splitMembers) && expense.splitMembers.length > 0
        ? []
        : fallbackMembers.map((m) => m.trim()).filter((m) => m && isAllowed(m));

  if (members.length === 0) return [];
  const perPerson = Math.round((total / members.length) * 100) / 100;
  return members.map((name) => ({ name, amount: perPerson }));
}

export function getExpenseSplitBadgeText(
  expense: Pick<TripExpense, 'amount' | 'splitMethod' | 'splitMembers' | 'customSplits'>,
  allowedMembers?: string[]
): string {
  const method = expense.splitMethod;
  if (!method) return '';
  const allowedSet =
    Array.isArray(allowedMembers) && allowedMembers.length > 0
      ? new Set(allowedMembers.map((m) => m.trim().toLowerCase()).filter(Boolean))
      : null;
  const isAllowed = (raw: string) =>
    !allowedSet || allowedSet.has(raw.trim().toLowerCase());

  if (method === 'custom') {
    const count = (expense.customSplits || []).filter(
      (e) => e.amount > 0 && e.name.trim() && isAllowed(e.name)
    ).length;
    return count > 0 ? `กำหนดเอง ${count} คน` : 'กำหนดเอง';
  }
  const count = (expense.splitMembers || []).filter(
    (m) => m.trim() && isAllowed(m)
  ).length;
  if (method === 'selected') {
    return count > 0 ? `เฉพาะ ${count} คน` : 'หารเฉพาะบางคน';
  }
  return count > 1 ? `หารเท่า ${count} คน` : count === 1 ? 'จ่ายคนเดียว' : '';
}

export interface MemberSettlementSummary {
  name: string;
  paid: number;
  share: number;
  net: number; // positive = should receive, negative = owes
}

export function computeMemberSettlements(
  expenses: TripExpense[],
  tripMembers: string[]
): MemberSettlementSummary[] {
  const map = new Map<string, { name: string; paid: number; share: number }>();
  const allowedSet =
    tripMembers.length > 0
      ? new Set(tripMembers.map((m) => m.trim().toLowerCase()).filter(Boolean))
      : null;

  const ensure = (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return null;
    const key = clean.toLowerCase();
    if (allowedSet && !allowedSet.has(key)) return null;
    let entry = map.get(key);
    if (!entry) {
      entry = { name: clean, paid: 0, share: 0 };
      map.set(key, entry);
    }
    return entry;
  };

  for (const exp of expenses) {
    const amount = Number(exp.amount) || 0;
    if (amount <= 0) continue;

    if (exp.paidBy?.trim()) {
      const payer = ensure(exp.paidBy);
      if (payer) payer.paid += amount;
    }

    const fallback =
      tripMembers.length > 0
        ? tripMembers
        : exp.paidBy
          ? [exp.paidBy]
          : [];
    const shares = getExpenseShares(exp, fallback, tripMembers.length > 0 ? tripMembers : undefined);
    for (const s of shares) {
      const member = ensure(s.name);
      if (member) member.share += s.amount;
    }
  }

  return Array.from(map.values())
    .map((e) => ({
      name: e.name,
      paid: Math.round(e.paid * 100) / 100,
      share: Math.round(e.share * 100) / 100,
      net: Math.round((e.paid - e.share) * 100) / 100,
    }))
    .sort((a, b) => b.net - a.net);
}

export interface SettlementTransfer {
  from: string;
  to: string;
  amount: number;
}

/**
 * Calculates who should transfer to whom using the fewest possible transfers.
 * First matches exact offsetting pairs (debtor == creditor), then greedily matches
 * the largest remaining debtor with the largest remaining creditor.
 */
export function computeMinimumTransfers(
  settlements: MemberSettlementSummary[]
): SettlementTransfer[] {
  const EPS = 0.01;
  const creditors: Array<{ name: string; amount: number }> = [];
  const debtors: Array<{ name: string; amount: number }> = [];

  for (const s of settlements) {
    const rounded = Math.round(s.net * 100) / 100;
    if (rounded > EPS) {
      creditors.push({ name: s.name, amount: rounded });
    } else if (rounded < -EPS) {
      debtors.push({ name: s.name, amount: -rounded });
    }
  }

  const transfers: SettlementTransfer[] = [];

  // Pass 1: exact 1-to-1 cancellations eliminate 2 balances in 1 transfer
  for (let i = debtors.length - 1; i >= 0; i -= 1) {
    const d = debtors[i];
    if (d.amount <= EPS) continue;
    const matchIdx = creditors.findIndex(
      (c) => c.amount > EPS && Math.abs(c.amount - d.amount) <= EPS
    );
    if (matchIdx >= 0) {
      const c = creditors[matchIdx];
      const amt = Math.round(((d.amount + c.amount) / 2) * 100) / 100;
      if (amt > EPS) {
        transfers.push({ from: d.name, to: c.name, amount: amt });
      }
      d.amount = 0;
      c.amount = 0;
    }
  }

  // Pass 2: greedy matching of largest debtor with largest creditor
  const remDebtors = debtors.filter((d) => d.amount > EPS).sort((a, b) => b.amount - a.amount);
  const remCreditors = creditors.filter((c) => c.amount > EPS).sort((a, b) => b.amount - a.amount);

  while (remDebtors.length > 0 && remCreditors.length > 0) {
    remDebtors.sort((a, b) => b.amount - a.amount);
    remCreditors.sort((a, b) => b.amount - a.amount);
    const d = remDebtors[0];
    const c = remCreditors[0];
    const pay = Math.round(Math.min(d.amount, c.amount) * 100) / 100;
    if (pay > EPS) {
      transfers.push({ from: d.name, to: c.name, amount: pay });
    }
    d.amount = Math.round((d.amount - pay) * 100) / 100;
    c.amount = Math.round((c.amount - pay) * 100) / 100;
    if (d.amount <= EPS) remDebtors.shift();
    if (c.amount <= EPS) remCreditors.shift();
  }

  return transfers;
}

const VALID_SETTLEMENT_CURRENCIES = new Set<BudgetCurrency>([
  'THB',
  'JPY',
  'USD',
  'EUR',
  'GBP',
  'KRW',
  'SGD',
]);

export function getLegacyTransferSettlementKey(tr: {
  from: string;
  to: string;
  amount: number;
}): string {
  return `${tr.from.trim().toLowerCase()}|${tr.to.trim().toLowerCase()}|${Math.round(tr.amount)}`.slice(
    0,
    160
  );
}

export function getTransferSettlementKey(
  tr: { from: string; to: string; amount: number },
  currency: BudgetCurrency
): string {
  return `${currency}|${getLegacyTransferSettlementKey(tr)}`.slice(0, 160);
}

export function isCurrencyScopedSettlementKey(key: string): boolean {
  const parts = key.split('|');
  return parts.length >= 4 && VALID_SETTLEMENT_CURRENCIES.has(parts[0].trim().toUpperCase() as BudgetCurrency);
}

export function parseTransferSettlementKey(key: string): {
  currency: BudgetCurrency | null;
  fromKey: string;
  toKey: string;
  amount: string;
} | null {
  const parts = (key || '').split('|');
  if (parts.length < 2) return null;
  const maybeCurrency = parts[0].trim().toUpperCase() as BudgetCurrency;
  if (parts.length >= 4 && VALID_SETTLEMENT_CURRENCIES.has(maybeCurrency)) {
    const fromKey = parts[1].trim().toLowerCase();
    const toKey = parts[2].trim().toLowerCase();
    if (!fromKey || !toKey) return null;
    return {
      currency: maybeCurrency,
      fromKey,
      toKey,
      amount: parts[3].trim(),
    };
  }
  const fromKey = parts[0].trim().toLowerCase();
  const toKey = parts[1].trim().toLowerCase();
  if (!fromKey || !toKey) return null;
  return {
    currency: null,
    fromKey,
    toKey,
    amount: (parts[2] ?? '').trim(),
  };
}

export function isTransferSettledInSet(
  settledKeys: Set<string>,
  tr: { from: string; to: string; amount: number },
  currency: BudgetCurrency
): boolean {
  return (
    settledKeys.has(getTransferSettlementKey(tr, currency)) ||
    settledKeys.has(getLegacyTransferSettlementKey(tr))
  );
}

