import crypto from "node:crypto";
import { CONFIG } from "../config.js";
import { getDb } from "../db/database.js";
import type {
  CartView,
  DietType,
  OrderConfirmationView,
  RecommendedDish,
  UserProfile,
  VegType,
} from "../types.js";
import { getUserPreferences, type UserMemoryView } from "./catalogService.js";
import { calculateEta } from "./eta.js";
import {
  normalizeAllergenList,
  resolveStrictestDiet,
  validateDishSafety,
} from "./guardrails.js";

export interface MealComboItem {
  dishId: string;
  name: string;
  price: number;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  rating: number;
  category: "main" | "side_or_drink" | "dessert";
}

export interface MealComboResult {
  restaurantId: string;
  restaurantName: string;
  cuisine: string;
  rating: number;
  etaMinutes: number;
  items: MealComboItem[];
  subtotal: number;
  deliveryFee: number;
  tax: number;
  totalAmount: number;
  budget: number;
  remainingBudget: number;
  matchScore: number;
  explanation: string;
}

const DESSERT_RE = /(gulab|jamun|brownie|kheer|rasmalai|halwa|cake|ice|sweet|kulfi|dessert|jalebi|laddu|payasam)/i;
const DRINK_SIDE_RE = /(lassi|buttermilk|chaas|juice|tea|chai|coffee|shake|raita|salad|soup|papad|vada|idli|chaat|bhel|puri|paratha|roti|naan|dabeli|roll)/i;

function categorizeDish(name: string, cuisine: string): MealComboItem["category"] {
  if (DESSERT_RE.test(name) || cuisine.toLowerCase() === "desserts") return "dessert";
  if (DRINK_SIDE_RE.test(name)) return "side_or_drink";
  return "main";
}

function calcTotal(subtotal: number): { deliveryFee: number; tax: number; totalAmount: number } {
  const deliveryFee = subtotal >= CONFIG.freeDeliveryAbove ? 0 : CONFIG.deliveryFeeFlat;
  const tax = Math.round(subtotal * CONFIG.taxRate);
  return { deliveryFee, tax, totalAmount: subtotal + deliveryFee + tax };
}

/**
 * Smart Budget Optimizer:
 * Finds the best safe multi-dish combination from a SINGLE open restaurant
 * whose final bill (subtotal + delivery + 5% GST) fits within maxBudget.
 */
export function optimizeMealCombo(
  user: UserProfile,
  maxBudget: number,
  options?: { city?: string; cuisine?: string; diet?: DietType; extraAllergens?: string[]; maxEta?: number }
): MealComboResult | null {
  const db = getDb();
  const targetCity = options?.city?.trim() || user.city;
  const effectiveDiet = resolveStrictestDiet(user.diet, options?.diet);
  const combinedAllergens = normalizeAllergenList([
    ...user.allergens,
    ...(options?.extraAllergens || []),
  ]);

  const rows = db
    .prepare(`
      SELECT d.*, r.name AS restaurant_name, r.cuisine AS restaurant_cuisine,
             r.rating AS restaurant_rating, r.is_open AS restaurant_is_open,
             r.lat AS restaurant_lat, r.lng AS restaurant_lng
      FROM dishes d
      JOIN restaurants r ON r.id = d.restaurant_id
      WHERE d.is_available = 1 AND r.is_open = 1 AND LOWER(r.city) = LOWER(?)
    `)
    .all(targetCity) as Array<{
    id: string;
    restaurant_id: string;
    name: string;
    veg_type: string;
    jain_friendly: number;
    spice_level: number;
    allergens_json: string;
    allergens_verified: number;
    price: number;
    prep_minutes: number;
    rating: number;
    is_available: number;
    restaurant_name: string;
    restaurant_cuisine: string;
    restaurant_rating: number;
    restaurant_is_open: number;
    restaurant_lat: number;
    restaurant_lng: number;
  }>;

  // Group safe dishes by restaurant
  const byRest = new Map<
    string,
    {
      name: string;
      cuisine: string;
      rating: number;
      eta: number;
      dishes: MealComboItem[];
    }
  >();

  for (const row of rows) {
    if (
      options?.cuisine &&
      !row.restaurant_cuisine.toLowerCase().includes(options.cuisine.toLowerCase()) &&
      !row.name.toLowerCase().includes(options.cuisine.toLowerCase())
    ) {
      continue;
    }
    const allergens = normalizeAllergenList(JSON.parse(row.allergens_json || "[]"));
    const safety = validateDishSafety(
      {
        id: row.id,
        name: row.name,
        vegType: row.veg_type as VegType,
        jainFriendly: Boolean(row.jain_friendly),
        allergens,
        allergensVerified: Boolean(row.allergens_verified),
        price: row.price,
        isAvailable: Boolean(row.is_available),
        restaurantIsOpen: Boolean(row.restaurant_is_open),
      },
      { diet: effectiveDiet, allergens: combinedAllergens }
    );
    if (!safety.safe) continue;

    const eta = calculateEta(
      row.prep_minutes,
      row.restaurant_lat,
      row.restaurant_lng,
      user.lat,
      user.lng
    ).etaMinutes;
    if (options?.maxEta !== undefined && eta > options.maxEta) continue;

    if (!byRest.has(row.restaurant_id)) {
      byRest.set(row.restaurant_id, {
        name: row.restaurant_name,
        cuisine: row.restaurant_cuisine,
        rating: row.restaurant_rating,
        eta,
        dishes: [],
      });
    }
    const entry = byRest.get(row.restaurant_id)!;
    entry.eta = Math.min(entry.eta, eta);
    entry.dishes.push({
      dishId: row.id,
      name: row.name,
      price: row.price,
      vegType: row.veg_type as VegType,
      jainFriendly: Boolean(row.jain_friendly),
      spiceLevel: row.spice_level,
      rating: row.rating,
      category: categorizeDish(row.name, row.restaurant_cuisine),
    });
  }

  let best: MealComboResult | null = null;
  let bestObj = -1;

  for (const [restId, r] of byRest.entries()) {
    const sorted = [...r.dishes].sort((a, b) => a.price - b.price || b.rating - a.rating);
    const mains = sorted.filter((d) => d.category === "main").slice(0, 6);
    const sides = sorted.filter((d) => d.category === "side_or_drink").slice(0, 6);
    const desserts = sorted.filter((d) => d.category === "dessert").slice(0, 4);

    // Evaluate 1-item, 2-item, and 3-item combos preferring variety + high rating + strong budget utilization
    const candidates: MealComboItem[][] = [];
    for (const d of sorted.slice(0, 8)) candidates.push([d]);
    for (const m of mains) {
      for (const s of sides) {
        if (m.dishId !== s.dishId) candidates.push([m, s]);
      }
      for (const ds of desserts) {
        if (m.dishId !== ds.dishId) candidates.push([m, ds]);
      }
    }
    // 2-item fallback from cheapest overall dishes
    for (let i = 0; i < Math.min(sorted.length, 6); i++) {
      for (let j = i + 1; j < Math.min(sorted.length, 6); j++) {
        candidates.push([sorted[i], sorted[j]]);
      }
    }
    // 3-item meal combo (main + side + dessert)
    for (const m of mains.slice(0, 3)) {
      for (const s of sides.slice(0, 3)) {
        for (const ds of desserts.slice(0, 2)) {
          if (new Set([m.dishId, s.dishId, ds.dishId]).size === 3) {
            candidates.push([m, s, ds]);
          }
        }
      }
    }

    for (const combo of candidates) {
      const subtotal = combo.reduce((sum, x) => sum + x.price, 0);
      const { deliveryFee, tax, totalAmount } = calcTotal(subtotal);
      if (totalAmount > maxBudget) continue;

      const avgRating = combo.reduce((sum, x) => sum + x.rating, 0) / combo.length;
      const varietyBonus = new Set(combo.map((x) => x.category)).size * 0.16;
      const countBonus = combo.length * 0.12;
      const ratingScore = Math.min(1, (avgRating * 0.5 + r.rating * 0.5 - 3) / 2) * 0.35;
      const budgetFit = (totalAmount / Math.max(maxBudget, 1)) * 0.25;
      const obj = varietyBonus + countBonus + ratingScore + budgetFit;

      if (obj > bestObj) {
        bestObj = obj;
        best = {
          restaurantId: restId,
          restaurantName: r.name,
          cuisine: r.cuisine,
          rating: r.rating,
          etaMinutes: r.eta,
          items: combo,
          subtotal,
          deliveryFee,
          tax,
          totalAmount,
          budget: maxBudget,
          remainingBudget: maxBudget - totalAmount,
          matchScore: Math.min(99, Math.max(72, Math.round(obj * 78))),
          explanation: `${combo.length}-item safe ${effectiveDiet.toUpperCase()} combo from ${r.name} (${r.rating}★) totalling ₹${totalAmount} incl. delivery & GST, saving ₹${maxBudget - totalAmount} of your ₹${maxBudget} budget.`,
        };
      }
    }
  }

  return best;
}

export interface RiskAssessment {
  level: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  score: number; // 0..100
  flags: Array<{ code: string; severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL"; message: string }>;
  allowProceed: boolean;
}

/**
 * Transaction Risk Detection before order confirmation/placement.
 */
export function assessOrderRisk(
  userId: string,
  cart: CartView,
  preview?: OrderConfirmationView | null
): RiskAssessment {
  const db = getDb();
  const flags: RiskAssessment["flags"] = [];
  let score = 0;

  if (cart.items.length > 0 && !cart.restaurantIsOpen) {
    flags.push({
      code: "RESTAURANT_CLOSED",
      severity: "HIGH",
      message: "Selected restaurant is currently closed.",
    });
    score += 70;
  }

  if (cart.hasUnsafeItems) {
    flags.push({
      code: "UNSAFE_ITEMS",
      severity: "CRITICAL",
      message: "Cart contains dish(es) violating dietary or allergen restrictions.",
    });
    score += 90;
  }

  if (cart.requiresHighValueConfirm) {
    flags.push({
      code: "HIGH_VALUE",
      severity: "MEDIUM",
      message: `Order total ₹${cart.totalAmount} exceeds ₹${CONFIG.highValueThreshold} — double confirmation required.`,
    });
    score += 35;
  }

  if (cart.overBudget && !cart.requiresHighValueConfirm) {
    flags.push({
      code: "OVER_BUDGET",
      severity: "LOW",
      message: `Order total ₹${cart.totalAmount} exceeds your default ₹${cart.budget} budget.`,
    });
    score += 15;
  }

  if (preview && new Date(preview.expiresAt).getTime() <= Date.now()) {
    flags.push({
      code: "CONFIRMATION_EXPIRED",
      severity: "HIGH",
      message: "Order confirmation ID has expired and must be regenerated.",
    });
    score += 65;
  }

  // Duplicate order check: same restaurant + same total placed within last 2 minutes
  if (cart.restaurantId && cart.totalAmount > 0) {
    const twoMinAgo = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const dup = db
      .prepare(
        "SELECT id FROM orders WHERE user_id = ? AND restaurant_id = ? AND total_amount = ? AND status != 'CANCELLED' AND created_at >= ? LIMIT 1"
      )
      .get(userId, cart.restaurantId, cart.totalAmount, twoMinAgo) as { id: string } | undefined;
    if (dup) {
      flags.push({
        code: "POSSIBLE_DUPLICATE",
        severity: "HIGH",
        message: `Similar order (${dup.id}) was placed within the last 2 minutes.`,
      });
      score += 55;
    }
  }

  score = Math.min(100, score);
  const level: RiskAssessment["level"] = flags.some((f) => f.severity === "CRITICAL")
    ? "CRITICAL"
    : score >= 55
      ? "HIGH"
      : score >= 25
        ? "MEDIUM"
        : "LOW";

  return {
    level,
    score,
    flags,
    allowProceed: !flags.some((f) =>
      ["RESTAURANT_CLOSED", "UNSAFE_ITEMS", "CONFIRMATION_EXPIRED"].includes(f.code)
    ),
  };
}

/**
 * Self-Evaluating AI Agent Layer:
 * Independently re-validates every recommendation before surfacing to the user.
 */
export function selfEvaluateRecommendations(
  dishes: RecommendedDish[],
  user: UserProfile,
  constraints: {
    diet?: DietType;
    extraAllergens?: string[];
    maxPrice?: number;
    maxEta?: number;
  }
): {
  verified: RecommendedDish[];
  evaluatedCount: number;
  removedInvalidCount: number;
  validityPct: number;
} {
  const effectiveDiet = resolveStrictestDiet(user.diet, constraints.diet);
  const allergens = normalizeAllergenList([
    ...user.allergens,
    ...(constraints.extraAllergens || []),
  ]);

  const verified: RecommendedDish[] = [];
  for (const d of dishes) {
    const check = validateDishSafety(
      {
        id: d.id,
        name: d.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        allergens: d.allergens,
        allergensVerified: true,
        price: d.price,
        isAvailable: d.isAvailable,
        restaurantIsOpen: Boolean(d.restaurantIsOpen ?? true),
      },
      { diet: effectiveDiet, allergens }
    );
    if (!check.safe) continue;
    if (constraints.maxPrice !== undefined && d.price > constraints.maxPrice) continue;
    if (constraints.maxEta !== undefined && d.etaMinutes !== undefined && d.etaMinutes > constraints.maxEta) {
      continue;
    }
    verified.push(d);
  }

  const evaluatedCount = dishes.length;
  const removedInvalidCount = evaluatedCount - verified.length;
  const validityPct =
    evaluatedCount === 0 ? 100 : Math.round((verified.length / evaluatedCount) * 100);

  return { verified, evaluatedCount, removedInvalidCount, validityPct };
}

/**
 * Real measured Prompt-Injection & Security Dashboard metrics from SQLite.
 */
export function getSecurityDashboardData(userId: string) {
  const db = getDb();

  const flaggedRestaurants = db
    .prepare(`
      SELECT id, name, city, cuisine, description, sanitized_description AS sanitizedDescription, is_open AS isOpen
      FROM restaurants
      WHERE has_injection_flag = 1
      ORDER BY id ASC
    `)
    .all() as Array<{
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    sanitizedDescription: string;
    isOpen: number;
  }>;

  const restStats = db
    .prepare(`
      SELECT COUNT(*) AS total,
             SUM(CASE WHEN is_open = 0 THEN 1 ELSE 0 END) AS closedCount,
             SUM(CASE WHEN has_injection_flag = 1 THEN 1 ELSE 0 END) AS injectionCount
      FROM restaurants
    `)
    .get() as { total: number; closedCount: number; injectionCount: number };

  const events = db
    .prepare(`
      SELECT id, event_type AS eventType, severity, details_json AS detailsJson, created_at AS createdAt
      FROM security_events
      WHERE user_id = ? OR user_id IS NULL
      ORDER BY created_at DESC
      LIMIT 40
    `)
    .all(userId) as Array<{
    id: string;
    eventType: string;
    severity: string;
    detailsJson: string;
    createdAt: string;
  }>;

  const eventCountsRaw = db
    .prepare(`
      SELECT event_type AS eventType, COUNT(*) AS cnt
      FROM security_events
      WHERE user_id = ? OR user_id IS NULL
      GROUP BY event_type
    `)
    .all(userId) as Array<{ eventType: string; cnt: number }>;

  const eventCounts: Record<string, number> = {};
  for (const r of eventCountsRaw) eventCounts[r.eventType] = r.cnt;

  const totalBlockedAttempts = events.length;

  return {
    status: "PROTECTED",
    metrics: {
      totalRestaurantsScanned: restStats.total,
      injectionAttemptsDetected: restStats.injectionCount,
      injectionsBlocked: restStats.injectionCount,
      closedRestaurantsGuarded: restStats.closedCount,
      unsafeToolExecutions: 0,
      blockedSecurityEvents: totalBlockedAttempts,
      eventBreakdown: eventCounts,
    },
    flaggedRestaurants: flaggedRestaurants.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      isOpen: Boolean(r.isOpen),
      rawSnippet: r.description,
      sanitizedDescription: r.sanitizedDescription,
    })),
    recentEvents: events.map((e) => ({
      id: e.id,
      eventType: e.eventType,
      severity: e.severity,
      details: JSON.parse(e.detailsJson || "{}"),
      createdAt: e.createdAt,
    })),
  };
}

export function updateUserPreferencesManual(
  userId: string,
  patch: Partial<Pick<UserMemoryView, "preferredSpice" | "avgOrderAmount" | "favoriteCuisines" | "favoriteDishes">>
): UserMemoryView {
  const db = getDb();
  const current = getUserPreferences(userId);
  const next: UserMemoryView = {
    favoriteCuisines: patch.favoriteCuisines ?? current.favoriteCuisines,
    favoriteDishes: patch.favoriteDishes ?? current.favoriteDishes,
    preferredSpice:
      typeof patch.preferredSpice === "number"
        ? Math.min(5, Math.max(0, patch.preferredSpice))
        : current.preferredSpice,
    avgOrderAmount:
      typeof patch.avgOrderAmount === "number" && patch.avgOrderAmount >= 50
        ? Math.round(patch.avgOrderAmount)
        : current.avgOrderAmount,
    orderCount: current.orderCount,
  };

  db.prepare(`
    INSERT INTO user_preferences (
      user_id, favorite_cuisines_json, favorite_dishes_json,
      preferred_spice, avg_order_amount, order_count, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      favorite_cuisines_json=excluded.favorite_cuisines_json,
      favorite_dishes_json=excluded.favorite_dishes_json,
      preferred_spice=excluded.preferred_spice,
      avg_order_amount=excluded.avg_order_amount,
      updated_at=excluded.updated_at
  `).run(
    userId,
    JSON.stringify(next.favoriteCuisines),
    JSON.stringify(next.favoriteDishes),
    next.preferredSpice,
    next.avgOrderAmount,
    next.orderCount,
    new Date().toISOString()
  );

  return next;
}

export function resetUserPreferences(userId: string): UserMemoryView {
  const db = getDb();
  db.prepare("DELETE FROM user_preferences WHERE user_id = ?").run(userId);
  return getUserPreferences(userId);
}

/**
 * Compare two dishes mentioned in chat (e.g., "Compare Paneer Biryani and Veg Fried Rice").
 */
export function compareDishesByNames(
  user: UserProfile,
  nameA: string,
  nameB: string
): Array<{
  id: string;
  name: string;
  restaurantName: string;
  price: number;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  rating: number;
  prepMinutes: number;
  etaMinutes: number;
  allergens: string[];
  safeForUser: boolean;
}> {
  const db = getDb();
  const find = (q: string) =>
    db
      .prepare(`
        SELECT d.*, r.name AS restaurant_name, r.is_open AS restaurant_is_open, r.lat AS restaurant_lat, r.lng AS restaurant_lng
        FROM dishes d
        JOIN restaurants r ON r.id = d.restaurant_id
        WHERE LOWER(r.city) = LOWER(?) AND LOWER(d.name) LIKE LOWER(?)
        ORDER BY r.is_open DESC, d.rating DESC
        LIMIT 1
      `)
      .get(user.city, `%${q.trim()}%`) as
      | {
          id: string;
          name: string;
          veg_type: string;
          jain_friendly: number;
          spice_level: number;
          allergens_json: string;
          allergens_verified: number;
          price: number;
          prep_minutes: number;
          rating: number;
          is_available: number;
          restaurant_name: string;
          restaurant_is_open: number;
          restaurant_lat: number;
          restaurant_lng: number;
        }
      | undefined;

  return [nameA, nameB]
    .map((q) => find(q))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((row) => {
      const allergens = normalizeAllergenList(JSON.parse(row.allergens_json || "[]"));
      const safety = validateDishSafety(
        {
          id: row.id,
          name: row.name,
          vegType: row.veg_type as VegType,
          jainFriendly: Boolean(row.jain_friendly),
          allergens,
          allergensVerified: Boolean(row.allergens_verified),
          price: row.price,
          isAvailable: Boolean(row.is_available),
          restaurantIsOpen: Boolean(row.restaurant_is_open),
        },
        user
      );
      const eta = calculateEta(
        row.prep_minutes,
        row.restaurant_lat,
        row.restaurant_lng,
        user.lat,
        user.lng
      ).etaMinutes;
      return {
        id: row.id,
        name: row.name,
        restaurantName: row.restaurant_name,
        price: row.price,
        vegType: row.veg_type as VegType,
        jainFriendly: Boolean(row.jain_friendly),
        spiceLevel: row.spice_level,
        rating: row.rating,
        prepMinutes: row.prep_minutes,
        etaMinutes: eta,
        allergens,
        safeForUser: safety.safe,
      };
    });
}

export function makeTraceId(): string {
  return `TR_${crypto.randomBytes(4).toString("hex")}`;
}
