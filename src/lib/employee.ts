import { prisma } from "@/src/lib/prisma";
import { internalBaseUrl } from "@/src/lib/internal-url";
import { leaveDuration } from "@/src/lib/leave-days";
import {
  annualLeaveEntitlement,
  isLeaveUnlocked,
  leaveUnlockDate,
} from "@/src/lib/leave-quota";

/**
 * Employee lookup + mapping to the PascalCase shape the UI already consumes.
 *
 * The database is now hris-service's Postgres (snake_case, normalised), but the
 * pages and Redux slices were written against the old Mongo documents. Mapping
 * here keeps that contract intact so the migration stays in the data layer —
 * changing every component as well would have made the cutover far riskier.
 *
 * Names that used to be denormalised onto the Mongo document (CompanyName,
 * DivisionName, …) now come from their own tables via joins.
 */
const employeeInclude = {
  divisions: { select: { code: true, name: true } },
  departments: { select: { code: true, name: true } },
  positions: { select: { code: true, name: true } },
  levels: { select: { name: true } },
  employee_banks: true,
  employee_salary_components: true,
} as const;

type EmployeeRow = NonNullable<
  Awaited<ReturnType<typeof findEmployeeByNip>>
>["row"];

function toDateISO(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}

/**
 * Approved Annual leave DAYS taken in the given year — "cuti terpakai".
 *
 * Only `leave_type = 'Annual'` counts against the annual allowance; Sick, Unpaid,
 * Marriage and the rest have their own separate limits in the HR rules. Only
 * `Approved` rows count: a pending request has not been granted yet.
 *
 * Counted from the dates, not the stored `duration`: the employee's days off inside a
 * leave (weekend for back office, L/OFF on the schedule, holidays) are not charged — see
 * leave-days.ts — and that also corrects leave filed before the rule existed, or before
 * the roster for those days was made.
 */
export async function annualLeaveUsed(nip: string, year: number): Promise<number> {
  const yearEnd = `${year}-12-31`;
  const [employee, rows] = await Promise.all([
    prisma.employees.findUnique({ where: { nip }, select: { nip: true, employment_type: true } }),
    prisma.leaves.findMany({
      where: {
        nip,
        leave_type: "Annual",
        status: "Approved",
        deleted_at: null,
        start_date: {
          gte: new Date(Date.UTC(year, 0, 1)),
          lte: new Date(Date.UTC(year, 11, 31)),
        },
      },
      select: { start_date: true, end_date: true },
    }),
  ]);
  const who = employee ?? { nip, employment_type: null };

  let used = 0;
  for (const r of rows) {
    const start = r.start_date.toISOString().slice(0, 10);
    const end = r.end_date.toISOString().slice(0, 10);
    used += await leaveDuration(who, "Annual", start, end > yearEnd ? yearEnd : end);
  }
  return used;
}

type LeaveBalance = { total: number | null; used: number; remaining: number | null };

/**
 * "Sisa Cuti Tahunan" from hris-service — the same figure HR's leave form shows.
 *
 * Asked of hris-service rather than recomputed here: the rules there (tier 4/5 keep last
 * year's leftover until 31 March and spend it first, advances on next year, absences that
 * ate the quota, pending requests already reserving days) are not something a second copy
 * stays in step with. This app's own count missed the carry entirely, so Liana Cahyadi saw
 * 2 days left while HRIS said 8.
 *
 * Returns null when hris-service cannot be reached; the caller then falls back to the
 * local estimate rather than leaving the card empty.
 */
async function leaveBalanceFromHris(nip: string): Promise<LeaveBalance | null> {
  const base = internalBaseUrl(process.env.HRIS_INTERNAL_URL);
  const token = process.env.HRIS_INTERNAL_TOKEN;
  if (!base || !token) return null;
  try {
    const res = await fetch(`${base}/internal/leave-summary/${encodeURIComponent(nip)}`, {
      headers: { "X-Internal-Token": token },
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const d = (await res.json())?.data;
    if (!d || typeof d.remainingTotal !== "number") return null;
    // Jan–Mar for tier 4/5: last year's leftover is still live, so it joins both the total
    // and the used figure — "dari total 21 · terpakai 6" reads as one pot, as it is spent.
    const carry = d.carry ?? null;
    return {
      total: Number(d.quota ?? 0) + Number(carry?.quota ?? 0),
      used: Number(d.used ?? 0) + Number(carry?.used ?? 0),
      remaining: Number(d.remainingTotal),
    };
  } catch {
    return null;
  }
}

export async function findEmployeeByNip(nip: string) {
  const row = await prisma.employees.findUnique({
    where: { nip },
    include: employeeInclude,
  });
  return row ? { row } : null;
}

export async function findEmployeeById(id: string) {
  const row = await prisma.employees.findUnique({
    where: { id },
    include: employeeInclude,
  });
  return row ? { row } : null;
}

/**
 * Map a joined employee row to the legacy document shape.
 *
 * `TotalLeave` is derived, not stored: hris-service dropped `employees.total_leave`,
 * so the allowance comes from the HR rules in lib/leave-quota (employment type +
 * prorate by join month). `LeaveUsed` is approved Annual days taken this year, and
 * `LeaveRemaining` is simply the difference — computed here so every screen shows
 * the same number instead of each recomputing it.
 */
export async function mapEmployee(row: EmployeeRow, companyName?: string | null) {
  const bank = row.employee_banks;
  const salary = row.employee_salary_components;

  const balance = await leaveBalanceFromHris(row.nip) ?? (await (async () => {
    // Fallback only: the old local estimate, used while hris-service is unreachable.
    const year = new Date().getFullYear();
    const total = annualLeaveEntitlement(row.employment_type, row.join_date, year);
    const used = await annualLeaveUsed(row.nip, year);
    return { total, used, remaining: total === null ? null : Math.max(0, total - used) };
  })());

  return {
    id: row.id,
    _id: row.id,
    FullName: row.full_name,
    NIP: row.nip,
    KK: row.kk,
    NIK: row.nik,
    Email: row.email,
    PhoneNumber: row.phone,
    Photo: row.photo,
    Gender: row.gender,
    Religion: row.religion,
    MaritalStatus: row.marital_status,
    Birthplace: row.birthplace,
    Birthdate: toDateISO(row.birthdate),
    Education: row.education,
    Address: row.address,
    JoinDate: toDateISO(row.join_date),
    ResignDate: toDateISO(row.resign_date),
    EmploymentStatus: row.employment_status,
    EmploymentType: row.employment_type,
    CompanyCode: row.company_code,
    CompanyName: companyName ?? null,
    DepartmentCode: row.departments?.code ?? null,
    DepartmentName: row.departments?.name ?? null,
    DivisionCode: row.divisions?.code ?? null,
    DivisionName: row.divisions?.name ?? null,
    PositionCode: row.positions?.code ?? null,
    PositionName: row.positions?.name ?? null,
    LevelName: row.levels?.name ?? null,
    MobileAttendance: row.mobile_attendance,
    RadiusFree: row.radius_free,
    TotalLeave: balance.total,
    LeaveUsed: balance.used,
    LeaveRemaining: balance.remaining,
    /** Annual leave only becomes usable on the first work anniversary. */
    LeaveUnlocked: isLeaveUnlocked(row.join_date),
    LeaveUnlockDate: toDateISO(leaveUnlockDate(row.join_date)),
    BPJS: {
      BPJSKesehatan: row.bpjs_kesehatan,
      BPJSKesehatanAmount: Number(row.bpjs_kesehatan_amount ?? 0),
      BPJSKetenagakerjaan: row.bpjs_ketenagakerjaan,
      BPJSKetenagakerjaanAmount: Number(row.bpjs_ketenagakerjaan_amount ?? 0),
    },
    Bank: {
      BankName: bank?.bank_name ?? null,
      BankAccountNumber: bank?.account_number ?? null,
      AccountHolder: bank?.account_holder ?? null,
    },
    SalaryComponent: {
      BasicSalary: Number(salary?.base_salary ?? 0),
      PositionAllowance: Number(salary?.position_allowance ?? 0),
      TransportationAllowance: Number(salary?.transportation_allowance ?? 0),
    },
  };
}

/** Company display name for a company code (was denormalised on the Mongo doc). */
export async function companyNameOf(code: string | null): Promise<string | null> {
  if (!code) return null;
  const c = await prisma.companies.findFirst({
    where: { company_code: code },
    select: { company_name: true },
  });
  return c?.company_name ?? null;
}
