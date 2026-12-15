import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";
import { leaveDuration } from "@/src/lib/leave-days";

/**
 * GET ?type=Annual&start=yyyy-mm-dd&end=yyyy-mm-dd → how many days that leave would be
 * charged, without the employee's days off inside it.
 *
 * The form needs it before submitting: checking the CALENDAR span against the remaining
 * quota turned away a back-office request for Fri–Mon that only costs two days.
 */

export const runtime = "nodejs";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const p = req.nextUrl.searchParams;
  const type = p.get("type") ?? "";
  const start = p.get("start") ?? "";
  const end = p.get("end") ?? "";
  if (!type || !ISO_DATE.test(start) || !ISO_DATE.test(end) || end < start) {
    return NextResponse.json({ success: false, message: "Tanggal tidak valid" }, { status: 400 });
  }

  const employee = await prisma.employees.findUnique({
    where: { id: session.id },
    select: { nip: true, employment_type: true },
  });
  if (!employee) {
    return NextResponse.json({ error: "Data karyawan tidak ditemukan" }, { status: 404 });
  }

  const calendarDays = Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;
  const days = await leaveDuration(employee, type, start, end);
  return NextResponse.json({ success: true, data: { days, calendarDays, offDays: calendarDays - days } });
}
