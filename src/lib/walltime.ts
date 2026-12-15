/**
 * Wall-clock helpers for the timezone-naive `checkinout.check_time` column.
 *
 * The ATD fingerprint machine writes LOCAL wall clock into a `timestamp(0)`
 * column (no timezone). Prisma, however, serialises a JS Date by its UTC value,
 * so passing a plain `new Date()` from a WIB (+07) server stores 03:41 for a tap
 * that really happened at 10:41 — every punch would land seven hours early and
 * silently wreck the attendance calculation.
 *
 * `toWallClock()` pre-shifts the Date so its UTC representation equals the local
 * wall clock, which is what actually gets written. Verified against the database.
 */
export function toWallClock(d: Date = new Date()): Date {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000);
}

/**
 * `created_at` / `updated_at` for this database.
 *
 * hris-service runs on `Asia/Jakarta`, so Laravel fills every `timestamp(0)`
 * column with LOCAL time. Writing UTC from here would make our rows look seven
 * hours older than Laravel's and break any comparison between the two — which is
 * exactly how app check-outs went uncounted before this was fixed.
 *
 * Only for `timestamp` columns. True instants (`timestamptz`, e.g.
 * `employee_credentials.last_login_at`) take a plain `new Date()`.
 */
export function dbNow(d: Date = new Date()): Date {
  return toWallClock(d);
}

/** Local calendar date as `YYYY-MM-DD` (never UTC — that flips near midnight). */
export function localDateISO(d: Date = new Date()): string {
  return toWallClock(d).toISOString().slice(0, 10);
}

/** Local time of day as `HH:MM:SS`. */
export function localTime(d: Date = new Date()): string {
  return d.toTimeString().slice(0, 8);
}

/**
 * Payroll period key (`YYYY-MM`) for a `YYYY-MM-DD` date.
 *
 * A payroll period runs from the 26th to the 25th, so it is named after the month
 * containing its 25th: 26 Aug belongs to 2026-09, not 2026-08. This used to return the
 * plain calendar month, which quietly filed every tap from the 26th onward into the
 * period that had just closed — while the fingerprint sync (hris-service SyncAtd) filed
 * the very same day correctly, so the two sources disagreed for five days every month.
 *
 * Must stay identical to PayrollPeriod::key() in hris-service.
 */
export function periodOf(dateISO: string): string {
  const [y, m, d] = dateISO.slice(0, 10).split("-").map(Number);
  const shift = d >= 26 ? 1 : 0;
  // Month 12 + 1 rolls into January of the next year.
  const month = m + shift;
  const year = month > 12 ? y + 1 : y;
  const norm = month > 12 ? 1 : month;

  return `${String(year).padStart(4, "0")}-${String(norm).padStart(2, "0")}`;
}

/**
 * First and last date (inclusive, `YYYY-MM-DD`) of a payroll period key.
 *
 * The counterpart of `periodOf`: period `2026-09` runs 2026-08-26 → 2026-09-25. Anything
 * counting "this period" for an employee must use this rather than the calendar month, or
 * it disagrees with payroll for the five days from the 26th onward — the employee's phone
 * showed 0 lates while payroll was charging them for three.
 *
 * Must stay identical to PayrollPeriod::window() in hris-service.
 */
export function periodWindow(period: string): { from: string; to: string } {
  const [y, m] = period.split("-").map(Number);
  const sy = m === 1 ? y - 1 : y;
  const sm = m === 1 ? 12 : m - 1;
  const pad = (n: number) => String(n).padStart(2, "0");

  return {
    from: `${String(sy).padStart(4, "0")}-${pad(sm)}-26`,
    to: `${String(y).padStart(4, "0")}-${pad(m)}-25`,
  };
}

/**
 * Read a wall-clock column back as its literal parts. The driver hands us a Date
 * whose UTC fields carry the stored wall clock, so read them with getUTC*.
 */
export function wallTimeOf(d: Date): string {
  return d.toISOString().slice(11, 19);
}

export function wallDateOf(d: Date): string {
  return d.toISOString().slice(0, 10);
}
