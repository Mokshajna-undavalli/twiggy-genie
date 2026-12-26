import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../../.env") });

export const CONFIG = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || "development",
  jwtSecret: process.env.JWT_SECRET || "twiggy-genie-dev-secret-change-in-prod-2026",
  corsOrigin: process.env.CORS_ORIGIN || "http://localhost:5173",
  sqlitePath:
    process.env.SQLITE_PATH || path.resolve(__dirname, "../data/twiggy.db"),
  datasetDir:
    process.env.DATASET_DIR ||
    path.resolve(__dirname, "../../dataset/raw/twiggy_genie_v1"),
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-2.0-flash",
  orderSimIntervalMs: Number(process.env.ORDER_SIM_INTERVAL_MS || 12000),
  confirmationTtlMs: Number(process.env.CONFIRMATION_TTL_MS || 5 * 60 * 1000),
  highValueThreshold: 2000,
  deliveryFeeFlat: 30,
  freeDeliveryAbove: 499,
  taxRate: 0.05,
  avgSpeedKmH: 20,
  trafficMultiplier: 1.15,
  dispatchBufferMinutes: 3,
} as const;

export const CITY_CENTERS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.968, lng: 77.5871, defaultAddress: "MG Road, Indiranagar, Bengaluru" },
  Mumbai: { lat: 19.059, lng: 72.8782, defaultAddress: "Bandra West, Mumbai" },
  Delhi: { lat: 28.6225, lng: 77.2146, defaultAddress: "Connaught Place, New Delhi" },
  Hyderabad: { lat: 17.3892, lng: 78.4804, defaultAddress: "Jubilee Hills, Hyderabad" },
  Chennai: { lat: 13.0689, lng: 80.2747, defaultAddress: "T. Nagar, Chennai" },
  Pune: { lat: 18.5116, lng: 73.8745, defaultAddress: "Koregaon Park, Pune" },
};

export function resolveCityCoords(city: string): { lat: number; lng: number; defaultAddress: string } {
  const key = Object.keys(CITY_CENTERS).find(
    (c) => c.toLowerCase() === city.trim().toLowerCase()
  );
  return key
    ? CITY_CENTERS[key]
    : CITY_CENTERS.Bengaluru;
}

export function normalizeCityName(city: string): string {
  const key = Object.keys(CITY_CENTERS).find(
    (c) => c.toLowerCase() === city.trim().toLowerCase()
  );
  return key ?? city.trim();
}
