import React, { useEffect, useState } from 'react';
import { ShieldCheck, Sparkles, X } from 'lucide-react';
import { PRODUCE_CATALOG } from '../data/catalog';
import type {
  BasketAllocation,
  OptimizeBasketResponse,
} from '../types/freshfarma';
import { optimizeBasketOffline } from '../utils/basketOptimizer';
import { sanitizePii } from '../utils/piiSanitizer';
import { formatInr } from '../utils/pricingEngine';

interface SmartBasketModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyAllocations: (allocations: BasketAllocation[]) => void;
}

/**
 * Autonomous Smart Basket planner modal supporting server-side Gemini AI optimization
 * with instant deterministic O(N log N) offline fallback and live PII redaction preview.
 */
export function SmartBasketModal({
  isOpen,
  onClose,
  onApplyAllocations,
}: SmartBasketModalProps) {
  const [budgetInr, setBudgetInr] = useState(500);
  const [householdSize, setHouseholdSize] = useState(2);
  const [organicOnly, setOrganicOnly] = useState(false);
  const [preferences, setPreferences] = useState(
    'High-iron greens, seasonal mangoes, and immunity roots'
  );
  const [loading, setLoading] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [plan, setPlan] = useState<OptimizeBasketResponse | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sanitizedPreview = sanitizePii(preferences);

  const handlePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFallbackNotice(null);

    const payload = {
      budgetInr,
      householdSize,
      organicOnly,
      preferences: sanitizedPreview,
    };

    try {
      const response = await fetch('/api/optimize-basket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error('AI planner unavailable; switching to offline optimizer.');
      }
      const data = (await response.json()) as OptimizeBasketResponse;
      setPlan(data);
    } catch {
      const offlinePlan = optimizeBasketOffline(PRODUCE_CATALOG, payload);
      setPlan(offlinePlan);
      setFallbackNotice(
        'Planned locally with deterministic O(N log N) offline optimizer.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="smart-basket-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2
              id="smart-basket-title"
              className="font-display text-xl font-bold text-slate-900"
            >
              Autonomous Smart Basket Planner
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              PII is stripped and masked in your browser before any planning request runs.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Smart Basket planner"
            className="p-2 text-slate-600 hover:text-slate-900 rounded-lg border border-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handlePlan} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="basket-budget"
                className="block text-xs font-semibold text-slate-800"
              >
                Weekly Budget (INR)
              </label>
              <input
                id="basket-budget"
                type="number"
                min={100}
                max={10000}
                step={50}
                value={budgetInr}
                onChange={(e) => setBudgetInr(Number(e.target.value) || 100)}
                className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="basket-household"
                className="block text-xs font-semibold text-slate-800"
              >
                Household Members
              </label>
              <input
                id="basket-household"
                type="number"
                min={1}
                max={12}
                value={householdSize}
                onChange={(e) => setHouseholdSize(Number(e.target.value) || 1)}
                className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="basket-prefs"
              className="block text-xs font-semibold text-slate-800"
            >
              Dietary Goals & Produce Notes (PII Auto-Masked)
            </label>
            <textarea
              id="basket-prefs"
              rows={2}
              maxLength={500}
              value={preferences}
              onChange={(e) => setPreferences(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <p className="text-[11px] text-slate-600 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-800 shrink-0" aria-hidden="true" />
              <span>Sanitized preview: {sanitizedPreview || 'None'}</span>
            </p>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={organicOnly}
              onChange={(e) => setOrganicOnly(e.target.checked)}
              className="w-4 h-4 accent-emerald-800"
            />
            <span>Restrict strictly to Chemical-Free / Organic batches</span>
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{loading ? 'Optimizing Basket...' : 'Optimize Harvest Basket'}</span>
            </button>
          </div>
        </form>

        {fallbackNotice && (
          <div className="bg-amber-50 border border-amber-200 text-amber-900 text-xs px-3.5 py-2.5 rounded-lg">
            {fallbackNotice}
          </div>
        )}

        {plan && (
          <div className="border-t border-slate-200 pt-4 space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>{plan.rationale}</span>
              <span className="font-mono font-semibold text-emerald-800 tabular-nums shrink-0 ml-2">
                {formatInr(plan.totalPaise)}
              </span>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {plan.allocations.map((alloc) => (
                <div
                  key={alloc.itemId}
                  className="px-4 py-2.5 flex items-center justify-between text-xs bg-white"
                >
                  <div>
                    <p className="font-semibold text-slate-900">{alloc.name}</p>
                    <p className="text-slate-600">
                      {alloc.quantity} × {alloc.unitLabel} · {alloc.farmName}
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatInr(alloc.lineTotalPaise)}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 bg-emerald-50 border border-emerald-200 rounded-lg p-3.5 text-xs text-emerald-950">
              <span>
                89% Farmer Payout:{' '}
                <strong className="font-mono tabular-nums">
                  {formatInr(plan.fairTradeSplit.farmerPayoutPaise)}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  onApplyAllocations(plan.allocations);
                  onClose();
                }}
                className="px-4 py-2 font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg cursor-pointer"
              >
                Add Basket to Cart
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
