import { prisma } from "@/src/lib/prisma";
import { getDistanceFromLatLonInMeters } from "@/src/utils/location";

/**
 * Office geofence. Ported from the Mongo version: the radius came from
 * `configs.Radius`, now `settings.radius`; the office coordinates came from
 * `companies` with LocationShow, now `companies.location_show`.
 */

/** Radius in metres. Falls back to 1000 like the legacy route did. */
async function radiusMeters(): Promise<number> {
  const row = await prisma.settings.findFirst({
    where: { key: "radius", company_code: null },
    select: { value: true },
  });
  const raw = row?.value;
  const n =
    typeof raw === "string"
      ? Number(raw)
      : typeof raw === "number"
        ? raw
        : Number((raw as Record<string, unknown> | null)?.meters ?? NaN);
  return Number.isFinite(n) && n > 0 ? n : 1000;
}

export type LocationMatch = {
  locationName: string | null;
  /** metres to the closest shown office, null when none has coordinates */
  distance: number | null;
  inside: boolean;
};

/**
 * Closest office to the given point and whether it is within the radius.
 *
 * Returns the nearest office even when outside, so callers can label a
 * radius-free employee's tap with where they actually were.
 */
export async function matchLocation(lat: number, lng: number): Promise<LocationMatch> {
  const companies = await prisma.companies.findMany({
    where: { location_show: true, latitude: { not: null }, longitude: { not: null } },
    select: { location_name: true, latitude: true, longitude: true },
  });

  let nearestName: string | null = null;
  let nearest: number | null = null;

  for (const c of companies) {
    const d = getDistanceFromLatLonInMeters(lat, lng, Number(c.latitude), Number(c.longitude));
    if (nearest === null || d < nearest) {
      nearest = d;
      nearestName = c.location_name;
    }
  }

  const radius = await radiusMeters();
  return {
    locationName: nearestName,
    distance: nearest,
    inside: nearest !== null && nearest <= radius,
  };
}
