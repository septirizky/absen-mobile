import { randomUUID } from "crypto";
import { prisma } from "@/src/lib/prisma";
import { dbNow, localDateISO, periodOf, toWallClock } from "@/src/lib/walltime";

/**
 * Record one tap in `checkinout` — the same table the ATD fingerprint machine
 * writes to. The app is a fingerprint machine in software.
 *
 * `mysql_id = null` marks the tap as app-originated. That matters twice over:
 * `hris:sync-atd` derives its watermark from `max(mysql_id)`, and SQL `max()`
 * ignores NULL, so app taps can never make the sync skip real machine punches;
 * and the same command sweeps null-id taps to promote them into `attendances`.
 *
 * We never write `attendances` from here. That table is derived, and computing it
 * requires a resolved shift plus the late/break/next-day rules that live in
 * hris-service. Writing it directly would reintroduce exactly the rows payroll
 * cannot interpret.
 */
export async function recordPunch(params: {
  nip: string;
  employeeId: string;
  companyCode: string | null;
  locationName: string | null;
  lat: number;
  lng: number;
  /**
   * When the tap happened, as a LOCAL Date. Defaults to now.
   *
   * The retroactive check-out passes a past instant so the punch lands on the day it
   * closes. It must not default to now: a tap stamped today would become TODAY's first
   * punch, leaving yesterday open and corrupting today at the same time.
   */
  at?: Date;
  /** Extra provenance merged into `raw`, e.g. why a past timestamp was used. */
  raw?: Record<string, unknown>;
}) {
  const when = params.at ?? new Date();
  const dateISO = localDateISO(when);
  const checkTime = toWallClock(when);
  // `created_at`/`updated_at` are always NOW even for a back-dated tap: `hris:sync-atd`
  // compares `attendances.updated_at` against `checkinout.created_at` to decide which
  // days to recompute, so stamping them in the past would leave the day unrebuilt and
  // the check-out uncounted — the exact failure this whole flow exists to fix.
  const writtenAt = dbNow();

  return prisma.checkinout.upsert({
    // (nip, check_time) is unique, so a double submit in the same second is the
    // same tap rather than a duplicate.
    where: {
      nip_check_time: { nip: params.nip, check_time: checkTime },
    },
    update: {},
    create: {
      id: randomUUID(),
      nip: params.nip,
      check_time: checkTime,
      mysql_id: null,
      check_location: params.locationName,
      check_location_lat: params.lat,
      check_location_lng: params.lng,
      company_code: params.companyCode,
      period: periodOf(dateISO),
      raw: { source: "absensi-app", employee_id: params.employeeId, ...(params.raw ?? {}) },
      // Wall clock, not UTC: hris-service runs on Asia/Jakarta, so every
      // `timestamp(0)` column in this database holds local time. Writing UTC here made a
      // fresh tap look seven hours older than the attendance row, so check-outs were
      // silently never counted.
      created_at: writtenAt,
      updated_at: writtenAt,
    },
  });
}
