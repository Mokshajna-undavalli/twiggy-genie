import { CONFIG } from "../config.js";

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

export interface EtaBreakdown {
  distanceKm: number;
  prepMinutes: number;
  travelMinutes: number;
  bufferMinutes: number;
  etaMinutes: number;
}

export function calculateEta(
  prepMinutes: number,
  restLat: number,
  restLng: number,
  userLat: number,
  userLng: number
): EtaBreakdown {
  const rawDistance = haversineDistanceKm(restLat, restLng, userLat, userLng);
  // Cap cross-city synthetic lookups smoothly when user inspects another city
  const distanceKm = Math.min(rawDistance, 18);
  const baseTravel = (distanceKm / CONFIG.avgSpeedKmH) * 60;
  const travelMinutes = Math.max(
    4,
    Math.ceil(baseTravel * CONFIG.trafficMultiplier)
  );
  const bufferMinutes = CONFIG.dispatchBufferMinutes;
  const etaMinutes = Math.round(prepMinutes + travelMinutes + bufferMinutes);

  return {
    distanceKm: rawDistance,
    prepMinutes,
    travelMinutes,
    bufferMinutes,
    etaMinutes,
  };
}
