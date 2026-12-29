import { describe, expect, it } from 'vitest';
import {
  computeMemberSettlements,
  computeMinimumTransfers,
  getExpenseShares,
  getExpenseSplitBadgeText,
  getLegacyTransferSettlementKey,
  getTransferSettlementKey,
  isCurrencyScopedSettlementKey,
  isTransferSettledInSet,
  mapPlaceCategoryToExpenseCategory,
  parseTransferSettlementKey,
} from '../expenseSplit';
import type { TripExpense } from '../../types/trip';

const makeExpense = (overrides: Partial<TripExpense>): TripExpense => ({
  id: 'exp_1',
  tripId: 'trip_1',
  title: 'Dinner',
  amount: 900,
  currency: 'THB',
  category: 'food',
  dayNumber: 1,
  paidBy: 'Alice',
  notes: '',
  createdByUid: 'u1',
  ...overrides,
});

describe('expenseSplit', () => {
  it('maps place categories to expense categories', () => {
    expect(mapPlaceCategoryToExpenseCategory('lodging')).toBe('stay');
    expect(mapPlaceCategoryToExpenseCategory('dining')).toBe('food');
    expect(mapPlaceCategoryToExpenseCategory('sightseeing')).toBe('tickets');
    expect(mapPlaceCategoryToExpenseCategory('shopping')).toBe('shopping');
  });

  it('calculates equal, selected, and custom expense shares', () => {
    const equalShares = getExpenseShares(
      { amount: 900, splitMethod: 'equal', splitMembers: ['Alice', 'Bob', 'Carol'] },
      ['Alice', 'Bob', 'Carol']
    );
    expect(equalShares).toEqual([
      { name: 'Alice', amount: 300 },
      { name: 'Bob', amount: 300 },
      { name: 'Carol', amount: 300 },
    ]);

    const customShares = getExpenseShares(
      {
        amount: 500,
        splitMethod: 'custom',
        customSplits: [
          { name: 'Alice', amount: 200 },
          { name: 'Bob', amount: 300 },
        ],
      },
      ['Alice', 'Bob']
    );
    expect(customShares).toEqual([
      { name: 'Alice', amount: 200 },
      { name: 'Bob', amount: 300 },
    ]);
  });

  it('computes net settlements and minimum transfers including exact cancellation', () => {
    const expenses = [
      makeExpense({
        id: 'e1',
        amount: 600,
        paidBy: 'Alice',
        splitMethod: 'equal',
        splitMembers: ['Alice', 'Bob', 'Carol'],
      }),
    ];
    const settlements = computeMemberSettlements(expenses, ['Alice', 'Bob', 'Carol']);
    expect(settlements.find((s) => s.name === 'Alice')?.net).toBe(400);
    expect(settlements.find((s) => s.name === 'Bob')?.net).toBe(-200);
    expect(settlements.find((s) => s.name === 'Carol')?.net).toBe(-200);

    const transfers = computeMinimumTransfers(settlements);
    expect(transfers).toHaveLength(2);
    expect(transfers.reduce((sum, t) => sum + t.amount, 0)).toBe(400);

    const badge = getExpenseSplitBadgeText({
      amount: 600,
      splitMethod: 'equal',
      splitMembers: ['Alice', 'Bob', 'Carol'],
    });
    expect(badge).toBe('หารเท่า 3 คน');
  });

  it('formats, parses, and matches currency-scoped and legacy settlement keys', () => {
    const tr = { from: 'Alice', to: 'Bob', amount: 500.4 };
    const scoped = getTransferSettlementKey(tr, 'THB');
    const legacy = getLegacyTransferSettlementKey(tr);

    expect(scoped).toBe('THB|alice|bob|500');
    expect(legacy).toBe('alice|bob|500');
    expect(isCurrencyScopedSettlementKey(scoped)).toBe(true);
    expect(isCurrencyScopedSettlementKey(legacy)).toBe(false);

    expect(parseTransferSettlementKey(scoped)).toEqual({
      currency: 'THB',
      fromKey: 'alice',
      toKey: 'bob',
      amount: '500',
    });
    expect(parseTransferSettlementKey(legacy)).toEqual({
      currency: null,
      fromKey: 'alice',
      toKey: 'bob',
      amount: '500',
    });
    expect(parseTransferSettlementKey('invalid')).toBeNull();

    expect(isTransferSettledInSet(new Set([scoped]), tr, 'THB')).toBe(true);
    expect(isTransferSettledInSet(new Set([legacy]), tr, 'THB')).toBe(true);
    expect(isTransferSettledInSet(new Set([scoped]), tr, 'JPY')).toBe(false);
  });
});
