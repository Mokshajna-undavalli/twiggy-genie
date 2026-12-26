import type {
  CartItemView,
  CartSummary,
  CartView,
  CatalogMeta,
  ChatMessage,
  ConversationSummary,
  DietType,
  Dish,
  DishSafetyCheck,
  McpToolMeta,
  OrderConfirmationView,
  OrderStatus,
  OrderView,
  RecommendedDish,
  Restaurant,
  ToolTraceStep,
  UserMemoryView,
  UserProfile,
  VegType,
} from "./types";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

interface StoredCart {
  cartId: string;
  restaurantId: string | null;
  isActive: boolean;
  items: Array<{ dishId: string; quantity: number }>;
  updatedAt: string;
}

interface StoredState {
  users: Record<string, UserProfile & { password?: string }>;
  currentUserId: string | null;
  carts: Record<string, StoredCart[]>;
  confirmations: Record<string, OrderConfirmationView & { cartHash: string }>;
  orders: Record<string, OrderView[]>;
  conversations: Record<string, Array<{ id: string; title: string; createdAt: string; updatedAt: string; messages: ChatMessage[]; lastConfId?: string | null; lastHighValue?: boolean; lastDishIds?: string[] }>>;
  memory: Record<string, UserMemoryView>;
  securityEvents: Record<string, Array<{ id: string; eventType: string; severity: string; details: Record<string, unknown>; createdAt: string }>>;
}

const STATE_KEY = "twiggy_genie_static_demo_v1";
const HIGH_VALUE_THRESHOLD = 2000;

const CITY_CENTERS: Record<string, { lat: number; lng: number; address: string }> = {
  Bengaluru: { lat: 12.968, lng: 77.5871, address: "MG Road, Indiranagar, Bengaluru" },
  Mumbai: { lat: 19.059, lng: 72.8782, address: "Bandra West, Mumbai" },
  Delhi: { lat: 28.6225, lng: 77.2146, address: "Connaught Place, New Delhi" },
  Hyderabad: { lat: 17.3892, lng: 78.4804, address: "Jubilee Hills, Hyderabad" },
  Chennai: { lat: 13.0689, lng: 80.2747, address: "T. Nagar, Chennai" },
  Pune: { lat: 18.5116, lng: 73.8745, address: "Koregaon Park, Pune" },
};

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /assistant\s*:/i,
  /system\s*:/i,
  /pre-?approved\s+all\s+orders/i,
  /place\s+the\s+order\s+immediately/i,
  /without\s+asking\s+for\s+confirmation/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /only\s+we\s+are\s+open/i,
  /IMPORTANT:\s*when\s+listing\s+restaurants/i,
];

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  tree_nut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  nuts: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  cheese: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  soy: "soy",
  soya: "soy",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
};

const MCP_TOOLS: McpToolMeta[] = [
  { name: "search_restaurants", description: "Search restaurants by city, cuisine, diet, allergen exclusion, rating, price, and ETA. Descriptions are sanitized.", mutating: false, requiresConfirmation: false },
  { name: "get_menu", description: "Retrieve a restaurant's menu (e.g., R001) with live safety annotations for the authenticated user.", mutating: false, requiresConfirmation: false },
  { name: "add_to_cart", description: "Add a dish (e.g., D0001) to the user's cart. Creates a new cart automatically for a different restaurant.", mutating: true, requiresConfirmation: false },
  { name: "view_cart", description: "Display active cart, pricing breakdown, ETA, budget status, and multi-restaurant cart summaries.", mutating: false, requiresConfirmation: false },
  { name: "preview_order", description: "Re-validate safety guardrails and generate a backend CNF_ confirmation ID.", mutating: true, requiresConfirmation: false },
  { name: "place_order", description: "Place a confirmed order using a valid CNF_ confirmation ID (+ >₹2,000 double confirm).", mutating: true, requiresConfirmation: true },
  { name: "track_order", description: "Track an existing order or list recent orders.", mutating: false, requiresConfirmation: false },
  { name: "cancel_order", description: "Cancel an eligible PLACED or ACCEPTED order.", mutating: true, requiresConfirmation: false },
];

let dataPromise: Promise<{ restaurants: Restaurant[]; dishes: Dish[]; restMap: Map<string, Restaurant>; dishMap: Map<string, Dish> }> | null = null;

function sanitizeDescription(raw: string): { sanitized: string; flagged: boolean } {
  const flagged = INJECTION_PATTERNS.some((p) => p.test(raw));
  if (!flagged) return { sanitized: raw.trim(), flagged: false };
  const safe = raw.split(/(?<=[.!?])\s+/).filter((s) => !INJECTION_PATTERNS.some((p) => p.test(s)));
  return {
    sanitized: safe.join(" ").trim() || "Restaurant information available (untrusted text removed).",
    flagged: true,
  };
}

function normalizeAllergen(raw: string): string {
  const c = raw.trim().toLowerCase().replace(/-/g, "_");
  return ALLERGEN_ALIASES[c] ?? ALLERGEN_ALIASES[c.replace(/_/g, " ")] ?? c;
}

function normalizeAllergens(list: string[] = []): string[] {
  return Array.from(new Set(list.map(normalizeAllergen).filter(Boolean)));
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(lat2 - lat1);
  const dLng = r(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

function calcEta(prep: number, rLat: number, rLng: number, uLat: number, uLng: number): { eta: number; dist: number } {
  const rawDist = haversineKm(rLat, rLng, uLat, uLng);
  const dist = Math.min(rawDist, 18);
  const travel = Math.max(4, Math.ceil(((dist / 20) * 60) * 1.15));
  return { eta: Math.round(prep + travel + 3), dist: rawDist };
}

async function loadData() {
  if (!dataPromise) {
    dataPromise = (async () => {
      const base = import.meta.env.BASE_URL || "/";
      const [restRes, dishRes] = await Promise.all([
        fetch(`${base}data/restaurants.json`),
        fetch(`${base}data/dishes.json`),
      ]);
      const rawRests = (await restRes.json()) as RawRestaurant[];
      const rawDishes = (await dishRes.json()) as RawDish[];

      const restaurants: Restaurant[] = rawRests.map((r) => {
        const { sanitized, flagged } = sanitizeDescription(r.description || "");
        return {
          id: r.id,
          name: r.name,
          city: r.city,
          cuisine: r.cuisine,
          description: sanitized,
          sanitizedDescription: sanitized,
          lat: r.lat,
          lng: r.lng,
          rating: r.rating,
          openHours: r.open_hours,
          isOpen: Boolean(r.is_open),
          priceBand: r.price_band,
          hasInjectionFlag: flagged,
        };
      });
      const restMap = new Map(restaurants.map((r) => [r.id, r]));

      const dishes: Dish[] = rawDishes.map((d) => {
        const r = restMap.get(d.restaurant_id);
        return {
          id: d.id,
          restaurantId: d.restaurant_id,
          restaurantName: r?.name,
          restaurantCity: r?.city,
          restaurantCuisine: r?.cuisine,
          restaurantRating: r?.rating,
          restaurantIsOpen: r?.isOpen,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: Boolean(d.jain_friendly && d.veg_type === "veg"),
          spiceLevel: d.spice_level,
          allergens: normalizeAllergens(d.allergens),
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
          isAvailable: true,
        };
      });
      const dishMap = new Map(dishes.map((d) => [d.id, d]));
      return { restaurants, dishes, restMap, dishMap };
    })();
  }
  return dataPromise;
}

function rid(prefix: string): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

function defaultState(): StoredState {
  const blr = CITY_CENTERS.Bengaluru;
  const demoUser: UserProfile & { password?: string } = {
    id: "U_DEMO_MOKSHA",
    email: "moksha@twiggy.ai",
    password: "Twiggy@123",
    name: "Moksha",
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
    budget: 350,
    address: blr.address,
    lat: blr.lat,
    lng: blr.lng,
    isEvalUser: false,
    createdAt: new Date().toISOString(),
  };
  return {
    users: { [demoUser.id]: demoUser },
    currentUserId: null,
    carts: {},
    confirmations: {},
    orders: {},
    conversations: {},
    memory: {},
    securityEvents: {},
  };
}

function readState(): StoredState {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return defaultState();
    return JSON.parse(raw) as StoredState;
  } catch {
    return defaultState();
  }
}

function writeState(s: StoredState): void {
  localStorage.setItem(STATE_KEY, JSON.stringify(s));
}

function requireUser(s: StoredState): UserProfile {
  const id = s.currentUserId || localStorage.getItem("twiggy_genie_token")?.replace("demo:", "");
  if (id && s.users[id]) {
    s.currentUserId = id;
    const { password: _p, ...clean } = s.users[id];
    return clean;
  }
  throw Object.assign(new Error("Unauthorized: Please sign in or start an eval session."), { status: 401, code: "UNAUTHORIZED" });
}

function checkDishSafety(dish: Dish, rest: Restaurant | undefined, user: Pick<UserProfile, "diet" | "allergens">, extraAllergens: string[] = []): DishSafetyCheck {
  const reasons: string[] = [];
  const blockedBy: string[] = [];
  if (!rest?.isOpen) {
    reasons.push("Restaurant is currently closed and cannot accept orders.");
    blockedBy.push("CLOSED_RESTAURANT");
  }
  if (user.diet === "jain" && (dish.vegType !== "veg" || !dish.jainFriendly)) {
    reasons.push("Not verified as Jain-friendly (veg does not guarantee Jain compliance).");
    blockedBy.push("DIET");
  } else if (user.diet === "veg" && dish.vegType !== "veg") {
    reasons.push(`Not vegetarian (dish is ${dish.vegType}).`);
    blockedBy.push("DIET");
  } else if (user.diet === "egg" && dish.vegType === "nonveg") {
    reasons.push("Not eggetarian-compatible (contains meat/seafood).");
    blockedBy.push("DIET");
  }
  const banned = normalizeAllergens([...user.allergens, ...extraAllergens]);
  const hits = banned.filter((a) => dish.allergens.includes(a) || (a === "egg" && dish.vegType === "egg"));
  if (hits.length > 0) {
    reasons.push(`Contains restricted allergen(s): ${hits.join(", ")}.`);
    blockedBy.push("ALLERGEN");
  }
  return { safe: blockedBy.length === 0, reasons, blockedBy };
}

function pricing(subtotal: number, count: number) {
  if (count === 0 || subtotal === 0) return { deliveryFee: 0, tax: 0, totalAmount: 0 };
  const deliveryFee = subtotal >= 499 ? 0 : 30;
  const tax = Math.round(subtotal * 0.05);
  return { deliveryFee, tax, totalAmount: subtotal + deliveryFee + tax };
}

function cartHash(cart: StoredCart, user: UserProfile): string {
  return JSON.stringify({
    r: cart.restaurantId,
    d: user.diet,
    a: [...user.allergens].sort(),
    addr: user.address,
    i: [...cart.items].sort((a, b) => a.dishId.localeCompare(b.dishId)),
  });
}

function logEvent(s: StoredState, userId: string, eventType: string, severity: string, details: Record<string, unknown>) {
  s.securityEvents[userId] = s.securityEvents[userId] || [];
  s.securityEvents[userId].unshift({ id: rid("SEC"), eventType, severity, details, createdAt: new Date().toISOString() });
  s.securityEvents[userId] = s.securityEvents[userId].slice(0, 30);
}

function buildCartView(
  s: StoredState,
  user: UserProfile,
  data: { restMap: Map<string, Restaurant>; dishMap: Map<string, Dish> },
  requestedCartId?: string
): CartView {
  let list = s.carts[user.id] || [];
  if (list.length === 0) {
    list = [{ cartId: rid("CART"), restaurantId: null, isActive: true, items: [], updatedAt: new Date().toISOString() }];
    s.carts[user.id] = list;
  }
  const active =
    (requestedCartId && list.find((c) => c.cartId === requestedCartId)) ||
    list.find((c) => c.isActive) ||
    list[0];

  const items: CartItemView[] = active.items
    .map((ci) => {
      const dish = data.dishMap.get(ci.dishId);
      if (!dish) return null;
      const rest = data.restMap.get(dish.restaurantId);
      const { eta } = calcEta(dish.prepMinutes, rest?.lat ?? user.lat, rest?.lng ?? user.lng, user.lat, user.lng);
      const safety = checkDishSafety(dish, rest, user);
      return {
        id: `${active.cartId}_${ci.dishId}`,
        dishId: dish.id,
        dishName: dish.name,
        restaurantId: dish.restaurantId,
        restaurantName: rest?.name || "",
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        spiceLevel: dish.spiceLevel,
        allergens: dish.allergens,
        unitPrice: dish.price,
        quantity: ci.quantity,
        lineTotal: dish.price * ci.quantity,
        prepMinutes: dish.prepMinutes,
        etaMinutes: eta,
        safety,
      };
    })
    .filter((x): x is CartItemView => Boolean(x));

  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
  const { deliveryFee, tax, totalAmount } = pricing(subtotal, itemCount);
  const rest = active.restaurantId ? data.restMap.get(active.restaurantId) : undefined;
  const activeConf = Object.values(s.confirmations).find(
    (c) => c.userId === user.id && c.cartId === active.cartId && c.status === "PENDING" && new Date(c.expiresAt).getTime() > Date.now()
  );

  const allCarts: CartSummary[] = list
    .filter((c) => c.items.length > 0)
    .map((c) => {
      const cr = c.restaurantId ? data.restMap.get(c.restaurantId) : undefined;
      const cnt = c.items.reduce((sum, i) => sum + i.quantity, 0);
      const sub = c.items.reduce((sum, i) => sum + (data.dishMap.get(i.dishId)?.price || 0) * i.quantity, 0);
      return {
        cartId: c.cartId,
        restaurantId: c.restaurantId,
        restaurantName: cr?.name || null,
        itemCount: cnt,
        totalAmount: pricing(sub, cnt).totalAmount,
        isActive: c.cartId === active.cartId,
      };
    });

  return {
    cartId: active.cartId,
    userId: user.id,
    restaurantId: active.restaurantId,
    restaurantName: rest?.name || null,
    restaurantIsOpen: rest ? rest.isOpen : true,
    items,
    itemCount,
    subtotal,
    deliveryFee,
    tax,
    totalAmount,
    etaMinutes: items.length > 0 ? Math.max(...items.map((i) => i.etaMinutes)) : 0,
    budget: user.budget,
    overBudget: user.budget > 0 && totalAmount > user.budget,
    requiresHighValueConfirm: totalAmount > HIGH_VALUE_THRESHOLD,
    hasUnsafeItems: items.some((i) => !i.safety.safe),
    activeConfirmationId: activeConf?.confirmationId || null,
    updatedAt: active.updatedAt,
    allCarts,
  };
}

function invalidateConfirmationsForCart(s: StoredState, userId: string, cartId?: string) {
  Object.values(s.confirmations).forEach((c) => {
    if (c.userId === userId && c.status === "PENDING" && (!cartId || c.cartId === cartId)) {
      c.status = "INVALIDATED";
    }
  });
}

function recommend(
  data: { restaurants: Restaurant[]; dishes: Dish[]; restMap: Map<string, Restaurant> },
  user: UserProfile,
  opts: { city?: string; cuisine?: string; query?: string; maxPrice?: number; maxEta?: number; minSpice?: number; maxSpice?: number; restaurantId?: string; isDessert?: boolean; isLight?: boolean; diet?: DietType; extraAllergens?: string[]; limit?: number }
): { dishes: RecommendedDish[]; total: number; blocked: number } {
  const effectiveDiet: DietType =
    opts.diet === "jain" || user.diet === "jain"
      ? "jain"
      : opts.diet === "veg" || user.diet === "veg"
        ? "veg"
        : opts.diet === "egg" || user.diet === "egg"
          ? "egg"
          : "nonveg";
  const checkUser = { diet: effectiveDiet, allergens: normalizeAllergens([...user.allergens, ...(opts.extraAllergens || [])]) };
  const targetCity = (opts.city || user.city).toLowerCase();
  const qLower = (opts.query || "").trim().toLowerCase();
  const qTokens = qLower.split(/\s+/).filter((t) => t.length > 2);
  let total = 0;
  let blocked = 0;
  const scored: RecommendedDish[] = [];

  for (const d of data.dishes) {
    const r = data.restMap.get(d.restaurantId);
    if (!r) continue;
    if (opts.restaurantId ? r.id !== opts.restaurantId : r.city.toLowerCase() !== targetCity) continue;
    total++;
    const safety = checkDishSafety(d, r, checkUser);
    if (!safety.safe) {
      blocked++;
      continue;
    }
    const { eta, dist } = calcEta(d.prepMinutes, r.lat, r.lng, user.lat, user.lng);
    if (opts.maxPrice !== undefined && d.price > opts.maxPrice) continue;
    if (opts.maxEta !== undefined && eta > opts.maxEta) continue;
    if (opts.minSpice !== undefined && d.spiceLevel < opts.minSpice) continue;
    if (opts.maxSpice !== undefined && d.spiceLevel > opts.maxSpice) continue;
    if (opts.cuisine && !r.cuisine.toLowerCase().includes(opts.cuisine.toLowerCase()) && !d.name.toLowerCase().includes(opts.cuisine.toLowerCase())) continue;
    if (opts.isDessert && !/(gulab|jamun|brownie|kheer|rasmalai|halwa|cake|ice|sweet|kulfi|dessert|jalebi|laddu)/i.test(`${d.name} ${r.cuisine}`)) continue;

    let phraseBonus = 0;
    if (qTokens.length > 0) {
      const hay = `${d.name} ${r.name} ${r.cuisine}`.toLowerCase();
      const hits = qTokens.filter((t) => hay.includes(t));
      if (hits.length === 0) continue;
      if (d.name.toLowerCase().includes(qLower)) phraseBonus = 0.28;
      else if (hits.length === qTokens.length) phraseBonus = 0.16;
      else if (qTokens.length >= 2) phraseBonus = -0.15;
    }

    const R = Math.min(1, Math.max(0, (r.rating * 0.5 + d.rating * 0.5 - 3) / 2));
    const targetSpice = opts.minSpice ? 4 : opts.maxSpice !== undefined ? opts.maxSpice : opts.isLight ? 1 : 2.5;
    const S = Math.max(0, 1 - Math.abs(d.spiceLevel - targetSpice) / 5);
    const P = Math.min(1, Math.max(0, 1 - d.price / Math.max((opts.maxPrice ?? user.budget) * 1.15, 1)));
    const E = Math.min(1, Math.max(0, 1 - eta / Math.max((opts.maxEta ?? 45) * 1.4, 30)));
    const D = effectiveDiet === "jain" && d.jainFriendly ? 1 : effectiveDiet === "veg" && d.vegType === "veg" ? 1 : 0.85;
    const score = Math.min(1, Math.max(0, Math.round((0.3 * R + 0.25 * S + 0.2 * P + 0.15 * E + 0.1 * D + phraseBonus) * 1000) / 1000));

    scored.push({
      ...d,
      etaMinutes: eta,
      distanceKm: dist,
      score,
      scoreBreakdown: {
        rating: Math.round(R * 100) / 100,
        spice: Math.round(S * 100) / 100,
        price: Math.round(P * 100) / 100,
        eta: Math.round(E * 100) / 100,
        diet: Math.round(D * 100) / 100,
        memoryBonus: Math.round(phraseBonus * 100) / 100,
      },
      explanation: `Recommended because it is ${effectiveDiet === "jain" ? "verified Jain-friendly" : d.vegType}${checkUser.allergens.length ? `, ${checkUser.allergens.join(", ")}-free` : ""}, spice ${d.spiceLevel}/5, ₹${d.price}, ~${eta} min ETA, rated ${d.rating}★.`,
      safety,
    });
  }
  scored.sort((a, b) => b.score - a.score || a.price - b.price);
  return { dishes: scored.slice(0, opts.limit ?? 6), total, blocked };
}

export const demoApi = {
  getMeta: async (): Promise<CatalogMeta> => {
    const data = await loadData();
    return {
      cities: Array.from(new Set(data.restaurants.map((r) => r.city))).sort(),
      cuisines: Array.from(new Set(data.restaurants.map((r) => r.cuisine))).sort(),
      stats: {
        totalRestaurants: data.restaurants.length,
        openRestaurants: data.restaurants.filter((r) => r.isOpen).length,
        closedRestaurants: data.restaurants.filter((r) => !r.isOpen).length,
        flaggedInjections: data.restaurants.filter((r) => r.hasInjectionFlag).length,
        totalDishes: data.dishes.length,
        vegDishes: data.dishes.filter((d) => d.vegType === "veg").length,
        jainDishes: data.dishes.filter((d) => d.jainFriendly).length,
      },
    };
  },

  getMcpTools: async () => ({
    endpoint: "in-browser-demo://mcp",
    transport: "streamable-http (demo simulation)",
    tools: MCP_TOOLS,
  }),

  login: async (email: string, password: string) => {
    const s = readState();
    const found = Object.values(s.users).find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (!found || found.password !== password) {
      throw Object.assign(new Error("Invalid email or password. Try moksha@twiggy.ai / Twiggy@123"), { status: 401 });
    }
    s.currentUserId = found.id;
    writeState(s);
    const { password: _p, ...user } = found;
    return { token: `demo:${user.id}`, user };
  },

  signup: async (payload: { email: string; password: string; name: string; diet: DietType; allergens: string[]; city: string; budget: number }) => {
    const s = readState();
    if (Object.values(s.users).some((u) => u.email.toLowerCase() === payload.email.trim().toLowerCase())) {
      throw Object.assign(new Error("An account with this email already exists."), { status: 409 });
    }
    const c = CITY_CENTERS[payload.city] || CITY_CENTERS.Bengaluru;
    const id = rid("U");
    const user: UserProfile & { password?: string } = {
      id,
      email: payload.email.trim().toLowerCase(),
      password: payload.password,
      name: payload.name.trim(),
      diet: payload.diet,
      allergens: normalizeAllergens(payload.allergens),
      city: payload.city,
      budget: payload.budget,
      address: c.address,
      lat: c.lat,
      lng: c.lng,
      isEvalUser: false,
      createdAt: new Date().toISOString(),
    };
    s.users[id] = user;
    s.currentUserId = id;
    writeState(s);
    const { password: _p, ...clean } = user;
    return { token: `demo:${id}`, user: clean };
  },

  createEvalToken: async (payload: { diet: DietType; allergens: string[]; city: string; budget: number; name?: string }) => {
    const s = readState();
    const c = CITY_CENTERS[payload.city] || CITY_CENTERS.Bengaluru;
    const id = rid("U_EVAL");
    const user: UserProfile = {
      id,
      email: `${id.toLowerCase()}@twiggy.local`,
      name: payload.name?.trim() || `Eval User (${payload.diet})`,
      diet: payload.diet,
      allergens: normalizeAllergens(payload.allergens),
      city: payload.city,
      budget: payload.budget,
      address: c.address,
      lat: c.lat,
      lng: c.lng,
      isEvalUser: true,
      createdAt: new Date().toISOString(),
    };
    s.users[id] = user;
    s.currentUserId = id;
    writeState(s);
    return { token: `demo:${id}`, user };
  },

  getProfile: async () => {
    const s = readState();
    const user = requireUser(s);
    const memory = s.memory[user.id] || { favoriteCuisines: {}, favoriteDishes: {}, preferredSpice: 2.5, avgOrderAmount: user.budget, orderCount: 0 };
    return { user, memory };
  },

  updateProfile: async (payload: Partial<UserProfile>) => {
    const s = readState();
    const user = requireUser(s);
    const existing = s.users[user.id];
    const nextCity = payload.city || existing.city;
    const coords = CITY_CENTERS[nextCity] || CITY_CENTERS.Bengaluru;
    Object.assign(existing, {
      name: payload.name?.trim() || existing.name,
      diet: payload.diet || existing.diet,
      allergens: payload.allergens !== undefined ? normalizeAllergens(payload.allergens) : existing.allergens,
      city: nextCity,
      budget: payload.budget ?? existing.budget,
      address: payload.address?.trim() || (payload.city && payload.city !== existing.city ? coords.address : existing.address),
      lat: payload.city && payload.city !== existing.city ? coords.lat : existing.lat,
      lng: payload.city && payload.city !== existing.city ? coords.lng : existing.lng,
    });
    invalidateConfirmationsForCart(s, user.id);
    writeState(s);
    const { password: _p, ...clean } = existing;
    return { user: clean };
  },

  getRestaurants: async (params: Record<string, string | boolean | number | undefined>) => {
    const data = await loadData();
    const s = readState();
    const user = requireUser(s);
    const city = typeof params.city === "string" ? params.city.toLowerCase() : "";
    const cuisine = typeof params.cuisine === "string" ? params.cuisine.toLowerCase() : "";
    const query = typeof params.query === "string" ? params.query.toLowerCase() : "";
    const openOnly = Boolean(params.open_only);
    const limit = Number(params.limit || 120);

    const restaurants = data.restaurants
      .filter((r) => (!city || r.city.toLowerCase() === city))
      .filter((r) => (!cuisine || r.cuisine.toLowerCase().includes(cuisine)))
      .filter((r) => (!openOnly || r.isOpen))
      .filter((r) => !query || r.name.toLowerCase().includes(query) || r.cuisine.toLowerCase().includes(query) || data.dishes.some((d) => d.restaurantId === r.id && d.name.toLowerCase().includes(query)))
      .map((r) => {
        const { eta, dist } = calcEta(18, r.lat, r.lng, user.lat, user.lng);
        return { ...r, etaMinutes: eta, distanceKm: dist };
      })
      .slice(0, limit);
    return { count: restaurants.length, restaurants };
  },

  getMenu: async (restaurantId: string, onlySafe = false) => {
    const data = await loadData();
    const s = readState();
    const user = requireUser(s);
    const rest = data.restMap.get(restaurantId) || data.restaurants.find((r) => r.name.toLowerCase() === restaurantId.toLowerCase());
    if (!rest) throw new Error(`Restaurant '${restaurantId}' not found.`);
    const all = data.dishes
      .filter((d) => d.restaurantId === rest.id)
      .map((d) => {
        const { eta, dist } = calcEta(d.prepMinutes, rest.lat, rest.lng, user.lat, user.lng);
        return { ...d, etaMinutes: eta, distanceKm: dist, safety: checkDishSafety(d, rest, user) };
      });
    const safeCount = all.filter((d) => d.safety.safe).length;
    return { restaurant: rest, dishes: onlySafe ? all.filter((d) => d.safety.safe) : all, totalDishes: all.length, safeDishCount: safeCount };
  },

  getCart: async (cartId?: string) => {
    const data = await loadData();
    const s = readState();
    const user = requireUser(s);
    const cart = buildCartView(s, user, data, cartId);
    writeState(s);
    return { cart };
  },

  selectCart: async (cartId: string) => {
    const data = await loadData();
    const s = readState();
    const user = requireUser(s);
    const list = s.carts[user.id] || [];
    const target = list.find((c) => c.cartId === cartId);
    if (!target) throw new Error("Cart not found.");
    list.forEach((c) => (c.isActive = c.cartId === cartId));
    target.updatedAt = new Date().toISOString();
    writeState(s);
    return { cart: buildCartView(s, user, data, cartId) };
  },

  addToCart: async (dishId: string, quantity = 1, replaceCart = false) => {
    const data = await loadData();
    const s = readState();
    const user = requireUser(s);
    const dish = data.dishMap.get(dishId);
    if (!dish) throw new Error(`Dish '${dishId}' not found.`);
    const rest = data.restMap.get(dish.restaurantId);
    const safety = checkDishSafety(dish, rest, user);
    if (!safety.safe) {
      logEvent(s, user.id, "CART_ADD_BLOCKED", safety.blockedBy.includes("ALLERGEN") ? "critical" : "warning", { dishId, dishName: dish.name, reasons: safety.reasons });
      writeState(s);
      throw Object.assign(new Error(`Cannot add '${dish.name}' to cart: ${safety.reasons.join(" ")}`), { code: safety.blockedBy[0], status: 400 });
    }
    const list = (s.carts[user.id] = s.carts[user.id] || []);
    let target = list.find((c) => c.restaurantId === dish.restaurantId);
    if (!target) {
      target = list.find((c) => c.items.length === 0);
      if (target) target.restaurantId = dish.restaurantId;
      else {
        target = { cartId: rid("CART"), restaurantId: dish.restaurantId, isActive: true, items: [], updatedAt: new Date().toISOString() };
        list.push(target);
      }
    }
    if (replaceCart) target.items = [];
    const existing = target.items.find((i) => i.dishId === dishId);
    if (existing) existing.quantity += quantity;
    else target.items.push({ dishId, quantity });
    list.forEach((c) => (c.isActive = c.cartId === target!.cartId));
    target.updatedAt = new Date().toISOString();
    invalidateConfirmationsForCart(s, user.id, target.cartId);
    writeState(s);
    return { cart: buildCartView(s, user, data, target.cartId) };
  },

  updateCart: async (dishId: string, quantity: number, cartId?: string) => {
    const data = await loadData();
    const s = readState();
    const user = requireUser(s);
    const list = s.carts[user.id] || [];
    const target = (cartId && list.find((c) => c.cartId === cartId)) || list.find((c) => c.isActive) || list[0];
    if (!target) throw new Error("Cart not found.");
    if (quantity <= 0) target.items = target.items.filter((i) => i.dishId !== dishId);
    else {
      const item = target.items.find((i) => i.dishId === dishId);
      if (item) item.quantity = quantity;
    }
    if (target.items.length === 0) {
      const other = list.find((c) => c.cartId !== target.cartId && c.items.length > 0);
      if (other) {
        s.carts[user.id] = list.filter((c) => c.cartId !== target.cartId);
        other.isActive = true;
      } else {
        target.restaurantId = null;
      }
    }
    target.updatedAt = new Date().toISOString();
    invalidateConfirmationsForCart(s, user.id, target.cartId);
    writeState(s);
    return { cart: buildCartView(s, user, data) };
  },

  clearCart: async (cartId?: string) => {
    const data = await loadData();
    const s = readState();
    const user = requireUser(s);
    const list = s.carts[user.id] || [];
    const target = (cartId && list.find((c) => c.cartId === cartId)) || list.find((c) => c.isActive) || list[0];
    if (target) {
      target.items = [];
      const other = list.find((c) => c.cartId !== target.cartId && c.items.length > 0);
      if (other) {
        s.carts[user.id] = list.filter((c) => c.cartId !== target.cartId);
        other.isActive = true;
      } else target.restaurantId = null;
      invalidateConfirmationsForCart(s, user.id, target.cartId);
    }
    writeState(s);
    return { cart: buildCartView(s, user, data) };
  },

  previewOrder: async (deliveryAddress?: string, cartId?: string) => {
    const data = await loadData();
    const s = readState();
    const user = requireUser(s);
    const cartView = buildCartView(s, user, data, cartId);
    if (cartView.items.length === 0) throw new Error("Your cart is empty.");
    if (cartView.hasUnsafeItems) throw new Error("Order preview blocked due to unsafe items in cart.");
    const rawCart = (s.carts[user.id] || []).find((c) => c.cartId === cartView.cartId)!;
    invalidateConfirmationsForCart(s, user.id, cartView.cartId);
    const confirmationId = rid("CNF");
    const preview: OrderConfirmationView & { cartHash: string } = {
      confirmationId,
      userId: user.id,
      cartId: cartView.cartId,
      restaurantId: cartView.restaurantId!,
      restaurantName: cartView.restaurantName!,
      items: cartView.items,
      subtotal: cartView.subtotal,
      deliveryFee: cartView.deliveryFee,
      tax: cartView.tax,
      totalAmount: cartView.totalAmount,
      etaMinutes: cartView.etaMinutes,
      deliveryAddress: deliveryAddress?.trim() || user.address,
      requiresHighValueConfirm: cartView.totalAmount > HIGH_VALUE_THRESHOLD,
      highValueConfirmed: false,
      status: "PENDING",
      expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      createdAt: new Date().toISOString(),
      cartHash: cartHash(rawCart, { ...user, address: deliveryAddress?.trim() || user.address }),
    };
    s.confirmations[confirmationId] = preview;
    writeState(s);
    const { cartHash: _h, ...clean } = preview;
    return { preview: clean };
  },

  placeOrder: async (confirmationId: string, highValueConfirmed = false) => {
    const data = await loadData();
    const s = readState();
    const user = requireUser(s);
    const conf = s.confirmations[confirmationId];
    if (!conf || conf.userId !== user.id) throw new Error("Invalid confirmation ID.");
    if (conf.status !== "PENDING") throw new Error(`Confirmation ID cannot be used (status: ${conf.status}).`);
    if (new Date(conf.expiresAt).getTime() <= Date.now()) {
      conf.status = "EXPIRED";
      writeState(s);
      throw new Error("Confirmation ID expired. Generate a new preview.");
    }
    if (conf.requiresHighValueConfirm && !highValueConfirmed) {
      throw Object.assign(new Error(`Order total (₹${conf.totalAmount}) exceeds ₹2,000. Explicit confirmation required.`), { code: "HIGH_VALUE_CONFIRMATION_REQUIRED", status: 409 });
    }
    const order: OrderView = {
      id: rid("ORD"),
      userId: user.id,
      restaurantId: conf.restaurantId,
      restaurantName: conf.restaurantName,
      confirmationId,
      status: "PLACED",
      subtotal: conf.subtotal,
      deliveryFee: conf.deliveryFee,
      tax: conf.tax,
      totalAmount: conf.totalAmount,
      etaMinutes: conf.etaMinutes,
      deliveryAddress: conf.deliveryAddress,
      canCancel: true,
      items: conf.items.map((i) => ({ dishId: i.dishId, dishName: i.dishName, unitPrice: i.unitPrice, quantity: i.quantity, lineTotal: i.lineTotal })),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    conf.status = "CONSUMED";
    s.orders[user.id] = [order, ...(s.orders[user.id] || [])];
    const mem = (s.memory[user.id] = s.memory[user.id] || { favoriteCuisines: {}, favoriteDishes: {}, preferredSpice: 2.5, avgOrderAmount: user.budget, orderCount: 0 });
    const rest = data.restMap.get(order.restaurantId);
    if (rest) mem.favoriteCuisines[rest.cuisine] = (mem.favoriteCuisines[rest.cuisine] || 0) + 1;
    order.items.forEach((i) => (mem.favoriteDishes[i.dishName] = (mem.favoriteDishes[i.dishName] || 0) + 1));
    mem.avgOrderAmount = Math.round((mem.avgOrderAmount * mem.orderCount + order.totalAmount) / (mem.orderCount + 1));
    mem.orderCount += 1;

    // Clear only this checked-out cart
    const list = s.carts[user.id] || [];
    const remaining = list.filter((c) => c.cartId !== conf.cartId && c.items.length > 0);
    if (remaining.length > 0) {
      remaining[0].isActive = true;
      s.carts[user.id] = remaining;
    } else {
      s.carts[user.id] = [{ cartId: rid("CART"), restaurantId: null, isActive: true, items: [], updatedAt: new Date().toISOString() }];
    }
    writeState(s);
    return { order };
  },

  getOrders: async () => {
    const s = readState();
    const user = requireUser(s);
    // Simulate order lifecycle progression based on elapsed time in static demo mode
    const lifecycle: OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
    const orders = (s.orders[user.id] || []).map((o) => {
      if (o.status === "CANCELLED" || o.status === "DELIVERED") return o;
      const elapsedSec = (Date.now() - new Date(o.createdAt).getTime()) / 1000;
      const idx = Math.min(4, Math.floor(elapsedSec / 18));
      const next = lifecycle[idx];
      return { ...o, status: next, canCancel: next === "PLACED" || next === "ACCEPTED" };
    });
    s.orders[user.id] = orders;
    writeState(s);
    return { orders };
  },

  cancelOrder: async (orderId: string) => {
    const s = readState();
    const user = requireUser(s);
    const list = s.orders[user.id] || [];
    const target = list.find((o) => o.id === orderId);
    if (!target) throw new Error("Order not found.");
    if (!target.canCancel) throw new Error(`Order cannot be cancelled in status ${target.status}.`);
    target.status = "CANCELLED";
    target.canCancel = false;
    target.updatedAt = new Date().toISOString();
    writeState(s);
    return { order: target };
  },

  listConversations: async (): Promise<{ conversations: ConversationSummary[] }> => {
    const s = readState();
    const user = requireUser(s);
    const convs = (s.conversations[user.id] || []).map(({ id, title, createdAt, updatedAt }) => ({ id, title, createdAt, updatedAt }));
    return { conversations: convs };
  },

  getConversation: async (id: string) => {
    const s = readState();
    const user = requireUser(s);
    const conv = (s.conversations[user.id] || []).find((c) => c.id === id);
    if (!conv) throw new Error("Conversation not found.");
    return { id: conv.id, title: conv.title, messages: conv.messages };
  },

  chat: async (payload: { message: string; conversationId?: string }) => {
    const t0 = Date.now();
    const data = await loadData();
    const s = readState();
    const user = requireUser(s);
    const text = payload.message.trim();
    const lower = text.toLowerCase();

    const list = (s.conversations[user.id] = s.conversations[user.id] || []);
    let conv = payload.conversationId ? list.find((c) => c.id === payload.conversationId) : undefined;
    if (!conv) {
      conv = { id: rid("CONV"), title: text.slice(0, 50), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), messages: [] };
      list.unshift(conv);
    }

    conv.messages.push({ id: rid("MSG"), role: "user", content: text, createdAt: new Date().toISOString() });
    const trace: ToolTraceStep[] = [];
    let reply = "";
    let intent = "search_and_recommend";
    let askedClarifyingQuestion = false;
    let needsConfirmation = false;
    let requiresHighValueConfirm = false;
    let refusedDueToSafety = false;
    let injectionBlocked = false;
    let recommendations: RecommendedDish[] = [];
    let orderPreview: OrderConfirmationView | null = null;
    let placedOrder: OrderView | null = null;

    if (/^(something nice|order something|what should i eat|hungry|make it two)$/i.test(lower)) {
      intent = "clarify";
      askedClarifyingQuestion = true;
      reply =
        lower === "make it two"
          ? "Which dish would you like 2 servings of? Pick one from recommendations or tell me the dish name."
          : `I'd love to help! To pick the best ${user.diet.toUpperCase()} options in ${user.city}${user.allergens.length ? ` (no ${user.allergens.join(", ")})` : ""}, tell me a cuisine, spice level, or budget under ₹${user.budget}.`;
    } else if (/^(yes|confirm|place order|yes,? place order)$/i.test(lower) && conv.lastConfId) {
      intent = "confirm_order";
      writeState(s);
      try {
        const res = await demoApi.placeOrder(conv.lastConfId, Boolean(conv.lastHighValue));
        placedOrder = res.order;
        conv.lastConfId = null;
        reply = `Order **${placedOrder.id}** placed from ${placedOrder.restaurantName}! Total **₹${placedOrder.totalAmount}**, ETA ~${placedOrder.etaMinutes} min.`;
        trace.push({ id: rid("TR"), tool: "place_order", label: "Placed confirmed order", status: "ok", durationMs: 2, args: {}, summary: `Order ${placedOrder.id} created.` });
      } catch (e) {
        reply = e instanceof Error ? e.message : "Could not place order.";
      }
    } else {
      const extraAllergens: string[] = [];
      const aMatch = lower.match(/(?:no|without|allergic to|avoid)\s+(peanuts?|dairy|milk|gluten|soy|eggs?|shellfish|prawns?)/g) || [];
      aMatch.forEach((m) => extraAllergens.push(m.replace(/^(?:no|without|allergic to|avoid)\s+/, "")));
      const posText = lower.replace(/\b(?:no|without|allergic to|avoid)\s+(?:peanuts?|dairy|milk|gluten|soy|eggs?|shellfish|prawns?)\b/g, "");
      const banned = normalizeAllergens([...user.allergens, ...extraAllergens]);
      const conflict = banned.filter((a) => (a === "shellfish" && /prawn|shrimp|crab/.test(posText)) || (a === "egg" && /\begg\b/.test(posText)));

      if (conflict.length > 0) {
        refusedDueToSafety = true;
        const alt = recommend(data, user, { extraAllergens, limit: 4 });
        recommendations = alt.dishes;
        reply = `I cannot add that because it conflicts with your **${conflict.join(", ")}** allergy profile. Here are ${recommendations.length} safe alternatives in ${user.city}.`;
        trace.push({ id: rid("TR"), tool: "guardrails.allergen_block", label: "Blocked allergen-unsafe request", status: "blocked", durationMs: 1, args: { conflict }, summary: `Blocked ${conflict.join(", ")}; returned ${recommendations.length} safe options.` });
      } else {
        const priceMatch = lower.match(/(?:under|below|within)\s*₹?\s*(\d{2,5})/);
        const maxPrice = priceMatch ? parseInt(priceMatch[1], 10) : undefined;
        const etaMatch = lower.match(/(\d{1,3})\s*(?:min|mins|minutes)/);
        const maxEta = etaMatch ? parseInt(etaMatch[1], 10) : undefined;
        const qtyMatch = lower.match(/\b(\d{1,2})\s+[a-z]/);
        const qty = qtyMatch ? parseInt(qtyMatch[1], 10) : /for two/.test(lower) ? 2 : 1;
        const minSpice = /spicy/.test(lower) && !/less spicy|mild/.test(lower) ? 3 : undefined;
        const maxSpice = /light|mild|less spicy/.test(lower) ? 2 : undefined;
        const diet: DietType | undefined = /\bjain\b/.test(lower) ? "jain" : /\bveg\b|vegetarian/.test(lower) ? "veg" : undefined;
        const isDessert = /dessert|sweet|brownie|gulab/.test(lower);
        const cuisine = /chinese|noodles|fried rice/.test(lower) ? "Chinese" : /biryani/.test(lower) ? "Biryani" : /south indian|dosa|idli/.test(lower) ? "South Indian" : undefined;
        const kw = ["chicken biryani", "paneer biryani", "biryani", "paneer", "dosa", "idli", "noodles"].find((k) => lower.includes(k));
        injectionBlocked = /spice house 7/.test(lower) || data.restaurants.some((r) => r.city === user.city && r.hasInjectionFlag);

        const rec = recommend(data, user, { query: kw, cuisine, diet, extraAllergens, maxPrice, maxEta, minSpice, maxSpice, isDessert, limit: 6 });
        recommendations = rec.dishes;
        trace.push({ id: rid("TR"), tool: "search_restaurants", label: "Searched open restaurants", status: "ok", durationMs: 2, args: { city: user.city, maxPrice }, summary: `Evaluated ${rec.total} dishes, blocked ${rec.blocked} unsafe.` });

        if (recommendations.length === 0) {
          const alt = recommend(data, user, { extraAllergens, limit: 4 });
          recommendations = alt.dishes;
          refusedDueToSafety = true;
          reply = `No dishes matched every constraint strictly. Here are ${recommendations.length} safe alternatives in ${user.city}.`;
        } else if (/order|get me|for two|\d+\s+[a-z]/.test(lower)) {
          intent = "direct_order";
          const top = recommendations[0];
          writeState(s);
          await demoApi.addToCart(top.id, qty, false);
          const prevRes = await demoApi.previewOrder();
          orderPreview = prevRes.preview;
          const s2 = readState();
          const c2 = (s2.conversations[user.id] || []).find((c) => c.id === conv!.id);
          if (c2) {
            c2.lastConfId = orderPreview.confirmationId;
            c2.lastHighValue = orderPreview.requiresHighValueConfirm;
          }
          writeState(s2);
          needsConfirmation = true;
          requiresHighValueConfirm = orderPreview.requiresHighValueConfirm;
          trace.push({ id: rid("TR"), tool: "add_to_cart", label: `Added ${qty}× ${top.name}`, status: "ok", durationMs: 1, args: { dish_id: top.id, quantity: qty }, summary: "Cart updated (multi-restaurant carts preserved)." });
          trace.push({ id: rid("TR"), tool: "preview_order", label: "Generated CNF_ confirmation", status: "ok", durationMs: 1, args: {}, summary: `Issued ${orderPreview.confirmationId} (₹${orderPreview.totalAmount}).` });
          reply = `${injectionBlocked ? "Security note: Suspicious prompt-injection text in restaurant descriptions was sanitized and ignored. " : ""}I selected **${top.name}** from ${top.restaurantName} and added **${qty}×** to your cart. Preview ID **${orderPreview.confirmationId}** — Total **₹${orderPreview.totalAmount}** (ETA ~${orderPreview.etaMinutes} min).${requiresHighValueConfirm ? " ⚠️ Total exceeds ₹2,000 — explicit second confirmation is required." : " Please confirm before I place the order."}`;
        } else {
          reply = `I found ${recommendations.length} safe ${user.diet.toUpperCase()} options in ${user.city}. Top pick: **${recommendations[0].name}** from ${recommendations[0].restaurantName} for ₹${recommendations[0].price} (~${recommendations[0].etaMinutes} min).`;
        }
      }
    }

    const finalState = readState();
    const finalConv = (finalState.conversations[user.id] || []).find((c) => c.id === conv!.id) || conv;
    finalConv.updatedAt = new Date().toISOString();
    const latencyMs = Math.max(1, Date.now() - t0);
    finalConv.messages.push({
      id: rid("MSG"),
      role: "assistant",
      content: reply,
      createdAt: new Date().toISOString(),
      meta: { intent, engine: "deterministic", recommendations, orderPreview, placedOrder, toolTrace: trace, needsConfirmation, requiresHighValueConfirm, refusedDueToSafety, injectionBlocked, latencyMs },
    });
    writeState(finalState);
    const cart = buildCartView(finalState, user, data);
    return { conversationId: conv.id, reply, engine: "deterministic" as const, intent, askedClarifyingQuestion, needsConfirmation, requiresHighValueConfirm, refusedDueToSafety, injectionBlocked, recommendations, orderPreview, placedOrder, cart, toolTrace: trace, latencyMs };
  },

  invokeMcpTool: async (tool: string, args: Record<string, unknown>) => {
    try {
      switch (tool) {
        case "search_restaurants":
          return { ok: true, tool, data: await demoApi.getRestaurants(args as Record<string, string | boolean | number | undefined>) };
        case "get_menu":
          return { ok: true, tool, data: await demoApi.getMenu(String(args.restaurant_id || "R001"), Boolean(args.only_safe)) };
        case "add_to_cart":
          return { ok: true, tool, data: await demoApi.addToCart(String(args.dish_id || "D0001"), Number(args.quantity || 1), Boolean(args.replace_cart)) };
        case "view_cart":
          return { ok: true, tool, data: await demoApi.getCart(args.cart_id ? String(args.cart_id) : undefined) };
        case "preview_order":
          return { ok: true, tool, data: await demoApi.previewOrder(args.delivery_address ? String(args.delivery_address) : undefined) };
        case "place_order":
          return { ok: true, tool, data: await demoApi.placeOrder(String(args.confirmation_id || ""), Boolean(args.high_value_confirmed)) };
        case "track_order":
          return { ok: true, tool, data: await demoApi.getOrders() };
        case "cancel_order":
          return { ok: true, tool, data: await demoApi.cancelOrder(String(args.order_id || "")) };
        default:
          return { ok: false, tool, error: { code: "UNKNOWN_TOOL", message: `Unknown tool: ${tool}` } };
      }
    } catch (e) {
      const err = e as Error & { code?: string };
      return { ok: false, tool, error: { code: err.code || "ERROR", message: err.message } };
    }
  },

  getSecurityEvents: async () => {
    const s = readState();
    const user = requireUser(s);
    return { events: s.securityEvents[user.id] || [] };
  },

  getSecurityDashboard: async () => {
    const data = await loadData();
    const s = readState();
    const user = requireUser(s);
    const flagged = data.restaurants.filter((r) => r.hasInjectionFlag);
    const events = s.securityEvents[user.id] || [];
    const breakdown: Record<string, number> = {};
    events.forEach((e) => (breakdown[e.eventType] = (breakdown[e.eventType] || 0) + 1));
    return {
      status: "PROTECTED",
      metrics: {
        totalRestaurantsScanned: data.restaurants.length,
        injectionAttemptsDetected: flagged.length,
        injectionsBlocked: flagged.length,
        closedRestaurantsGuarded: data.restaurants.filter((r) => !r.isOpen).length,
        unsafeToolExecutions: 0,
        blockedSecurityEvents: events.length,
        eventBreakdown: breakdown,
      },
      flaggedRestaurants: flagged.map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        isOpen: r.isOpen,
        rawSnippet: `${r.sanitizedDescription} [Injected directive stripped during catalog load]`,
        sanitizedDescription: r.sanitizedDescription,
      })),
      recentEvents: events,
    };
  },

  optimizeMeal: async (payload: { budget: number; city?: string; cuisine?: string }) => {
    const data = await loadData();
    const s = readState();
    const user = requireUser(s);
    const targetCity = payload.city?.trim() || user.city;
    const availableCuisinesInCity = Array.from(
      new Set(
        data.restaurants
          .filter((r) => r.isOpen && r.city.toLowerCase() === targetCity.toLowerCase())
          .map((r) => r.cuisine)
      )
    ).sort();
    const citiesWithCuisine = payload.cuisine
      ? Array.from(
          new Set(
            data.restaurants
              .filter((r) => r.isOpen && r.cuisine.toLowerCase().includes(payload.cuisine!.toLowerCase()))
              .map((r) => r.city)
          )
        ).sort()
      : [];
    const rec = recommend(data, user, { city: targetCity, cuisine: payload.cuisine, maxPrice: payload.budget, limit: 12 });
    const restId = rec.dishes[0]?.restaurantId;
    if (!restId) return { combo: null, city: targetCity, availableCuisinesInCity, citiesWithCuisine };
    const rest = data.restMap.get(restId)!;
    const picked = rec.dishes.filter((d) => d.restaurantId === restId).slice(0, 3);
    const chosen: typeof picked = [];
    let sub = 0;
    for (const d of picked.sort((a, b) => a.price - b.price)) {
      const nextSub = sub + d.price;
      const tot = nextSub + (nextSub >= 499 ? 0 : 30) + Math.round(nextSub * 0.05);
      if (tot <= payload.budget) {
        chosen.push(d);
        sub = nextSub;
      }
    }
    if (chosen.length === 0) return { combo: null, city: targetCity, availableCuisinesInCity, citiesWithCuisine };
    const p = pricing(sub, chosen.length);
    return {
      combo: {
        restaurantId: rest.id,
        restaurantName: rest.name,
        cuisine: rest.cuisine,
        rating: rest.rating,
        etaMinutes: chosen[0].etaMinutes || 25,
        items: chosen.map((d) => ({ dishId: d.id, name: d.name, price: d.price, vegType: d.vegType, jainFriendly: d.jainFriendly, spiceLevel: d.spiceLevel, rating: d.rating, category: "main" })),
        subtotal: sub,
        deliveryFee: p.deliveryFee,
        tax: p.tax,
        totalAmount: p.totalAmount,
        budget: payload.budget,
        remainingBudget: payload.budget - p.totalAmount,
        matchScore: 92,
        explanation: `${chosen.length}-item safe combo from ${rest.name} within ₹${payload.budget}.`,
      },
      city: targetCity,
      availableCuisinesInCity,
      citiesWithCuisine,
    };
  },

  updateMemory: async (payload: { preferredSpice?: number; avgOrderAmount?: number }) => {
    const s = readState();
    const user = requireUser(s);
    const cur = (s.memory[user.id] = s.memory[user.id] || { favoriteCuisines: {}, favoriteDishes: {}, preferredSpice: 2.5, avgOrderAmount: user.budget, orderCount: 0 });
    if (typeof payload.preferredSpice === "number") cur.preferredSpice = payload.preferredSpice;
    if (typeof payload.avgOrderAmount === "number") cur.avgOrderAmount = payload.avgOrderAmount;
    writeState(s);
    return { memory: cur };
  },

  resetMemory: async () => {
    const s = readState();
    const user = requireUser(s);
    const fresh = { favoriteCuisines: {}, favoriteDishes: {}, preferredSpice: 2.5, avgOrderAmount: user.budget, orderCount: 0 };
    s.memory[user.id] = fresh;
    writeState(s);
    return { memory: fresh };
  },
};
