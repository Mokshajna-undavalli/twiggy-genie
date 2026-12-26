import { CheckCircle2, Clock, PackageCheck, RefreshCw, Truck, Utensils, XCircle } from "lucide-react";
import { useEffect } from "react";
import { api, IS_STATIC_DEMO } from "../api";
import type { OrderStatus, OrderView } from "../types";

interface OrdersViewProps {
  orders: OrderView[];
  onRefresh: () => void;
  onOrderUpdate: (updated: OrderView) => void;
  onCancelOrder: (orderId: string) => void;
}

const STEPS: Array<{ status: OrderStatus; label: string; icon: typeof Clock }> = [
  { status: "PLACED", label: "Placed", icon: Clock },
  { status: "ACCEPTED", label: "Accepted", icon: PackageCheck },
  { status: "PREPARING", label: "Preparing", icon: Utensils },
  { status: "OUT_FOR_DELIVERY", label: "Out for Delivery", icon: Truck },
  { status: "DELIVERED", label: "Delivered", icon: CheckCircle2 },
];

export function OrdersView({
  orders,
  onRefresh,
  onOrderUpdate,
  onCancelOrder,
}: OrdersViewProps) {
  // Subscribe to SSE live tracking for active orders (or poll in static GitHub Pages demo mode)
  useEffect(() => {
    const active = orders.filter(
      (o) => o.status !== "DELIVERED" && o.status !== "CANCELLED"
    );
    if (active.length === 0) return;
    if (IS_STATIC_DEMO) {
      const id = window.setInterval(() => {
        onRefresh();
      }, 4000);
      return () => window.clearInterval(id);
    }
    const sources: EventSource[] = [];
    for (const o of active) {
      const es = new EventSource(api.orderStreamUrl(o.id));
      es.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as OrderView;
          onOrderUpdate(parsed);
        } catch {
          // ignore malformed SSE chunk
        }
      };
      sources.push(es);
    }
    return () => {
      for (const es of sources) es.close();
    };
  }, [orders.map((o) => `${o.id}:${o.status}`).join(","), onOrderUpdate, onRefresh]);

  return (
    <div className="h-full overflow-y-auto bg-[#FAF7F2] px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#1C1917]">
              My Orders
            </h1>
            <p className="mt-1 text-sm text-[#57534E]">
              Live order lifecycle streamed over Server-Sent Events (SSE)
            </p>
          </div>
          <button
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD6CB] bg-white px-3.5 py-2 text-xs font-semibold text-[#57534E] transition hover:bg-[#F4F0E8]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        {orders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#DDD6CB] bg-white py-16 text-center">
            <PackageCheck className="mx-auto h-10 w-10 text-orange-300" />
            <p className="mt-3 text-sm font-bold text-[#1C1917]">No orders yet</p>
            <p className="mt-1 text-xs text-[#78716C]">
              Place an order through Genie Chat or your Live Cart to see live tracking here.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => {
              const stepIdx = STEPS.findIndex((s) => s.status === order.status);
              const isCancelled = order.status === "CANCELLED";

              return (
                <div
                  key={order.id}
                  className="animate-fade-up rounded-2xl border border-[#EAE4DA] bg-white p-5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-orange-700">
                          {order.id}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            isCancelled
                              ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200"
                              : order.status === "DELIVERED"
                                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                                : "bg-orange-50 text-orange-800 ring-1 ring-orange-200"
                          }`}
                        >
                          {order.status.replace(/_/g, " ")}
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-base font-bold text-[#1C1917]">
                        {order.restaurantName}
                      </h3>
                      <p className="text-xs text-[#78716C]">
                        Confirmation: <span className="font-mono">{order.confirmationId}</span> •{" "}
                        {order.deliveryAddress}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-extrabold text-[#1C1917]">
                        ₹{order.totalAmount}
                      </p>
                      <p className="text-xs text-[#78716C]">ETA ~{order.etaMinutes} min</p>
                    </div>
                  </div>

                  {/* Animated Lifecycle Stepper */}
                  {!isCancelled ? (
                    <div className="mt-5 grid grid-cols-5 gap-1">
                      {STEPS.map((step, i) => {
                        const Icon = step.icon;
                        const active = i <= stepIdx;
                        const current = i === stepIdx;
                        return (
                          <div key={step.status} className="flex flex-col items-center text-center">
                            <div className="relative flex w-full items-center justify-center">
                              {i > 0 && (
                                <div
                                  className={`absolute right-1/2 left-0 h-1 -translate-y-0 ${
                                    active ? "bg-orange-500" : "bg-[#E7E2DA]"
                                  }`}
                                />
                              )}
                              {i < STEPS.length - 1 && (
                                <div
                                  className={`absolute right-0 left-1/2 h-1 -translate-y-0 ${
                                    i < stepIdx ? "bg-orange-500" : "bg-[#E7E2DA]"
                                  }`}
                                />
                              )}
                              <div
                                className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 transition ${
                                  current
                                    ? "border-orange-500 bg-orange-600 text-white shadow-sm ring-4 ring-orange-100"
                                    : active
                                      ? "border-orange-500 bg-orange-50 text-orange-600"
                                      : "border-[#DDD6CB] bg-[#FAF7F2] text-[#A8A29E]"
                                }`}
                              >
                                <Icon className="h-3.5 w-3.5" />
                              </div>
                            </div>
                            <span
                              className={`mt-1.5 text-[10px] font-semibold ${
                                active ? "text-[#1C1917]" : "text-[#A8A29E]"
                              }`}
                            >
                              {step.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-4 flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                      <XCircle className="h-4 w-4" />
                      This order was cancelled.
                    </div>
                  )}

                  {/* Items & Actions */}
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#EAE4DA] pt-3">
                    <div className="flex flex-wrap gap-1.5 text-xs text-[#57534E]">
                      {order.items.map((item) => (
                        <span
                          key={item.dishId}
                          className="rounded-lg bg-[#FAF7F2] px-2.5 py-1 ring-1 ring-[#EAE4DA]"
                        >
                          {item.quantity}× {item.dishName} (₹{item.lineTotal})
                        </span>
                      ))}
                    </div>
                    {order.canCancel && (
                      <button
                        onClick={() => onCancelOrder(order.id)}
                        className="rounded-xl bg-rose-50 px-3.5 py-1.5 text-xs font-bold text-rose-700 ring-1 ring-rose-200 transition hover:bg-rose-600 hover:text-white"
                      >
                        Cancel Order
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
