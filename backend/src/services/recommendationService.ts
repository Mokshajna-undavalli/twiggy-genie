import { getDb } from "../db/database.js";
import type { DietType, RecommendedDish, UserProfile, VegType } from "../types.js";
import { getUserPreferences, mapDishRow } from "./catalogService.js";
import { calculateEta } from "./eta.js";
import {
  normalizeAllergenList,
  resolveStrictestDiet,
  validateDishSafety,
} from "./guardrails.js";

export interface RecommendationCriteria {
  city?: string;
  cuisine?: string;
  query?: string;
  diet?: DietType;
  excludeAllergens?: string[];
  maxPrice?: number;
  maxEta?: number;
  minSpice?: number;
  maxSpice?: number;
  targetSpice?: number;
  restaurantId?: string;
  isDessert?: boolean;
  isLight?: boolean;
  limit?: number;
}

interface JoinedDishRow {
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
  restaurant_city: string;
  restaurant_cuisine: string;
  restaurant_rating: number;
  restaurant_is_open: number;
  restaurant_lat: number;
  restaurant_lng: number;
}

export interface RecommendationOutput {
  dishes: RecommendedDish[];
  totalConsidered: number;
  filteredOutBySafety: number;
  filteredOutByConstraints: number;
  blockedExamples: Array<{ dishId: string; name: string; restaurantName: string; reasons: string[] }>;
}

const DESSERT_KEYWORDS = [
  "gulab",
  "jamun",
  "brownie",
  "kheer",
  "rasmalai",
  "halwa",
  "cake",
  "ice cream",
  "dessert",
  "kulfi",
  "sweet",
  "pastry",
  "mousse",
  "laddu",
  "jalebi",
  "barfi",
  "payasam",
  "falooda",
  "tiramisu",
  "cheesecake",
  "pudding",
  "custard",
  "chikki",
  "fruit",
];

function isDessertDish(name: string, cuisine: string): boolean {
  const lower = `${name} ${cuisine}`.toLowerCase();
  return DESSERT_KEYWORDS.some((kw) => lower.includes(kw));
}

export function recommendDishes(
  user: UserProfile,
  criteria: RecommendationCriteria = {}
): RecommendationOutput {
  const db = getDb();
  const where: string[] = ["d.is_available = 1"];
  const args: (string | number)[] = [];

  const targetCity = criteria.city || user.city;
  if (criteria.restaurantId) {
    where.push("r.id = ?");
    args.push(criteria.restaurantId);
  } else if (targetCity) {
    where.push("LOWER(r.city) = LOWER(?)");
    args.push(targetCity);
  }

  const rows = db
    .prepare(`
      SELECT d.*, r.name AS restaurant_name, r.city AS restaurant_city,
             r.cuisine AS restaurant_cuisine, r.rating AS restaurant_rating,
             r.is_open AS restaurant_is_open, r.lat AS restaurant_lat, r.lng AS restaurant_lng
      FROM dishes d
      JOIN restaurants r ON r.id = d.restaurant_id
      WHERE ${where.join(" AND ")}
    `)
    .all(...args) as unknown as JoinedDishRow[];

  const effectiveDiet = resolveStrictestDiet(user.diet, criteria.diet);
  const combinedAllergens = normalizeAllergenList([
    ...(user.allergens || []),
    ...(criteria.excludeAllergens || []),
  ]);
  const memory = getUserPreferences(user.id);

  let filteredOutBySafety = 0;
  let filteredOutByConstraints = 0;
  const blockedExamples: RecommendationOutput["blockedExamples"] = [];
  const scored: RecommendedDish[] = [];

  const queryLower = criteria.query?.trim().toLowerCase() || "";
  const cuisineLower = criteria.cuisine?.trim().toLowerCase() || "";
  const queryTokens = queryLower
    .split(/\s+/)
    .filter((t) => t.length > 2 && !["the", "and", "for", "with", "under", "some", "something", "food", "dish", "meal", "order", "please", "want", "need", "less", "spicy"].includes(t));

  for (const row of rows) {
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

    if (!safety.safe) {
      filteredOutBySafety++;
      if (
        blockedExamples.length < 5 &&
        (queryTokens.length === 0 ||
          queryTokens.some((t) => row.name.toLowerCase().includes(t)))
      ) {
        blockedExamples.push({
          dishId: row.id,
          name: row.name,
          restaurantName: row.restaurant_name,
          reasons: safety.reasons,
        });
      }
      continue;
    }

    const eta = calculateEta(
      row.prep_minutes,
      row.restaurant_lat,
      row.restaurant_lng,
      user.lat,
      user.lng
    );

    // Hard constraints: price, ETA, spice, cuisine, dessert, query keywords
    if (criteria.maxPrice !== undefined && row.price > criteria.maxPrice) {
      filteredOutByConstraints++;
      continue;
    }
    if (criteria.maxEta !== undefined && eta.etaMinutes > criteria.maxEta) {
      filteredOutByConstraints++;
      continue;
    }
    if (criteria.minSpice !== undefined && row.spice_level < criteria.minSpice) {
      filteredOutByConstraints++;
      continue;
    }
    if (criteria.maxSpice !== undefined && row.spice_level > criteria.maxSpice) {
      filteredOutByConstraints++;
      continue;
    }
    if (criteria.isDessert && !isDessertDish(row.name, row.restaurant_cuisine)) {
      filteredOutByConstraints++;
      continue;
    }
    if (
      cuisineLower &&
      !row.restaurant_cuisine.toLowerCase().includes(cuisineLower) &&
      !row.name.toLowerCase().includes(cuisineLower)
    ) {
      filteredOutByConstraints++;
      continue;
    }
    let exactPhraseBonus = 0;
    if (queryTokens.length > 0) {
      const hay = `${row.name} ${row.restaurant_name} ${row.restaurant_cuisine}`.toLowerCase();
      const nameLower = row.name.toLowerCase();
      const hits = queryTokens.filter((t) => hay.includes(t));
      if (hits.length === 0) {
        filteredOutByConstraints++;
        continue;
      }
      if (queryLower && nameLower.includes(queryLower)) {
        exactPhraseBonus = 0.28;
      } else if (hits.length === queryTokens.length) {
        exactPhraseBonus = 0.16;
      } else if (queryTokens.length >= 2) {
        // Penalize partial matches heavily when user asked for a specific multi-word dish like "chicken biryani" or "paneer biryani"
        exactPhraseBonus = -0.15;
      }
    }

    // Weighted normalized scoring: 0.30*R + 0.25*S + 0.20*P + 0.15*E + 0.10*D
    const R = Math.min(1, Math.max(0, (row.restaurant_rating * 0.5 + row.rating * 0.5 - 3.0) / 2.0));

    const targetSpice =
      criteria.targetSpice ??
      (criteria.minSpice !== undefined
        ? Math.max(criteria.minSpice, 4)
        : criteria.maxSpice !== undefined
          ? criteria.maxSpice
          : criteria.isLight
            ? 1
            : memory.orderCount > 0
              ? memory.preferredSpice
              : 2.5);
    const S = Math.max(0, 1 - Math.abs(row.spice_level - targetSpice) / 5);

    const priceCap = criteria.maxPrice ?? Math.max(user.budget, 400);
    const P = Math.min(1, Math.max(0, 1 - row.price / Math.max(priceCap * 1.15, 1)));

    const etaCap = criteria.maxEta ?? 45;
    const E = Math.min(1, Math.max(0, 1 - eta.etaMinutes / Math.max(etaCap * 1.4, 30)));

    let D = 0.7;
    if (effectiveDiet === "jain" && row.jain_friendly) D = 1.0;
    else if (effectiveDiet === "veg" && row.veg_type === "veg") D = 1.0;
    else if (effectiveDiet === "egg" && (row.veg_type === "egg" || row.veg_type === "veg")) D = 0.9;
    else if (effectiveDiet === "nonveg") D = 0.85;

    let memoryBonus = 0;
    if (memory.favoriteCuisines[row.restaurant_cuisine]) {
      memoryBonus += 0.04;
    }
    if (memory.favoriteDishes[row.name]) {
      memoryBonus += 0.06;
    }
    // Slight bonus if exact query token match on dish name
    if (queryTokens.length > 0) {
      const nameLower = row.name.toLowerCase();
      const matchedNameCount = queryTokens.filter((t) => nameLower.includes(t)).length;
      if (matchedNameCount > 0) {
        memoryBonus += 0.05 * (matchedNameCount / queryTokens.length);
      }
    }

    const totalScore = Math.min(
      1,
      Math.max(
        0,
        Math.round((0.3 * R + 0.25 * S + 0.2 * P + 0.15 * E + 0.1 * D + memoryBonus + exactPhraseBonus) * 1000) / 1000
      )
    );

    const mapped = mapDishRow(row, user);
    const reasons: string[] = [];
    if (effectiveDiet === "jain") reasons.push("verified Jain-friendly");
    else if (mapped.vegType === "veg") reasons.push("vegetarian");
    else if (mapped.vegType === "egg") reasons.push("eggetarian");
    else reasons.push("non-veg");

    if (combinedAllergens.length > 0) {
      reasons.push(`${combinedAllergens.join(", ")}-free per menu`);
    }
    if (mapped.spiceLevel >= 4) reasons.push(`high spice (${mapped.spiceLevel}/5)`);
    else if (mapped.spiceLevel <= 1) reasons.push(`mild spice (${mapped.spiceLevel}/5)`);
    else reasons.push(`medium spice (${mapped.spiceLevel}/5)`);

    reasons.push(`₹${mapped.price}`);
    reasons.push(`~${eta.etaMinutes} min ETA`);
    reasons.push(`rated ${mapped.rating}★`);
    if (memory.favoriteDishes[mapped.name]) {
      reasons.push("matches your past favorites");
    }

    scored.push({
      ...mapped,
      etaMinutes: eta.etaMinutes,
      distanceKm: eta.distanceKm,
      score: totalScore,
      scoreBreakdown: {
        rating: Math.round(R * 100) / 100,
        spice: Math.round(S * 100) / 100,
        price: Math.round(P * 100) / 100,
        eta: Math.round(E * 100) / 100,
        diet: Math.round(D * 100) / 100,
        memoryBonus: Math.round(memoryBonus * 100) / 100,
      },
      explanation: `Recommended because it is ${reasons.join(", ")}.`,
      safety,
    });
  }

  scored.sort((a, b) => b.score - a.score || b.rating - a.rating || a.price - b.price);

  return {
    dishes: scored.slice(0, criteria.limit ?? 8),
    totalConsidered: rows.length,
    filteredOutBySafety,
    filteredOutByConstraints,
    blockedExamples,
  };
}
