import { describe, expect, it } from 'vitest';
import {
  calculateCartTotals,
  calculateFairTradeSplit,
  calculateFreshnessDiscountRate,
  formatInr,
  getEffectiveUnitPricePaise,
  toPaise,
} from '../src/utils/pricingEngine';
import type { ProduceItem } from '../src/types/freshfarma';

const sampleFreshItem: ProduceItem = {
  id: 'test-fresh',
  name: 'Fresh Spinach',
  category: 'Greens',
  farmName: 'Test Farm',
  originRegion: 'Pune',
  unitLabel: '500g',
  basePricePaise: 10000,
  decayScore: 0.45,
  harvestHoursAgo: 6,
  stockKg: 10,
  isOrganic: true,
  nutritionScore: 95,
  tags: ['greens'],
  imagePath: '',
  imageAlt: 'Fresh spinach',
};

const sampleDecayItem: ProduceItem = {
  ...sampleFreshItem,
  id: 'test-decay',
  decayScore: 0.68,
};

describe('pricingEngine', () => {
  it('converts INR to exact integer paise avoiding floating-point drift', () => {
    expect(toPaise(19.99)).toBe(1999);
    expect(toPaise(100)).toBe(10000);
    expect(Number.isInteger(toPaise(49.95))).toBe(true);
    expect(() => toPaise(-5)).toThrow(RangeError);
  });

  it('triggers freshness-decay flash discounting strictly when decayScore > 0.60', () => {
    expect(calculateFreshnessDiscountRate(0.60)).toBe(0);
    expect(calculateFreshnessDiscountRate(0.61)).toBe(0.25);
    expect(calculateFreshnessDiscountRate(0.85)).toBe(0.35);

    expect(getEffectiveUnitPricePaise(sampleFreshItem)).toBe(10000);
    expect(getEffectiveUnitPricePaise(sampleDecayItem)).toBe(7500);
  });

  it('computes exact 89% direct farmer payout split without losing paise', () => {
    const split = calculateFairTradeSplit(10000);
    expect(split.farmerSharePercent).toBe(89);
    expect(split.farmerPayoutPaise).toBe(8900);
    expect(
      split.farmerPayoutPaise +
        split.coldChainLogisticsPaise +
        split.platformOpsPaise
    ).toBe(10000);

    const oddSplit = calculateFairTradeSplit(9999);
    expect(
      oddSplit.farmerPayoutPaise +
        oddSplit.coldChainLogisticsPaise +
        oddSplit.platformOpsPaise
    ).toBe(9999);
  });

  it('aggregates cart totals, rescue savings, and currency formatting', () => {
    const totals = calculateCartTotals([
      { item: sampleFreshItem, quantity: 1 },
      { item: sampleDecayItem, quantity: 2 },
    ]);
    expect(totals.itemCount).toBe(3);
    expect(totals.totalPaise).toBe(25000);
    expect(totals.savingsPaise).toBe(5000);
    expect(totals.fairTradeSplit.farmerPayoutPaise).toBe(22250);
    expect(formatInr(25000)).toBe('₹250');
  });
});
