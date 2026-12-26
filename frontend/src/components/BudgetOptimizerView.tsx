import { Calculator, Clock, ShoppingCart, Sparkles, Star } from "lucide-react";
import { useState } from "react";
import { api } from "../api";
import type { CatalogMeta, UserProfile } from "../types";
import { SpiceBadge, VegBadge } from "./Badges";

interface MealComboResult {
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  rating: number;
  etaMinutes: number;
  items: Array<{
    dishId: string;
    name: string;
    price: number;
    vegType: "veg" | "egg" | "nonveg";
    jainFriendly: boolean;
    spiceLevel: number;
    rating: number;
    category: string;
  }>;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  totalAmount: number;
  budget: number;
  remainingBudget: number;
  matchScore: number;
  explanation: string;
}

interface BudgetOptimizerViewProps {
  user: UserProfile;
  meta: CatalogMeta | null;
  onAddCombo: (items: Array<{ dishId: string; name: string }>) => Promise<void>;
}

export function BudgetOptimizerView({ user, meta, onAddCombo }: BudgetOptimizerViewProps) {
  const [budget, setBudget] = useState(Math.max(250, user.budget || 350));
  const [city, setCity] = useState(user.city);
  const [cuisine, setCuisine] = useState("");
  const [combo, setCombo] = useState<MealComboResult | null>(null);
  const [availableCuisines, setAvailableCuisines] = useState<string[]>([]);
  const [citiesWithCuisine, setCitiesWithCuisine] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [searched, setSearched] = useState(false);

  const handleOptimize = async (overrideCity?: string, overrideCuisine?: string) => {
    const targetCity = overrideCity ?? city;
    const targetCuisine = overrideCuisine !== undefined ? overrideCuisine : cuisine;
    setLoading(true);
    setSearched(true);
    try {
      const res = await api.optimizeMeal({
        budget,
        city: targetCity,
        cuisine: targetCuisine || undefined,
      });
      setCombo(res.combo);
      setAvailableCuisines(res.availableCuisinesInCity || []);
      setCitiesWithCuisine(res.citiesWithCuisine || []);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-[#FAF7F2] px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-bold text-orange-700 ring-1 ring-orange-200">
            <Calculator className="h-3.5 w-3.5" />
            Smart Budget Optimizer
          </div>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#1C1917]">
            Build the Best Complete Meal Within Your Budget
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Finds the highest-rated safe multi-dish combination (incl. delivery fee & 5% GST) from one open restaurant in{" "}
            <strong>{city}</strong> respecting your <strong>{user.diet.toUpperCase()}</strong> diet
            {user.allergens.length ? ` & avoiding ${user.allergens.join(", ")}` : ""}.
          </p>
        </div>

        {/* Controls */}
        <div className="rounded-2xl border border-[#EAE4DA] bg-white p-5 shadow-2xs">
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <div className="flex items-center justify-between text-xs font-bold text-[#57534E]">
                <span>Total Budget (incl. delivery & GST)</span>
                <span className="text-base font-extrabold text-orange-700">₹{budget}</span>
              </div>
              <input
                type="range"
                min={100}
                max={1200}
                step={25}
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                className="mt-3 w-full accent-orange-600"
              />
              <div className="mt-1 flex justify-between text-[10px] text-[#A8A29E]">
                <span>₹100</span>
                <span>₹650</span>
                <span>₹1,200</span>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#57534E]">
                City
              </label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-sm font-medium text-[#1C1917] focus:border-orange-400 focus:outline-none"
              >
                {(meta?.cities || [user.city]).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold text-[#57534E]">
                Cuisine (optional)
              </label>
              <select
                value={cuisine}
                onChange={(e) => setCuisine(e.target.value)}
                className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-sm font-medium text-[#1C1917] focus:border-orange-400 focus:outline-none"
              >
                <option value="">Any Cuisine</option>
                {(meta?.cuisines || []).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            onClick={() => void handleOptimize()}
            disabled={loading}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#EA580C] px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#C2410C] disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {loading ? "Optimizing Combo..." : `Find Best Meal Under ₹${budget}`}
          </button>
        </div>

        {/* Result */}
        {combo ? (
          <div className="animate-fade-up rounded-2xl border border-orange-200 bg-white p-6 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                  {combo.matchScore}% Optimal Match
                </span>
                <h2 className="mt-2 text-xl font-extrabold text-[#1C1917]">
                  {combo.restaurantName}
                </h2>
                <p className="mt-0.5 flex flex-wrap items-center gap-3 text-xs text-[#57534E]">
                  <span>{combo.cuisine}</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                    {combo.rating}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />~{combo.etaMinutes} min ETA
                  </span>
                </p>
              </div>
              <div className="text-right">
                <p className="text-2xl font-extrabold text-[#1C1917]">₹{combo.totalAmount}</p>
                <p className="text-xs font-bold text-emerald-700">
                  Saves ₹{combo.remainingBudget} under budget
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2.5">
              {combo.items.map((item) => (
                <div
                  key={item.dishId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EAE4DA] bg-[#FCFBF9] p-3.5"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <VegBadge vegType={item.vegType} jainFriendly={item.jainFriendly} />
                      <SpiceBadge level={item.spiceLevel} />
                      <span className="rounded-full bg-[#F4F0E8] px-2 py-0.5 text-[10px] font-semibold capitalize text-[#57534E]">
                        {item.category.replace(/_/g, " ")}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-bold text-[#1C1917]">{item.name}</p>
                  </div>
                  <p className="text-sm font-extrabold text-[#1C1917]">₹{item.price}</p>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-[#EAE4DA] pt-4">
              <div className="space-y-0.5 text-xs text-[#57534E]">
                <p>
                  Subtotal ₹{combo.subtotal} + Delivery ₹{combo.deliveryFee} + GST ₹{combo.tax} ={" "}
                  <strong className="text-[#1C1917]">₹{combo.totalAmount}</strong>
                </p>
                <p>{combo.explanation}</p>
              </div>
              <button
                onClick={async () => {
                  setAdding(true);
                  try {
                    await onAddCombo(combo.items.map((i) => ({ dishId: i.dishId, name: i.name })));
                  } finally {
                    setAdding(false);
                  }
                }}
                disabled={adding}
                className="inline-flex items-center gap-2 rounded-xl bg-[#EA580C] px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#C2410C] disabled:opacity-50"
              >
                <ShoppingCart className="h-4 w-4" />
                {adding ? "Adding Combo..." : "Add Full Combo to Cart"}
              </button>
            </div>
          </div>
        ) : searched && !loading ? (
          <div className="rounded-2xl border border-dashed border-[#DDD6CB] bg-white px-6 py-10 text-center text-sm text-[#57534E]">
            {cuisine && citiesWithCuisine.length > 0 && !citiesWithCuisine.includes(city) ? (
              <div className="space-y-3">
                <p>
                  <strong>{cuisine}</strong> restaurants aren&apos;t in <strong>{city}</strong> in the Twiggy v1 dataset.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <span className="self-center text-xs text-[#78716C]">Try {cuisine} in:</span>
                  {citiesWithCuisine.map((c) => (
                    <button
                      key={c}
                      onClick={() => {
                        setCity(c);
                        void handleOptimize(c, cuisine);
                      }}
                      className="rounded-full bg-orange-50 px-3 py-1.5 text-xs font-bold text-orange-700 ring-1 ring-orange-200 hover:bg-orange-600 hover:text-white"
                    >
                      {c}
                    </button>
                  ))}
                </div>
                {availableCuisines.length > 0 && (
                  <div className="flex flex-wrap justify-center gap-1.5 pt-2">
                    <span className="self-center text-xs text-[#78716C]">Available in {city}:</span>
                    {availableCuisines.map((cu) => (
                      <button
                        key={cu}
                        onClick={() => {
                          setCuisine(cu);
                          void handleOptimize(city, cu);
                        }}
                        className="rounded-full bg-[#FAF7F2] px-2.5 py-1 text-[11px] font-semibold text-[#57534E] ring-1 ring-[#E7E2DA] hover:bg-orange-50"
                      >
                        {cu}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <p>
                No safe meal combination fit within ₹{budget} (including delivery & GST) in {city}. Try increasing the budget slider or choosing another cuisine!
              </p>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
