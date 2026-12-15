import { prisma } from "@/src/lib/prisma";

/**
 * Who may use this app, and from where.
 *
 * Normally both are per-employee switches (`employees.mobile_attendance` /
 * `radius_free`). Tier 5 — corporate Managers/Heads — gets both unconditionally: they work
 * across outlets rather than at one, so a geofence tied to a single office would reject
 * every tap they make.
 *
 * Derived on every request, never stored, so moving out of a tier-5 position removes the
 * access by itself.
 *
 * hris-service holds the same rule in `App\Support\MobileAttendance` (it drives what the
 * employee list shows). THE TWO MUST BE CHANGED TOGETHER — if they disagree, admin-web
 * shows an access this app refuses, or the reverse.
 */
const ALWAYS_ALLOWED_TIERS = [5];

/**
 * Salary tier for a position code, or null when the position is unmapped.
 *
 * Keyed on `position_code` alone, matching hris-service's `Tier::resolveCode`: positions
 * are globally unique across tiers there, and `tier_positions.position_code` is unique.
 */
export async function tierOfPosition(positionCode: string | null): Promise<number | null> {
  if (!positionCode) return null;

  const row = await prisma.tier_positions.findFirst({
    where: { position_code: positionCode },
    select: { tiers: { select: { tier_code: true } } },
  });

  return row?.tiers?.tier_code ?? null;
}

/**
 * Tiers allowed to punch in and out repeatedly within one day.
 *
 * Everyone else gets one pair: one check-in, one check-out. Tier 5 works across outlets and
 * genuinely leaves and returns several times a day, so each trip has to be recordable —
 * otherwise the second departure silently overwrites nothing and the day reads as one long
 * shift. hris-service's AttendanceCalculator already pairs punches, so extra pairs are data
 * it understands, not something new.
 */
const MULTI_PUNCH_TIERS = [5];

export function tierAllowsMultiPunch(tierCode: number | null): boolean {
  return tierCode !== null && MULTI_PUNCH_TIERS.includes(tierCode);
}

export function tierIsAlwaysAllowed(tierCode: number | null): boolean {
  return tierCode !== null && ALWAYS_ALLOWED_TIERS.includes(tierCode);
}

/**
 * Resolve both permissions for one employee in a single tier lookup.
 *
 * `mobileAttendance` false AND not a tier-5 position → the app must refuse entirely.
 * `radiusFree` decides whether the geofence applies.
 */
export async function mobileAccessFor(employee: {
  mobile_attendance: boolean | null;
  radius_free: boolean | null;
  positions: { code: string } | null;
}): Promise<{ allowed: boolean; anywhere: boolean; multiPunch: boolean; tierCode: number | null }> {
  const tierCode = await tierOfPosition(employee.positions?.code ?? null);
  const always = tierIsAlwaysAllowed(tierCode);

  return {
    allowed: Boolean(employee.mobile_attendance) || always,
    anywhere: Boolean(employee.radius_free) || always,
    multiPunch: tierAllowsMultiPunch(tierCode),
    tierCode,
  };
}
