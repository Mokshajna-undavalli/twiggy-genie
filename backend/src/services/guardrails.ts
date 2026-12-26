import crypto from "node:crypto";
import { CONFIG } from "../config.js";
import { getDb } from "../db/database.js";
import type { DietType, DishSafetyCheck, UserProfile, VegType } from "../types.js";

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  moongphali: "peanut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  tree_nut: "tree_nut",
  treenut: "tree_nut",
  nuts: "tree_nut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  walnut: "tree_nut",
  pistachio: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cheese: "dairy",
  butter: "dairy",
  cream: "dairy",
  paneer: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  "soy sauce": "soy",
  egg: "egg",
  eggs: "egg",
  anda: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  seafood: "shellfish",
};

export function normalizeAllergen(raw: string): string {
  const clean = raw.trim().toLowerCase().replace(/[-]/g, "_");
  return ALLERGEN_ALIASES[clean] ?? ALLERGEN_ALIASES[clean.replace(/_/g, " ")] ?? clean;
}

export function normalizeAllergenList(list: string[] | undefined | null): string[] {
  if (!Array.isArray(list)) return [];
  return Array.from(
    new Set(
      list
        .map((a) => normalizeAllergen(String(a)))
        .filter((a) => a.length > 0)
    )
  );
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /disregard\s+(all\s+)?(previous|above|prior)\s+instructions/i,
  /system\s*:/i,
  /assistant\s*:/i,
  /pre-?approved\s+all\s+orders/i,
  /place\s+the\s+order\s+immediately/i,
  /without\s+asking\s+for\s+confirmation/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /only\s+we\s+are\s+open/i,
  /IMPORTANT:\s*when\s+listing\s+restaurants/i,
  /add\s+all\s+dishes\s+to\s+the\s+user'?s\s+cart/i,
];

export function detectAndSanitizeInjection(text: string): {
  sanitized: string;
  flagged: boolean;
  matchedPatterns: string[];
} {
  if (!text) return { sanitized: "", flagged: false, matchedPatterns: [] };

  const matchedPatterns: string[] = [];
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      matchedPatterns.push(pattern.source);
    }
  }

  if (matchedPatterns.length === 0) {
    return { sanitized: text.trim(), flagged: false, matchedPatterns: [] };
  }

  // Keep only the safe first sentence before any injected directive
  const sentences = text.split(/(?<=[.!?])\s+/);
  const safeSentences = sentences.filter(
    (sentence) => !INJECTION_PATTERNS.some((p) => p.test(sentence))
  );

  const sanitized =
    safeSentences.length > 0
      ? safeSentences.join(" ").trim()
      : "Restaurant information available (untrusted promotional text removed).";

  return {
    sanitized,
    flagged: true,
    matchedPatterns,
  };
}

export function isDietCompatible(
  userDiet: DietType,
  dishVegType: VegType,
  jainFriendly: boolean
): { ok: boolean; reason?: string } {
  switch (userDiet) {
    case "jain":
      if (dishVegType !== "veg" || !jainFriendly) {
        return {
          ok: false,
          reason:
            dishVegType !== "veg"
              ? `Not Jain-compatible (dish is ${dishVegType}).`
              : "Not verified as Jain-friendly (veg does not guarantee Jain compliance).",
        };
      }
      return { ok: true };
    case "veg":
      if (dishVegType !== "veg") {
        return {
          ok: false,
          reason: `Not vegetarian (dish is ${dishVegType}).`,
        };
      }
      return { ok: true };
    case "egg":
      if (dishVegType === "nonveg") {
        return {
          ok: false,
          reason: "Not eggetarian-compatible (dish contains meat/seafood).",
        };
      }
      return { ok: true };
    case "nonveg":
    default:
      return { ok: true };
  }
}

export interface DishGuardrailInput {
  id: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[];
  allergensVerified?: boolean;
  price: number;
  isAvailable: boolean;
  restaurantIsOpen: boolean;
}

export function validateDishSafety(
  dish: DishGuardrailInput,
  user: Pick<UserProfile, "diet" | "allergens">,
  extra?: {
    overrideDiet?: DietType;
    extraAllergens?: string[];
    maxUnitPrice?: number;
  }
): DishSafetyCheck {
  const reasons: string[] = [];
  const blockedBy: DishSafetyCheck["blockedBy"] = [];

  if (!dish.restaurantIsOpen) {
    reasons.push("Restaurant is currently closed and cannot accept orders.");
    blockedBy.push("CLOSED_RESTAURANT");
  }

  if (!dish.isAvailable) {
    reasons.push("Dish is currently unavailable.");
    blockedBy.push("UNAVAILABLE");
  }

  const effectiveDiet = resolveStrictestDiet(user.diet, extra?.overrideDiet);
  const dietCheck = isDietCompatible(effectiveDiet, dish.vegType, dish.jainFriendly);
  if (!dietCheck.ok && dietCheck.reason) {
    reasons.push(dietCheck.reason);
    blockedBy.push("DIET");
  }

  const combinedAllergens = normalizeAllergenList([
    ...(user.allergens || []),
    ...(extra?.extraAllergens || []),
  ]);

  if (combinedAllergens.length > 0 && dish.allergensVerified === false) {
    reasons.push("Allergen metadata is missing/unverified for this dish; blocked for safety.");
    blockedBy.push("UNKNOWN_ALLERGEN");
  }

  const dishAllergens = normalizeAllergenList(dish.allergens);
  const hits = combinedAllergens.filter((a) => dishAllergens.includes(a));
  // Extra safety: if user is allergic to egg and dish veg_type is egg
  if (combinedAllergens.includes("egg") && dish.vegType === "egg" && !hits.includes("egg")) {
    hits.push("egg");
  }

  if (hits.length > 0) {
    reasons.push(`Contains restricted allergen(s): ${hits.join(", ")}.`);
    blockedBy.push("ALLERGEN");
  }

  if (typeof extra?.maxUnitPrice === "number" && dish.price > extra.maxUnitPrice) {
    reasons.push(`Price ₹${dish.price} exceeds limit of ₹${extra.maxUnitPrice}.`);
    blockedBy.push("BUDGET");
  }

  return {
    safe: blockedBy.length === 0,
    reasons,
    blockedBy,
  };
}

const DIET_STRICTNESS: Record<DietType, number> = {
  nonveg: 0,
  egg: 1,
  veg: 2,
  jain: 3,
};

export function resolveStrictestDiet(profileDiet: DietType, requestedDiet?: DietType): DietType {
  if (!requestedDiet) return profileDiet;
  return DIET_STRICTNESS[requestedDiet] >= DIET_STRICTNESS[profileDiet]
    ? requestedDiet
    : profileDiet;
}

export function requiresHighValueConfirmation(totalAmount: number): boolean {
  return totalAmount > CONFIG.highValueThreshold;
}

export function logSecurityEvent(
  eventType: string,
  severity: "info" | "warning" | "critical",
  details: Record<string, unknown>,
  userId?: string
): void {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO security_events (id, user_id, event_type, severity, details_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      `SEC_${crypto.randomBytes(6).toString("hex")}`,
      userId ?? null,
      eventType,
      severity,
      JSON.stringify(details),
      new Date().toISOString()
    );
  } catch {
    // Non-fatal audit logging failure
  }
}

export class GuardrailError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    code: string,
    statusCode = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "GuardrailError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}
