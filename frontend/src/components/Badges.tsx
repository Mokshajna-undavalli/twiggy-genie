import { Flame, Leaf, ShieldAlert, ShieldCheck } from "lucide-react";
import type { VegType } from "../types";

export function VegBadge({ vegType, jainFriendly }: { vegType: VegType; jainFriendly?: boolean }) {
  if (jainFriendly) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
        <Leaf className="h-3 w-3" />
        Jain
      </span>
    );
  }
  if (vegType === "veg") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-semibold text-green-700 ring-1 ring-green-200">
        <span className="h-2 w-2 rounded-full bg-green-600" />
        Veg
      </span>
    );
  }
  if (vegType === "egg") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
        <span className="h-2 w-2 rounded-full bg-amber-500" />
        Egg
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200">
      <span className="h-2 w-2 rounded-full bg-rose-600" />
      Non-Veg
    </span>
  );
}

export function SpiceBadge({ level }: { level: number }) {
  const filled = Math.min(5, Math.max(0, level));
  const label = filled === 0 ? "No spice" : filled <= 2 ? "Mild" : filled === 3 ? "Medium" : "Spicy";
  const color =
    filled >= 4
      ? "text-orange-600 bg-orange-50 ring-orange-200"
      : filled === 3
        ? "text-amber-700 bg-amber-50 ring-amber-200"
        : "text-stone-600 bg-stone-100 ring-stone-200";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${color}`}>
      <Flame className="h-3 w-3" />
      {label} {filled}/5
    </span>
  );
}

export function SafetyPill({ safe, label }: { safe: boolean; label?: string }) {
  if (safe) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200">
        <ShieldCheck className="h-3 w-3" />
        {label || "Safe for you"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-800 ring-1 ring-orange-200">
      <ShieldAlert className="h-3 w-3" />
      {label || "Blocked"}
    </span>
  );
}
