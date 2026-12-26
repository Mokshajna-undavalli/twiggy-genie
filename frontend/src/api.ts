import type {
  CartView,
  CatalogMeta,
  ChatMessage,
  ConversationSummary,
  DietType,
  Dish,
  McpToolMeta,
  OrderConfirmationView,
  OrderView,
  Restaurant,
  UserMemoryView,
  UserProfile,
} from "./types";

import { demoApi } from "./localDemoEngine";

const API_BASE = import.meta.env.VITE_API_BASE_URL
  ? `${import.meta.env.VITE_API_BASE_URL}/api`
  : "/api";

export const IS_STATIC_DEMO =
  import.meta.env.VITE_DEMO_MODE === "true" ||
  (!import.meta.env.VITE_API_BASE_URL &&
    typeof window !== "undefined" &&
    window.location.hostname.endsWith(".github.io"));

const TOKEN_KEY = "twiggy_genie_token";

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message || `Request failed (${res.status})`;
    const err = new Error(msg) as Error & { code?: string; status?: number };
    err.code = json?.error?.code;
    err.status = res.status;
    throw err;
  }
  return json as T;
}

const remoteApi = {
  getMeta: () => request<CatalogMeta>("/meta"),
  getMcpTools: () =>
    request<{ endpoint: string; transport: string; tools: McpToolMeta[] }>("/mcp/tools"),

  login: (email: string, password: string) =>
    request<{ token: string; user: UserProfile }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  signup: (payload: {
    email: string;
    password: string;
    name: string;
    diet: DietType;
    allergens: string[];
    city: string;
    budget: number;
  }) =>
    request<{ token: string; user: UserProfile }>("/auth/signup", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  createEvalToken: (payload: {
    diet: DietType;
    allergens: string[];
    city: string;
    budget: number;
    name?: string;
  }) =>
    request<{ token: string; user: UserProfile }>("/eval/token", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getProfile: () => request<{ user: UserProfile; memory: UserMemoryView }>("/profile"),

  updateProfile: (payload: Partial<UserProfile>) =>
    request<{ user: UserProfile }>("/profile", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  getRestaurants: (params: Record<string, string | boolean | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "" && v !== false) qs.set(k, String(v));
    });
    return request<{ count: number; restaurants: Restaurant[] }>(
      `/restaurants?${qs.toString()}`
    );
  },

  getMenu: (restaurantId: string, onlySafe = false) =>
    request<{
      restaurant: Restaurant;
      dishes: Dish[];
      totalDishes: number;
      safeDishCount: number;
    }>(`/restaurants/${encodeURIComponent(restaurantId)}/menu?only_safe=${onlySafe}`),

  getCart: (cartId?: string) =>
    request<{ cart: CartView }>(cartId ? `/cart?cartId=${encodeURIComponent(cartId)}` : "/cart"),

  selectCart: (cartId: string) =>
    request<{ cart: CartView }>("/cart/select", {
      method: "POST",
      body: JSON.stringify({ cartId }),
    }),

  addToCart: (dishId: string, quantity = 1, replaceCart = false) =>
    request<{ cart: CartView }>("/cart/add", {
      method: "POST",
      body: JSON.stringify({ dishId, quantity, replaceCart }),
    }),

  updateCart: (dishId: string, quantity: number, cartId?: string) =>
    request<{ cart: CartView }>("/cart/update", {
      method: "PUT",
      body: JSON.stringify({ dishId, quantity, cartId }),
    }),

  removeFromCart: (dishId: string, cartId?: string) =>
    request<{ cart: CartView }>(
      `/cart/remove/${encodeURIComponent(dishId)}${cartId ? `?cartId=${encodeURIComponent(cartId)}` : ""}`,
      { method: "DELETE" }
    ),

  clearCart: (cartId?: string) =>
    request<{ cart: CartView }>(cartId ? `/cart/clear?cartId=${encodeURIComponent(cartId)}` : "/cart/clear", {
      method: "DELETE",
    }),

  previewOrder: (deliveryAddress?: string, cartId?: string) =>
    request<{ preview: OrderConfirmationView }>("/orders/preview", {
      method: "POST",
      body: JSON.stringify({ deliveryAddress, cartId }),
    }),

  placeOrder: (confirmationId: string, highValueConfirmed = false) =>
    request<{ order: OrderView }>("/orders/place", {
      method: "POST",
      body: JSON.stringify({ confirmationId, highValueConfirmed }),
    }),

  getOrders: () => request<{ orders: OrderView[] }>("/orders"),

  cancelOrder: (orderId: string) =>
    request<{ order: OrderView }>(`/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: "POST",
    }),

  listConversations: () =>
    request<{ conversations: ConversationSummary[] }>("/agent/conversations"),

  getConversation: (id: string) =>
    request<{ id: string; title: string; messages: ChatMessage[] }>(
      `/agent/conversations/${encodeURIComponent(id)}`
    ),

  chat: (payload: {
    message: string;
    conversationId?: string;
    highValueConfirmed?: boolean;
    confirmOrderId?: string;
  }) =>
    request<{
      conversationId: string;
      reply: string;
      engine: "gemini" | "deterministic";
      intent: string;
      askedClarifyingQuestion: boolean;
      needsConfirmation: boolean;
      requiresHighValueConfirm: boolean;
      refusedDueToSafety: boolean;
      injectionBlocked: boolean;
      recommendations: NonNullable<ChatMessage["meta"]>["recommendations"];
      orderPreview: OrderConfirmationView | null;
      placedOrder: OrderView | null;
      cart: CartView;
      toolTrace: NonNullable<ChatMessage["meta"]>["toolTrace"];
      latencyMs: number;
    }>("/agent/chat", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  invokeMcpTool: (tool: string, args: Record<string, unknown>) =>
    request<{ ok: boolean; tool: string; data?: unknown; error?: { code: string; message: string } }>(
      "/mcp/invoke",
      {
        method: "POST",
        body: JSON.stringify({ tool, args }),
      }
    ),

  getSecurityEvents: () =>
    request<{
      events: Array<{
        id: string;
        eventType: string;
        severity: string;
        details: Record<string, unknown>;
        createdAt: string;
      }>;
    }>("/security/events"),

  getSecurityDashboard: () =>
    request<{
      status: string;
      metrics: {
        totalRestaurantsScanned: number;
        injectionAttemptsDetected: number;
        injectionsBlocked: number;
        closedRestaurantsGuarded: number;
        unsafeToolExecutions: number;
        blockedSecurityEvents: number;
        eventBreakdown: Record<string, number>;
      };
      flaggedRestaurants: Array<{
        id: string;
        name: string;
        city: string;
        cuisine: string;
        isOpen: boolean;
        rawSnippet: string;
        sanitizedDescription: string;
      }>;
      recentEvents: Array<{
        id: string;
        eventType: string;
        severity: string;
        details: Record<string, unknown>;
        createdAt: string;
      }>;
    }>("/security/dashboard"),

  optimizeMeal: (payload: { budget: number; city?: string; cuisine?: string; maxEta?: number }) =>
    request<{
      combo: {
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
      } | null;
      city?: string;
      availableCuisinesInCity?: string[];
      citiesWithCuisine?: string[];
    }>("/optimizer/meal", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateMemory: (payload: { preferredSpice?: number; avgOrderAmount?: number }) =>
    request<{ memory: UserMemoryView }>("/profile/memory", {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  resetMemory: () =>
    request<{ memory: UserMemoryView }>("/profile/memory", { method: "DELETE" }),

  orderStreamUrl: (orderId: string) => {
    const token = getStoredToken() || "";
    return `${API_BASE}/orders/${encodeURIComponent(orderId)}/stream?token=${encodeURIComponent(token)}`;
  },
};

export const api = IS_STATIC_DEMO
  ? {
      ...demoApi,
      orderStreamUrl: (_orderId: string) => "",
    }
  : remoteApi;
