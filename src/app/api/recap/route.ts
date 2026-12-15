import { NextRequest, NextResponse } from "next/server";
import { internalBaseUrl } from "@/src/lib/internal-url";
import { getSession } from "@/src/lib/auth";
import { localDateISO, periodOf, periodWindow } from "@/src/lib/walltime";

/**
 * The employee's own attendance recap for a payroll period.
 *
 * Proxied from hris-service rather than computed here, even though this app reads the same
 * database. The counting is subtle — leave tallied by unique date with first-claim-wins,
 * off/present days taken from payroll's own calculator — and a second implementation would
 * eventually disagree with the payslip, leaving the employee with two different truths
 * about the same month. Same pattern as the payslip PDF proxy.
 *
 * The NIP comes from the session, never from the request: one employee must not be able to
 * read another's figures by editing a URL.
 */
export async function GET(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const asked = (req.nextUrl.searchParams.get("period") || "").trim();
  const period = /^\d{4}-\d{2}$/.test(asked) ? asked : periodOf(localDateISO());

  const base = internalBaseUrl(process.env.HRIS_INTERNAL_URL);
  const token = process.env.HRIS_INTERNAL_TOKEN;
  if (!base || !token) {
    return NextResponse.json(
      { error: "Rekap kehadiran belum dikonfigurasi. Hubungi IT." },
      { status: 503 },
    );
  }

  const res = await fetch(
    `${base}/internal/attendance-recap/${encodeURIComponent(session.nip)}?period=${period}`,
    { headers: { "X-Internal-Token": token }, cache: "no-store" },
  );

  if (!res.ok) {
    return NextResponse.json({ error: "Gagal mengambil rekap kehadiran" }, { status: 502 });
  }

  const body = await res.json();

  return NextResponse.json({
    success: true,
    data: body?.data ?? null,
    meta: body?.meta ?? { period, ...periodWindow(period) },
  });
}
