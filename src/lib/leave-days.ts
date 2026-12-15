import { prisma } from "@/src/lib/prisma";

/**
 * How many days a leave takes OUT OF THE QUOTA: the employee's days off inside the range
 * are not counted.
 *
 * Same rule as hris-service `App\Services\Leave\LeaveDayCounter` — keep the two in step,
 * or the app and HR will disagree about the same request:
 *
 *  - back office: Saturday/Sunday, and holidays that apply to All / Back Office;
 *  - operational: ONLY days marked L/OFF on the shift schedule. Outlets open on public
 *    holidays, so the roster — not the holiday calendar — says who is off.
 *
 * Only quota types (Annual, Unpaid) are counted this way; sick, maternity, marriage and the
 * rest keep calendar days. An operational schedule that does not exist yet (leave far
 * ahead) counts as working days — those days only become off once the roster says so.
 */

const WORKING_DAY_TYPES = ["Annual", "Unpaid"];
const OFF_SHIFTS = ["OFF", "L"];

const toDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function countsWorkingDays(leaveType: string): boolean {
  return WORKING_DAY_TYPES.includes(leaveType);
}

export function isBackOffice(employmentType: string | null | undefined): boolean {
  return ["back office", "backoffice", "back_office"].includes((employmentType ?? "").toLowerCase());
}

function dates(startISO: string, endISO: string): string[] {
  const out: string[] = [];
  for (let d = toDate(startISO); d <= toDate(endISO); d = new Date(d.getTime() + 86_400_000)) {
    out.push(iso(d));
  }
  return out;
}

/** The employee's days off between two dates (inclusive), as a set of ISO dates. */
export async function offDays(
  employee: { nip: string; employment_type: string | null },
  startISO: string,
  endISO: string,
): Promise<Set<string>> {
  if (toDate(endISO) < toDate(startISO)) return new Set();
  const backOffice = isBackOffice(employee.employment_type);

  const [holidays, shifts] = await Promise.all([
    backOffice
      ? prisma.holidays.findMany({
          where: {
            status: "Active",
            deleted_at: null,
            apply_to: { in: ["All", "Back Office"] },
            date: { gte: toDate(startISO), lte: toDate(endISO) },
          },
          select: { date: true },
        })
      : Promise.resolve([] as { date: Date }[]),
    prisma.employee_shifts.findMany({
      where: {
        nip: employee.nip,
        shift_code: { in: OFF_SHIFTS },
        shift_date: { gte: toDate(startISO), lte: toDate(endISO) },
      },
      select: { shift_date: true },
    }),
  ]);

  const off = new Set<string>([...holidays.map((h) => iso(h.date)), ...shifts.map((s) => iso(s.shift_date))]);
  if (backOffice) {
    for (const d of dates(startISO, endISO)) {
      const dow = toDate(d).getUTCDay();
      if (dow === 0 || dow === 6) off.add(d);
    }
  }
  return off;
}

/** Days this leave is recorded as and charged to the quota. */
export async function leaveDuration(
  employee: { nip: string; employment_type: string | null },
  leaveType: string,
  startISO: string,
  endISO: string,
): Promise<number> {
  const all = dates(startISO, endISO);
  if (!countsWorkingDays(leaveType)) return all.length;
  const off = await offDays(employee, startISO, endISO);
  return all.filter((d) => !off.has(d)).length;
}
