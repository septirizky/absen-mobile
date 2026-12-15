import { prisma, table } from "@/src/lib/prisma";
import { wallDateOf, wallTimeOf } from "@/src/lib/walltime";

/**
 * Attendance as the UI expects it (the old Mongo `Attendance` document shape).
 *
 * Two sources, in priority order:
 *
 *  1. `attendances` — the computed daily row. hris-service owns this: check-in,
 *     breaks, checkout, total work hour and late status all come from
 *     AttendanceCalculator, which needs a resolved shift. Those rules (late
 *     tolerance, break deduction, next-day checkout) must exist in exactly ONE
 *     place, so this app never computes them.
 *
 *  2. `checkinout` — the raw taps. An operational employee with no assigned shift
 *     gets NO attendance row, by design: payroll cannot interpret a shiftless day.
 *     Their taps are still real, so we derive a provisional view from them,
 *     flagged `Pending: true`. Once HR enters the shift, hris-service promotes the
 *     taps and source (1) takes over.
 */
export type AttendanceView = {
  DateIn: string;
  DateOut: string | null;
  CheckInTime: string | null;
  CheckOutTime: string | null;
  CheckInLocation: string | null;
  CheckOutLocation: string | null;
  TotalWorkHour: string | null;
  Status: string | null;
  /** true = derived from raw taps, still waiting for a shift to be computed */
  Pending: boolean;
  /**
   * true = the check-out was read from the raw taps because the computed row does not
   * carry it yet. Distinct from `Pending`, which means "no shift, no computation at all":
   * here the day IS computed, it just predates the tap.
   */
  CheckOutPending: boolean;
};

function fromComputed(row: {
  date_in: Date;
  date_out: Date | null;
  check_in_time: Date | null;
  check_out_time: Date | null;
  check_in_location: string | null;
  check_out_location: string | null;
  total_work_hour: string | null;
  status: string | null;
}): AttendanceView {
  return {
    DateIn: wallDateOf(row.date_in),
    DateOut: row.date_out ? wallDateOf(row.date_out) : null,
    CheckInTime: row.check_in_time ? wallTimeOf(row.check_in_time) : null,
    CheckOutTime: row.check_out_time ? wallTimeOf(row.check_out_time) : null,
    CheckInLocation: row.check_in_location,
    CheckOutLocation: row.check_out_location,
    TotalWorkHour: row.total_work_hour,
    Status: row.status,
    Pending: false,
    CheckOutPending: false,
  };
}

/**
 * Mirrors `AttendanceCalculator::MIN_CHECKOUT_GAP_SECONDS`. A tap closer than this to the
 * check-in is a re-scan, not going home — people routinely touch the machine two or three
 * times in the same few seconds until it beeps. Treating the last of those as a check-out
 * would tell someone who clocked in at 07:25 that they had already left at 07:25.
 */
export const MIN_CHECKOUT_GAP_SECONDS = 3600;

/** Whether the last tap of a day is far enough from the first to count as going home. */
export function isCheckOutTap(first: Date, last: Date): boolean {
  return last.getTime() - first.getTime() >= MIN_CHECKOUT_GAP_SECONDS * 1000;
}

/** Provisional view from raw taps: first tap in, last tap out (only when it qualifies). */
async function fromTaps(nip: string, dateISO: string): Promise<AttendanceView | null> {
  const taps = await prisma.$queryRaw<
    { check_time: Date; check_location: string | null }[]
  >`SELECT check_time, check_location FROM ${table("checkinout")}
      WHERE nip = ${nip} AND check_time::date = ${dateISO}::date
      ORDER BY check_time`;

  if (taps.length === 0) return null;

  const first = taps[0];
  const last = taps[taps.length - 1];
  const hasOut = taps.length > 1 && isCheckOutTap(first.check_time, last.check_time);

  return {
    DateIn: dateISO,
    DateOut: hasOut ? dateISO : null,
    CheckInTime: wallTimeOf(first.check_time),
    CheckOutTime: hasOut ? wallTimeOf(last.check_time) : null,
    CheckInLocation: first.check_location,
    CheckOutLocation: hasOut ? last.check_location : null,
    // Deliberately not computed here — see the note above.
    TotalWorkHour: null,
    Status: null,
    Pending: true,
    CheckOutPending: false,
  };
}

/**
 * The employee's attendance for one date, computed row preferred.
 *
 * When the computed row has NO check-out, the raw taps get the last word. hris-service
 * rebuilds `attendances` on its own schedule, so a check-out the app wrote seconds ago is
 * not in that row yet — and returning it verbatim told the employee their check-out had
 * not registered: the time stayed `--:--`, the Pulang button went live again, and pressing
 * it hit "Sudah check-out" because the tap was in fact already there.
 *
 * Only the check-out is patched in. `TotalWorkHour` and `Status` still come from
 * hris-service, which owns the late/break/night-shift rules — they stay blank until the
 * rebuild, and `CheckOutPending` says why.
 */
export async function attendanceFor(nip: string, dateISO: string): Promise<AttendanceView | null> {
  const computed = await prisma.attendances.findFirst({
    where: { nip, date_in: new Date(`${dateISO}T00:00:00.000Z`) },
  });
  if (!computed) return fromTaps(nip, dateISO);

  const view = fromComputed(computed);
  if (view.CheckOutTime) return view;

  const taps = await fromTaps(nip, dateISO);
  if (!taps?.CheckOutTime) return view;

  return {
    ...view,
    DateOut: taps.DateOut,
    CheckOutTime: taps.CheckOutTime,
    CheckOutLocation: taps.CheckOutLocation,
    CheckOutPending: true,
  };
}

/** How many taps the app itself recorded for this NIP on this date. */
export async function appTapCount(nip: string, dateISO: string): Promise<number> {
  const [{ count }] = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT count(*)::bigint AS count FROM ${table("checkinout")}
      WHERE nip = ${nip} AND mysql_id IS NULL AND check_time::date = ${dateISO}::date`;
  return Number(count);
}

/** Total taps (machine + app) for this NIP on this date. */
export async function tapCount(nip: string, dateISO: string): Promise<number> {
  const [{ count }] = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT count(*)::bigint AS count FROM ${table("checkinout")}
      WHERE nip = ${nip} AND check_time::date = ${dateISO}::date`;
  return Number(count);
}

/**
 * The check-in and check-out span of a date, as wall-clock `HH:MM:SS` — first and last tap
 * from EITHER channel, mirroring how AttendanceCalculator picks them.
 *
 * Returns null when the date has no taps at all.
 */
export async function tapSpan(
  nip: string,
  dateISO: string,
): Promise<{ first: string; last: string } | null> {
  // Filtered in SQL on `check_time::date`, the same predicate the tap counters use — an
  // employee accumulates thousands of taps, so this must never load them all to pick two.
  const [row] = await prisma.$queryRaw<{ first: Date | null; last: Date | null }[]>`
    SELECT min(check_time) AS first, max(check_time) AS last FROM ${table("checkinout")}
      WHERE nip = ${nip} AND check_time::date = ${dateISO}::date`;
  if (!row?.first || !row?.last) return null;

  return { first: wallTimeOf(row.first), last: wallTimeOf(row.last) };
}
