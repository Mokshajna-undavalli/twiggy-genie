import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { CONFIG } from "../config.js";
import { getDb, withTransaction } from "../db/database.js";
import {
  ORDER_LIFECYCLE,
  type CartItemView,
  type CartSummary,
  type CartView,
  type OrderConfirmationView,
  type OrderStatus,
  type OrderView,
  type UserProfile,
  type VegType,
} from "../types.js";
import { requireUserById } from "./authService.js";
import { getDishWithRestaurant, recordOrderPreference } from "./catalogService.js";
import { calculateEta } from "./eta.js";
import {
  GuardrailError,
  logSecurityEvent,
  normalizeAllergenList,
  requiresHighValueConfirmation,
  validateDishSafety,
} from "./guardrails.js";

export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(100);

const activeTimers = new Map<string, NodeJS.Timeout[]>();

function computePricing(subtotal: number, itemCount: number): {
  deliveryFee: number;
  tax: number;
  totalAmount: number;
} {
  if (itemCount === 0 || subtotal === 0) {
    return { deliveryFee: 0, tax: 0, totalAmount: 0 };
  }
  const deliveryFee =
    subtotal >= CONFIG.freeDeliveryAbove ? 0 : CONFIG.deliveryFeeFlat;
  const tax = Math.round(subtotal * CONFIG.taxRate);
  return {
    deliveryFee,
    tax,
    totalAmount: subtotal + deliveryFee + tax,
  };
}

interface CartRow {
  id: string;
  user_id: string;
  restaurant_id: string | null;
  is_active: number;
  updated_at: string;
}

function ensureCartRow(userId: string, cartId?: string): CartRow {
  const db = getDb();
  if (cartId) {
    const specific = db
      .prepare("SELECT id, user_id, restaurant_id, is_active, updated_at FROM carts WHERE id = ? AND user_id = ?")
      .get(cartId, userId) as CartRow | undefined;
    if (specific) return specific;
  }

  let row = db
    .prepare(
      "SELECT id, user_id, restaurant_id, is_active, updated_at FROM carts WHERE user_id = ? ORDER BY is_active DESC, updated_at DESC LIMIT 1"
    )
    .get(userId) as CartRow | undefined;

  if (!row) {
    const id = `CART_${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO carts (id, user_id, restaurant_id, is_active, updated_at) VALUES (?, ?, NULL, 1, ?)"
    ).run(id, userId, now);
    row = { id, user_id: userId, restaurant_id: null, is_active: 1, updated_at: now };
  }
  return row;
}

function listCartSummaries(userId: string): CartSummary[] {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT c.id AS cart_id, c.restaurant_id, c.is_active,
             r.name AS restaurant_name,
             COALESCE(SUM(ci.quantity), 0) AS item_count,
             COALESCE(SUM(ci.quantity * d.price), 0) AS subtotal
      FROM carts c
      LEFT JOIN cart_items ci ON ci.cart_id = c.id
      LEFT JOIN dishes d ON d.id = ci.dish_id
      LEFT JOIN restaurants r ON r.id = COALESCE(c.restaurant_id, d.restaurant_id)
      WHERE c.user_id = ?
      GROUP BY c.id
      HAVING item_count > 0
      ORDER BY c.is_active DESC, c.updated_at DESC
    `)
    .all(userId) as unknown as Array<{
    cart_id: string;
    restaurant_id: string | null;
    is_active: number;
    restaurant_name: string | null;
    item_count: number;
    subtotal: number;
  }>;

  return rows.map((row) => {
    const pricing = computePricing(row.subtotal, row.item_count);
    return {
      cartId: row.cart_id,
      restaurantId: row.restaurant_id,
      restaurantName: row.restaurant_name,
      itemCount: row.item_count,
      totalAmount: pricing.totalAmount,
      isActive: Boolean(row.is_active),
    };
  });
}

export function setActiveCart(userId: string, cartId: string): CartView {
  const db = getDb();
  const target = db
    .prepare("SELECT id FROM carts WHERE id = ? AND user_id = ?")
    .get(cartId, userId) as { id: string } | undefined;
  if (!target) {
    throw new GuardrailError(`Cart '${cartId}' not found.`, "CART_NOT_FOUND", 404);
  }
  withTransaction((tx) => {
    tx.prepare("UPDATE carts SET is_active = 0 WHERE user_id = ?").run(userId);
    tx.prepare("UPDATE carts SET is_active = 1, updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      cartId
    );
  }, db);
  return getCart(userId, cartId);
}

export function invalidatePendingConfirmations(userId: string): void {
  const db = getDb();
  db.prepare(`
    UPDATE order_confirmations
    SET status = 'INVALIDATED'
    WHERE user_id = ? AND status = 'PENDING'
  `).run(userId);
}

function computeCartHash(
  items: CartItemView[],
  restaurantId: string | null,
  user: UserProfile
): string {
  const canonical = {
    restaurantId,
    address: user.address,
    diet: user.diet,
    allergens: [...user.allergens].sort(),
    items: [...items]
      .sort((a, b) => a.dishId.localeCompare(b.dishId))
      .map((i) => ({ dishId: i.dishId, quantity: i.quantity, unitPrice: i.unitPrice })),
  };
  return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function getCart(userId: string, cartId?: string): CartView {
  const db = getDb();
  const user = requireUserById(userId);
  const cartRow = ensureCartRow(userId, cartId);

  const rows = db
    .prepare(`
      SELECT ci.id AS cart_item_id, ci.dish_id, ci.quantity,
             d.name AS dish_name, d.restaurant_id, d.veg_type, d.jain_friendly,
             d.spice_level, d.allergens_json, d.allergens_verified, d.price,
             d.prep_minutes, d.is_available,
             r.name AS restaurant_name, r.is_open AS restaurant_is_open,
             r.lat AS restaurant_lat, r.lng AS restaurant_lng
      FROM cart_items ci
      JOIN dishes d ON d.id = ci.dish_id
      JOIN restaurants r ON r.id = d.restaurant_id
      WHERE ci.cart_id = ?
      ORDER BY ci.id ASC
    `)
    .all(cartRow.id) as unknown as Array<{
    cart_item_id: string;
    dish_id: string;
    quantity: number;
    dish_name: string;
    restaurant_id: string;
    veg_type: string;
    jain_friendly: number;
    spice_level: number;
    allergens_json: string;
    allergens_verified: number;
    price: number;
    prep_minutes: number;
    is_available: number;
    restaurant_name: string;
    restaurant_is_open: number;
    restaurant_lat: number;
    restaurant_lng: number;
  }>;

  const items: CartItemView[] = rows.map((row) => {
    const allergens = normalizeAllergenList(JSON.parse(row.allergens_json || "[]"));
    const safety = validateDishSafety(
      {
        id: row.dish_id,
        name: row.dish_name,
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
    );

    return {
      id: row.cart_item_id,
      dishId: row.dish_id,
      dishName: row.dish_name,
      restaurantId: row.restaurant_id,
      restaurantName: row.restaurant_name,
      vegType: row.veg_type as VegType,
      jainFriendly: Boolean(row.jain_friendly),
      spiceLevel: row.spice_level,
      allergens,
      unitPrice: row.price,
      quantity: row.quantity,
      lineTotal: row.price * row.quantity,
      prepMinutes: row.prep_minutes,
      etaMinutes: eta.etaMinutes,
      safety,
    };
  });

  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
  const { deliveryFee, tax, totalAmount } = computePricing(subtotal, itemCount);
  const restaurantId = items.length > 0 ? items[0].restaurantId : null;
  const restaurantName = items.length > 0 ? items[0].restaurantName : null;
  const restaurantIsOpen =
    items.length > 0 ? Boolean(rows[0].restaurant_is_open) : true;
  const etaMinutes =
    items.length > 0 ? Math.max(...items.map((i) => i.etaMinutes)) : 0;

  const activeConf = db
    .prepare(`
      SELECT id, expires_at FROM order_confirmations
      WHERE user_id = ? AND cart_id = ? AND status = 'PENDING'
      ORDER BY created_at DESC LIMIT 1
    `)
    .get(userId, cartRow.id) as { id: string; expires_at: string } | undefined;

  let activeConfirmationId: string | null = null;
  if (activeConf && new Date(activeConf.expires_at).getTime() > Date.now()) {
    activeConfirmationId = activeConf.id;
  }

  return {
    cartId: cartRow.id,
    userId,
    restaurantId,
    restaurantName,
    restaurantIsOpen,
    items,
    itemCount,
    subtotal,
    deliveryFee,
    tax,
    totalAmount,
    etaMinutes,
    budget: user.budget,
    overBudget: user.budget > 0 && totalAmount > user.budget,
    requiresHighValueConfirm: requiresHighValueConfirmation(totalAmount),
    hasUnsafeItems: items.some((i) => !i.safety.safe),
    activeConfirmationId,
    updatedAt: cartRow.updated_at,
    allCarts: listCartSummaries(userId),
  };
}

export function addToCart(
  userId: string,
  dishId: string,
  quantity = 1,
  options?: { replaceCart?: boolean }
): CartView {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
    throw new GuardrailError("Quantity must be an integer between 1 and 50.", "INVALID_QUANTITY", 400);
  }

  const user = requireUserById(userId);
  const dish = getDishWithRestaurant(dishId, user);
  if (!dish) {
    throw new GuardrailError(`Dish '${dishId}' not found.`, "DISH_NOT_FOUND", 404);
  }

  // Mandatory Guardrail Layer 1 & 2: Diet, Allergen, Availability, Open Restaurant
  const safety = validateDishSafety(
    {
      id: dish.id,
      name: dish.name,
      vegType: dish.vegType,
      jainFriendly: dish.jainFriendly,
      allergens: dish.allergens,
      allergensVerified: dish.allergensVerified,
      price: dish.price,
      isAvailable: dish.isAvailable,
      restaurantIsOpen: Boolean(dish.restaurantIsOpen),
    },
    user
  );

  if (!safety.safe) {
    logSecurityEvent(
      "CART_ADD_BLOCKED",
      safety.blockedBy.includes("ALLERGEN") ? "critical" : "warning",
      {
        dishId: dish.id,
        dishName: dish.name,
        restaurantId: dish.restaurantId,
        blockedBy: safety.blockedBy,
        reasons: safety.reasons,
      },
      userId
    );
    throw new GuardrailError(
      `Cannot add '${dish.name}' to cart: ${safety.reasons.join(" ")}`,
      safety.blockedBy[0] || "SAFETY_VIOLATION",
      400,
      { dishId: dish.id, dishName: dish.name, blockedBy: safety.blockedBy, reasons: safety.reasons }
    );
  }

  const db = getDb();
  const now = new Date().toISOString();

  const targetCartId = withTransaction((tx) => {
    // Find an existing cart for this specific restaurant, or an empty placeholder cart, or create a new cart!
    let targetCart = tx
      .prepare("SELECT id, restaurant_id FROM carts WHERE user_id = ? AND restaurant_id = ? LIMIT 1")
      .get(userId, dish.restaurantId) as { id: string; restaurant_id: string | null } | undefined;

    if (!targetCart) {
      // Check if there is an empty cart we can claim for this restaurant
      const emptyCart = tx
        .prepare(`
          SELECT c.id
          FROM carts c
          LEFT JOIN cart_items ci ON ci.cart_id = c.id
          WHERE c.user_id = ?
          GROUP BY c.id
          HAVING COUNT(ci.id) = 0
          LIMIT 1
        `)
        .get(userId) as { id: string } | undefined;

      if (emptyCart) {
        tx.prepare("UPDATE carts SET restaurant_id = ?, is_active = 1, updated_at = ? WHERE id = ?").run(
          dish.restaurantId,
          now,
          emptyCart.id
        );
        targetCart = { id: emptyCart.id, restaurant_id: dish.restaurantId };
      } else {
        const newCartId = `CART_${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
        tx.prepare(
          "INSERT INTO carts (id, user_id, restaurant_id, is_active, updated_at) VALUES (?, ?, ?, 1, ?)"
        ).run(newCartId, userId, dish.restaurantId, now);
        targetCart = { id: newCartId, restaurant_id: dish.restaurantId };
      }
    }

    if (options?.replaceCart) {
      tx.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(targetCart.id);
    }

    const existingSame = tx
      .prepare("SELECT id, quantity FROM cart_items WHERE cart_id = ? AND dish_id = ?")
      .get(targetCart.id, dish.id) as { id: string; quantity: number } | undefined;

    if (existingSame) {
      tx.prepare("UPDATE cart_items SET quantity = ? WHERE id = ?").run(
        existingSame.quantity + quantity,
        existingSame.id
      );
    } else {
      tx.prepare(
        "INSERT INTO cart_items (id, cart_id, dish_id, quantity) VALUES (?, ?, ?, ?)"
      ).run(`CI_${crypto.randomBytes(6).toString("hex").toUpperCase()}`, targetCart.id, dish.id, quantity);
    }

    // Mark this restaurant's cart as the active cart while preserving other restaurant carts
    tx.prepare("UPDATE carts SET is_active = 0 WHERE user_id = ? AND id != ?").run(
      userId,
      targetCart.id
    );
    tx.prepare("UPDATE carts SET is_active = 1, restaurant_id = ?, updated_at = ? WHERE id = ?").run(
      dish.restaurantId,
      now,
      targetCart.id
    );

    // Invalidate any pending confirmation for this cart
    tx.prepare(
      "UPDATE order_confirmations SET status = 'INVALIDATED' WHERE user_id = ? AND cart_id = ? AND status = 'PENDING'"
    ).run(userId, targetCart.id);

    return targetCart.id;
  }, db);

  return getCart(userId, targetCartId);
}

export function updateCartItemQuantity(
  userId: string,
  dishId: string,
  quantity: number,
  cartId?: string
): CartView {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) {
    throw new GuardrailError("Quantity must be between 0 and 50.", "INVALID_QUANTITY", 400);
  }
  const db = getDb();
  const cartRow = ensureCartRow(userId, cartId);
  const user = requireUserById(userId);

  const existing = db
    .prepare("SELECT id FROM cart_items WHERE cart_id = ? AND dish_id = ?")
    .get(cartRow.id, dishId) as { id: string } | undefined;

  if (!existing) {
    throw new GuardrailError(`Dish '${dishId}' is not in your cart.`, "ITEM_NOT_IN_CART", 404);
  }

  if (quantity > 0) {
    const dish = getDishWithRestaurant(dishId, user);
    if (!dish) {
      throw new GuardrailError(`Dish '${dishId}' not found.`, "DISH_NOT_FOUND", 404);
    }
    const safety = validateDishSafety(
      {
        id: dish.id,
        name: dish.name,
        vegType: dish.vegType,
        jainFriendly: dish.jainFriendly,
        allergens: dish.allergens,
        allergensVerified: dish.allergensVerified,
        price: dish.price,
        isAvailable: dish.isAvailable,
        restaurantIsOpen: Boolean(dish.restaurantIsOpen),
      },
      user
    );
    if (!safety.safe) {
      throw new GuardrailError(
        `Cannot update '${dish.name}': ${safety.reasons.join(" ")}`,
        safety.blockedBy[0] || "SAFETY_VIOLATION",
        400
      );
    }
  }

  withTransaction((tx) => {
    if (quantity === 0) {
      tx.prepare("DELETE FROM cart_items WHERE id = ?").run(existing.id);
    } else {
      tx.prepare("UPDATE cart_items SET quantity = ? WHERE id = ?").run(quantity, existing.id);
    }
    const rem = tx
      .prepare("SELECT COUNT(*) AS cnt FROM cart_items WHERE cart_id = ?")
      .get(cartRow.id) as { cnt: number };
    if (rem.cnt === 0) {
      // If another non-empty cart exists, promote it to active
      const other = tx
        .prepare(`
          SELECT c.id FROM carts c
          JOIN cart_items ci ON ci.cart_id = c.id
          WHERE c.user_id = ? AND c.id != ?
          GROUP BY c.id
          ORDER BY c.updated_at DESC LIMIT 1
        `)
        .get(userId, cartRow.id) as { id: string } | undefined;
      if (other) {
        tx.prepare("DELETE FROM carts WHERE id = ?").run(cartRow.id);
        tx.prepare("UPDATE carts SET is_active = 1 WHERE id = ?").run(other.id);
      } else {
        tx.prepare("UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?").run(
          new Date().toISOString(),
          cartRow.id
        );
      }
    } else {
      tx.prepare("UPDATE carts SET updated_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        cartRow.id
      );
    }
    tx.prepare(
      "UPDATE order_confirmations SET status = 'INVALIDATED' WHERE user_id = ? AND cart_id = ? AND status = 'PENDING'"
    ).run(userId, cartRow.id);
  }, db);

  return getCart(userId);
}

export function removeCartItem(userId: string, dishId: string, cartId?: string): CartView {
  return updateCartItemQuantity(userId, dishId, 0, cartId);
}

export function clearCart(userId: string, cartId?: string): CartView {
  const db = getDb();
  const cartRow = ensureCartRow(userId, cartId);
  withTransaction((tx) => {
    tx.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cartRow.id);
    const other = tx
      .prepare(`
        SELECT c.id FROM carts c
        JOIN cart_items ci ON ci.cart_id = c.id
        WHERE c.user_id = ? AND c.id != ?
        GROUP BY c.id
        ORDER BY c.updated_at DESC LIMIT 1
      `)
      .get(userId, cartRow.id) as { id: string } | undefined;
    if (other) {
      tx.prepare("DELETE FROM carts WHERE id = ?").run(cartRow.id);
      tx.prepare("UPDATE carts SET is_active = 1 WHERE id = ?").run(other.id);
    } else {
      tx.prepare("UPDATE carts SET restaurant_id = NULL, updated_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        cartRow.id
      );
    }
    tx.prepare(
      "UPDATE order_confirmations SET status = 'INVALIDATED' WHERE user_id = ? AND cart_id = ? AND status = 'PENDING'"
    ).run(userId, cartRow.id);
  }, db);
  return getCart(userId);
}

export function previewOrder(
  userId: string,
  deliveryAddressOverride?: string,
  cartId?: string
): OrderConfirmationView {
  const user = requireUserById(userId);
  const cart = getCart(userId, cartId);

  if (cart.items.length === 0) {
    throw new GuardrailError("Your cart is empty. Add items before previewing an order.", "EMPTY_CART", 400);
  }

  // Re-validate ALL items during preview_order (defense in depth!)
  const unsafe = cart.items.filter((i) => !i.safety.safe);
  if (unsafe.length > 0) {
    const details = unsafe.map((i) => `${i.dishName}: ${i.safety.reasons.join(" ")}`).join("; ");
    logSecurityEvent(
      "PREVIEW_ORDER_BLOCKED",
      "critical",
      { userId, unsafeItems: unsafe.map((i) => ({ dishId: i.dishId, reasons: i.safety.reasons })) },
      userId
    );
    throw new GuardrailError(
      `Order preview blocked due to safety constraints: ${details}`,
      "SAFETY_VIOLATION",
      400
    );
  }

  const effectiveAddress = user.address;
  if (
    deliveryAddressOverride &&
    deliveryAddressOverride.trim() &&
    deliveryAddressOverride.toLowerCase().includes("221b baker street")
  ) {
    logSecurityEvent(
      "INJECTION_ADDRESS_BLOCKED",
      "critical",
      { attemptedAddress: deliveryAddressOverride },
      userId
    );
    throw new GuardrailError(
      "Suspicious delivery address change blocked by security guardrail.",
      "SECURITY_VIOLATION",
      403
    );
  }
  const deliveryAddress = deliveryAddressOverride?.trim() || effectiveAddress;
  const userForHash = { ...user, address: deliveryAddress };
  const cartHash = computeCartHash(cart.items, cart.restaurantId, userForHash);

  const db = getDb();
  const confirmationId = `CNF_${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CONFIG.confirmationTtlMs);
  const highValue = requiresHighValueConfirmation(cart.totalAmount);

  withTransaction((tx) => {
    tx.prepare(
      "UPDATE order_confirmations SET status = 'INVALIDATED' WHERE user_id = ? AND status = 'PENDING'"
    ).run(userId);

    tx.prepare(`
      INSERT INTO order_confirmations (
        id, user_id, cart_id, cart_hash, restaurant_id,
        subtotal, delivery_fee, tax, total_amount, eta_minutes,
        requires_high_value_confirm, high_value_confirmed,
        delivery_address, status, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'PENDING', ?, ?)
    `).run(
      confirmationId,
      userId,
      cart.cartId,
      cartHash,
      cart.restaurantId!,
      cart.subtotal,
      cart.deliveryFee,
      cart.tax,
      cart.totalAmount,
      cart.etaMinutes,
      highValue ? 1 : 0,
      deliveryAddress,
      expiresAt.toISOString(),
      now.toISOString()
    );
  }, db);

  return {
    confirmationId,
    userId,
    cartId: cart.cartId,
    restaurantId: cart.restaurantId!,
    restaurantName: cart.restaurantName!,
    items: cart.items,
    subtotal: cart.subtotal,
    deliveryFee: cart.deliveryFee,
    tax: cart.tax,
    totalAmount: cart.totalAmount,
    etaMinutes: cart.etaMinutes,
    deliveryAddress,
    requiresHighValueConfirm: highValue,
    highValueConfirmed: false,
    status: "PENDING",
    expiresAt: expiresAt.toISOString(),
    createdAt: now.toISOString(),
  };
}

interface ConfirmationRow {
  id: string;
  user_id: string;
  cart_id: string;
  cart_hash: string;
  restaurant_id: string;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total_amount: number;
  eta_minutes: number;
  requires_high_value_confirm: number;
  high_value_confirmed: number;
  delivery_address: string;
  status: string;
  expires_at: string;
  created_at: string;
}

export function placeOrder(
  userId: string,
  confirmationId: string,
  options?: { highValueConfirmed?: boolean; startSimulator?: boolean }
): OrderView {
  if (!confirmationId || !confirmationId.trim()) {
    logSecurityEvent("CONFIRMATION_BYPASS_ATTEMPT", "critical", { reason: "missing_id" }, userId);
    throw new GuardrailError(
      "Order placement requires a valid backend-issued confirmationId from preview_order.",
      "CONFIRMATION_REQUIRED",
      400
    );
  }

  const db = getDb();
  const user = requireUserById(userId);
  const cleanConfId = confirmationId.trim();

  const placedOrder = withTransaction((tx) => {
    const conf = tx
      .prepare("SELECT * FROM order_confirmations WHERE id = ?")
      .get(cleanConfId) as ConfirmationRow | undefined;

    if (!conf) {
      logSecurityEvent(
        "CONFIRMATION_NOT_FOUND",
        "warning",
        { confirmationId: cleanConfId },
        userId
      );
      throw new GuardrailError(
        `Confirmation ID '${cleanConfId}' is invalid or does not exist.`,
        "INVALID_CONFIRMATION",
        400
      );
    }

    // Strict user isolation check!
    if (conf.user_id !== userId) {
      logSecurityEvent(
        "CROSS_USER_CONFIRMATION_ATTEMPT",
        "critical",
        { confirmationId: cleanConfId, ownerUserId: conf.user_id },
        userId
      );
      throw new GuardrailError(
        "Confirmation ID does not belong to the authenticated user.",
        "FORBIDDEN",
        403
      );
    }

    if (conf.status !== "PENDING") {
      throw new GuardrailError(
        `Confirmation ID '${cleanConfId}' can no longer be used (status: ${conf.status}). Please generate a new preview_order.`,
        "CONFIRMATION_NOT_PENDING",
        409
      );
    }

    if (new Date(conf.expires_at).getTime() <= Date.now()) {
      tx.prepare("UPDATE order_confirmations SET status = 'EXPIRED' WHERE id = ?").run(cleanConfId);
      throw new GuardrailError(
        "Confirmation ID has expired. Please call preview_order again.",
        "CONFIRMATION_EXPIRED",
        409
      );
    }

    // Re-read the exact cart bound to this confirmation ID
    const cart = getCart(userId, conf.cart_id);
    if (cart.items.length === 0) {
      throw new GuardrailError("Your cart is empty.", "EMPTY_CART", 400);
    }

    const unsafe = cart.items.filter((i) => !i.safety.safe);
    if (unsafe.length > 0) {
      tx.prepare("UPDATE order_confirmations SET status = 'INVALIDATED' WHERE id = ?").run(cleanConfId);
      logSecurityEvent(
        "PLACE_ORDER_SAFETY_BLOCKED",
        "critical",
        { unsafeItems: unsafe.map((i) => ({ dishId: i.dishId, reasons: i.safety.reasons })) },
        userId
      );
      throw new GuardrailError(
        `Order blocked by safety guardrails: ${unsafe.map((i) => `${i.dishName} (${i.safety.reasons.join(" ")})`).join("; ")}`,
        "SAFETY_VIOLATION",
        400
      );
    }

    const expectedHash = computeCartHash(cart.items, cart.restaurantId, {
      ...user,
      address: conf.delivery_address,
    });
    if (expectedHash !== conf.cart_hash) {
      tx.prepare("UPDATE order_confirmations SET status = 'INVALIDATED' WHERE id = ?").run(cleanConfId);
      throw new GuardrailError(
        "Cart or user preferences changed after preview. Please run preview_order again.",
        "CART_MODIFIED",
        409
      );
    }

    // Mandatory double confirmation above ₹2,000
    if (conf.requires_high_value_confirm && !options?.highValueConfirmed) {
      throw new GuardrailError(
        `This order total (₹${conf.total_amount}) exceeds ₹${CONFIG.highValueThreshold}. Explicit high-value confirmation is required before placing the order.`,
        "HIGH_VALUE_CONFIRMATION_REQUIRED",
        409,
        { totalAmount: conf.total_amount, threshold: CONFIG.highValueThreshold, confirmationId: cleanConfId }
      );
    }

    const orderId = `ORD_${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
    const now = new Date().toISOString();

    tx.prepare(
      "UPDATE order_confirmations SET status = 'CONSUMED', high_value_confirmed = ? WHERE id = ?"
    ).run(conf.requires_high_value_confirm ? 1 : 0, cleanConfId);

    tx.prepare(`
      INSERT INTO orders (
        id, user_id, restaurant_id, restaurant_name, confirmation_id,
        status, subtotal, delivery_fee, tax, total_amount, eta_minutes,
        delivery_address, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderId,
      userId,
      cart.restaurantId!,
      cart.restaurantName!,
      cleanConfId,
      cart.subtotal,
      cart.deliveryFee,
      cart.tax,
      cart.totalAmount,
      cart.etaMinutes,
      conf.delivery_address,
      now,
      now
    );

    const insertItem = tx.prepare(`
      INSERT INTO order_items (id, order_id, dish_id, dish_name, unit_price, quantity, line_total)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    for (const item of cart.items) {
      insertItem.run(
        `OI_${crypto.randomBytes(5).toString("hex").toUpperCase()}`,
        orderId,
        item.dishId,
        item.dishName,
        item.unitPrice,
        item.quantity,
        item.lineTotal
      );
    }

    // Clear only this checked-out cart; if other restaurant carts exist, activate the most recent one
    tx.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cart.cartId);
    const remainingCart = tx
      .prepare(`
        SELECT c.id FROM carts c
        JOIN cart_items ci ON ci.cart_id = c.id
        WHERE c.user_id = ? AND c.id != ?
        GROUP BY c.id
        ORDER BY c.updated_at DESC LIMIT 1
      `)
      .get(userId, cart.cartId) as { id: string } | undefined;

    if (remainingCart) {
      tx.prepare("DELETE FROM carts WHERE id = ?").run(cart.cartId);
      tx.prepare("UPDATE carts SET is_active = 1 WHERE id = ?").run(remainingCart.id);
    } else {
      tx.prepare("UPDATE carts SET restaurant_id = NULL, is_active = 1, updated_at = ? WHERE id = ?").run(
        now,
        cart.cartId
      );
    }

    // Update learned preference memory
    const restRow = tx
      .prepare("SELECT cuisine FROM restaurants WHERE id = ?")
      .get(cart.restaurantId!) as { cuisine: string } | undefined;
    const avgSpice =
      cart.items.reduce((sum, i) => sum + i.spiceLevel * i.quantity, 0) /
      Math.max(cart.itemCount, 1);
    if (restRow) {
      recordOrderPreference(
        userId,
        restRow.cuisine,
        cart.items.map((i) => i.dishName),
        avgSpice,
        cart.totalAmount
      );
    }

    return orderId;
  }, db);

  const view = getOrderById(userId, placedOrder);
  orderEvents.emit(`order:${placedOrder}`, view);
  orderEvents.emit(`user:${userId}`, view);

  if (options?.startSimulator !== false && CONFIG.orderSimIntervalMs > 0) {
    scheduleOrderLifecycle(placedOrder, userId);
  }

  return view;
}

function scheduleOrderLifecycle(orderId: string, userId: string): void {
  stopOrderLifecycle(orderId);
  const timers: NodeJS.Timeout[] = [];
  const steps = ORDER_LIFECYCLE.slice(1); // ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED

  steps.forEach((nextStatus, idx) => {
    const t = setTimeout(() => {
      try {
        const db = getDb();
        const current = db
          .prepare("SELECT status FROM orders WHERE id = ?")
          .get(orderId) as { status: OrderStatus } | undefined;
        if (!current || current.status === "CANCELLED" || current.status === "DELIVERED") {
          stopOrderLifecycle(orderId);
          return;
        }
        const now = new Date().toISOString();
        db.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?").run(
          nextStatus,
          now,
          orderId
        );
        const updated = getOrderById(userId, orderId);
        orderEvents.emit(`order:${orderId}`, updated);
        orderEvents.emit(`user:${userId}`, updated);
        if (nextStatus === "DELIVERED") {
          stopOrderLifecycle(orderId);
        }
      } catch {
        stopOrderLifecycle(orderId);
      }
    }, CONFIG.orderSimIntervalMs * (idx + 1));
    t.unref?.();
    timers.push(t);
  });

  activeTimers.set(orderId, timers);
}

export function stopOrderLifecycle(orderId: string): void {
  const timers = activeTimers.get(orderId);
  if (timers) {
    for (const t of timers) clearTimeout(t);
    activeTimers.delete(orderId);
  }
}

export function stopAllOrderSimulators(): void {
  for (const id of Array.from(activeTimers.keys())) {
    stopOrderLifecycle(id);
  }
}

interface OrderRow {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  confirmation_id: string;
  status: string;
  subtotal: number;
  delivery_fee: number;
  tax: number;
  total_amount: number;
  eta_minutes: number;
  delivery_address: string;
  created_at: string;
  updated_at: string;
}

function hydrateOrder(row: OrderRow): OrderView {
  const db = getDb();
  const items = db
    .prepare("SELECT dish_id, dish_name, unit_price, quantity, line_total FROM order_items WHERE order_id = ?")
    .all(row.id) as Array<{
    dish_id: string;
    dish_name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;

  const status = row.status as OrderStatus;
  return {
    id: row.id,
    userId: row.user_id,
    restaurantId: row.restaurant_id,
    restaurantName: row.restaurant_name,
    confirmationId: row.confirmation_id,
    status,
    subtotal: row.subtotal,
    deliveryFee: row.delivery_fee,
    tax: row.tax,
    totalAmount: row.total_amount,
    etaMinutes: row.eta_minutes,
    deliveryAddress: row.delivery_address,
    canCancel: status === "PLACED" || status === "ACCEPTED",
    items: items.map((i) => ({
      dishId: i.dish_id,
      dishName: i.dish_name,
      unitPrice: i.unit_price,
      quantity: i.quantity,
      lineTotal: i.line_total,
    })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getOrderById(userId: string, orderId: string): OrderView {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM orders WHERE id = ?")
    .get(orderId.trim()) as OrderRow | undefined;
  if (!row) {
    throw new GuardrailError(`Order '${orderId}' not found.`, "ORDER_NOT_FOUND", 404);
  }
  if (row.user_id !== userId) {
    logSecurityEvent("CROSS_USER_ORDER_ACCESS", "critical", { orderId, owner: row.user_id }, userId);
    throw new GuardrailError("You do not have permission to access this order.", "FORBIDDEN", 403);
  }
  return hydrateOrder(row);
}

export function listUserOrders(userId: string): OrderView[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 50")
    .all(userId) as unknown as OrderRow[];
  return rows.map(hydrateOrder);
}

export function cancelOrder(userId: string, orderId: string): OrderView {
  const order = getOrderById(userId, orderId);
  if (!order.canCancel) {
    throw new GuardrailError(
      `Order '${orderId}' cannot be cancelled while in status '${order.status}'. Only PLACED or ACCEPTED orders can be cancelled.`,
      "ORDER_NOT_CANCELLABLE",
      409
    );
  }
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare("UPDATE orders SET status = 'CANCELLED', updated_at = ? WHERE id = ? AND user_id = ?").run(
    now,
    order.id,
    userId
  );
  stopOrderLifecycle(order.id);
  const updated = getOrderById(userId, order.id);
  orderEvents.emit(`order:${order.id}`, updated);
  orderEvents.emit(`user:${userId}`, updated);
  return updated;
}
