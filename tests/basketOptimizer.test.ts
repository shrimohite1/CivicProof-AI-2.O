import { describe, expect, it } from 'vitest';
import { PRODUCE_CATALOG } from '../src/data/catalog';
import { optimizeBasketOffline } from '../src/utils/basketOptimizer';
import { toPaise } from '../src/utils/pricingEngine';

describe('basketOptimizer', () => {
  it('stays strictly within integer-paise budget limits', () => {
    const result = optimizeBasketOffline(PRODUCE_CATALOG, {
      budgetInr: 450,
      householdSize: 2,
      organicOnly: false,
      preferences: 'greens and tomatoes',
    });

    expect(result.mode).toBe('offline-greedy');
    expect(result.allocations.length).toBeGreaterThan(0);
    expect(result.totalPaise).toBeLessThanOrEqual(toPaise(450));
    expect(result.totalPaise + result.remainingBudgetPaise).toBe(toPaise(450));
    expect(result.fairTradeSplit.farmerSharePercent).toBe(89);
  });

  it('enforces organic-only filtering and masks any PII in preferences', () => {
    const result = optimizeBasketOffline(PRODUCE_CATALOG, {
      budgetInr: 600,
      organicOnly: true,
      householdSize: 3,
      preferences: 'Organic spinach; call 9876543210 or pay test@ybl',
    });

    expect(result.allocations.every((a) => a.isOrganic)).toBe(true);
    expect(result.sanitizedPreferences).toContain('[PHONE_REDACTED]');
    expect(result.sanitizedPreferences).toContain('[UPI_REDACTED]');
    expect(result.sanitizedPreferences).not.toContain('9876543210');
  });

  it('handles tiny budgets gracefully without throwing or overspending', () => {
    const result = optimizeBasketOffline(PRODUCE_CATALOG, {
      budgetInr: 10,
      organicOnly: true,
    });
    expect(result.allocations).toHaveLength(0);
    expect(result.totalPaise).toBe(0);
    expect(result.remainingBudgetPaise).toBe(1000);
  });
});
