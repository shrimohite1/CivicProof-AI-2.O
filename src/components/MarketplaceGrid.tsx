import { useMemo } from 'react';
import { Plus, Search, Sparkles } from 'lucide-react';
import { HERO_HARVEST_IMAGE } from '../data/catalog';
import type { ProduceCategory, ProduceItem } from '../types/freshfarma';
import {
  calculateFreshnessDiscountRate,
  formatInr,
  getEffectiveUnitPricePaise,
} from '../utils/pricingEngine';
import { ProduceImage } from './ProduceImage';

const CATEGORIES: Array<'All' | ProduceCategory> = [
  'All',
  'Vegetables',
  'Fruits',
  'Greens',
  'Pantry & Roots',
];

interface MarketplaceGridProps {
  catalog: ProduceItem[];
  searchQuery: string;
  onSearchChange: (value: string) => void;
  selectedCategory: 'All' | ProduceCategory;
  onSelectCategory: (category: 'All' | ProduceCategory) => void;
  organicOnly: boolean;
  onToggleOrganicOnly: () => void;
  onAddToCart: (item: ProduceItem) => void;
  onOpenSmartBasket: () => void;
}

/**
 * Storefront hero and filterable direct-from-farm produce grid with integer-paise pricing.
 */
export function MarketplaceGrid({
  catalog,
  searchQuery,
  onSearchChange,
  selectedCategory,
  onSelectCategory,
  organicOnly,
  onToggleOrganicOnly,
  onAddToCart,
  onOpenSmartBasket,
}: MarketplaceGridProps) {
  const filteredCatalog = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return catalog.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) {
        return false;
      }
      if (organicOnly && !item.isOrganic) {
        return false;
      }
      if (!query) {
        return true;
      }
      const searchable = `${item.name} ${item.farmName} ${item.originRegion} ${item.tags.join(' ')}`.toLowerCase();
      return searchable.includes(query);
    });
  }, [catalog, searchQuery, selectedCategory, organicOnly]);

  return (
    <div className="space-y-10">
      {/* Storefront Split Hero */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-6 p-6 sm:p-10 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <p className="text-xs font-semibold text-emerald-800">
                Direct Farm-to-Society Cold Chain
              </p>
              <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance leading-tight">
                Morning-Harvested Produce, 89% Direct to Smallholder Farmers
              </h1>
              <p className="text-base text-slate-700 max-w-xl leading-relaxed">
                Skip middleman markups and post-harvest waste. FreshFarma connects FPO orchards directly to residential clusters with integer-paise fair-trade splits and real-time freshness rescue deals.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenSmartBasket}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>Plan Autonomous Smart Basket</span>
              </button>
              <a
                href="#harvest-catalog"
                className="inline-flex items-center px-5 py-2.5 text-sm font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
              >
                Browse Fresh Harvest
              </a>
            </div>
          </div>

          <div className="lg:col-span-6 min-h-[260px] lg:min-h-[340px]">
            <ProduceImage
              src={HERO_HARVEST_IMAGE}
              alt="Freshly harvested Indian farm tomatoes, palak greens, Alphonso mangoes, and turmeric in a wooden crate"
              label="Morning Farm Harvest"
              className="w-full h-full lg:h-full object-cover"
            />
          </div>
        </div>

        {/* 4-Column Fair-Trade Guarantee Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-slate-200 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-[#F5F7F6]">
          <div className="p-5">
            <p className="text-xs text-slate-600">Direct Farmer Payout</p>
            <p className="font-mono text-2xl font-semibold text-emerald-800 mt-1 tabular-nums">
              89%
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-slate-600">Flash Rescue Threshold</p>
            <p className="font-mono text-2xl font-semibold text-amber-800 mt-1 tabular-nums">
              &gt; 0.60 Decay
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-slate-600">Pricing Ledger</p>
            <p className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
              100% Paise
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs text-slate-600">AI Privacy Guard</p>
            <p className="font-mono text-2xl font-semibold text-slate-900 mt-1 tabular-nums">
              Zero PII
            </p>
          </div>
        </div>
      </section>

      {/* Catalog Filter Bar */}
      <section id="harvest-catalog" className="space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900">
              Today&apos;s Harvest Catalog
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Harvests exceeding 0.60 freshness decay trigger automatic flash rescue savings before spoilage.
            </p>
          </div>

          <div
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg"
            role="group"
            aria-label="Filter produce by category"
          >
            {CATEGORIES.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => onSelectCategory(category)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  selectedCategory === category
                    ? 'bg-emerald-800 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {category}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              aria-label="Search farm produce"
              placeholder="Search tomatoes, palak, mangoes, farms..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
            />
          </div>

          <label className="inline-flex items-center gap-2.5 px-3.5 py-2 bg-white border border-slate-200 rounded-lg text-sm font-medium text-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={organicOnly}
              onChange={onToggleOrganicOnly}
              className="w-4 h-4 accent-emerald-800 rounded"
            />
            <span>Certified Organic / Chemical-Free Only</span>
          </label>
        </div>

        {filteredCatalog.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
            <h3 className="font-display text-lg font-semibold text-slate-900">
              No Harvest Batches Match Your Filters
            </h3>
            <p className="text-sm text-slate-600">
              Clear your search term or disable the organic filter to inspect all morning harvests.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredCatalog.map((item) => {
              const discountRate = calculateFreshnessDiscountRate(item.decayScore);
              const effectivePaise = getEffectiveUnitPricePaise(item);
              const isFlash = discountRate > 0;

              return (
                <article
                  key={item.id}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5"
                >
                  <div>
                    <ProduceImage
                      src={item.imagePath}
                      alt={item.imageAlt}
                      label={item.name}
                      className="w-full h-52 object-cover"
                    />

                    <div className="p-5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold uppercase tracking-wide text-slate-600">
                          {item.category}
                        </span>
                        {isFlash ? (
                          <span className="font-mono font-semibold text-amber-800">
                            Flash Rescue -{Math.round(discountRate * 100)}%
                          </span>
                        ) : item.isOrganic ? (
                          <span className="font-semibold text-emerald-800">
                            Chemical-Free
                          </span>
                        ) : null}
                      </div>

                      <h3 className="font-display text-lg font-semibold text-slate-900 leading-snug">
                        {item.name}
                      </h3>

                      <p className="text-xs text-slate-600">
                        {item.farmName} · {item.originRegion} · Harvested{' '}
                        <span className="tabular-nums">{item.harvestHoursAgo}h</span> ago
                      </p>
                    </div>
                  </div>

                  <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                          {formatInr(effectivePaise)}
                        </span>
                        {isFlash && (
                          <span className="font-mono text-xs text-slate-500 line-through tabular-nums">
                            {formatInr(item.basePricePaise)}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-600">
                        {item.unitLabel} · 89% to farmer
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onAddToCart(item)}
                      aria-label={`Add ${item.name} to cart`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
