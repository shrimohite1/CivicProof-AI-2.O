import { GoogleGenAI, Type } from '@google/genai';
import { PRODUCE_CATALOG } from '../src/data/catalog';
import type {
  BasketAllocation,
  OptimizeBasketRequest,
  OptimizeBasketResponse,
} from '../src/types/freshfarma';
import { optimizeBasketOffline } from '../src/utils/basketOptimizer';
import { sanitizePii } from '../src/utils/piiSanitizer';
import {
  calculateFairTradeSplit,
  calculateFreshnessDiscountRate,
  getEffectiveUnitPricePaise,
  toPaise,
} from '../src/utils/pricingEngine';

const GEMINI_MODEL = 'gemini-4-hydrogen';
const MAX_BUDGET_INR = 50000;
const MIN_BUDGET_INR = 50;

export interface ApiRequest {
  method?: string;
  body?: unknown;
}

export interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (payload: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

interface ParsedAiSelection {
  items: Array<{ itemId: string; quantity: number }>;
  rationale: string;
}

function validateOptimizePayload(body: unknown): OptimizeBasketRequest {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('Request body must be a JSON object.');
  }

  const raw = body as Record<string, unknown>;
  const budgetInr = Number(raw.budgetInr);
  if (
    !Number.isFinite(budgetInr) ||
    budgetInr < MIN_BUDGET_INR ||
    budgetInr > MAX_BUDGET_INR
  ) {
    throw new Error(
      `budgetInr must be between ${MIN_BUDGET_INR} and ${MAX_BUDGET_INR}.`
    );
  }

  const householdSizeRaw =
    raw.householdSize === undefined ? 2 : Number(raw.householdSize);
  if (
    !Number.isInteger(householdSizeRaw) ||
    householdSizeRaw < 1 ||
    householdSizeRaw > 12
  ) {
    throw new Error('householdSize must be an integer between 1 and 12.');
  }

  const preferences =
    typeof raw.preferences === 'string' ? sanitizePii(raw.preferences, 500) : '';

  return {
    budgetInr,
    organicOnly: Boolean(raw.organicOnly),
    householdSize: householdSizeRaw,
    preferences,
  };
}

function materializeValidatedAllocations(
  selections: Array<{ itemId: string; quantity: number }>,
  request: OptimizeBasketRequest
): Omit<OptimizeBasketResponse, 'mode' | 'rationale' | 'sanitizedPreferences'> | null {
  const budgetPaise = toPaise(request.budgetInr);
  let remainingPaise = budgetPaise;
  let totalPaise = 0;
  let baseTotalPaise = 0;
  const allocations: BasketAllocation[] = [];

  for (const sel of selections) {
    const item = PRODUCE_CATALOG.find((p) => p.id === sel.itemId);
    if (!item || item.stockKg <= 0) continue;
    if (request.organicOnly && !item.isOrganic) continue;

    const unitPaise = getEffectiveUnitPricePaise(item);
    const maxAffordable = Math.floor(remainingPaise / unitPaise);
    const safeQty = Math.min(
      Math.max(1, Math.floor(sel.quantity)),
      item.stockKg,
      maxAffordable,
      3
    );
    if (safeQty <= 0) continue;

    const lineTotalPaise = unitPaise * safeQty;
    remainingPaise -= lineTotalPaise;
    totalPaise += lineTotalPaise;
    baseTotalPaise += item.basePricePaise * safeQty;

    allocations.push({
      itemId: item.id,
      name: item.name,
      farmName: item.farmName,
      unitLabel: item.unitLabel,
      quantity: safeQty,
      unitPricePaise: unitPaise,
      lineTotalPaise,
      isFlashRescue: calculateFreshnessDiscountRate(item.decayScore) > 0,
      isOrganic: item.isOrganic,
    });
  }

  if (allocations.length === 0) return null;

  return {
    allocations,
    totalPaise,
    remainingBudgetPaise: Math.max(0, budgetPaise - totalPaise),
    savingsPaise: Math.max(0, baseTotalPaise - totalPaise),
    fairTradeSplit: calculateFairTradeSplit(totalPaise),
  };
}

/**
 * Vercel serverless endpoint for server-side Gemini AI basket planning.
 * Validates POST method, schema bounds, sanitizes PII, and keeps GEMINI_API_KEY server-only.
 */
export default async function handler(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed. Use POST.' });
    return;
  }

  let validated: OptimizeBasketRequest;
  try {
    validated = validateOptimizePayload(req.body);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid request payload.',
    });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    res.status(503).json({
      error:
        'GEMINI_API_KEY is not configured on the server. Use offline optimizer.',
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const eligibleCatalog = PRODUCE_CATALOG.filter(
      (item) => item.stockKg > 0 && (!validated.organicOnly || item.isOrganic)
    ).map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      unitPricePaise: getEffectiveUnitPricePaise(item),
      isOrganic: item.isOrganic,
      isFlashRescue: calculateFreshnessDiscountRate(item.decayScore) > 0,
      nutritionScore: item.nutritionScore,
      tags: item.tags,
    }));

    const budgetPaise = toPaise(validated.budgetInr);
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [
        `Plan an optimal farm-direct household basket under budgetPaise=${budgetPaise} (₹${validated.budgetInr}).`,
        `Household size: ${validated.householdSize}. Organic only: ${Boolean(validated.organicOnly)}.`,
        `Sanitized dietary preferences: ${validated.preferences || 'Balanced seasonal nutrition'}`,
        `Available produce catalog (JSON): ${JSON.stringify(eligibleCatalog)}`,
        `Select item IDs and integer quantities (1-2 each) so sum(unitPricePaise * quantity) <= ${budgetPaise}. Prioritize nutrition and flash-rescue harvests.`,
      ].join('\n'),
      config: {
        systemInstruction:
          'You are FreshFarma Autonomous Basket Planner. Return concise structured JSON matching the schema.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  itemId: { type: Type.STRING },
                  quantity: { type: Type.INTEGER },
                },
                required: ['itemId', 'quantity'],
              },
            },
            rationale: { type: Type.STRING },
          },
          required: ['items', 'rationale'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as ParsedAiSelection;
    const materialized = materializeValidatedAllocations(
      Array.isArray(parsed.items) ? parsed.items : [],
      validated
    );

    if (!materialized) {
      const offline = optimizeBasketOffline(PRODUCE_CATALOG, validated);
      res.status(200).json(offline);
      return;
    }

    const result: OptimizeBasketResponse = {
      mode: 'gemini-ai',
      ...materialized,
      rationale: String(
        parsed.rationale ||
          'Curated by Gemini AI for seasonal nutrition and 89% direct farmer payout.'
      ).slice(0, 320),
      sanitizedPreferences: validated.preferences ?? '',
    };

    res.status(200).json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Gemini optimization failed.';
    const status = message.includes('RESOURCE_EXHAUSTED') ? 429 : 502;
    res.status(status).json({ error: message });
  }
}
