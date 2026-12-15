import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";
import { matchLocation } from "@/src/lib/geofence";
import { recordPunch } from "@/src/lib/punch";
import {
  MIN_CHECKOUT_GAP_SECONDS,
  appTapCount,
  attendanceFor,
  tapCount,
  tapSpan,
} from "@/src/lib/attendance";
import { mobileAccessFor } from "@/src/lib/mobileAccess";
import { HEAD_TIER_MIN, resolveHeadShift, resolveShift } from "@/src/lib/shift";
import { localDateISO } from "@/src/lib/walltime";

/**
 * How many days back a forgotten check-out may still be closed from the app.
 *
 * Three, so a Friday left open is still reachable on Monday — the common case, since the
 * weekend has no taps to close it against. Days in between with no attendance are stepped
 * over, not treated as a wall.
 */
const MAX_RETRO_DAYS = 3;

/** Seconds from one `HH:MM:SS` to another on the same day. Negative when `b` is earlier. */
function secondsBetween(a: string, b: string): number {
  const secs = (t: string) => {
    const [h, m, s] = t.split(":").map(Number);
    return h * 3600 + m * 60 + (s || 0);
  };
  return secs(b) - secs(a);
}

const MONTHS_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

/**
 * `2026-08-01` → `1 Agustus 2026`. Formatted by hand rather than via `toLocaleDateString`
 * so the message does not depend on the ICU data the server image happens to ship.
 */
function formatDateID(dateISO: string): string {
  const [y, m, d] = dateISO.split("-").map(Number);
  return `${d} ${MONTHS_ID[m - 1]} ${y}`;
}

/**
 * Check-out = record a second tap. Identical mechanics to check-in; which tap was
 * the check-in, the break and the checkout is decided by hris-service's
 * AttendanceCalculator, not here.
 *
 * The old route computed TotalWorkHour itself as a plain checkout − check-in. That
 * ignored the shift start, the unpaid break and next-day checkouts, so app days
 * disagreed with machine days on the same payroll run. Deleted, not ported.
 */
export async function PUT(req: NextRequest) {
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
      // Needed to resolve yesterday's shift when no explicit assignment exists.
      divisions: { select: { code: true } },
      // Drives the tier-5 rule in mobileAccessFor().
      positions: { select: { code: true } },
    },
  });
  if (!employee) {
    return NextResponse.json({ error: "Data karyawan tidak ditemukan" }, { status: 404 });
  }
  const access = await mobileAccessFor(employee);
  if (employee.resign_date || !access.allowed) {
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
    return NextResponse.json({ error: "Di luar area kantor untuk check-out" }, { status: 403 });
  }

  const today = localDateISO();

  // Any tap counts as the check-in — the machine may have recorded it this morning
  // and broken down since, which is exactly when this app gets used.
  if ((await tapCount(employee.nip, today)) > 0) {
    const appTaps = await appTapCount(employee.nip, today);

    // Mirror of the check-in rule: an ODD number of app taps means the person is currently
    // in, so a check-out is what comes next. Tier 5 may do this repeatedly.
    const alreadyOut = access.multiPunch ? appTaps % 2 === 0 && appTaps > 0 : appTaps >= 2;
    if (alreadyOut) {
      return NextResponse.json(
        { error: access.multiPunch ? "Anda sudah di luar. Tekan Masuk dulu." : "Sudah check-out." },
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

  // Nothing today: the employee may be closing an EARLIER day they forgot to check out
  // of. Without this they could never close it — the day stayed open forever and its
  // overtime was lost, and the only message they got was "no attendance found".
  return closeRecentOpenDay(
    {
      ...employee,
      division_code: employee.divisions?.code ?? null,
      isHead: access.tierCode !== null && access.tierCode >= HEAD_TIER_MIN,
    },
    match.locationName,
    lat,
    lng,
  );
}

/**
 * Retroactively close the most recent day left open, looking back up to MAX_RETRO_DAYS.
 *
 * The closing tap is stamped with THAT DAY'S SCHEDULED SHIFT END, never "now". Two
 * reasons: a tap stamped now would land on today and become today's check-in, leaving the
 * old day open and wrecking today as well; and the shift end is the one defensible time —
 * the employee gets exactly their scheduled hours, no overtime windfall, and HR can verify
 * the figure against the shift master.
 *
 * The scan walks BACKWARDS from yesterday and stops at the first day that has taps but is
 * still open. Days with no taps (weekend, leave) are skipped rather than ending the
 * search — that is the whole point of looking past yesterday. A day that is already
 * complete is likewise skipped, so a closed Saturday does not hide an open Friday.
 *
 * Once an open day is found it is THE day to close: a shift that cannot be resolved is
 * reported for that date instead of quietly moving on to an older one, because closing an
 * older day while a newer one stays open would be worse than refusing.
 *
 * Refuses (pointing at HR) rather than guessing when:
 *   - the day has no resolvable shift, or it is an OFF/CUTI marker, so there is no
 *     scheduled end to use;
 *   - the scheduled end is less than an hour after the check-in, which includes every
 *     overnight shift (end time before the check-in). hris-service ignores a check-out
 *     closer than an hour (MIN_CHECKOUT_GAP_SECONDS), so writing one would look like it
 *     worked and change nothing.
 *
 * Anything older than the window is a correction HR should see, not something to back-date
 * silently into a payroll period that may already be paid.
 */
async function closeRecentOpenDay(
  employee: {
    id: string;
    nip: string;
    company_code: string | null;
    division_code: string | null;
    /** Head ke atas: tanpa jadwal per orang, jam pulang dari shift divisi (resolveHeadShift). */
    isHead: boolean;
  },
  locationName: string | null,
  lat: number,
  lng: number,
) {
  let sawCompletedDay = false;
  let open: { date: string; first: string } | null = null;

  for (let back = 1; back <= MAX_RETRO_DAYS && !open; back += 1) {
    const date = localDateISO(new Date(Date.now() - back * 86_400_000));
    const span = await tapSpan(employee.nip, date);
    if (!span) {
      continue; // libur, cuti, atau memang tidak masuk
    }
    if (secondsBetween(span.first, span.last) >= MIN_CHECKOUT_GAP_SECONDS) {
      sawCompletedDay = true;
      continue; // sudah punya jam pulang
    }
    open = { date, first: span.first };
  }

  if (!open) {
    return NextResponse.json(
      {
        error: sawCompletedDay
          ? "Absensi hari-hari sebelumnya sudah lengkap. Anda belum absen masuk hari ini."
          : "Anda belum absen masuk hari ini.",
      },
      { status: sawCompletedDay ? 400 : 404 },
    );
  }

  const label = formatDateID(open.date);
  const shift = employee.isHead
    ? await resolveHeadShift(employee, open.date, open.first)
    : await resolveShift(employee, open.date);
  if (!shift || shift.special || !shift.endTime) {
    return NextResponse.json(
      { error: `Jadwal shift ${label} tidak ditemukan, jadi jam keluar tidak bisa dipastikan. Hubungi HR untuk melengkapi absensi tanggal tersebut.` },
      { status: 409 },
    );
  }
  if (secondsBetween(open.first, shift.endTime) < MIN_CHECKOUT_GAP_SECONDS) {
    return NextResponse.json(
      { error: `Jam selesai shift ${label} terlalu dekat dengan jam masuk Anda. Hubungi HR untuk melengkapi absensi tanggal tersebut.` },
      { status: 409 },
    );
  }

  await recordPunch({
    nip: employee.nip,
    employeeId: employee.id,
    companyCode: employee.company_code,
    // Local Date for that day at the scheduled end; recordPunch converts to wall clock.
    at: new Date(`${open.date}T${shift.endTime}`),
    locationName,
    lat,
    lng,
    // Stamped so HR can tell this apart from a tap the employee actually made there.
    raw: { retroactiveCheckout: true, forDate: open.date, from: "shift_end", shiftCode: shift.shiftCode },
  });

  return NextResponse.json({
    success: true,
    retroactive: { date: open.date, dateLabel: label, checkOutTime: shift.endTime },
    data: await attendanceFor(employee.nip, open.date),
  });
}
