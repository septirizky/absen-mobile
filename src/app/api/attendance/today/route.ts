import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/src/lib/auth";
import { appTapCount, attendanceFor } from "@/src/lib/attendance";
import { prisma } from "@/src/lib/prisma";
import { mobileAccessFor } from "@/src/lib/mobileAccess";
import { localDateISO } from "@/src/lib/walltime";

/**
 * Today's attendance for the signed-in employee. The UI uses it to decide whether
 * to offer check-in or check-out.
 *
 * Like the legacy route it falls back to the last few days: a night shift that
 * started yesterday and has no checkout yet must still be closeable today.
 */
const LOOKBACK_DAYS = 3;


export async function GET(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const today = localDateISO();

  // Tier 5 may punch in and out repeatedly, so "is the day finished?" cannot be read from
  // the attendance row — it shows the first tap as in and the last as out no matter how
  // many pairs there were. The parity of today's app taps is what actually says which
  // button comes next, and only the server can see it.
  const employee = await prisma.employees.findUnique({
    where: { id: session.id },
    select: { mobile_attendance: true, radius_free: true, positions: { select: { code: true } } },
  });
  const access = employee
    ? await mobileAccessFor(employee)
    : { multiPunch: false, allowed: false, anywhere: false, tierCode: null };

  const multiPunch = access.multiPunch;
  const nextAction = multiPunch
    ? ((await appTapCount(session.nip, today)) % 2 === 0 ? "checkin" : "checkout")
    : null;

  const current = await attendanceFor(session.nip, today);
  if (current) {
    return NextResponse.json({ data: { ...current, multiPunch, nextAction } });
  }

  // Nothing today: look back for an open day (checked in, never checked out).
  for (let back = 1; back <= LOOKBACK_DAYS; back++) {
    const d = new Date();
    d.setDate(d.getDate() - back);
    const view = await attendanceFor(session.nip, localDateISO(d));
    if (view && view.CheckInTime && !view.CheckOutTime) {
      // `previousOpen`: kartu di layar memuat hari LAMA, bukan hari ini — Pulang dulu
      // untuk menutupnya (checkout/closeRecentOpenDay), baru Masuk untuk hari ini.
      return NextResponse.json({ data: { ...view, multiPunch, nextAction, previousOpen: true } });
    }
  }

  return NextResponse.json({ data: null, multiPunch, nextAction });
}
