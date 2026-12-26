import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  ShoppingBag,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import type { CartView, OrderConfirmationView } from "../types";
import { VegBadge } from "./Badges";

interface CartSidebarProps {
  cart: CartView | null;
  activePreview: OrderConfirmationView | null;
  busy: boolean;
  onSelectCart: (cartId: string) => void;
  onUpdateQty: (dishId: string, qty: number) => void;
  onClearCart: () => void;
  onPreviewOrder: () => void;
  onConfirmOrder: (confirmationId: string, highValueConfirmed: boolean) => void;
  onDismissPreview: () => void;
}

export function CartSidebar({
  cart,
  activePreview,
  busy,
  onSelectCart,
  onUpdateQty,
  onClearCart,
  onPreviewOrder,
  onConfirmOrder,
  onDismissPreview,
}: CartSidebarProps) {
  const [highValueChecked, setHighValueChecked] = useState(false);

  const items = cart?.items || [];
  const total = cart?.totalAmount || 0;
  const budget = cart?.budget || 400;
  const budgetPct = Math.min(100, Math.round((total / Math.max(budget, 1)) * 100));

  const allCarts = cart?.allCarts || [];
  const hasMultipleCarts = allCarts.length > 1;

  const previewMatchesCart =
    activePreview &&
    cart?.activeConfirmationId &&
    activePreview.confirmationId === cart.activeConfirmationId;

  return (
    <aside className="flex h-full w-full flex-col border-l border-[#EAE4DA] bg-white lg:w-[350px] lg:shrink-0">
      {/* Header */}
      <div className="border-b border-[#EAE4DA] px-5 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-50 text-orange-600 ring-1 ring-orange-200">
              <ShoppingBag className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#1C1917]">Live Cart</h2>
              <p className="text-[11px] text-[#78716C]">
                {cart?.restaurantName ? cart.restaurantName : "No restaurant selected"}
              </p>
            </div>
          </div>
          {items.length > 0 && (
            <button
              onClick={onClearCart}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#78716C] transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>

        {/* Multi-Restaurant Cart Tabs */}
        {hasMultipleCarts && (
          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-0.5">
            {allCarts.map((c) => {
              const active = c.cartId === cart?.cartId;
              return (
                <button
                  key={c.cartId}
                  onClick={() => onSelectCart(c.cartId)}
                  disabled={busy}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? "bg-orange-600 text-white shadow-2xs"
                      : "bg-[#FAF7F2] text-[#57534E] ring-1 ring-[#EAE4DA] hover:bg-orange-50"
                  }`}
                >
                  <Store className="h-3 w-3" />
                  <span className="max-w-[110px] truncate">
                    {c.restaurantName || "Restaurant"}
                  </span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[9px] font-bold ${
                      active ? "bg-white/20 text-white" : "bg-[#EAE4DA] text-[#57534E]"
                    }`}
                  >
                    {c.itemCount}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Items */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-[#DDD6CB] bg-[#FAF7F2] px-6 py-10 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-orange-500 shadow-xs ring-1 ring-[#EAE4DA]">
              <ShoppingBag className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-[#1C1917]">Your cart is empty</p>
            <p className="mt-1 text-xs leading-relaxed text-[#78716C]">
              Add multiple items from this restaurant, or add dishes from another restaurant to start a separate cart!
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-[#EAE4DA] bg-[#FCFBF9] p-3 transition hover:border-[#DDD6CB]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <VegBadge vegType={item.vegType} jainFriendly={item.jainFriendly} />
                      {!item.safety.safe && (
                        <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200">
                          Unsafe
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 truncate text-sm font-semibold text-[#1C1917]">
                      {item.dishName}
                    </p>
                    <p className="text-xs text-[#78716C]">₹{item.unitPrice} each</p>
                  </div>
                  <p className="text-sm font-bold text-[#1C1917]">₹{item.lineTotal}</p>
                </div>

                {!item.safety.safe && (
                  <p className="mt-2 rounded-lg bg-rose-50 px-2 py-1 text-[11px] text-rose-700">
                    {item.safety.reasons.join(" ")}
                  </p>
                )}

                <div className="mt-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#78716C]">
                    <Clock className="h-3 w-3" />~{item.etaMinutes} min
                  </span>
                  <div className="inline-flex items-center gap-1 rounded-lg bg-white p-0.5 ring-1 ring-[#EAE4DA]">
                    <button
                      onClick={() => onUpdateQty(item.dishId, item.quantity - 1)}
                      disabled={busy}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-[#57534E] transition hover:bg-[#F4F0E8] disabled:opacity-40"
                      aria-label="Decrease quantity"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-6 text-center text-xs font-bold text-[#1C1917]">
                      {item.quantity}
                    </span>
                    <button
                      onClick={() => onUpdateQty(item.dishId, item.quantity + 1)}
                      disabled={busy}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-[#57534E] transition hover:bg-[#F4F0E8] disabled:opacity-40"
                      aria-label="Increase quantity"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}

            {/* Budget Meter */}
            <div className="rounded-xl border border-[#EAE4DA] bg-[#FAF7F2] p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#57534E]">Budget Tracker</span>
                <span className={cart?.overBudget ? "font-bold text-amber-700" : "font-semibold text-emerald-700"}>
                  ₹{total} / ₹{budget}
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E7E2DA]">
                <div
                  className={`h-full rounded-full transition-all ${
                    cart?.overBudget ? "bg-amber-500" : "bg-emerald-500"
                  }`}
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
              {cart?.overBudget && (
                <p className="mt-1.5 text-[11px] text-amber-700">
                  Above your default ₹{budget} budget.
                </p>
              )}
            </div>

            {/* Active Backend Confirmation Panel */}
            {previewMatchesCart && activePreview && (
              <div className="animate-fade-up rounded-2xl border border-orange-200 bg-orange-50/70 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-orange-900">
                    <CheckCircle2 className="h-3.5 w-3.5 text-orange-600" />
                    Confirmation Ready
                  </span>
                  <button
                    onClick={onDismissPreview}
                    className="rounded-md p-0.5 text-orange-700 hover:bg-orange-100"
                    aria-label="Dismiss preview"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-1 font-mono text-[11px] font-semibold text-orange-800">
                  {activePreview.confirmationId}
                </p>
                <p className="mt-1 text-[11px] text-[#57534E]">
                  Deliver to: {activePreview.deliveryAddress}
                </p>
                <p className="text-[11px] text-[#78716C]">
                  Expires at {new Date(activePreview.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </p>

                {activePreview.requiresHighValueConfirm && (
                  <label className="mt-2.5 flex cursor-pointer items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                    <input
                      type="checkbox"
                      checked={highValueChecked}
                      onChange={(e) => setHighValueChecked(e.target.checked)}
                      className="mt-0.5 accent-orange-600"
                    />
                    <span>
                      <strong>High-value check (&gt; ₹2,000):</strong> I explicitly confirm placing this ₹{activePreview.totalAmount} order.
                    </span>
                  </label>
                )}

                <button
                  onClick={() => {
                    onConfirmOrder(
                      activePreview.confirmationId,
                      activePreview.requiresHighValueConfirm ? highValueChecked : false
                    );
                    setHighValueChecked(false);
                  }}
                  disabled={
                    busy ||
                    (activePreview.requiresHighValueConfirm && !highValueChecked)
                  }
                  className="mt-3 w-full rounded-xl bg-orange-600 px-3 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Confirm & Place Order (₹{activePreview.totalAmount})
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Price Breakdown & CTA */}
      {items.length > 0 && (
        <div className="border-t border-[#EAE4DA] bg-[#FCFBF9] px-5 py-4">
          <div className="space-y-1.5 text-xs text-[#57534E]">
            <div className="flex justify-between">
              <span>Subtotal ({cart?.itemCount} item{cart?.itemCount === 1 ? "" : "s"})</span>
              <span className="font-medium text-[#1C1917]">₹{cart?.subtotal}</span>
            </div>
            <div className="flex justify-between">
              <span>Delivery Fee</span>
              <span className="font-medium text-[#1C1917]">
                {cart?.deliveryFee === 0 ? (
                  <span className="text-emerald-700">FREE</span>
                ) : (
                  `₹${cart?.deliveryFee}`
                )}
              </span>
            </div>
            <div className="flex justify-between">
              <span>GST (5%)</span>
              <span className="font-medium text-[#1C1917]">₹{cart?.tax}</span>
            </div>
            <div className="flex justify-between border-t border-[#EAE4DA] pt-2 text-sm font-bold text-[#1C1917]">
              <span>Total</span>
              <span>₹{cart?.totalAmount}</span>
            </div>
          </div>

          {cart?.requiresHighValueConfirm && !previewMatchesCart && (
            <div className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Orders above ₹2,000 require extra confirmation.
            </div>
          )}

          {!previewMatchesCart && (
            <button
              onClick={onPreviewOrder}
              disabled={busy || cart?.hasUnsafeItems}
              className="mt-3 w-full rounded-xl bg-[#EA580C] px-4 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Generating Preview..." : "Preview Order & Confirm"}
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
