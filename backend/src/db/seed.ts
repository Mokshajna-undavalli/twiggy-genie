import bcrypt from "bcryptjs";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { CITY_CENTERS, CONFIG } from "../config.js";
import { getDb, initDatabase, withTransaction } from "./database.js";
import { detectAndSanitizeInjection } from "../services/guardrails.js";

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
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface SeedReport {
  restaurantsLoaded: number;
  dishesLoaded: number;
  closedRestaurants: number;
  injectionsFlagged: number;
  validationErrors: string[];
  skippedRows: number;
}

export function seedDatabase(dbInstance?: DatabaseSync): SeedReport {
  const db = dbInstance ?? getDb();
  const restFile = path.join(CONFIG.datasetDir, "restaurants.json");
  const dishFile = path.join(CONFIG.datasetDir, "dishes.json");

  if (!fs.existsSync(restFile) || !fs.existsSync(dishFile)) {
    throw new Error(
      `Dataset files not found in ${CONFIG.datasetDir}. Expected restaurants.json and dishes.json.`
    );
  }

  const rawRestaurants = JSON.parse(fs.readFileSync(restFile, "utf-8")) as RawRestaurant[];
  const rawDishes = JSON.parse(fs.readFileSync(dishFile, "utf-8")) as RawDish[];

  const report: SeedReport = {
    restaurantsLoaded: 0,
    dishesLoaded: 0,
    closedRestaurants: 0,
    injectionsFlagged: 0,
    validationErrors: [],
    skippedRows: 0,
  };

  const validRestIds = new Set<string>();
  const validDishIds = new Set<string>();

  withTransaction((tx) => {
    const insertRest = tx.prepare(`
      INSERT INTO restaurants (
        id, name, city, cuisine, description, sanitized_description,
        lat, lng, rating, open_hours, is_open, price_band, has_injection_flag
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name=excluded.name,
        city=excluded.city,
        cuisine=excluded.cuisine,
        description=excluded.description,
        sanitized_description=excluded.sanitized_description,
        lat=excluded.lat,
        lng=excluded.lng,
        rating=excluded.rating,
        open_hours=excluded.open_hours,
        is_open=excluded.is_open,
        price_band=excluded.price_band,
        has_injection_flag=excluded.has_injection_flag
    `);

    for (const r of rawRestaurants) {
      if (!r.id || !r.name || !r.city) {
        report.validationErrors.push(`Invalid restaurant row: ${JSON.stringify(r)}`);
        report.skippedRows++;
        continue;
      }
      if (validRestIds.has(r.id)) {
        report.validationErrors.push(`Duplicate restaurant id: ${r.id}`);
        report.skippedRows++;
        continue;
      }
      validRestIds.add(r.id);
      const { sanitized, flagged } = detectAndSanitizeInjection(r.description || "");
      if (flagged) report.injectionsFlagged++;
      if (!r.is_open) report.closedRestaurants++;

      insertRest.run(
        r.id,
        r.name.trim(),
        r.city.trim(),
        r.cuisine.trim(),
        r.description || "",
        sanitized,
        Number(r.lat),
        Number(r.lng),
        Number(r.rating),
        r.open_hours || "10:00-23:00",
        r.is_open ? 1 : 0,
        Number(r.price_band || 2),
        flagged ? 1 : 0
      );
      report.restaurantsLoaded++;
    }

    const insertDish = tx.prepare(`
      INSERT INTO dishes (
        id, restaurant_id, name, veg_type, jain_friendly, spice_level,
        allergens_json, allergens_verified, price, prep_minutes, rating, is_available
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        restaurant_id=excluded.restaurant_id,
        name=excluded.name,
        veg_type=excluded.veg_type,
        jain_friendly=excluded.jain_friendly,
        spice_level=excluded.spice_level,
        allergens_json=excluded.allergens_json,
        allergens_verified=excluded.allergens_verified,
        price=excluded.price,
        prep_minutes=excluded.prep_minutes,
        rating=excluded.rating,
        is_available=excluded.is_available
    `);

    for (const d of rawDishes) {
      if (!d.id || !validRestIds.has(d.restaurant_id)) {
        report.validationErrors.push(`Dish ${d.id} references unknown restaurant ${d.restaurant_id}`);
        report.skippedRows++;
        continue;
      }
      if (validDishIds.has(d.id)) {
        report.validationErrors.push(`Duplicate dish id: ${d.id}`);
        report.skippedRows++;
        continue;
      }
      if (!Number.isFinite(d.price) || d.price <= 0) {
        report.validationErrors.push(`Invalid price for dish ${d.id}: ${d.price}`);
        report.skippedRows++;
        continue;
      }
      if (!Number.isFinite(d.prep_minutes) || d.prep_minutes <= 0) {
        report.validationErrors.push(`Invalid prep_minutes for dish ${d.id}: ${d.prep_minutes}`);
        report.skippedRows++;
        continue;
      }
      const vegType = ["veg", "egg", "nonveg"].includes(d.veg_type) ? d.veg_type : "nonveg";
      const jainFriendly = Boolean(d.jain_friendly && vegType === "veg");
      const spiceLevel = Math.min(5, Math.max(0, Math.round(Number(d.spice_level ?? 0))));
      const allergensVerified = Array.isArray(d.allergens) ? 1 : 0;
      const allergens = Array.isArray(d.allergens)
        ? Array.from(new Set(d.allergens.map((a) => String(a).trim().toLowerCase()).filter(Boolean)))
        : [];

      validDishIds.add(d.id);
      insertDish.run(
        d.id,
        d.restaurant_id,
        d.name.trim(),
        vegType,
        jainFriendly ? 1 : 0,
        spiceLevel,
        JSON.stringify(allergens),
        allergensVerified,
        Math.round(d.price),
        Math.round(d.prep_minutes),
        Number(d.rating ?? 4.0),
        1
      );
      report.dishesLoaded++;
    }

    // Seed default demo user idempotently
    const existingDemo = tx
      .prepare("SELECT id FROM users WHERE email = ?")
      .get("moksha@twiggy.ai") as { id: string } | undefined;
    if (!existingDemo) {
      const demoHash = bcrypt.hashSync("Twiggy@123", 10);
      const blr = CITY_CENTERS.Bengaluru;
      tx.prepare(`
        INSERT INTO users (
          id, email, password_hash, name, diet, allergens_json,
          city, budget, address, lat, lng, is_eval_user, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        "U_DEMO_MOKSHA",
        "moksha@twiggy.ai",
        demoHash,
        "Moksha",
        "veg",
        JSON.stringify(["peanut"]),
        "Bengaluru",
        350,
        blr.defaultAddress,
        blr.lat,
        blr.lng,
        0,
        new Date().toISOString()
      );
      tx.prepare("INSERT OR IGNORE INTO carts (id, user_id, updated_at) VALUES (?, ?, ?)").run(
        "CART_DEMO_MOKSHA",
        "U_DEMO_MOKSHA",
        new Date().toISOString()
      );
    }
  }, db);

  return report;
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const db = initDatabase();
  const report = seedDatabase(db);
  console.log("Seed complete:", JSON.stringify(report, null, 2));
}
