import { ShoppingBag } from 'lucide-react';

export type ActiveView = 'marketplace' | 'farmer';

interface NavbarProps {
  activeView: ActiveView;
  onSelectView: (view: ActiveView) => void;
  onOpenSmartBasket: () => void;
  onOpenCart: () => void;
  cartCount: number;
}

/**
 * Accessible three-zone top navigation bar with keyboard-navigable views and cart drawer trigger.
 */
export function Navbar({
  activeView,
  onSelectView,
  onOpenSmartBasket,
  onOpenCart,
  cartCount,
}: NavbarProps) {
  const navBtnClass = (isActive: boolean) =>
    `text-sm font-medium whitespace-nowrap shrink-0 pb-0.5 border-b-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-800 ${
      isActive
        ? 'text-emerald-900 border-emerald-800'
        : 'text-slate-700 border-transparent hover:text-emerald-900 hover:border-emerald-700/40'
    }`;

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => onSelectView('marketplace')}
          className="font-display text-xl font-bold tracking-tight text-emerald-950 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-800"
        >
          FreshFarma
        </button>

        <nav className="flex items-center gap-6" aria-label="Primary navigation">
          <button
            type="button"
            onClick={() => onSelectView('marketplace')}
            className={navBtnClass(activeView === 'marketplace')}
          >
            Marketplace
          </button>
          <button
            type="button"
            onClick={onOpenSmartBasket}
            className={navBtnClass(false)}
          >
            Smart Basket
          </button>
          <button
            type="button"
            onClick={() => onSelectView('farmer')}
            className={navBtnClass(activeView === 'farmer')}
          >
            Farmer Desk
          </button>
        </nav>

        <button
          type="button"
          onClick={onOpenCart}
          aria-label={`Open fair-trade cart with ${cartCount} items`}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
        >
          <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Cart</span>
          <span className="font-mono tabular-nums">({cartCount})</span>
        </button>
      </div>
    </header>
  );
}
