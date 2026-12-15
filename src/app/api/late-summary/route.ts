import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";
import { localDateISO, periodOf, periodWindow } from "@/src/lib/walltime";

/**
 * How many times the signed-in employee was late in the CURRENT PAYROLL PERIOD.
 *
 * Its own endpoint rather than counting over `/api/history`, because the two answer
 * different questions: history lists a calendar month (what the month picker shows), this
 * counts a 26→25 payroll period (what wages are computed from). Reusing one for the other
 * made the home screen disagree with the payslip for the first five days of every period.
 *
 * Counts `status`, the automatic detection — NOT `late`, which only becomes true once HR
 * presses Konfirmasi. Deliberate: showing the employee only what HR has already confirmed
 * would read as 0 for someone who was in fact late every day this period. This number is
 * therefore an upper bound on what payroll can deduct for, never an understatement.
 */
export async function GET(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const period = periodOf(localDateISO());
  const { from, to } = periodWindow(period);

  const [late, confirmed] = await Promise.all([
    prisma.attendances.count({
      where: {
        nip: session.nip,
        status: "Terlambat",
        date_in: { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) },
      },
    }),
    prisma.attendances.count({
      where: {
        nip: session.nip,
        late: true,
        date_in: { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) },
      },
    }),
  ]);

  return NextResponse.json({ success: true, data: { period, from, to, late, confirmed } });
}
