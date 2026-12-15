import { NextRequest, NextResponse } from "next/server";
import { prisma, table } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";
import { periodWindow, wallDateOf, wallTimeOf } from "@/src/lib/walltime";
import { isCheckOutTap } from "@/src/lib/attendance";

/**
 * Attendance history for one PAYROLL PERIOD (`?period=YYYY-MM`), newest first.
 *
 * A period runs 26→25 and is named after the month holding its 25th, so `2026-09` covers
 * 26 Aug–25 Sep. It used to be a calendar month, which meant the employee's own history
 * disagreed with the payslip for the first five days of every period: three lates on
 * 26–28 Aug were charged to September's pay while the app filed them under August.
 *
 * Computed `attendances` rows are the spine. Days where the employee tapped but no
 * attendance was computed yet (operational without an assigned shift) are folded in
 * as `Pending: true`, so the employee can see their tap was recorded rather than
 * assuming the app lost it.
 */
export async function GET(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const period = (req.nextUrl.searchParams.get("period") || "").trim();
  if (!/^\d{4}-\d{2}$/.test(period)) {
    return NextResponse.json({ error: "Parameter period wajib format YYYY-MM" }, { status: 400 });
  }

  const win = periodWindow(period);
  const start = new Date(`${win.from}T00:00:00.000Z`);
  // Exclusive upper bound, so the 25th itself is included.
  const end = new Date(`${win.to}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + 1);

  const computed = await prisma.attendances.findMany({
    where: { nip: session.nip, date_in: { gte: start, lt: end } },
    orderBy: { date_in: "desc" },
  });

  // Raw taps per day for the WHOLE month, computed rows included. Days that already have
  // a row are needed too: hris-service rebuilds `attendances` on its own schedule, so a
  // check-out tapped minutes ago is not in that row yet, and taking the row verbatim left
  // the history showing no check-out for a day the employee had plainly closed.
  const tapDays = await prisma.$queryRaw<
    {
      date: string;
      first_tap: Date;
      last_tap: Date;
      taps: bigint;
      first_location: string | null;
      last_location: string | null;
    }[]
  >`
    SELECT c.check_time::date::text AS date,
           min(c.check_time)        AS first_tap,
           max(c.check_time)        AS last_tap,
           count(*)::bigint         AS taps,
           (array_agg(c.check_location ORDER BY c.check_time))[1]      AS first_location,
           (array_agg(c.check_location ORDER BY c.check_time DESC))[1] AS last_location
      FROM ${table("checkinout")} c
     WHERE c.nip = ${session.nip}
       AND c.check_time >= ${start} AND c.check_time < ${end}
     GROUP BY c.check_time::date
     ORDER BY c.check_time::date DESC`;

  const tapsByDate = new Map(tapDays.map((d) => [d.date, d]));

  const rows = computed.map((r) => {
    const date = wallDateOf(r.date_in);
    const checkOut = r.check_out_time ? wallTimeOf(r.check_out_time) : null;
    const taps = tapsByDate.get(date);
    // Only ever FILLS a gap — a computed check-out is never overwritten.
    const fill =
      !checkOut && taps && Number(taps.taps) > 1 && isCheckOutTap(taps.first_tap, taps.last_tap)
        ? taps
        : null;

    return {
      DateIn: date,
      DateOut: r.date_out ? wallDateOf(r.date_out) : fill ? date : null,
      CheckInTime: r.check_in_time ? wallTimeOf(r.check_in_time) : null,
      CheckOutTime: checkOut ?? (fill ? wallTimeOf(fill.last_tap) : null),
      CheckInLocation: r.check_in_location,
      CheckOutLocation: r.check_out_location ?? (fill ? fill.last_location : null),
      TotalWorkHour: r.total_work_hour,
      Status: r.status,
      Pending: false,
      CheckOutPending: Boolean(fill),
    };
  });

  const computedDates = new Set(rows.map((r) => r.DateIn));

  // Tapped days with no computed row at all.
  for (const p of tapDays) {
    if (computedDates.has(p.date)) continue;
    const many = Number(p.taps) > 1 && isCheckOutTap(p.first_tap, p.last_tap);
    rows.push({
      DateIn: p.date,
      DateOut: null,
      CheckInTime: wallTimeOf(p.first_tap),
      CheckOutTime: many ? wallTimeOf(p.last_tap) : null,
      CheckInLocation: p.first_location,
      CheckOutLocation: many ? p.last_location : null,
      TotalWorkHour: null,
      Status: null,
      Pending: true,
      CheckOutPending: false,
    });
  }

  rows.sort((a, b) => (a.DateIn < b.DateIn ? 1 : a.DateIn > b.DateIn ? -1 : 0));

  return NextResponse.json({ success: true, data: rows, meta: { period, ...win } });
}
