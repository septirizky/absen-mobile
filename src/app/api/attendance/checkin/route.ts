import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";
import { matchLocation } from "@/src/lib/geofence";
import { recordPunch } from "@/src/lib/punch";
import { appTapCount, attendanceFor } from "@/src/lib/attendance";
import { mobileAccessFor } from "@/src/lib/mobileAccess";
import { localDateISO } from "@/src/lib/walltime";

/**
 * Check-in = record a tap. See src/lib/punch.ts for why this writes `checkinout`
 * and never `attendances`.
 *
 * `_validateOnly` keeps the legacy contract the UI relies on to decide whether the
 * check-in button may be enabled: it answers "am I inside the geofence?" without
 * recording anything.
 */
export async function POST(req: NextRequest) {
  // The NIP comes from the signed cookie, never from the body. The Mongo version
  // trusted `employee.NIP` from the client, so anyone logged in could check in as
  // a colleague simply by editing the request.
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const { latitude, longitude, _validateOnly } = await req.json();
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ error: "Lokasi tidak terbaca" }, { status: 400 });
  }

  const employee = await prisma.employees.findUnique({
    where: { id: session.id },
    select: {
      id: true,
      nip: true,
      company_code: true,
      resign_date: true,
      mobile_attendance: true,
      radius_free: true,
      // Drives the tier-5 rule in mobileAccessFor().
      positions: { select: { code: true } },
    },
  });
  if (!employee) {
    return NextResponse.json({ error: "Data karyawan tidak ditemukan" }, { status: 404 });
  }
  const access = await mobileAccessFor(employee);
  if (employee.resign_date || !access.allowed) {
    // Re-checked on every request: `mobile_attendance` is the emergency switch, so
    // revoking it must lock out a live session, not just future logins.
    return NextResponse.json(
      { error: "Absensi via aplikasi tidak aktif untuk akun ini" },
      { status: 403 },
    );
  }

  const match = await matchLocation(lat, lng);
  const allowed = access.anywhere || match.inside;

  if (_validateOnly) {
    return NextResponse.json({
      locationMatch: allowed,
      locationName: match.locationName,
    });
  }

  if (!allowed) {
    return NextResponse.json({ error: "Di luar area kantor" }, { status: 403 });
  }

  const today = localDateISO();
  const taps = await appTapCount(employee.nip, today);

  // One pair a day for everyone; tier 5 may repeat, but still has to ALTERNATE. Parity is
  // the whole rule: an even number of taps means the last one was a check-out (or there
  // were none), so the next is a check-in. Without it a double tap would file two
  // consecutive arrivals and the day could never be paired up.
  if (access.multiPunch ? taps % 2 !== 0 : taps > 0) {
    return NextResponse.json(
      { error: access.multiPunch ? "Anda sedang di dalam. Tekan Pulang dulu." : "Sudah check-in hari ini" },
      { status: 400 },
    );
  }

  await recordPunch({
    nip: employee.nip,
    employeeId: employee.id,
    companyCode: employee.company_code,
    locationName: match.locationName,
    lat,
    lng,
  });

  return NextResponse.json({ success: true, data: await attendanceFor(employee.nip, today) });
}
