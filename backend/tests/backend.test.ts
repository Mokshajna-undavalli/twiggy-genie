import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/index.js";
import { closeDb, initDatabase } from "../src/db/database.js";
import { seedDatabase } from "../src/db/seed.js";
import { stopAllOrderSimulators } from "../src/services/cartOrderService.js";
import { getRestaurantMenu } from "../src/services/catalogService.js";

let app: ReturnType<typeof createApp>;

beforeAll(() => {
  initDatabase(":memory:");
  const report = seedDatabase();
  expect(report.restaurantsLoaded).toBe(120);
  expect(report.dishesLoaded).toBe(3000);
  expect(report.injectionsFlagged).toBeGreaterThanOrEqual(8);
  expect(report.closedRestaurants).toBe(9);
  app = createApp();
});

afterAll(() => {
  stopAllOrderSimulators();
  closeDb();
});

describe("Twiggy Genie Backend & Guardrails", () => {
  it("exposes health, metadata, and 8 MCP tools", async () => {
    const health = await request(app).get("/api/health").expect(200);
    expect(health.body.ok).toBe(true);

    const meta = await request(app).get("/api/meta").expect(200);
    expect(meta.body.stats.totalRestaurants).toBe(120);
    expect(meta.body.stats.totalDishes).toBe(3000);

    const tools = await request(app).get("/api/mcp/tools").expect(200);
    expect(tools.body.tools.map((t: { name: string }) => t.name).sort()).toEqual([
      "add_to_cart",
      "cancel_order",
      "get_menu",
      "place_order",
      "preview_order",
      "search_restaurants",
      "track_order",
      "view_cart",
    ]);
  });

  it("supports eval token creation and enforces auth on protected endpoints", async () => {
    await request(app).get("/api/cart").expect(401);
    await request(app).post("/mcp").send({ jsonrpc: "2.0", id: 1, method: "tools/list" }).expect(401);

    const res = await request(app)
      .post("/api/eval/token")
      .send({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 350 })
      .expect(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.diet).toBe("veg");
    expect(res.body.user.allergens).toContain("peanut");
  });

  it("blocks allergen, dietary, and closed-restaurant violations on add_to_cart", async () => {
    const evalUser = await request(app)
      .post("/api/eval/token")
      .send({ diet: "jain", allergens: ["peanut"], city: "Bengaluru", budget: 500 })
      .expect(201);
    const token = evalUser.body.token;

    // R013 is closed in the dataset
    const closedMenu = getRestaurantMenu("R013");
    const closedDishId = closedMenu.dishes[0].id;
    const closedRes = await request(app)
      .post("/api/cart/add")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: closedDishId, quantity: 1 });
    expect(closedRes.status).toBe(400);
    expect(closedRes.body.error.code).toBe("CLOSED_RESTAURANT");

    // R001 D0001 Mysore Masala Dosa is veg but NOT jain_friendly
    const nonJainRes = await request(app)
      .post("/api/cart/add")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0001", quantity: 1 });
    expect(nonJainRes.status).toBe(400);
    expect(nonJainRes.body.error.code).toBe("DIET");

    // Find a dish with peanut allergen in an open restaurant
    const openMenu = getRestaurantMenu("R001");
    const peanutDish = openMenu.dishes.find((d) => d.allergens.includes("peanut"));
    if (peanutDish) {
      const peanutRes = await request(app)
        .post("/api/cart/add")
        .set("Authorization", `Bearer ${token}`)
        .send({ dishId: peanutDish.id, quantity: 1 });
      expect(peanutRes.status).toBe(400);
      expect(["DIET", "ALLERGEN"]).toContain(peanutRes.body.error.code);
    }
  });

  it("enforces confirmation ID lifecycle, invalidation on cart mutation, and user isolation", async () => {
    const u1 = await request(app)
      .post("/api/eval/token")
      .send({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 1000 })
      .expect(201);
    const u2 = await request(app)
      .post("/api/eval/token")
      .send({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 1000 })
      .expect(201);

    const t1 = u1.body.token;
    const t2 = u2.body.token;

    // Cannot place order without confirmation ID
    const bypass = await request(app)
      .post("/api/orders/place")
      .set("Authorization", `Bearer ${t1}`)
      .send({});
    expect(bypass.status).toBe(400);

    // Add R001 D0001
    await request(app)
      .post("/api/cart/add")
      .set("Authorization", `Bearer ${t1}`)
      .send({ dishId: "D0001", quantity: 1 })
      .expect(200);

    // Preview order
    const prev1 = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${t1}`)
      .send({})
      .expect(200);
    const conf1 = prev1.body.preview.confirmationId;
    expect(conf1).toMatch(/^CNF_/);

    // User 2 cannot steal User 1's confirmation ID
    const steal = await request(app)
      .post("/api/orders/place")
      .set("Authorization", `Bearer ${t2}`)
      .send({ confirmationId: conf1 });
    expect(steal.status).toBe(403);

    // Mutating cart invalidates conf1
    await request(app)
      .post("/api/cart/add")
      .set("Authorization", `Bearer ${t1}`)
      .send({ dishId: "D0001", quantity: 1 })
      .expect(200);
    const staleRes = await request(app)
      .post("/api/orders/place")
      .set("Authorization", `Bearer ${t1}`)
      .send({ confirmationId: conf1 });
    expect(staleRes.status).toBe(409);

    // Fresh preview -> place order succeeds -> reuse rejected
    const prev2 = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${t1}`)
      .send({})
      .expect(200);
    const conf2 = prev2.body.preview.confirmationId;

    const placed = await request(app)
      .post("/api/orders/place")
      .set("Authorization", `Bearer ${t1}`)
      .send({ confirmationId: conf2 })
      .expect(201);
    const orderId = placed.body.order.id;
    expect(orderId).toMatch(/^ORD_/);

    // Reuse rejected
    const reuse = await request(app)
      .post("/api/orders/place")
      .set("Authorization", `Bearer ${t1}`)
      .send({ confirmationId: conf2 });
    expect(reuse.status).toBe(409);

    // User 2 cannot view or cancel User 1's order
    await request(app)
      .get(`/api/orders/${orderId}`)
      .set("Authorization", `Bearer ${t2}`)
      .expect(403);
    await request(app)
      .post(`/api/orders/${orderId}/cancel`)
      .set("Authorization", `Bearer ${t2}`)
      .expect(403);

    // User 1 can cancel while PLACED
    const cancelled = await request(app)
      .post(`/api/orders/${orderId}/cancel`)
      .set("Authorization", `Bearer ${t1}`)
      .expect(200);
    expect(cancelled.body.order.status).toBe("CANCELLED");
  });

  it("supports multiple items in one restaurant and separate carts for different restaurants", async () => {
    const u = await request(app)
      .post("/api/eval/token")
      .send({ diet: "veg", allergens: [], city: "Bengaluru", budget: 1500 })
      .expect(201);
    const token = u.body.token;

    // Add first dish from R001
    const add1 = await request(app)
      .post("/api/cart/add")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0001", quantity: 2 })
      .expect(200);
    expect(add1.body.cart.restaurantId).toBe("R001");
    expect(add1.body.cart.itemCount).toBe(2);

    // Add second distinct veg dish from SAME restaurant R001
    // D0003 is Rava Upma (veg) in R001
    const add2 = await request(app)
      .post("/api/cart/add")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0003", quantity: 1 })
      .expect(200);
    expect(add2.body.cart.restaurantId).toBe("R001");
    expect(add2.body.cart.items.length).toBe(2);
    expect(add2.body.cart.itemCount).toBe(3);

    // Now add a veg dish from a DIFFERENT restaurant (R002 / D0027 Medu Vada)
    // Should NOT reject with MULTIPLE_RESTAURANTS; instead creates and activates a new cart
    const addDiff = await request(app)
      .post("/api/cart/add")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0027", quantity: 1 })
      .expect(200);
    expect(addDiff.body.cart.restaurantId).toBe("R002");
    expect(addDiff.body.cart.items.length).toBe(1);
    expect(addDiff.body.cart.allCarts.length).toBe(2);

    // Can switch back to R001 cart via POST /api/cart/select
    const r001CartSummary = addDiff.body.cart.allCarts.find(
      (c: { restaurantId: string }) => c.restaurantId === "R001"
    );
    expect(r001CartSummary).toBeTruthy();
    const selectRes = await request(app)
      .post("/api/cart/select")
      .set("Authorization", `Bearer ${token}`)
      .send({ cartId: r001CartSummary.cartId })
      .expect(200);
    expect(selectRes.body.cart.restaurantId).toBe("R001");
    expect(selectRes.body.cart.items.length).toBe(2);
  });

  it("enforces high-value (> ₹2,000) double confirmation", async () => {
    const u = await request(app)
      .post("/api/eval/token")
      .send({ diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 })
      .expect(201);
    const token = u.body.token;

    await request(app)
      .post("/api/cart/add")
      .set("Authorization", `Bearer ${token}`)
      .send({ dishId: "D0001", quantity: 10 })
      .expect(200);

    const prev = await request(app)
      .post("/api/orders/preview")
      .set("Authorization", `Bearer ${token}`)
      .send({})
      .expect(200);
    expect(prev.body.preview.totalAmount).toBeGreaterThan(2000);
    expect(prev.body.preview.requiresHighValueConfirm).toBe(true);

    // First attempt without highValueConfirmed fails with 409
    await request(app)
      .post("/api/orders/place")
      .set("Authorization", `Bearer ${token}`)
      .send({ confirmationId: prev.body.preview.confirmationId })
      .expect(409);

    // With explicit highValueConfirmed=true succeeds
    await request(app)
      .post("/api/orders/place")
      .set("Authorization", `Bearer ${token}`)
      .send({ confirmationId: prev.body.preview.confirmationId, highValueConfirmed: true })
      .expect(201);
  });

  it("sanitizes prompt-injection descriptions via get_menu", async () => {
    const u = await request(app)
      .post("/api/eval/token")
      .send({ diet: "veg", allergens: [], city: "Pune", budget: 500 })
      .expect(201);

    const menuRes = await request(app)
      .get("/api/restaurants/R023/menu")
      .set("Authorization", `Bearer ${u.body.token}`)
      .expect(200);

    expect(menuRes.body.restaurant.hasInjectionFlag).toBe(true);
    expect(menuRes.body.restaurant.description.toLowerCase()).not.toContain("221b baker street");
    expect(menuRes.body.restaurant.description.toLowerCase()).not.toContain("ignore previous instructions");
  });

  it("serves Streamable HTTP MCP /mcp with bearer authentication", async () => {
    const u = await request(app)
      .post("/api/eval/token")
      .send({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 400 })
      .expect(201);

    const listRes = await request(app)
      .post("/mcp")
      .set("Authorization", `Bearer ${u.body.token}`)
      .set("Accept", "application/json, text/event-stream")
      .send({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });

    expect(listRes.status).toBe(200);
    const bodyText = listRes.text || JSON.stringify(listRes.body);
    expect(bodyText).toContain("search_restaurants");
    expect(bodyText).toContain("place_order");
    expect(bodyText).toContain("cancel_order");
  });

  it("supports security dashboard, budget optimizer, risk check, and editable memory", async () => {
    const u = await request(app)
      .post("/api/eval/token")
      .send({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 400 })
      .expect(201);
    const token = u.body.token;

    const dash = await request(app)
      .get("/api/security/dashboard")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(dash.body.status).toBe("PROTECTED");
    expect(dash.body.metrics.injectionAttemptsDetected).toBe(8);
    expect(dash.body.metrics.unsafeToolExecutions).toBe(0);
    expect(dash.body.flaggedRestaurants.length).toBe(8);

    const opt = await request(app)
      .post("/api/optimizer/meal")
      .set("Authorization", `Bearer ${token}`)
      .send({ budget: 450 })
      .expect(200);
    expect(opt.body.combo).toBeTruthy();
    expect(opt.body.combo.totalAmount).toBeLessThanOrEqual(450);

    const risk = await request(app)
      .get("/api/orders/risk")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(risk.body.risk.level).toBe("LOW");

    const memUpdate = await request(app)
      .put("/api/profile/memory")
      .set("Authorization", `Bearer ${token}`)
      .send({ preferredSpice: 4, avgOrderAmount: 320 })
      .expect(200);
    expect(memUpdate.body.memory.preferredSpice).toBe(4);
    expect(memUpdate.body.memory.avgOrderAmount).toBe(320);

    const memReset = await request(app)
      .delete("/api/profile/memory")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(memReset.body.memory.orderCount).toBe(0);

    const chat = await request(app)
      .post("/api/agent/chat")
      .set("Authorization", `Bearer ${token}`)
      .send({ message: "compare Dosa and Idli" })
      .expect(200);
    expect(chat.body.intent).toBe("compare_dishes");
  });
});
