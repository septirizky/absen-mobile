import { prisma } from "@/src/lib/prisma";
import { wallTimeOf } from "@/src/lib/walltime";
import { MIN_CHECKOUT_GAP_SECONDS } from "@/src/lib/attendance";

/**
 * Effective shift for an employee on a date — a faithful port of hris-service's
 * `ShiftResolver::resolve`, kept in sync with it deliberately.
 *
 * Precedence is the same: an explicit `employee_shifts` row for the date wins, else the
 * division's active default for the day type. Operational staff with no assignment get
 * nothing (hris-service computes no attendance for them either), and the OFF/CUTI/CT/CN
 * markers mean "excused", not "a shift with hours".
 *
 * Only the retroactive check-out needs this, to know when yesterday's shift was scheduled
 * to end. Everything else about attendance is still hris-service's job — this app records
 * taps and never computes hours.
 */

const SPECIAL = ["OFF", "L", "CUTI", "CT", "CN"];

export type ResolvedShift = {
  shiftCode: string;
  /** `HH:MM:SS`, or null for a special marker / a master row with no end time. */
  endTime: string | null;
  special: boolean;
};

/** `date('N') >= 6` in hris-service: Saturday and Sunday are Weekend. */
function dayTypeOf(dateISO: string): "Weekday" | "Weekend" {
  // Parsed at UTC midnight so the weekday never shifts with the server's zone.
  const day = new Date(`${dateISO}T00:00:00.000Z`).getUTCDay(); // 0=Sun .. 6=Sat
  return day === 0 || day === 6 ? "Weekend" : "Weekday";
}

export async function resolveShift(
  employee: { nip: string; company_code: string | null; division_code: string | null },
  dateISO: string,
): Promise<ResolvedShift | null> {
  const assigned = await prisma.employee_shifts.findFirst({
    where: { nip: employee.nip, shift_date: new Date(`${dateISO}T00:00:00.000Z`) },
    select: { shift_code: true, company_code: true, division_code: true },
  });

  if (assigned) {
    const code = assigned.shift_code.toUpperCase();
    if (SPECIAL.includes(code)) {
      return { shiftCode: assigned.shift_code, endTime: null, special: true };
    }
    const master = await prisma.shifts.findFirst({
      where: {
        company_code: assigned.company_code ?? undefined,
        division_code: assigned.division_code,
        shift_code: assigned.shift_code,
        deleted_at: null,
      },
      select: { end_time: true },
    });
    return {
      shiftCode: assigned.shift_code,
      endTime: master?.end_time ? wallTimeOf(master.end_time) : null,
      special: false,
    };
  }

  // No assignment: fall back to the division's active default for the day type. Callers
  // must not use this for operational staff — hris-service skips them entirely.
  if (!employee.company_code || !employee.division_code) return null;

  const fallback = await prisma.shifts.findFirst({
    where: {
      company_code: employee.company_code,
      division_code: employee.division_code,
      status: "Active",
      day_type: dayTypeOf(dateISO),
      deleted_at: null,
    },
    select: { shift_code: true, end_time: true },
  });
  if (!fallback) return null;

  return {
    shiftCode: fallback.shift_code,
    endTime: fallback.end_time ? wallTimeOf(fallback.end_time) : null,
    special: false,
  };
}

/** Tier Head/Manager (4) ke atas tidak punya jadwal shift per orang. */
export const HEAD_TIER_MIN = 4;

const secs = (t: string) => {
  const [h, m, sec] = t.split(":").map(Number);
  return h * 3600 + m * 60 + (sec || 0);
};

/**
 * Jam pulang untuk menutup hari yang lupa di-Pulang-kan oleh Head ke atas.
 *
 * Mereka tidak punya jadwal shift per orang, jadi jam pulangnya diambil dari master shift
 * DIVISI-nya untuk jenis hari itu (Weekday/Weekend):
 *   - pulang PALING AWAL di antara shift divisi itu;
 *   - tetapi bila jam masuknya sudah melewati jam itu (kurang dari satu jam sebelumnya —
 *     hris-service membuang jam pulang yang terlalu dekat dengan jam masuk), pakai pulang
 *     PALING AKHIR.
 * Shift malam (selesai lewat tengah malam, end <= start) tidak ikut: jam selesainya ada di
 * hari berikutnya, bukan di hari yang ditutup.
 *
 * Bila karyawan itu ternyata punya jadwal shift sendiri di tanggal itu, jadwal itulah yang
 * dipakai (resolveShift). null = divisinya tidak punya shift sama sekali.
 */
export async function resolveHeadShift(
  employee: { nip: string; company_code: string | null; division_code: string | null },
  dateISO: string,
  checkIn: string,
): Promise<ResolvedShift | null> {
  const assigned = await prisma.employee_shifts.findFirst({
    where: { nip: employee.nip, shift_date: new Date(`${dateISO}T00:00:00.000Z`) },
    select: { id: true },
  });
  if (assigned) return resolveShift(employee, dateISO);

  if (!employee.company_code || !employee.division_code) return null;

  const rows = await prisma.shifts.findMany({
    where: {
      company_code: employee.company_code,
      division_code: employee.division_code,
      status: "Active",
      day_type: dayTypeOf(dateISO),
      deleted_at: null,
      end_time: { not: null },
    },
    select: { shift_code: true, start_time: true, end_time: true },
  });
  const candidates = rows
    .map((r) => ({
      shiftCode: r.shift_code,
      start: r.start_time ? wallTimeOf(r.start_time) : null,
      end: wallTimeOf(r.end_time!),
    }))
    .filter((r) => !r.start || secs(r.end) > secs(r.start))
    .sort((a, b) => secs(a.end) - secs(b.end));
  if (candidates.length === 0) return null;

  const earliest = candidates[0];
  const latest = candidates[candidates.length - 1];
  const pick = secs(earliest.end) - secs(checkIn) >= MIN_CHECKOUT_GAP_SECONDS ? earliest : latest;

  return { shiftCode: pick.shiftCode, endTime: pick.end, special: false };
}
