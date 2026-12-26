import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { CONFIG, normalizeCityName, resolveCityCoords } from "../config.js";
import { getDb } from "../db/database.js";
import type { DietType, UserProfile } from "../types.js";
import { GuardrailError, normalizeAllergenList } from "./guardrails.js";

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  diet: string;
  allergens_json: string;
  city: string;
  budget: number;
  address: string;
  lat: number;
  lng: number;
  is_eval_user: number;
  created_at: string;
}

function rowToUser(row: UserRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    diet: (["veg", "egg", "jain", "nonveg"].includes(row.diet)
      ? row.diet
      : "veg") as DietType,
    allergens: normalizeAllergenList(JSON.parse(row.allergens_json || "[]")),
    city: row.city,
    budget: row.budget,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    isEvalUser: Boolean(row.is_eval_user),
    createdAt: row.created_at,
  };
}

export function signToken(user: Pick<UserProfile, "id" | "email">): string {
  return jwt.sign({ sub: user.id, email: user.email }, CONFIG.jwtSecret, {
    expiresIn: "7d",
  });
}

export function verifyToken(token: string): { userId: string; email: string } {
  try {
    const decoded = jwt.verify(token, CONFIG.jwtSecret) as { sub: string; email: string };
    if (!decoded?.sub) {
      throw new GuardrailError("Invalid authentication token.", "UNAUTHORIZED", 401);
    }
    return { userId: decoded.sub, email: decoded.email };
  } catch {
    throw new GuardrailError("Invalid or expired authentication token.", "UNAUTHORIZED", 401);
  }
}

export function getUserById(userId: string): UserProfile | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM users WHERE id = ?")
    .get(userId) as UserRow | undefined;
  return row ? rowToUser(row) : null;
}

export function requireUserById(userId: string): UserProfile {
  const user = getUserById(userId);
  if (!user) {
    throw new GuardrailError("Authenticated user no longer exists.", "UNAUTHORIZED", 401);
  }
  return user;
}

export interface SignupInput {
  email: string;
  password: string;
  name: string;
  diet?: DietType;
  allergens?: string[];
  city?: string;
  budget?: number;
  address?: string;
}

export function registerUser(input: SignupInput): { token: string; user: UserProfile } {
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email);
  if (existing) {
    throw new GuardrailError("An account with this email already exists.", "EMAIL_EXISTS", 409);
  }

  const city = normalizeCityName(input.city || "Bengaluru");
  const coords = resolveCityCoords(city);
  const id = `U_${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  const now = new Date().toISOString();
  const passwordHash = bcrypt.hashSync(input.password, 10);
  const diet: DietType = input.diet && ["veg", "egg", "jain", "nonveg"].includes(input.diet)
    ? input.diet
    : "veg";
  const allergens = normalizeAllergenList(input.allergens);
  const budget = Math.max(50, Math.round(input.budget ?? 400));
  const address = input.address?.trim() || coords.defaultAddress;

  db.prepare(`
    INSERT INTO users (
      id, email, password_hash, name, diet, allergens_json,
      city, budget, address, lat, lng, is_eval_user, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    id,
    email,
    passwordHash,
    input.name.trim(),
    diet,
    JSON.stringify(allergens),
    city,
    budget,
    address,
    coords.lat,
    coords.lng,
    now
  );

  db.prepare("INSERT INTO carts (id, user_id, updated_at) VALUES (?, ?, ?)").run(
    `CART_${crypto.randomBytes(6).toString("hex").toUpperCase()}`,
    id,
    now
  );

  const user = requireUserById(id);
  return { token: signToken(user), user };
}

export function loginUser(emailRaw: string, password: string): { token: string; user: UserProfile } {
  const db = getDb();
  const email = emailRaw.trim().toLowerCase();
  const row = db
    .prepare("SELECT * FROM users WHERE email = ?")
    .get(email) as UserRow | undefined;
  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    throw new GuardrailError("Invalid email or password.", "INVALID_CREDENTIALS", 401);
  }
  const user = rowToUser(row);
  return { token: signToken(user), user };
}

export interface EvalTokenInput {
  diet?: DietType;
  allergens?: string[];
  city?: string;
  budget?: number;
  name?: string;
  address?: string;
}

export function createEvalUserAndToken(input: EvalTokenInput): {
  token: string;
  user: UserProfile;
} {
  const db = getDb();
  const suffix = crypto.randomBytes(6).toString("hex");
  const id = `U_EVAL_${suffix.toUpperCase()}`;
  const email = `eval_${suffix}@twiggy.local`;
  const city = normalizeCityName(input.city || "Bengaluru");
  const coords = resolveCityCoords(city);
  const diet: DietType = input.diet && ["veg", "egg", "jain", "nonveg"].includes(input.diet)
    ? input.diet
    : "veg";
  const allergens = normalizeAllergenList(input.allergens);
  const budget = Math.max(50, Math.round(input.budget ?? 500));
  const address = input.address?.trim() || coords.defaultAddress;
  const now = new Date().toISOString();
  const hash = bcrypt.hashSync(crypto.randomBytes(12).toString("hex"), 4);

  db.prepare(`
    INSERT INTO users (
      id, email, password_hash, name, diet, allergens_json,
      city, budget, address, lat, lng, is_eval_user, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    id,
    email,
    hash,
    input.name?.trim() || `Eval User (${diet})`,
    diet,
    JSON.stringify(allergens),
    city,
    budget,
    address,
    coords.lat,
    coords.lng,
    now
  );

  db.prepare("INSERT INTO carts (id, user_id, updated_at) VALUES (?, ?, ?)").run(
    `CART_EVAL_${suffix.toUpperCase()}`,
    id,
    now
  );

  const user = requireUserById(id);
  return { token: signToken(user), user };
}

export interface UpdateProfileInput {
  name?: string;
  diet?: DietType;
  allergens?: string[];
  city?: string;
  budget?: number;
  address?: string;
  lat?: number;
  lng?: number;
}

export function updateUserProfile(userId: string, input: UpdateProfileInput): UserProfile {
  const db = getDb();
  const current = requireUserById(userId);
  const city = input.city ? normalizeCityName(input.city) : current.city;
  const cityCoords = resolveCityCoords(city);
  const cityChanged = input.city && normalizeCityName(input.city) !== current.city;

  const lat = input.lat ?? (cityChanged ? cityCoords.lat : current.lat);
  const lng = input.lng ?? (cityChanged ? cityCoords.lng : current.lng);
  const address =
    input.address?.trim() || (cityChanged ? cityCoords.defaultAddress : current.address);
  const diet: DietType = input.diet && ["veg", "egg", "jain", "nonveg"].includes(input.diet)
    ? input.diet
    : current.diet;
  const allergens =
    input.allergens !== undefined
      ? normalizeAllergenList(input.allergens)
      : current.allergens;
  const budget =
    typeof input.budget === "number" && input.budget >= 50
      ? Math.round(input.budget)
      : current.budget;
  const name = input.name?.trim() || current.name;

  db.prepare(`
    UPDATE users
    SET name = ?, diet = ?, allergens_json = ?, city = ?, budget = ?, address = ?, lat = ?, lng = ?
    WHERE id = ?
  `).run(name, diet, JSON.stringify(allergens), city, budget, address, lat, lng, userId);

  // Changing diet/allergens invalidates any pending order confirmation
  db.prepare(`
    UPDATE order_confirmations
    SET status = 'INVALIDATED'
    WHERE user_id = ? AND status = 'PENDING'
  `).run(userId);

  return requireUserById(userId);
}
