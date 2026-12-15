import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";
import { internalBaseUrl } from "@/src/lib/internal-url";

/**
 * Streams the payslip PDF, proxied from hris-service.
 *
 * Proxied rather than rendered here on purpose: the PDF is built from a Blade template
 * with derived values (period range, the overtime rate divided back out of the amount,
 * embedded logos). A second implementation in Node would drift from it, and the employee's
 * copy would stop matching the one HR downloads.
 *
 * The session NIP — never anything from the request — is what goes to hris-service, so one
 * employee cannot fetch another's slip by changing the id in the URL.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const { id } = await ctx.params;

  // Cheap local check first: refuse before crossing the network for a slip that is not
  // theirs or has not been emailed yet.
  const allowed = await prisma.payslip_email_recipients.findFirst({
    where: { payslip_id: id, nip: session.nip, status: "sent" },
    select: { id: true },
  });
  if (!allowed) {
    return NextResponse.json({ error: "Slip gaji tidak tersedia" }, { status: 404 });
  }

  const base = internalBaseUrl(process.env.HRIS_INTERNAL_URL);
  const token = process.env.HRIS_INTERNAL_TOKEN;
  if (!base || !token) {
    return NextResponse.json(
      { error: "Unduh slip gaji belum dikonfigurasi. Hubungi IT." },
      { status: 503 },
    );
  }

  const res = await fetch(
    `${base}/internal/payslips/${encodeURIComponent(session.nip)}/${encodeURIComponent(id)}/pdf`,
    { headers: { "X-Internal-Token": token }, cache: "no-store" },
  );

  if (!res.ok) {
    return NextResponse.json({ error: "Gagal mengambil slip gaji" }, { status: 502 });
  }

  return new NextResponse(res.body, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="slip-gaji-${session.nip}.pdf"`,
    },
  });
}
