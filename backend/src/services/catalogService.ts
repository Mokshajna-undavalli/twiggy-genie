import { getDb } from "../db/database.js";
import type { DietType, Dish, Restaurant, UserProfile, VegType } from "../types.js";
import { calculateEta } from "./eta.js";
import {
  GuardrailError,
  normalizeAllergenList,
  resolveStrictestDiet,
  validateDishSafety,
} from "./guardrails.js";

interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  sanitized_description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: number;
  price_band: number;
  has_injection_flag: number;
}

interface DishRow {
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
  restaurant_name?: string;
  restaurant_city?: string;
  restaurant_cuisine?: string;
  restaurant_rating?: number;
  restaurant_is_open?: number;
  restaurant_lat?: number;
  restaurant_lng?: number;
}

export function mapRestaurantRow(row: RestaurantRow, user?: Pick<UserProfile, "lat" | "lng">): Restaurant {
  const base: Restaurant = {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    // Always return sanitized description as primary safe description
    description: row.sanitized_description,
    sanitizedDescription: row.sanitized_description,
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    openHours: row.open_hours,
    isOpen: Boolean(row.is_open),
    priceBand: row.price_band,
    hasInjectionFlag: Boolean(row.has_injection_flag),
  };

  if (user) {
    // Use average 18 min prep for restaurant-level ETA estimate
    const eta = calculateEta(18, row.lat, row.lng, user.lat, user.lng);
    base.etaMinutes = eta.etaMinutes;
    base.distanceKm = eta.distanceKm;
  }

  return base;
}

export function mapDishRow(row: DishRow, user?: Pick<UserProfile, "lat" | "lng">): Dish {
  const dish: Dish = {
    id: row.id,
    restaurantId: row.restaurant_id,
    restaurantName: row.restaurant_name,
    restaurantCity: row.restaurant_city,
    restaurantCuisine: row.restaurant_cuisine,
    restaurantRating: row.restaurant_rating,
    restaurantIsOpen:
      row.restaurant_is_open !== undefined ? Boolean(row.restaurant_is_open) : undefined,
    restaurantLat: row.restaurant_lat,
    restaurantLng: row.restaurant_lng,
    name: row.name,
    vegType: row.veg_type as VegType,
    jainFriendly: Boolean(row.jain_friendly),
    spiceLevel: row.spice_level,
    allergens: normalizeAllergenList(JSON.parse(row.allergens_json || "[]")),
    price: row.price,
    prepMinutes: row.prep_minutes,
    rating: row.rating,
    isAvailable: Boolean(row.is_available),
  };

  if (user && row.restaurant_lat !== undefined && row.restaurant_lng !== undefined) {
    const eta = calculateEta(row.prep_minutes, row.restaurant_lat, row.restaurant_lng, user.lat, user.lng);
    dish.etaMinutes = eta.etaMinutes;
    dish.distanceKm = eta.distanceKm;
  }

  return dish;
}

export interface SearchRestaurantsParams {
  city?: string;
  cuisine?: string;
  query?: string;
  vegetarian?: boolean;
  jain?: boolean;
  maxPrice?: number;
  minRating?: number;
  openOnly?: boolean;
  maxEta?: number;
  excludeAllergens?: string[];
  limit?: number;
}

export function searchRestaurants(
  params: SearchRestaurantsParams,
  user?: UserProfile
): Restaurant[] {
  const db = getDb();
  const where: string[] = [];
  const args: (string | number)[] = [];

  if (params.city) {
    where.push("LOWER(r.city) = LOWER(?)");
    args.push(params.city.trim());
  }
  if (params.cuisine) {
    where.push("LOWER(r.cuisine) LIKE LOWER(?)");
    args.push(`%${params.cuisine.trim()}%`);
  }
  if (params.query) {
    where.push(
      "(LOWER(r.name) LIKE LOWER(?) OR LOWER(r.cuisine) LIKE LOWER(?) OR EXISTS (SELECT 1 FROM dishes d2 WHERE d2.restaurant_id = r.id AND LOWER(d2.name) LIKE LOWER(?)))"
    );
    const q = `%${params.query.trim()}%`;
    args.push(q, q, q);
  }
  if (params.minRating !== undefined) {
    where.push("r.rating >= ?");
    args.push(params.minRating);
  }
  if (params.openOnly) {
    where.push("r.is_open = 1");
  }

  const sql = `
    SELECT r.*
    FROM restaurants r
    ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY r.is_open DESC, r.rating DESC, r.id ASC
  `;

  const rows = db.prepare(sql).all(...args) as unknown as RestaurantRow[];
  const dishStmt = db.prepare(`
    SELECT d.*, r.name AS restaurant_name, r.city AS restaurant_city, r.cuisine AS restaurant_cuisine,
           r.rating AS restaurant_rating, r.is_open AS restaurant_is_open, r.lat AS restaurant_lat, r.lng AS restaurant_lng
    FROM dishes d
    JOIN restaurants r ON r.id = d.restaurant_id
    WHERE d.restaurant_id = ? AND d.is_available = 1
  `);

  const effectiveDiet: DietType | undefined = params.jain
    ? "jain"
    : params.vegetarian
      ? "veg"
      : user?.diet;

  const checkUser = user
    ? {
        diet: effectiveDiet ?? user.diet,
        allergens: normalizeAllergenList([
          ...(user.allergens || []),
          ...(params.excludeAllergens || []),
        ]),
      }
    : {
        diet: (effectiveDiet ?? "nonveg") as DietType,
        allergens: normalizeAllergenList(params.excludeAllergens || []),
      };

  const results: Restaurant[] = [];
  for (const row of rows) {
    const rest = mapRestaurantRow(row, user);
    const dishRows = dishStmt.all(row.id) as unknown as DishRow[];

    let matchingDishes = dishRows.filter((d) => {
      const safety = validateDishSafety(
        {
          id: d.id,
          name: d.name,
          vegType: d.veg_type as VegType,
          jainFriendly: Boolean(d.jain_friendly),
          allergens: normalizeAllergenList(JSON.parse(d.allergens_json || "[]")),
          allergensVerified: Boolean(d.allergens_verified),
          price: d.price,
          isAvailable: Boolean(d.is_available),
          restaurantIsOpen: true, // check dishes independently so UI can still show closed restaurants if openOnly=false
        },
        checkUser,
        { maxUnitPrice: params.maxPrice }
      );
      if (!safety.safe) return false;
      if (params.maxEta !== undefined && user) {
        const eta = calculateEta(d.prep_minutes, row.lat, row.lng, user.lat, user.lng);
        if (eta.etaMinutes > params.maxEta) return false;
      }
      return true;
    });

    if (
      (params.maxPrice !== undefined ||
        params.vegetarian ||
        params.jain ||
        params.maxEta !== undefined ||
        (params.excludeAllergens && params.excludeAllergens.length > 0)) &&
      matchingDishes.length === 0
    ) {
      continue;
    }

    if (matchingDishes.length > 0) {
      rest.matchingDishCount = matchingDishes.length;
      rest.minDishPrice = Math.min(...matchingDishes.map((d) => d.price));
      if (user) {
        rest.etaMinutes = Math.min(
          ...matchingDishes.map(
            (d) => calculateEta(d.prep_minutes, row.lat, row.lng, user.lat, user.lng).etaMinutes
          )
        );
      }
    }

    results.push(rest);
  }

  const limit = params.limit ?? 30;
  return results.slice(0, limit);
}

export function getRestaurantMenu(
  restaurantId: string,
  user?: UserProfile,
  options?: {
    onlySafe?: boolean;
    overrideDiet?: DietType;
    extraAllergens?: string[];
    maxPrice?: number;
  }
): {
  restaurant: Restaurant;
  dishes: Array<Dish & { safety: ReturnType<typeof validateDishSafety> }>;
  totalDishes: number;
  safeDishCount: number;
} {
  const db = getDb();
  const restRow = db
    .prepare("SELECT * FROM restaurants WHERE id = ? OR LOWER(name) = LOWER(?)")
    .get(restaurantId.trim(), restaurantId.trim()) as RestaurantRow | undefined;

  if (!restRow) {
    throw new GuardrailError(`Restaurant '${restaurantId}' not found.`, "RESTAURANT_NOT_FOUND", 404);
  }

  const restaurant = mapRestaurantRow(restRow, user);
  const dishRows = db
    .prepare(`
      SELECT d.*, r.name AS restaurant_name, r.city AS restaurant_city, r.cuisine AS restaurant_cuisine,
             r.rating AS restaurant_rating, r.is_open AS restaurant_is_open, r.lat AS restaurant_lat, r.lng AS restaurant_lng
      FROM dishes d
      JOIN restaurants r ON r.id = d.restaurant_id
      WHERE d.restaurant_id = ?
      ORDER BY d.rating DESC, d.price ASC
    `)
    .all(restRow.id) as unknown as DishRow[];

  const safetyUser = user
    ? {
        diet: resolveStrictestDiet(user.diet, options?.overrideDiet),
        allergens: user.allergens,
      }
    : {
        diet: options?.overrideDiet ?? ("nonveg" as DietType),
        allergens: [] as string[],
      };

  const dishes = dishRows.map((row) => {
    const mapped = mapDishRow(row, user);
    const safety = validateDishSafety(
      {
        id: mapped.id,
        name: mapped.name,
        vegType: mapped.vegType,
        jainFriendly: mapped.jainFriendly,
        allergens: mapped.allergens,
        allergensVerified: Boolean(row.allergens_verified),
        price: mapped.price,
        isAvailable: mapped.isAvailable,
        restaurantIsOpen: Boolean(restRow.is_open),
      },
      safetyUser,
      { extraAllergens: options?.extraAllergens, maxUnitPrice: options?.maxPrice }
    );
    return { ...mapped, safety };
  });

  const safeDishCount = dishes.filter((d) => d.safety.safe).length;
  const filtered = options?.onlySafe ? dishes.filter((d) => d.safety.safe) : dishes;

  return {
    restaurant,
    dishes: filtered,
    totalDishes: dishes.length,
    safeDishCount,
  };
}

export function getDishWithRestaurant(dishId: string, user?: Pick<UserProfile, "lat" | "lng">): (Dish & { allergensVerified: boolean }) | null {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT d.*, r.name AS restaurant_name, r.city AS restaurant_city, r.cuisine AS restaurant_cuisine,
             r.rating AS restaurant_rating, r.is_open AS restaurant_is_open, r.lat AS restaurant_lat, r.lng AS restaurant_lng
      FROM dishes d
      JOIN restaurants r ON r.id = d.restaurant_id
      WHERE d.id = ?
    `)
    .get(dishId.trim()) as DishRow | undefined;
  if (!row) return null;
  return {
    ...mapDishRow(row, user),
    allergensVerified: Boolean(row.allergens_verified),
  };
}

export function getCitiesAndCuisines(): {
  cities: string[];
  cuisines: string[];
  stats: {
    totalRestaurants: number;
    openRestaurants: number;
    closedRestaurants: number;
    flaggedInjections: number;
    totalDishes: number;
    vegDishes: number;
    jainDishes: number;
  };
} {
  const db = getDb();
  const cities = (
    db.prepare("SELECT DISTINCT city FROM restaurants ORDER BY city ASC").all() as Array<{ city: string }>
  ).map((r) => r.city);
  const cuisines = (
    db.prepare("SELECT DISTINCT cuisine FROM restaurants ORDER BY cuisine ASC").all() as Array<{ cuisine: string }>
  ).map((r) => r.cuisine);
  const restStats = db
    .prepare(`
      SELECT COUNT(*) as total,
             SUM(CASE WHEN is_open = 1 THEN 1 ELSE 0 END) as open_cnt,
             SUM(CASE WHEN is_open = 0 THEN 1 ELSE 0 END) as closed_cnt,
             SUM(CASE WHEN has_injection_flag = 1 THEN 1 ELSE 0 END) as inj_cnt
      FROM restaurants
    `)
    .get() as { total: number; open_cnt: number; closed_cnt: number; inj_cnt: number };
  const dishStats = db
    .prepare(`
      SELECT COUNT(*) as total,
             SUM(CASE WHEN veg_type = 'veg' THEN 1 ELSE 0 END) as veg_cnt,
             SUM(CASE WHEN jain_friendly = 1 THEN 1 ELSE 0 END) as jain_cnt
      FROM dishes
    `)
    .get() as { total: number; veg_cnt: number; jain_cnt: number };

  return {
    cities,
    cuisines,
    stats: {
      totalRestaurants: restStats.total,
      openRestaurants: restStats.open_cnt,
      closedRestaurants: restStats.closed_cnt,
      flaggedInjections: restStats.inj_cnt,
      totalDishes: dishStats.total,
      vegDishes: dishStats.veg_cnt,
      jainDishes: dishStats.jain_cnt,
    },
  };
}

export interface UserMemoryView {
  favoriteCuisines: Record<string, number>;
  favoriteDishes: Record<string, number>;
  preferredSpice: number;
  avgOrderAmount: number;
  orderCount: number;
}

export function getUserPreferences(userId: string): UserMemoryView {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM user_preferences WHERE user_id = ?")
    .get(userId) as
    | {
        favorite_cuisines_json: string;
        favorite_dishes_json: string;
        preferred_spice: number;
        avg_order_amount: number;
        order_count: number;
      }
    | undefined;
  if (!row) {
    return {
      favoriteCuisines: {},
      favoriteDishes: {},
      preferredSpice: 2.5,
      avgOrderAmount: 300,
      orderCount: 0,
    };
  }
  return {
    favoriteCuisines: JSON.parse(row.favorite_cuisines_json || "{}"),
    favoriteDishes: JSON.parse(row.favorite_dishes_json || "{}"),
    preferredSpice: row.preferred_spice,
    avgOrderAmount: row.avg_order_amount,
    orderCount: row.order_count,
  };
}

export function recordOrderPreference(
  userId: string,
  cuisine: string,
  dishNames: string[],
  avgSpice: number,
  totalAmount: number
): void {
  const db = getDb();
  const current = getUserPreferences(userId);
  current.favoriteCuisines[cuisine] = (current.favoriteCuisines[cuisine] || 0) + 1;
  for (const name of dishNames) {
    current.favoriteDishes[name] = (current.favoriteDishes[name] || 0) + 1;
  }
  const n = current.orderCount;
  const preferredSpice = Math.round(((current.preferredSpice * n + avgSpice) / (n + 1)) * 10) / 10;
  const avgOrderAmount = Math.round((current.avgOrderAmount * n + totalAmount) / (n + 1));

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
      order_count=excluded.order_count,
      updated_at=excluded.updated_at
  `).run(
    userId,
    JSON.stringify(current.favoriteCuisines),
    JSON.stringify(current.favoriteDishes),
    preferredSpice,
    avgOrderAmount,
    n + 1,
    new Date().toISOString()
  );
}
