import type { BudgetCurrency } from '../types/trip';

/**
 * Fallback exchange rates relative to THB (approximate reference rates).
 * Values represent how many THB equal 1 unit of the given currency.
 */
const FALLBACK_THB_PER_UNIT: Record<BudgetCurrency, number> = {
  THB: 1,
  JPY: 0.23,
  USD: 34.5,
  EUR: 37.5,
  GBP: 43.8,
  KRW: 0.025,
  SGD: 25.8,
};

const CACHE_KEY = 'tripplanner_fx_thb_v1';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export interface FxRateTable {
  thbPerUnit: Record<BudgetCurrency, number>;
  source: 'live' | 'fallback';
  updatedAt?: number;
}

const SUPPORTED: BudgetCurrency[] = ['THB', 'JPY', 'USD', 'EUR', 'GBP', 'KRW', 'SGD'];

export function getCachedFxRates(): FxRateTable {
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return { thbPerUnit: { ...FALLBACK_THB_PER_UNIT }, source: 'fallback' };
    const parsed = JSON.parse(raw) as Partial<FxRateTable>;
    if (!parsed.thbPerUnit || typeof parsed.updatedAt !== 'number') {
      return { thbPerUnit: { ...FALLBACK_THB_PER_UNIT }, source: 'fallback' };
    }
    const merged: Record<BudgetCurrency, number> = { ...FALLBACK_THB_PER_UNIT };
    for (const c of SUPPORTED) {
      const val = Number(parsed.thbPerUnit[c]);
      if (Number.isFinite(val) && val > 0) merged[c] = val;
    }
    return {
      thbPerUnit: merged,
      source: parsed.source === 'live' ? 'live' : 'fallback',
      updatedAt: parsed.updatedAt,
    };
  } catch (err) {
    console.warn('Failed to read cached FX rates:', err);
    return { thbPerUnit: { ...FALLBACK_THB_PER_UNIT }, source: 'fallback' };
  }
}

export async function fetchLiveFxRates(): Promise<FxRateTable> {
  const cached = getCachedFxRates();
  if (
    cached.source === 'live' &&
    cached.updatedAt &&
    Date.now() - cached.updatedAt < CACHE_TTL_MS
  ) {
    return cached;
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/THB', {
      signal: controller.signal,
    });
    if (!res.ok) return cached;
    const data = (await res.json()) as { result?: string; rates?: Record<string, number> };
    if (data.result !== 'success' || !data.rates) return cached;

    const thbPerUnit: Record<BudgetCurrency, number> = { ...FALLBACK_THB_PER_UNIT };
    thbPerUnit.THB = 1;
    for (const c of SUPPORTED) {
      if (c === 'THB') continue;
      const unitsPerThb = Number(data.rates[c]);
      if (Number.isFinite(unitsPerThb) && unitsPerThb > 0) {
        thbPerUnit[c] = 1 / unitsPerThb;
      }
    }
    const table: FxRateTable = {
      thbPerUnit,
      source: 'live',
      updatedAt: Date.now(),
    };
    try {
      window.localStorage.setItem(CACHE_KEY, JSON.stringify(table));
    } catch (err) {
      console.warn('Failed to cache FX rates in localStorage:', err);
    }
    return table;
  } catch (err) {
    console.warn('Failed to fetch live FX rates; using cached/fallback rates:', err);
    return cached;
  } finally {
    window.clearTimeout(timer);
  }
}

export function convertCurrency(
  amount: number,
  from: BudgetCurrency,
  to: BudgetCurrency,
  rates: FxRateTable
): number {
  const safeAmount = Number(amount) || 0;
  if (safeAmount === 0 || from === to) return safeAmount;
  const fromThb = rates.thbPerUnit[from] || FALLBACK_THB_PER_UNIT[from] || 1;
  const toThb = rates.thbPerUnit[to] || FALLBACK_THB_PER_UNIT[to] || 1;
  return (safeAmount * fromThb) / toThb;
}

export function formatFxRateHint(
  from: BudgetCurrency,
  to: BudgetCurrency,
  rates: FxRateTable
): string {
  if (from === to) return '';
  const unit = from === 'JPY' || from === 'KRW' ? 100 : 1;
  const converted = convertCurrency(unit, from, to, rates);
  const formatted = converted.toLocaleString('en-US', {
    minimumFractionDigits: converted < 10 ? 2 : 1,
    maximumFractionDigits: converted < 10 ? 2 : 1,
  });
  return `${unit.toLocaleString('en-US')} ${from} ≈ ${formatted} ${to}`;
}
