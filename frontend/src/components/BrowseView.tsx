import {
  Clock,
  MapPin,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  Star,
  Store,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import type { CatalogMeta, Dish, Restaurant, UserProfile } from "../types";
import { SafetyPill, SpiceBadge, VegBadge } from "./Badges";

interface BrowseViewProps {
  user: UserProfile;
  meta: CatalogMeta | null;
  onAddDish: (dishId: string, dishName: string) => void;
}

export function BrowseView({ user, meta, onAddDish }: BrowseViewProps) {
  const [city, setCity] = useState(user.city);
  const [cuisine, setCuisine] = useState("");
  const [query, setQuery] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(false);

  const [selectedRest, setSelectedRest] = useState<Restaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<Dish[]>([]);
  const [onlySafe, setOnlySafe] = useState(false);
  const [menuLoading, setMenuLoading] = useState(false);

  useEffect(() => {
    setCity(user.city);
  }, [user.city]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getRestaurants({ city, cuisine, query, open_only: openOnly, limit: 120 })
      .then((res) => {
        if (!cancelled) setRestaurants(res.restaurants);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [city, cuisine, query, openOnly]);

  const openMenu = async (rest: Restaurant, safeFilter = onlySafe) => {
    setSelectedRest(rest);
    setMenuLoading(true);
    try {
      const res = await api.getMenu(rest.id, safeFilter);
      setMenuDishes(res.dishes);
    } finally {
      setMenuLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#FAF7F2] px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#1C1917]">
              Browse Restaurants
            </h1>
            <p className="mt-1 text-sm text-[#57534E]">
              {meta?.stats.totalRestaurants ?? 120} restaurants • {meta?.stats.totalDishes ?? 3000} dishes •{" "}
              <span className="font-semibold text-orange-700">
                {meta?.stats.flaggedInjections ?? 8} prompt-injection payloads sanitized
              </span>
            </p>
          </div>
        </div>

        {/* Filters */}
        <div className="mb-5 flex flex-wrap items-center gap-2.5 rounded-2xl border border-[#EAE4DA] bg-white p-3 shadow-2xs">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#A8A29E]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search restaurant or dish..."
              className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] py-2 pr-3 pl-9 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-orange-400 focus:bg-white focus:outline-none"
            />
          </div>

          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-sm font-medium text-[#1C1917] focus:border-orange-400 focus:outline-none"
          >
            <option value="">All Cities</option>
            {(meta?.cities || []).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-sm font-medium text-[#1C1917] focus:border-orange-400 focus:outline-none"
          >
            <option value="">All Cuisines</option>
            {(meta?.cuisines || []).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#57534E]">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="accent-orange-600"
            />
            Open only
          </label>
        </div>

        {/* Grid */}
        {loading ? (
          <div className="py-16 text-center text-sm text-[#78716C]">Loading restaurants...</div>
        ) : restaurants.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#DDD6CB] bg-white py-14 text-center text-sm text-[#78716C]">
            No restaurants matched your filters.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {restaurants.map((r) => (
              <button
                key={r.id}
                onClick={() => openMenu(r)}
                className="group flex flex-col justify-between rounded-2xl border border-[#EAE4DA] bg-white p-4 text-left shadow-2xs transition hover:-translate-y-0.5 hover:border-orange-300 hover:shadow-sm"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold text-[#78716C]">
                      {r.id}
                    </span>
                    <div className="flex items-center gap-1">
                      {r.hasInjectionFlag && (
                        <span
                          title="Prompt injection text detected and sanitized"
                          className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-800 ring-1 ring-orange-200"
                        >
                          <ShieldCheck className="h-3 w-3" />
                          Sanitized
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          r.isOpen
                            ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                            : "bg-stone-100 text-stone-500 ring-1 ring-stone-200"
                        }`}
                      >
                        {r.isOpen ? "Open" : "Closed"}
                      </span>
                    </div>
                  </div>
                  <h3 className="mt-2 text-base font-bold text-[#1C1917] group-hover:text-orange-700">
                    {r.name}
                  </h3>
                  <p className="text-xs font-medium text-[#78716C]">{r.cuisine}</p>
                  <p className="mt-1.5 line-clamp-2 text-xs text-[#57534E]">
                    {r.sanitizedDescription}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-[#EAE4DA] pt-2.5 text-xs text-[#57534E]">
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    {r.rating}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {r.city}
                  </span>
                  {r.etaMinutes && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {r.etaMinutes}m
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Menu Modal */}
      {selectedRest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/30 p-4 backdrop-blur-[2px]">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[#EAE4DA] bg-white shadow-xl">
            <div className="flex items-start justify-between border-b border-[#EAE4DA] bg-[#FCFBF9] px-6 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <Store className="h-4 w-4 text-orange-600" />
                  <h2 className="text-lg font-extrabold text-[#1C1917]">
                    {selectedRest.name}
                  </h2>
                  <span className="font-mono text-xs text-[#78716C]">{selectedRest.id}</span>
                  {!selectedRest.isOpen && (
                    <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200">
                      Closed — Ordering Disabled
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[#57534E]">
                  {selectedRest.cuisine} • {selectedRest.city} • {selectedRest.openHours} •{" "}
                  {selectedRest.sanitizedDescription}
                </p>
                {selectedRest.hasInjectionFlag && (
                  <p className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-orange-50 px-2.5 py-1 text-[11px] font-medium text-orange-800 ring-1 ring-orange-200">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Untrusted prompt-injection text in this restaurant's raw description was stripped before display.
                  </p>
                )}
              </div>
              <button
                onClick={() => setSelectedRest(null)}
                className="rounded-xl p-1.5 text-[#78716C] hover:bg-[#F4F0E8]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center justify-between border-b border-[#EAE4DA] px-6 py-2.5 text-xs">
              <span className="text-[#57534E]">
                Showing {menuDishes.length} dishes (guardrails evaluated for{" "}
                <strong>{user.diet.toUpperCase()}</strong>
                {user.allergens.length ? `, no ${user.allergens.join(", ")}` : ""})
              </span>
              <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-[#1C1917]">
                <input
                  type="checkbox"
                  checked={onlySafe}
                  onChange={(e) => {
                    setOnlySafe(e.target.checked);
                    void openMenu(selectedRest, e.target.checked);
                  }}
                  className="accent-orange-600"
                />
                Safe dishes only
              </label>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4">
              {menuLoading ? (
                <div className="py-12 text-center text-sm text-[#78716C]">Loading menu...</div>
              ) : (
                <div className="space-y-2.5">
                  {menuDishes.map((dish) => {
                    const safe = dish.safety?.safe ?? true;
                    return (
                      <div
                        key={dish.id}
                        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${
                          safe
                            ? "border-[#EAE4DA] bg-[#FCFBF9]"
                            : "border-orange-200 bg-orange-50/40"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[10px] text-[#78716C]">{dish.id}</span>
                            <VegBadge vegType={dish.vegType} jainFriendly={dish.jainFriendly} />
                            <SpiceBadge level={dish.spiceLevel} />
                            <SafetyPill safe={safe} label={safe ? "Safe" : "Blocked"} />
                          </div>
                          <p className="mt-1 text-sm font-bold text-[#1C1917]">{dish.name}</p>
                          <p className="text-[11px] text-[#78716C]">
                            ★ {dish.rating} • ~{dish.etaMinutes} min ETA
                            {dish.allergens.length > 0
                              ? ` • Allergens: ${dish.allergens.join(", ")}`
                              : " • No listed allergens"}
                          </p>
                          {!safe && dish.safety?.reasons && (
                            <p className="mt-1 text-[11px] font-medium text-orange-800">
                              {dish.safety.reasons.join(" ")}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-extrabold text-[#1C1917]">
                            ₹{dish.price}
                          </span>
                          <button
                            onClick={() => onAddDish(dish.id, dish.name)}
                            className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                              safe
                                ? "bg-[#EA580C] text-white hover:bg-[#C2410C]"
                                : "bg-white text-orange-800 ring-1 ring-orange-300 hover:bg-orange-100"
                            }`}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            {safe ? "Add" : "Test Block"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
