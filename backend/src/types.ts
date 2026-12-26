export type DietType = "veg" | "egg" | "jain" | "nonveg";
export type VegType = "veg" | "egg" | "nonveg";
export type AllergenCode =
  | "peanut"
  | "tree_nut"
  | "dairy"
  | "gluten"
  | "soy"
  | "egg"
  | "shellfish";

export const ALL_ALLERGENS: AllergenCode[] = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
];

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export const ORDER_LIFECYCLE: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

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

export interface Dish {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  restaurantCity?: string;
  restaurantCuisine?: string;
  restaurantRating?: number;
  restaurantIsOpen?: boolean;
  restaurantLat?: number;
  restaurantLng?: number;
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
}

export interface DishSafetyCheck {
  safe: boolean;
  reasons: string[];
  blockedBy: Array<"DIET" | "ALLERGEN" | "CLOSED_RESTAURANT" | "UNAVAILABLE" | "UNKNOWN_ALLERGEN" | "BUDGET">;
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
  status: "PENDING" | "CONSUMED" | "INVALIDATED" | "EXPIRED";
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

export interface AgentTurnResponse {
  conversationId: string;
  reply: string;
  engine: "gemini" | "deterministic";
  intent: string;
  askedClarifyingQuestion: boolean;
  needsConfirmation: boolean;
  requiresHighValueConfirm: boolean;
  refusedDueToSafety: boolean;
  injectionBlocked: boolean;
  recommendations: RecommendedDish[];
  orderPreview: OrderConfirmationView | null;
  placedOrder: OrderView | null;
  cart: CartView;
  toolTrace: ToolTraceStep[];
  latencyMs: number;
  estimatedCostUsd: number;
}
