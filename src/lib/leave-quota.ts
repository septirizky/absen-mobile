/**
 * Annual leave entitlement (jatah cuti tahunan).
 *
 * Encodes the HR rules sheet:
 *   - Karyawan Operasional  : 16 hari/tahun
 *   - Karyawan Back Office  : 12 hari/tahun
 *   - "Cuti tahunan bisa digunakan setelah 1 tahun bekerja sesuai dari tanggal
 *     masuk kerja" — the allowance exists from day one but only unlocks on the
 *     first work anniversary.
 *   - "Jika karyawan masuk tidak di awal tahun maka jatah cuti yang didapat akan
 *     dihitung proratenya" — scaled by the months worked in the year they joined.
 *
 * The prorated figure covers the join year AND the year it unlocks in; a full
 * allowance starts the calendar year after that. For someone who joined April
 * 2025: 12 days for 2025 and 2026 (usable from 2 Apr 2026), then 16 from 2027.
 *
 * Nothing here is stored in the database — hris-service deliberately dropped
 * `employees.total_leave` — so it is derived from `employment_type` + `join_date`.
 *
 * TODO (needs data): "Apabila karyawan operasional mendapat reward jalan2 ke luar
 * negeri, maka cuti tahunan menjadi 12 hari (dikurangi 4 hari)". The `rewards`
 * table is still empty and carries no flag identifying an overseas trip, so that
 * deduction is not applied yet — deliberately, not by omission.
 */

export const LEAVE_DAYS_OPERATIONAL = 16;
export const LEAVE_DAYS_BACK_OFFICE = 12;

/** Full-year allowance for an employment type. Unknown types get the lower one. */
export function baseLeaveDays(employmentType: string | null | undefined): number {
  return String(employmentType).toLowerCase() === "operational"
    ? LEAVE_DAYS_OPERATIONAL
    : LEAVE_DAYS_BACK_OFFICE;
}

/**
 * Months of the join year the employee is present for, counting the month they
 * joined. January → 12, February → 11, … December → 1, which is exactly the
 * "11 bulan kerja / 10 bulan kerja / …" column in the rules sheet.
 */
function monthsWorkedInJoinYear(joinDate: Date): number {
  return 13 - (joinDate.getUTCMonth() + 1);
}

/** The date the allowance becomes usable: the first work anniversary. */
export function leaveUnlockDate(joinDate: Date | null): Date | null {
  if (!joinDate) return null;
  const d = new Date(joinDate);
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d;
}

/** Has the employee passed their first work anniversary? */
export function isLeaveUnlocked(joinDate: Date | null, at: Date = new Date()): boolean {
  const unlock = leaveUnlockDate(joinDate);
  return unlock !== null && at >= unlock;
}

/**
 * Entitlement in days for `year` (default: current year).
 *
 * The prorate arithmetic is verified against every row of the sheet's table for
 * the 16-day base: Feb 15, Mar 13, Apr 12, May 11, Jun 9, Jul 8, Aug 7, Sep 5,
 * Oct 4, Nov 3, Dec 1.
 */
export function annualLeaveEntitlement(
  employmentType: string | null | undefined,
  joinDate: Date | null,
  year: number = new Date().getFullYear(),
): number | null {
  // No join date means no defensible number — callers render "belum diatur"
  // rather than showing an invented allowance.
  if (!joinDate) return null;

  const base = baseLeaveDays(employmentType);
  const joinYear = joinDate.getUTCFullYear();

  if (year < joinYear) return 0; // had not joined yet

  // Join year and the year the allowance unlocks both use the prorated figure;
  // a full allowance only starts the calendar year after that.
  if (year <= joinYear + 1) {
    return Math.round((base / 12) * monthsWorkedInJoinYear(joinDate));
  }

  return base;
}
