import { useCallback, useMemo, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CartDrawer } from './components/CartDrawer';
import { FarmerAdminView } from './components/FarmerAdminView';
import { MarketplaceGrid } from './components/MarketplaceGrid';
import { Navbar, type ActiveView } from './components/Navbar';
import { SmartBasketModal } from './components/SmartBasketModal';
import { PRODUCE_CATALOG } from './data/catalog';
import type {
  BasketAllocation,
  CartItem,
  ProduceCategory,
  ProduceItem,
} from './types/freshfarma';
import { calculateCartTotals } from './utils/pricingEngine';

/**
 * Root FreshFarma application coordinating the Marketplace, Smart Basket planner,
 * Fair-Trade Cart drawer, and Farmer & Operations desk.
 */
export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('marketplace');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | ProduceCategory>('All');
  const [organicOnly, setOrganicOnly] = useState(false);

  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [smartBasketOpen, setSmartBasketOpen] = useState(false);
  const [liveStatus, setLiveStatus] = useState('');

  const cartTotals = useMemo(
    () => calculateCartTotals(cartItems),
    [cartItems]
  );

  const handleAddToCart = useCallback((item: ProduceItem) => {
    setCartItems((prev) => {
      const existing = prev.find((entry) => entry.item.id === item.id);
      if (existing) {
        return prev.map((entry) =>
          entry.item.id === item.id
            ? { ...entry, quantity: Math.min(item.stockKg, entry.quantity + 1) }
            : entry
        );
      }
      return [...prev, { item, quantity: 1 }];
    });
    setLiveStatus(`Added ${item.name} to Fair-Trade Cart.`);
  }, []);

  const handleUpdateQuantity = useCallback((itemId: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((entry) =>
          entry.item.id === itemId
            ? {
                ...entry,
                quantity: Math.min(
                  entry.item.stockKg,
                  Math.max(0, entry.quantity + delta)
                ),
              }
            : entry
        )
        .filter((entry) => entry.quantity > 0)
    );
  }, []);

  const handleRemoveItem = useCallback((itemId: string) => {
    setCartItems((prev) => prev.filter((entry) => entry.item.id !== itemId));
  }, []);

  const handleApplyAllocations = useCallback((allocations: BasketAllocation[]) => {
    setCartItems((prev) => {
      const next = [...prev];
      for (const alloc of allocations) {
        const catalogItem = PRODUCE_CATALOG.find((p) => p.id === alloc.itemId);
        if (!catalogItem) continue;
        const idx = next.findIndex((entry) => entry.item.id === alloc.itemId);
        if (idx >= 0) {
          next[idx] = {
            item: catalogItem,
            quantity: Math.min(
              catalogItem.stockKg,
              next[idx].quantity + alloc.quantity
            ),
          };
        } else {
          next.push({ item: catalogItem, quantity: alloc.quantity });
        }
      }
      return next;
    });
    setLiveStatus(`Added ${allocations.length} Smart Basket items to cart.`);
    setCartOpen(true);
  }, []);

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex flex-col bg-[#F5F7F6] text-slate-900">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:bg-emerald-900 focus:text-white focus:rounded-lg focus:text-sm focus:font-semibold"
        >
          Skip to main content
        </a>

        <Navbar
          activeView={activeView}
          onSelectView={setActiveView}
          onOpenSmartBasket={() => setSmartBasketOpen(true)}
          onOpenCart={() => setCartOpen(true)}
          cartCount={cartTotals.itemCount}
        />

        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {liveStatus}
        </div>

        <main
          id="main-content"
          className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8"
        >
          {activeView === 'marketplace' ? (
            <MarketplaceGrid
              catalog={PRODUCE_CATALOG}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
              organicOnly={organicOnly}
              onToggleOrganicOnly={() => setOrganicOnly((prev) => !prev)}
              onAddToCart={handleAddToCart}
              onOpenSmartBasket={() => setSmartBasketOpen(true)}
            />
          ) : (
            <FarmerAdminView catalog={PRODUCE_CATALOG} />
          )}
        </main>

        <footer className="border-t border-slate-200 bg-white mt-12">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
            <span>FreshFarma · Autonomous Direct Farm-to-Customer Platform</span>
            <span>89% direct smallholder payout · Integer-paise precision</span>
          </div>
        </footer>

        <SmartBasketModal
          isOpen={smartBasketOpen}
          onClose={() => setSmartBasketOpen(false)}
          onApplyAllocations={handleApplyAllocations}
        />

        <CartDrawer
          isOpen={cartOpen}
          onClose={() => setCartOpen(false)}
          items={cartItems}
          totals={cartTotals}
          onUpdateQuantity={handleUpdateQuantity}
          onRemoveItem={handleRemoveItem}
          onClearCart={() => setCartItems([])}
        />
      </div>
    </ErrorBoundary>
  );
}
