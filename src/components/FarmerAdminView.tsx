import { SOCIETY_DROP_SLOTS } from '../data/catalog';
import type { ProduceItem } from '../types/freshfarma';
import {
  calculateFairTradeSplit,
  calculateFreshnessDiscountRate,
  formatInr,
  getEffectiveUnitPricePaise,
} from '../utils/pricingEngine';

interface FarmerAdminViewProps {
  catalog: ProduceItem[];
}

/**
 * Farmer & Operations Ledger displaying harvest decay telemetry, 89% farmer earnings,
 * and urban residential society cold-chain micro-hub slots.
 */
export function FarmerAdminView({ catalog }: FarmerAdminViewProps) {
  const rescueBatches = catalog.filter(
    (item) => calculateFreshnessDiscountRate(item.decayScore) > 0
  );

  const totalInventoryGrossPaise = catalog.reduce(
    (sum, item) => sum + getEffectiveUnitPricePaise(item) * item.stockKg,
    0
  );
  const split = calculateFairTradeSplit(totalInventoryGrossPaise);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            Farmer & Cold-Chain Operations Desk
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Live harvest batch decay monitoring, 89% direct FPO payout ledger, and residential society drop windows.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-600">Projected FPO Direct Payout (89%)</p>
          <p className="font-mono text-2xl font-semibold text-emerald-800 mt-1 tabular-nums">
            {formatInr(split.farmerPayoutPaise)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-600">Active Flash Rescue Batches</p>
          <p className="font-mono text-2xl font-semibold text-amber-800 mt-1 tabular-nums">
            {rescueBatches.length} / {catalog.length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs text-slate-600">Scheduled Society Drop Hubs</p>
          <p className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
            {SOCIETY_DROP_SLOTS.length}
          </p>
        </div>
      </div>

      {/* Harvest Decay & Payout Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">
            FPO Harvest Telemetry & Flash-Decay Ledger
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                <th className="py-2.5 px-4">Produce & Farm</th>
                <th className="py-2.5 px-4">Decay Score</th>
                <th className="py-2.5 px-4">Pricing State</th>
                <th className="py-2.5 px-4 text-right">Effective Price</th>
                <th className="py-2.5 px-4 text-right">Farmer Share (89%)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {catalog.map((item) => {
                const discountRate = calculateFreshnessDiscountRate(item.decayScore);
                const effectivePaise = getEffectiveUnitPricePaise(item);
                const farmerUnitPaise = calculateFairTradeSplit(effectivePaise).farmerPayoutPaise;
                return (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4">
                      <p className="font-semibold text-slate-900">{item.name}</p>
                      <p className="text-xs text-slate-600">
                        {item.farmName} · {item.stockKg} kg remaining
                      </p>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums">
                      {item.decayScore.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-4 text-xs">
                      {discountRate > 0 ? (
                        <span className="font-semibold text-amber-800">
                          Flash Discount (-{Math.round(discountRate * 100)}%)
                        </span>
                      ) : (
                        <span className="font-medium text-emerald-800">
                          Standard Fresh
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs font-semibold tabular-nums">
                      {formatInr(effectivePaise)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs font-semibold text-emerald-800 tabular-nums">
                      {formatInr(farmerUnitPaise)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Residential Society Cold-Chain Drops */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Residential Society Cold-Chain Dispatch Windows
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {SOCIETY_DROP_SLOTS.map((slot) => (
            <div
              key={slot.id}
              className="border border-slate-200 rounded-lg p-4 space-y-1.5 bg-[#F5F7F6]"
            >
              <p className="font-semibold text-sm text-slate-900">
                {slot.societyName}
              </p>
              <p className="text-xs text-slate-600">
                {slot.cluster} · {slot.windowLabel}
              </p>
              <p className="font-mono text-xs text-slate-800 pt-1 tabular-nums">
                {slot.ordersCount}/{slot.capacityCount} crates · {slot.coldChainTempC}°C crate temp
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
