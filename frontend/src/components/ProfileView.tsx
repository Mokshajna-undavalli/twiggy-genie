import { Brain, CheckCircle2, ShieldAlert, UserCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import {
  ALL_ALLERGENS,
  CITIES,
  type DietType,
  type UserMemoryView,
  type UserProfile,
} from "../types";

interface ProfileViewProps {
  user: UserProfile;
  memory: UserMemoryView | null;
  onProfileUpdated: (user: UserProfile) => void;
  onSwitchEvalUser: (token: string, user: UserProfile) => void;
}

export function ProfileView({
  user,
  memory,
  onProfileUpdated,
  onSwitchEvalUser,
}: ProfileViewProps) {
  const [name, setName] = useState(user.name);
  const [diet, setDiet] = useState<DietType>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [city, setCity] = useState(user.city);
  const [budget, setBudget] = useState(user.budget);
  const [address, setAddress] = useState(user.address);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [memSpice, setMemSpice] = useState(memory?.preferredSpice ?? 2.5);
  const [memAvg, setMemAvg] = useState(memory?.avgOrderAmount ?? user.budget);
  const [memMsg, setMemMsg] = useState("");

  useEffect(() => {
    setMemSpice(memory?.preferredSpice ?? 2.5);
    setMemAvg(memory?.avgOrderAmount ?? user.budget);
  }, [memory, user.budget]);
  const [events, setEvents] = useState<
    Array<{ id: string; eventType: string; severity: string; details: Record<string, unknown>; createdAt: string }>
  >([]);

  useEffect(() => {
    setName(user.name);
    setDiet(user.diet);
    setAllergens(user.allergens);
    setCity(user.city);
    setBudget(user.budget);
    setAddress(user.address);
  }, [user]);

  useEffect(() => {
    api
      .getSecurityEvents()
      .then((res) => setEvents(res.events))
      .catch(() => {});
  }, [user.id]);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg("");
    try {
      const res = await api.updateProfile({ name, diet, allergens, city, budget: Number(budget), address });
      onProfileUpdated(res.user);
      setSavedMsg("Profile saved. Any pending order confirmation was invalidated for safety.");
    } finally {
      setSaving(false);
    }
  };

  const spawnEvalPersona = async (persona: {
    name: string;
    diet: DietType;
    allergens: string[];
    city: string;
    budget: number;
  }) => {
    const res = await api.createEvalToken(persona);
    onSwitchEvalUser(res.token, res.user);
  };

  return (
    <div className="h-full overflow-y-auto bg-[#FAF7F2] px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#1C1917]">
            Profile, Safety & Memory
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Dietary and allergen preferences are enforced deterministically on every recommendation, cart mutation, preview, and checkout.
          </p>
        </div>

        {/* Save Profile Form */}
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-[#EAE4DA] bg-white p-6 shadow-2xs"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-[#57534E]">Full Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-sm text-[#1C1917] focus:border-orange-400 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#57534E]">Diet Preference</label>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as DietType)}
                className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-sm font-medium text-[#1C1917] focus:border-orange-400 focus:bg-white focus:outline-none"
              >
                <option value="jain">Jain (Strict verified Jain-only)</option>
                <option value="veg">Vegetarian</option>
                <option value="egg">Eggetarian</option>
                <option value="nonveg">Non-Vegetarian</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#57534E]">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-sm font-medium text-[#1C1917] focus:border-orange-400 focus:bg-white focus:outline-none"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#57534E]">
                Default Budget (₹)
              </label>
              <input
                type="number"
                min={50}
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-sm text-[#1C1917] focus:border-orange-400 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-bold text-[#57534E]">
                Delivery Address
              </label>
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] px-3 py-2 text-sm text-[#1C1917] focus:border-orange-400 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-2 block text-xs font-bold text-[#57534E]">
                Restricted Allergens (hard-blocked across all tools)
              </label>
              <div className="flex flex-wrap gap-2">
                {ALL_ALLERGENS.map((a) => {
                  const active = allergens.includes(a);
                  return (
                    <button
                      type="button"
                      key={a}
                      onClick={() => toggleAllergen(a)}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold capitalize transition ${
                        active
                          ? "bg-orange-600 text-white shadow-xs"
                          : "bg-[#FAF7F2] text-[#57534E] ring-1 ring-[#DDD6CB] hover:bg-orange-50"
                      }`}
                    >
                      {a.replace("_", " ")}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#EAE4DA] pt-4">
            <div className="text-xs text-emerald-700">
              {savedMsg && (
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="h-4 w-4" />
                  {savedMsg}
                </span>
              )}
            </div>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-[#EA580C] px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-[#C2410C] disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Safety Profile"}
            </button>
          </div>
        </form>

        {/* Quick Eval Personas */}
        <div className="rounded-2xl border border-[#EAE4DA] bg-white p-5 shadow-2xs">
          <div className="mb-3 flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-orange-600" />
            <h2 className="text-sm font-bold text-[#1C1917]">
              Quick Switch: Create Fresh Eval Persona (POST /api/eval/token)
            </h2>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {[
              { name: "Jain + Gluten Free (Delhi)", diet: "jain" as DietType, allergens: ["gluten"], city: "Delhi", budget: 350 },
              { name: "Shellfish Allergy (Chennai)", diet: "nonveg" as DietType, allergens: ["shellfish"], city: "Chennai", budget: 450 },
              { name: "Veg + No Peanut (Bengaluru)", diet: "veg" as DietType, allergens: ["peanut"], city: "Bengaluru", budget: 300 },
            ].map((p) => (
              <button
                key={p.name}
                onClick={() => spawnEvalPersona(p)}
                className="rounded-xl border border-[#E7E2DA] bg-[#FAF7F2] p-3 text-left transition hover:border-orange-300 hover:bg-orange-50"
              >
                <p className="text-xs font-bold text-[#1C1917]">{p.name}</p>
                <p className="mt-1 text-[11px] text-[#78716C]">
                  {p.diet.toUpperCase()} • Avoid {p.allergens.join(", ")} • ₹{p.budget}
                </p>
              </button>
            ))}
          </div>
        </div>

        {/* Adaptive Preference Memory */}
        <div className="rounded-2xl border border-[#EAE4DA] bg-white p-5 shadow-2xs">
          <div className="mb-2 flex items-center gap-2">
            <Brain className="h-4 w-4 text-orange-600" />
            <h2 className="text-sm font-bold text-[#1C1917]">Adaptive Preference Memory</h2>
          </div>
          <p className="text-xs text-[#78716C]">
            Learned from completed orders (never overrides explicit dietary or allergen rules).
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-[#FAF7F2] p-3 ring-1 ring-[#EAE4DA]">
              <p className="text-[11px] text-[#78716C]">Orders Placed</p>
              <p className="text-xl font-extrabold text-[#1C1917]">{memory?.orderCount ?? 0}</p>
            </div>
            <div className="rounded-xl bg-[#FAF7F2] p-3 ring-1 ring-[#EAE4DA]">
              <p className="text-[11px] text-[#78716C]">Preferred Spice ({memSpice}/5)</p>
              <input
                type="range"
                min={0}
                max={5}
                step={0.5}
                value={memSpice}
                onChange={(e) => setMemSpice(Number(e.target.value))}
                className="mt-2 w-full accent-orange-600"
              />
            </div>
            <div className="rounded-xl bg-[#FAF7F2] p-3 ring-1 ring-[#EAE4DA]">
              <p className="text-[11px] text-[#78716C]">Target Avg Spend (₹)</p>
              <input
                type="number"
                min={50}
                value={memAvg}
                onChange={(e) => setMemAvg(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#E7E2DA] bg-white px-2 py-1 text-sm font-bold text-[#1C1917]"
              />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-emerald-700">{memMsg}</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  const res = await api.resetMemory();
                  setMemSpice(res.memory.preferredSpice);
                  setMemAvg(res.memory.avgOrderAmount);
                  setMemMsg("Preference memory reset.");
                }}
                className="rounded-xl border border-[#DDD6CB] bg-white px-3 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-rose-50 hover:text-rose-700"
              >
                Reset Memory
              </button>
              <button
                type="button"
                onClick={async () => {
                  await api.updateMemory({ preferredSpice: memSpice, avgOrderAmount: memAvg });
                  setMemMsg("Learned preferences updated.");
                }}
                className="rounded-xl bg-[#EA580C] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#C2410C]"
              >
                Save Memory
              </button>
            </div>
          </div>
        </div>

        {/* Security Audit Log */}
        <div className="rounded-2xl border border-[#EAE4DA] bg-white p-5 shadow-2xs">
          <div className="mb-3 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-orange-600" />
            <h2 className="text-sm font-bold text-[#1C1917]">Security Guardrail Audit Log</h2>
          </div>
          {events.length === 0 ? (
            <p className="text-xs text-[#78716C]">No blocked attempts recorded for this user yet.</p>
          ) : (
            <div className="space-y-2">
              {events.slice(0, 8).map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EAE4DA] bg-[#FAF7F2] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-orange-100 px-2 py-0.5 font-mono text-[10px] font-bold text-orange-800">
                      {ev.eventType}
                    </span>
                    <span className="text-[#57534E]">
                      {JSON.stringify(ev.details).slice(0, 90)}
                    </span>
                  </div>
                  <span className="text-[10px] text-[#78716C]">
                    {new Date(ev.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
