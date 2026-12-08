export type ProduceCategory =
  | 'Vegetables'
  | 'Fruits'
  | 'Greens'
  | 'Pantry & Roots';

/**
 * Represents a single farm produce SKU with integer-paise pricing and spoilage telemetry.
 */
export interface ProduceItem {
  id: string;
  name: string;
  category: ProduceCategory;
  farmName: string;
  originRegion: string;
  unitLabel: string;
  basePricePaise: number;
  decayScore: number;
  harvestHoursAgo: number;
  stockKg: number;
  isOrganic: boolean;
  nutritionScore: number;
  tags: string[];
  imagePath: string;
  imageAlt: string;
}

/**
 * Represents a line item inside the customer's Fair-Trade Cart.
 */
export interface CartItem {
  item: ProduceItem;
  quantity: number;
}

/**
 * Deterministic fair-trade revenue split computed strictly in integer paise.
 */
export interface FairTradeSplit {
  grossPaise: number;
  farmerPayoutPaise: number;
  coldChainLogisticsPaise: number;
  platformOpsPaise: number;
  farmerSharePercent: 89;
}

/**
 * Aggregated cart totals and savings breakdown in integer paise.
 */
export interface CartTotals {
  totalPaise: number;
  baseTotalPaise: number;
  savingsPaise: number;
  itemCount: number;
  fairTradeSplit: FairTradeSplit;
}

/**
 * Single item allocation returned by the Smart Basket optimizer.
 */
export interface BasketAllocation {
  itemId: string;
  name: string;
  farmName: string;
  unitLabel: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  isFlashRescue: boolean;
  isOrganic: boolean;
}

/**
 * Input payload accepted by both the server-side AI endpoint and offline optimizer.
 */
export interface OptimizeBasketRequest {
  budgetInr: number;
  organicOnly?: boolean;
  householdSize?: number;
  preferences?: string;
}

/**
 * Structured Smart Basket optimization result.
 */
export interface OptimizeBasketResponse {
  mode: 'gemini-ai' | 'offline-greedy';
  allocations: BasketAllocation[];
  totalPaise: number;
  remainingBudgetPaise: number;
  savingsPaise: number;
  fairTradeSplit: FairTradeSplit;
  rationale: string;
  sanitizedPreferences: string;
}

/**
 * Scheduled cold-chain micro-hub drop slot for urban residential societies.
 */
export interface SocietyDropSlot {
  id: string;
  societyName: string;
  cluster: string;
  windowLabel: string;
  ordersCount: number;
  capacityCount: number;
  coldChainTempC: number;
}
