import type { CartItem, CartTotals, FairTradeSplit, ProduceItem } from '../types/freshfarma';

export const FRESHNESS_DECAY_THRESHOLD = 0.60;
export const FARMER_PAYOUT_SHARE = 0.89;
export const LOGISTICS_SHARE = 0.07;

/**
 * Converts a rupee amount into exact integer paise to prevent floating-point drift.
 */
export function toPaise(inr: number): number {
  if (!Number.isFinite(inr) || inr < 0) {
    throw new RangeError('INR amount must be a finite non-negative number.');
  }
  return Math.round(inr * 100);
}

/**
 * Converts integer paise back into decimal rupees for display formatting.
 */
export function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

/**
 * Formats integer paise into a localized Indian Rupee currency string.
 */
export function formatInr(paise: number): string {
  const safePaise = Math.round(paise);
  const hasFraction = safePaise % 100 !== 0;
  const rupees = fromPaise(safePaise);
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: hasFraction ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Computes the flash discount rate triggered when post-harvest decayScore exceeds 0.60.
 */
export function calculateFreshnessDiscountRate(decayScore: number): number {
  if (!Number.isFinite(decayScore) || decayScore <= FRESHNESS_DECAY_THRESHOLD) {
    return 0;
  }
  return decayScore >= 0.80 ? 0.35 : 0.25;
}

/**
 * Returns the effective unit price in integer paise after applying any freshness-decay flash discount.
 */
export function getEffectiveUnitPricePaise(
  item: Pick<ProduceItem, 'basePricePaise' | 'decayScore'>
): number {
  const discountRate = calculateFreshnessDiscountRate(item.decayScore);
  return Math.round(item.basePricePaise * (1 - discountRate));
}

/**
 * Splits a gross paise amount into an exact 89% direct farmer payout,
 * 7% cold-chain logistics allocation, and 4% platform reserve without rounding loss.
 */
export function calculateFairTradeSplit(grossPaise: number): FairTradeSplit {
  const safeGross = Math.max(0, Math.round(grossPaise));
  const farmerPayoutPaise = Math.round(safeGross * FARMER_PAYOUT_SHARE);
  const coldChainLogisticsPaise = Math.round(safeGross * LOGISTICS_SHARE);
  const platformOpsPaise = safeGross - farmerPayoutPaise - coldChainLogisticsPaise;

  return {
    grossPaise: safeGross,
    farmerPayoutPaise,
    coldChainLogisticsPaise,
    platformOpsPaise,
    farmerSharePercent: 89,
  };
}

/**
 * Calculates aggregate cart totals, freshness-rescue savings, and farmer payout split.
 */
export function calculateCartTotals(items: CartItem[]): CartTotals {
  let totalPaise = 0;
  let baseTotalPaise = 0;
  let itemCount = 0;

  for (const entry of items) {
    const qty = Math.max(0, Math.floor(entry.quantity));
    if (qty === 0) continue;
    const effective = getEffectiveUnitPricePaise(entry.item);
    totalPaise += effective * qty;
    baseTotalPaise += entry.item.basePricePaise * qty;
    itemCount += qty;
  }

  return {
    totalPaise,
    baseTotalPaise,
    savingsPaise: Math.max(0, baseTotalPaise - totalPaise),
    itemCount,
    fairTradeSplit: calculateFairTradeSplit(totalPaise),
  };
}
