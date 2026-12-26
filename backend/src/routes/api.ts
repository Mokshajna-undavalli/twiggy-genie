import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  getConversationMessages,
  listConversations,
  runGenieTurn,
} from "../agent/genieAgent.js";
import { getDb } from "../db/database.js";
import { executeMcpTool, MCP_TOOL_METADATA, type McpToolName } from "../mcp/tools.js";
import {
  createEvalUserAndToken,
  loginUser,
  registerUser,
  requireUserById,
  updateUserProfile,
  verifyToken,
} from "../services/authService.js";
import {
  addToCart,
  cancelOrder,
  clearCart,
  getCart,
  getOrderById,
  listUserOrders,
  orderEvents,
  placeOrder,
  previewOrder,
  removeCartItem,
  setActiveCart,
  updateCartItemQuantity,
} from "../services/cartOrderService.js";
import {
  getCitiesAndCuisines,
  getRestaurantMenu,
  getUserPreferences,
  searchRestaurants,
} from "../services/catalogService.js";
import { GuardrailError } from "../services/guardrails.js";
import {
  assessOrderRisk,
  getSecurityDashboardData,
  optimizeMealCombo,
  resetUserPreferences,
  updateUserPreferencesManual,
} from "../services/intelligenceService.js";
import { recommendDishes } from "../services/recommendationService.js";
import type { DietType } from "../types.js";

export interface AuthedRequest extends Request {
  userId?: string;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Bearer token required." } });
    return;
  }
  try {
    req.userId = verifyToken(header.slice(7).trim()).userId;
    next();
  } catch (err) {
    const msg = err instanceof GuardrailError ? err.message : "Invalid token.";
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: msg } });
  }
}

function optionalAuthUser(req: AuthedRequest) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return undefined;
  try {
    const { userId } = verifyToken(header.slice(7).trim());
    return requireUserById(userId);
  } catch {
    return undefined;
  }
}

function asyncHandler(fn: (req: AuthedRequest, res: Response) => Promise<void> | void) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
}

export const apiRouter = express.Router();

// --- Health & Catalog Metadata ---
apiRouter.get("/health", (_req, res) => {
  res.json({ ok: true, service: "twiggy-genie-backend", timestamp: new Date().toISOString() });
});

apiRouter.get("/meta", (_req, res) => {
  res.json(getCitiesAndCuisines());
});

apiRouter.get("/mcp/tools", (_req, res) => {
  res.json({ endpoint: "/mcp", transport: "streamable-http", tools: MCP_TOOL_METADATA });
});

// --- Auth & Mandatory Eval Token ---
const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1),
  diet: z.enum(["veg", "egg", "jain", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  budget: z.number().min(50).optional(),
  address: z.string().optional(),
});

apiRouter.post(
  "/auth/signup",
  asyncHandler((req, res) => {
    const parsed = signupSchema.parse(req.body);
    const result = registerUser(parsed);
    res.status(201).json(result);
  })
);

apiRouter.post(
  "/auth/login",
  asyncHandler((req, res) => {
    const parsed = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
    res.json(loginUser(parsed.email, parsed.password));
  })
);

const evalTokenSchema = z.object({
  diet: z.enum(["veg", "egg", "jain", "nonveg"]).optional(),
  allergens: z.array(z.string()).optional(),
  city: z.string().optional(),
  budget: z.number().min(50).optional(),
  name: z.string().optional(),
  address: z.string().optional(),
});

apiRouter.post(
  "/eval/token",
  asyncHandler((req, res) => {
    const parsed = evalTokenSchema.parse(req.body || {});
    const result = createEvalUserAndToken(parsed);
    res.status(201).json({
      token: result.token,
      user: result.user,
    });
  })
);

apiRouter.get(
  "/profile",
  requireAuth,
  asyncHandler((req, res) => {
    const user = requireUserById(req.userId!);
    const memory = getUserPreferences(req.userId!);
    res.json({ user, memory });
  })
);

apiRouter.put(
  "/profile",
  requireAuth,
  asyncHandler((req, res) => {
    const parsed = z
      .object({
        name: z.string().min(1).optional(),
        diet: z.enum(["veg", "egg", "jain", "nonveg"]).optional(),
        allergens: z.array(z.string()).optional(),
        city: z.string().optional(),
        budget: z.number().min(50).optional(),
        address: z.string().optional(),
        lat: z.number().optional(),
        lng: z.number().optional(),
      })
      .parse(req.body);
    const user = updateUserProfile(req.userId!, parsed);
    res.json({ user });
  })
);

// --- Restaurants & Menus ---
apiRouter.get(
  "/restaurants",
  asyncHandler((req, res) => {
    const user = optionalAuthUser(req);
    const q = req.query;
    const restaurants = searchRestaurants(
      {
        city: typeof q.city === "string" ? q.city : undefined,
        cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
        query: typeof q.query === "string" ? q.query : undefined,
        vegetarian: q.vegetarian === "true",
        jain: q.jain === "true",
        maxPrice: q.max_price ? Number(q.max_price) : undefined,
        minRating: q.min_rating ? Number(q.min_rating) : undefined,
        maxEta: q.max_eta ? Number(q.max_eta) : undefined,
        openOnly: q.open_only === "true",
        limit: q.limit ? Math.min(120, Number(q.limit)) : 120,
      },
      user
    );
    res.json({ count: restaurants.length, restaurants });
  })
);

apiRouter.get(
  "/restaurants/:id/menu",
  asyncHandler((req, res) => {
    const user = optionalAuthUser(req);
    const onlySafe = req.query.only_safe === "true";
    const maxPrice = req.query.max_price ? Number(req.query.max_price) : undefined;
    const menu = getRestaurantMenu(req.params.id, user, { onlySafe, maxPrice });
    res.json(menu);
  })
);

apiRouter.get(
  "/recommendations",
  requireAuth,
  asyncHandler((req, res) => {
    const user = requireUserById(req.userId!);
    const q = req.query;
    const output = recommendDishes(user, {
      city: typeof q.city === "string" ? q.city : user.city,
      cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
      query: typeof q.query === "string" ? q.query : undefined,
      diet: typeof q.diet === "string" ? (q.diet as DietType) : undefined,
      maxPrice: q.max_price ? Number(q.max_price) : undefined,
      maxEta: q.max_eta ? Number(q.max_eta) : undefined,
      minSpice: q.min_spice ? Number(q.min_spice) : undefined,
      maxSpice: q.max_spice ? Number(q.max_spice) : undefined,
      limit: q.limit ? Number(q.limit) : 8,
    });
    res.json(output);
  })
);

// --- Cart ---
apiRouter.get(
  "/cart",
  requireAuth,
  asyncHandler((req, res) => {
    const cartId = typeof req.query.cartId === "string" ? req.query.cartId : undefined;
    res.json({ cart: getCart(req.userId!, cartId) });
  })
);

apiRouter.post(
  "/cart/select",
  requireAuth,
  asyncHandler((req, res) => {
    const parsed = z.object({ cartId: z.string().min(1) }).parse(req.body);
    const cart = setActiveCart(req.userId!, parsed.cartId);
    res.json({ cart });
  })
);

apiRouter.post(
  "/cart/add",
  requireAuth,
  asyncHandler((req, res) => {
    const parsed = z
      .object({
        dishId: z.string().min(1),
        quantity: z.number().int().min(1).max(50).default(1),
        replaceCart: z.boolean().optional(),
      })
      .parse(req.body);
    const cart = addToCart(req.userId!, parsed.dishId, parsed.quantity, {
      replaceCart: parsed.replaceCart,
    });
    res.json({ cart });
  })
);

apiRouter.put(
  "/cart/update",
  requireAuth,
  asyncHandler((req, res) => {
    const parsed = z
      .object({
        dishId: z.string().min(1),
        quantity: z.number().int().min(0).max(50),
        cartId: z.string().optional(),
      })
      .parse(req.body);
    const cart = updateCartItemQuantity(req.userId!, parsed.dishId, parsed.quantity, parsed.cartId);
    res.json({ cart });
  })
);

apiRouter.delete(
  "/cart/remove/:dishId",
  requireAuth,
  asyncHandler((req, res) => {
    const cartId = typeof req.query.cartId === "string" ? req.query.cartId : undefined;
    const cart = removeCartItem(req.userId!, req.params.dishId, cartId);
    res.json({ cart });
  })
);

apiRouter.delete(
  "/cart/clear",
  requireAuth,
  asyncHandler((req, res) => {
    const cartId = typeof req.query.cartId === "string" ? req.query.cartId : undefined;
    const cart = clearCart(req.userId!, cartId);
    res.json({ cart });
  })
);

// --- Orders & Confirmation ---
apiRouter.post(
  "/orders/preview",
  requireAuth,
  asyncHandler((req, res) => {
    const parsed = z
      .object({
        deliveryAddress: z.string().optional(),
        cartId: z.string().optional(),
      })
      .parse(req.body || {});
    const preview = previewOrder(req.userId!, parsed.deliveryAddress, parsed.cartId);
    res.json({ preview });
  })
);

apiRouter.post(
  "/orders/place",
  requireAuth,
  asyncHandler((req, res) => {
    const parsed = z
      .object({
        confirmationId: z.string().optional().default(""),
        highValueConfirmed: z.boolean().optional(),
      })
      .parse(req.body || {});
    const order = placeOrder(req.userId!, parsed.confirmationId, {
      highValueConfirmed: parsed.highValueConfirmed,
    });
    res.status(201).json({ order });
  })
);

apiRouter.get(
  "/orders",
  requireAuth,
  asyncHandler((req, res) => {
    res.json({ orders: listUserOrders(req.userId!) });
  })
);

apiRouter.get(
  "/orders/risk",
  requireAuth,
  asyncHandler((req, res) => {
    const cartId = typeof req.query.cartId === "string" ? req.query.cartId : undefined;
    const cart = getCart(req.userId!, cartId);
    res.json({ risk: assessOrderRisk(req.userId!, cart) });
  })
);

apiRouter.get(
  "/orders/:id",
  requireAuth,
  asyncHandler((req, res) => {
    res.json({ order: getOrderById(req.userId!, req.params.id) });
  })
);

apiRouter.post(
  "/orders/:id/cancel",
  requireAuth,
  asyncHandler((req, res) => {
    res.json({ order: cancelOrder(req.userId!, req.params.id) });
  })
);

// Live Order Tracking SSE
apiRouter.get("/orders/:id/stream", (req, res) => {
  const token =
    typeof req.query.token === "string"
      ? req.query.token
      : req.headers.authorization?.startsWith("Bearer ")
        ? req.headers.authorization.slice(7).trim()
        : "";
  if (!token) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Token required." } });
    return;
  }
  let userId: string;
  try {
    userId = verifyToken(token).userId;
  } catch {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Invalid token." } });
    return;
  }

  let initialOrder;
  try {
    initialOrder = getOrderById(userId, req.params.id);
  } catch (err) {
    const status = err instanceof GuardrailError ? err.statusCode : 404;
    res.status(status).json({ error: { code: "NOT_FOUND", message: "Order not accessible." } });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const send = (payload: unknown) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };

  send(initialOrder);

  const listener = (updated: unknown) => send(updated);
  orderEvents.on(`order:${initialOrder.id}`, listener);

  req.on("close", () => {
    orderEvents.off(`order:${initialOrder.id}`, listener);
  });
});

// --- MCP Direct Test Playground (calls exact same executeMcpTool!) ---
apiRouter.post(
  "/mcp/invoke",
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        tool: z.enum([
          "search_restaurants",
          "get_menu",
          "add_to_cart",
          "view_cart",
          "preview_order",
          "place_order",
          "track_order",
          "cancel_order",
        ]),
        args: z.record(z.unknown()).optional().default({}),
      })
      .parse(req.body);
    const result = await executeMcpTool(req.userId!, parsed.tool as McpToolName, parsed.args);
    res.status(result.ok ? 200 : 400).json(result);
  })
);

// --- Genie AI Agent ---
apiRouter.get(
  "/agent/conversations",
  requireAuth,
  asyncHandler((req, res) => {
    res.json({ conversations: listConversations(req.userId!) });
  })
);

apiRouter.get(
  "/agent/conversations/:id",
  requireAuth,
  asyncHandler((req, res) => {
    const conv = getConversationMessages(req.userId!, req.params.id);
    if (!conv) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Conversation not found." } });
      return;
    }
    res.json(conv);
  })
);

apiRouter.post(
  "/agent/chat",
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        message: z.string().min(1),
        conversationId: z.string().optional(),
        highValueConfirmed: z.boolean().optional(),
        confirmOrderId: z.string().optional(),
      })
      .parse(req.body);

    const turn = await runGenieTurn(req.userId!, parsed.message, {
      conversationId: parsed.conversationId,
      highValueConfirmed: parsed.highValueConfirmed,
      confirmOrderId: parsed.confirmOrderId,
    });
    res.json(turn);
  })
);

// --- Security Audit Log & Prompt-Injection Dashboard (Real DB Counts) ---
apiRouter.get(
  "/security/dashboard",
  requireAuth,
  asyncHandler((req, res) => {
    res.json(getSecurityDashboardData(req.userId!));
  })
);

// --- Smart Budget Optimizer ---
apiRouter.post(
  "/optimizer/meal",
  requireAuth,
  asyncHandler((req, res) => {
    const parsed = z
      .object({
        budget: z.number().min(100).max(5000),
        city: z.string().optional(),
        cuisine: z.string().optional(),
        maxEta: z.number().min(10).max(120).optional(),
      })
      .parse(req.body || {});
    const user = requireUserById(req.userId!);
    const targetCity = parsed.city?.trim() || user.city;
    const combo = optimizeMealCombo(user, parsed.budget, {
      city: targetCity,
      cuisine: parsed.cuisine,
      maxEta: parsed.maxEta,
    });
    const db = getDb();
    const availableCuisinesInCity = (
      db
        .prepare(
          "SELECT DISTINCT cuisine FROM restaurants WHERE is_open = 1 AND LOWER(city) = LOWER(?) ORDER BY cuisine"
        )
        .all(targetCity) as Array<{ cuisine: string }>
    ).map((r) => r.cuisine);
    const citiesWithCuisine = parsed.cuisine
      ? (
          db
            .prepare(
              "SELECT DISTINCT city FROM restaurants WHERE is_open = 1 AND LOWER(cuisine) LIKE LOWER(?) ORDER BY city"
            )
            .all(`%${parsed.cuisine}%`) as Array<{ city: string }>
        ).map((r) => r.city)
      : [];
    res.json({ combo, city: targetCity, availableCuisinesInCity, citiesWithCuisine });
  })
);

// --- Editable Preference Memory ---
apiRouter.put(
  "/profile/memory",
  requireAuth,
  asyncHandler((req, res) => {
    const parsed = z
      .object({
        preferredSpice: z.number().min(0).max(5).optional(),
        avgOrderAmount: z.number().min(50).optional(),
        favoriteCuisines: z.record(z.number()).optional(),
        favoriteDishes: z.record(z.number()).optional(),
      })
      .parse(req.body || {});
    res.json({ memory: updateUserPreferencesManual(req.userId!, parsed) });
  })
);

apiRouter.delete(
  "/profile/memory",
  requireAuth,
  asyncHandler((req, res) => {
    res.json({ memory: resetUserPreferences(req.userId!) });
  })
);

apiRouter.get(
  "/security/events",
  requireAuth,
  asyncHandler((req, res) => {
    const db = getDb();
    const events = db
      .prepare(
        "SELECT id, event_type AS eventType, severity, details_json AS detailsJson, created_at AS createdAt FROM security_events WHERE user_id = ? OR user_id IS NULL ORDER BY created_at DESC LIMIT 30"
      )
      .all(req.userId!) as Array<{
      id: string;
      eventType: string;
      severity: string;
      detailsJson: string;
      createdAt: string;
    }>;
    res.json({
      events: events.map((e) => ({
        id: e.id,
        eventType: e.eventType,
        severity: e.severity,
        details: JSON.parse(e.detailsJson || "{}"),
        createdAt: e.createdAt,
      })),
    });
  })
);
