export type DietType = "veg" | "egg" | "jain" | "nonveg";
export type VegType = "veg" | "egg" | "nonveg";
export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export const ALL_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
] as const;

export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  diet: DietType;
  allergens: string[];
  city: string;
  budget: number;
  address: string;
  lat: number;
  lng: number;
  isEvalUser: boolean;
  createdAt: string;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  sanitizedDescription: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  hasInjectionFlag: boolean;
  etaMinutes?: number;
  distanceKm?: number;
  matchingDishCount?: number;
  minDishPrice?: number;
}

export interface DishSafetyCheck {
  safe: boolean;
  reasons: string[];
  blockedBy: string[];
}

export interface Dish {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  restaurantCity?: string;
  restaurantCuisine?: string;
  restaurantRating?: number;
  restaurantIsOpen?: boolean;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
  isAvailable: boolean;
  etaMinutes?: number;
  distanceKm?: number;
  safety?: DishSafetyCheck;
}

export interface RecommendedDish extends Dish {
  score: number;
  scoreBreakdown: {
    rating: number;
    spice: number;
    price: number;
    eta: number;
    diet: number;
    memoryBonus: number;
  };
  explanation: string;
  safety: DishSafetyCheck;
}

export interface CartItemView {
  id: string;
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  prepMinutes: number;
  etaMinutes: number;
  safety: DishSafetyCheck;
}

export interface CartSummary {
  cartId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  itemCount: number;
  totalAmount: number;
  isActive: boolean;
}

export interface CartView {
  cartId: string;
  userId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  restaurantIsOpen: boolean;
  items: CartItemView[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  totalAmount: number;
  etaMinutes: number;
  budget: number;
  overBudget: boolean;
  requiresHighValueConfirm: boolean;
  hasUnsafeItems: boolean;
  activeConfirmationId: string | null;
  updatedAt: string;
  allCarts?: CartSummary[];
}

export interface OrderConfirmationView {
  confirmationId: string;
  userId: string;
  cartId: string;
  restaurantId: string;
  restaurantName: string;
  items: CartItemView[];
  subtotal: number;
  deliveryFee: number;
  tax: number;
  totalAmount: number;
  etaMinutes: number;
  deliveryAddress: string;
  requiresHighValueConfirm: boolean;
  highValueConfirmed: boolean;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export interface OrderView {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  confirmationId: string;
  status: OrderStatus;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  totalAmount: number;
  etaMinutes: number;
  deliveryAddress: string;
  canCancel: boolean;
  items: Array<{
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface ToolTraceStep {
  id: string;
  tool: string;
  label: string;
  status: "ok" | "blocked" | "info" | "error";
  durationMs: number;
  args: Record<string, unknown>;
  summary: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  meta?: {
    intent?: string;
    engine?: "gemini" | "deterministic";
    recommendations?: RecommendedDish[];
    orderPreview?: OrderConfirmationView | null;
    placedOrder?: OrderView | null;
    toolTrace?: ToolTraceStep[];
    needsConfirmation?: boolean;
    requiresHighValueConfirm?: boolean;
    refusedDueToSafety?: boolean;
    injectionBlocked?: boolean;
    latencyMs?: number;
  };
}

export interface ConversationSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface McpToolMeta {
  name: string;
  description: string;
  mutating: boolean;
  requiresConfirmation: boolean;
}

export interface CatalogMeta {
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
}

export interface UserMemoryView {
  favoriteCuisines: Record<string, number>;
  favoriteDishes: Record<string, number>;
  preferredSpice: number;
  avgOrderAmount: number;
  orderCount: number;
}
