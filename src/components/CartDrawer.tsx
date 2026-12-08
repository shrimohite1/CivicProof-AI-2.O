import { useEffect, useState } from 'react';
import { CheckCircle2, Minus, Plus, Trash2, X } from 'lucide-react';
import { SOCIETY_DROP_SLOTS } from '../data/catalog';
import type { CartItem, CartTotals } from '../types/freshfarma';
import { formatInr, getEffectiveUnitPricePaise } from '../utils/pricingEngine';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  totals: CartTotals;
  onUpdateQuantity: (itemId: string, delta: number) => void;
  onRemoveItem: (itemId: string) => void;
  onClearCart: () => void;
}

/**
 * Slide-over Fair-Trade Cart drawer displaying integer-paise line items,
 * 89% farmer payout transparency, and society drop-slot checkout.
 */
export function CartDrawer({
  isOpen,
  onClose,
  items,
  totals,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
}: CartDrawerProps) {
  const [selectedSlotId, setSelectedSlotId] = useState(SOCIETY_DROP_SLOTS[0].id);
  const [orderConfirmed, setOrderConfirmed] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCheckout = () => {
    const slot = SOCIETY_DROP_SLOTS.find((s) => s.id === selectedSlotId);
    setOrderConfirmed(
      `Order confirmed for ${slot?.societyName ?? 'Society Hub'} (${slot?.windowLabel ?? 'Morning'}). ${formatInr(totals.fairTradeSplit.farmerPayoutPaise)} routed directly to farmers.`
    );
    onClearCart();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
    >
      <div className="bg-white border-l border-slate-200 w-full max-w-md h-full flex flex-col justify-between p-6 overflow-y-auto">
        <div className="space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <h2
              id="cart-drawer-title"
              className="font-display text-xl font-bold text-slate-900"
            >
              Fair-Trade Cart
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close cart drawer"
              className="p-2 text-slate-600 hover:text-slate-900 rounded-lg border border-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {orderConfirmed && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs p-4 rounded-xl flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-800 shrink-0 mt-0.5" aria-hidden="true" />
              <p>{orderConfirmed}</p>
            </div>
          )}

          {items.length === 0 ? (
            <p className="text-sm text-slate-600 py-8 text-center">
              Your basket is empty. Add morning harvests from the Marketplace or run the Smart Basket planner.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {items.map(({ item, quantity }) => {
                const unitPaise = getEffectiveUnitPricePaise(item);
                return (
                  <li key={item.id} className="py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {item.name}
                      </p>
                      <p className="text-xs text-slate-600">
                        {formatInr(unitPaise)} / {item.unitLabel}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(item.id, -1)}
                        aria-label={`Decrease quantity of ${item.name}`}
                        className="p-1.5 border border-slate-200 rounded-md text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Minus className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <span className="font-mono text-xs font-semibold w-5 text-center tabular-nums">
                        {quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(item.id, 1)}
                        aria-label={`Increase quantity of ${item.name}`}
                        className="p-1.5 border border-slate-200 rounded-md text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.id)}
                        aria-label={`Remove ${item.name} from cart`}
                        className="p-1.5 text-slate-500 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {items.length > 0 && (
          <div className="border-t border-slate-200 pt-4 space-y-4 mt-6">
            <div className="space-y-1.5">
              <label
                htmlFor="drop-slot-select"
                className="block text-xs font-semibold text-slate-700"
              >
                Society Cold-Chain Drop Slot
              </label>
              <select
                id="drop-slot-select"
                value={selectedSlotId}
                onChange={(e) => setSelectedSlotId(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                {SOCIETY_DROP_SLOTS.map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {slot.societyName} · {slot.windowLabel}
                  </option>
                ))}
              </select>
            </div>

            <div className="bg-[#F5F7F6] border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex justify-between text-slate-700">
                <span>Direct Farmer Payout (89%)</span>
                <span className="font-mono font-semibold text-emerald-800 tabular-nums">
                  {formatInr(totals.fairTradeSplit.farmerPayoutPaise)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Cold-Chain Logistics (7%)</span>
                <span className="font-mono tabular-nums">
                  {formatInr(totals.fairTradeSplit.coldChainLogisticsPaise)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Platform Reserve (4%)</span>
                <span className="font-mono tabular-nums">
                  {formatInr(totals.fairTradeSplit.platformOpsPaise)}
                </span>
              </div>
              {totals.savingsPaise > 0 && (
                <div className="flex justify-between text-amber-800 font-medium">
                  <span>Freshness Rescue Savings</span>
                  <span className="font-mono tabular-nums">
                    -{formatInr(totals.savingsPaise)}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-bold text-slate-900">
                <span>Total Payable</span>
                <span className="font-mono tabular-nums">
                  {formatInr(totals.totalPaise)}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCheckout}
              className="w-full py-2.5 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors cursor-pointer"
            >
              Confirm Fair-Trade Order
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
