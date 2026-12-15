import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";

/**
 * Public holidays for a year, so the leave date pickers can mark them red the way
 * a wall calendar does.
 *
 * Read-only and company-agnostic: the `holidays` table is a national calendar
 * shared by every outlet.
 */
export async function GET(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid" }, { status: 401 });
  }

  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();

  const rows = await prisma.holidays.findMany({
    where: {
      status: "Active",
      deleted_at: null,
      date: {
        gte: new Date(Date.UTC(year, 0, 1)),
        lte: new Date(Date.UTC(year, 11, 31)),
      },
    },
    select: { date: true, name: true },
    orderBy: { date: "asc" },
  });

  // date (yyyy-mm-dd) => name, the shape the picker looks up per day.
  const map: Record<string, string> = {};
  for (const r of rows) map[r.date.toISOString().slice(0, 10)] = r.name;

  return NextResponse.json({ success: true, data: map });
}
