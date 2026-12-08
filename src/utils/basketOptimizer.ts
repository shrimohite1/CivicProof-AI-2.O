import type {
  BasketAllocation,
  OptimizeBasketRequest,
  OptimizeBasketResponse,
  ProduceItem,
} from '../types/freshfarma';
import { sanitizePii } from './piiSanitizer';
import {
  calculateFairTradeSplit,
  calculateFreshnessDiscountRate,
  getEffectiveUnitPricePaise,
  toPaise,
} from './pricingEngine';

const TOKEN_SPLIT_REGEX = /[\s,;]+/;

function extractKeywords(sanitizedText: string): string[] {
  return sanitizedText
    .toLowerCase()
    .split(TOKEN_SPLIT_REGEX)
    .map((word) => word.trim())
    .filter((word) => word.length >= 3);
}

function scoreProduceCandidate(item: ProduceItem, keywords: string[]): number {
  const unitPricePaise = Math.max(1, getEffectiveUnitPricePaise(item));
  const valueDensity = (item.nutritionScore * 100) / unitPricePaise;
  const rescueMultiplier =
    calculateFreshnessDiscountRate(item.decayScore) > 0 ? 1.25 : 1.0;

  const haystack = `${item.name} ${item.category} ${item.tags.join(' ')}`.toLowerCase();
  let keywordHits = 0;
  for (const kw of keywords) {
    if (haystack.includes(kw)) {
      keywordHits += 1;
    }
  }
  const preferenceMultiplier = 1 + Math.min(0.6, keywordHits * 0.25);

  return valueDensity * rescueMultiplier * preferenceMultiplier;
}

function buildAllocationEntry(
  item: ProduceItem,
  quantity: number
): BasketAllocation {
  const unitPricePaise = getEffectiveUnitPricePaise(item);
  return {
    itemId: item.id,
    name: item.name,
    farmName: item.farmName,
    unitLabel: item.unitLabel,
    quantity,
    unitPricePaise,
    lineTotalPaise: unitPricePaise * quantity,
    isFlashRescue: calculateFreshnessDiscountRate(item.decayScore) > 0,
    isOrganic: item.isOrganic,
  };
}

/**
 * Deterministically optimizes a farm produce basket in O(N log N) time using
 * integer-paise arithmetic, organic filtering, and freshness-rescue prioritization.
 */
export function optimizeBasketOffline(
  catalog: ProduceItem[],
  request: OptimizeBasketRequest
): OptimizeBasketResponse {
  const budgetPaise = toPaise(Math.max(0, request.budgetInr));
  const sanitizedPreferences = sanitizePii(request.preferences ?? '');
  const keywords = extractKeywords(sanitizedPreferences);
  const maxUnitsPerItem = (request.householdSize ?? 2) >= 3 ? 2 : 1;

  const eligible = catalog.filter(
    (item) => item.stockKg > 0 && (!request.organicOnly || item.isOrganic)
  );

  const ranked = [...eligible].sort(
    (a, b) => scoreProduceCandidate(b, keywords) - scoreProduceCandidate(a, keywords)
  );

  let remainingPaise = budgetPaise;
  const counts = new Map<string, number>();

  for (let pass = 0; pass < maxUnitsPerItem; pass += 1) {
    for (const item of ranked) {
      const currentQty = counts.get(item.id) ?? 0;
      if (currentQty >= item.stockKg || currentQty >= maxUnitsPerItem) continue;
      const unitPaise = getEffectiveUnitPricePaise(item);
      if (unitPaise > 0 && unitPaise <= remainingPaise) {
        counts.set(item.id, currentQty + 1);
        remainingPaise -= unitPaise;
      }
    }
  }

  const allocations: BasketAllocation[] = [];
  let totalPaise = 0;
  let baseTotalPaise = 0;

  for (const item of ranked) {
    const qty = counts.get(item.id) ?? 0;
    if (qty <= 0) continue;
    const entry = buildAllocationEntry(item, qty);
    allocations.push(entry);
    totalPaise += entry.lineTotalPaise;
    baseTotalPaise += item.basePricePaise * qty;
  }

  const savingsPaise = Math.max(0, baseTotalPaise - totalPaise);
  const rationale =
    allocations.length > 0
      ? `Selected ${allocations.length} farm-direct harvests within budget using O(N log N) nutrition-per-rupee and freshness-rescue scoring.`
      : 'No eligible produce items fit within the requested budget and filters.';

  return {
    mode: 'offline-greedy',
    allocations,
    totalPaise,
    remainingBudgetPaise: Math.max(0, budgetPaise - totalPaise),
    savingsPaise,
    fairTradeSplit: calculateFairTradeSplit(totalPaise),
    rationale,
    sanitizedPreferences,
  };
}
