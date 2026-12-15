import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";
import { annualLeaveUsed } from "@/src/lib/employee";
import { annualLeaveEntitlement, isLeaveUnlocked, leaveUnlockDate } from "@/src/lib/leave-quota";
import { buildLeaveLetterPdf, longDate } from "@/src/lib/leave-letter";
import { companyLogo } from "@/src/lib/company-logo";
import { leaveDuration } from "@/src/lib/leave-days";
import { dbNow, localDateISO, localTime } from "@/src/lib/walltime";

/**
 * Surat permohonan cuti, generated instead of the paper form.
 *
 * GET  → the employee's saved emergency contact, to pre-fill the form.
 * POST → saves the emergency contact (so the next letter starts from it) and returns
 *        the letter as a PDF download, signed with the employee's drawn signature
 *        when one is sent. The signature itself is not stored.
 *
 * Generating a letter does NOT file a leave request — that is still "Ajukan" on the
 * leave page, with the signed letter as its attachment.
 */

export const runtime = "nodejs";

/**
 * The letter is the ANNUAL leave form only — the other types are filed straight from
 * the leave page with their own proof (a doctor's note, …), not with this letter.
 */
const LEAVE_TYPE_LABELS: Record<string, string> = {
  Annual: "Cuti Tahunan",
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const toDate = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** A drawn signature arrives as a PNG data URL; ~400 KB is far above any real one. */
const SIGNATURE_PREFIX = "data:image/png;base64,";
const SIGNATURE_MAX_BYTES = 400_000;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47];

/** null = no signature; undefined = something was sent but it is not a usable PNG. */
function parseSignature(v: unknown): Uint8Array | null | undefined {
  if (v == null || v === "") return null;
  if (typeof v !== "string" || !v.startsWith(SIGNATURE_PREFIX)) return undefined;
  const bytes = Buffer.from(v.slice(SIGNATURE_PREFIX.length), "base64");
  if (bytes.length === 0 || bytes.length > SIGNATURE_MAX_BYTES) return undefined;
  if (!PNG_MAGIC.every((b, i) => bytes[i] === b)) return undefined;
  return new Uint8Array(bytes);
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export async function GET(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const e = await prisma.employees.findUnique({
    where: { id: session.id },
    select: {
      emergency_contact_name: true,
      emergency_contact_address: true,
      emergency_contact_phone: true,
      emergency_contact_mobile: true,
    },
  });
  if (!e) {
    return NextResponse.json({ error: "Data karyawan tidak ditemukan" }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    data: {
      name: e.emergency_contact_name ?? "",
      address: e.emergency_contact_address ?? "",
      phone: e.emergency_contact_phone ?? "",
      mobile: e.emergency_contact_mobile ?? "",
    },
  });
}

export async function POST(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const leaveType = str(body?.leaveType, 40);
  const startDate = str(body?.startDate, 10);
  const endDate = str(body?.endDate, 10);
  const reason = str(body?.reason, 300);
  const emergency = {
    name: str(body?.emergency?.name, 255),
    address: str(body?.emergency?.address, 500),
    phone: str(body?.emergency?.phone, 50),
    mobile: str(body?.emergency?.mobile, 50),
  };

  if (!LEAVE_TYPE_LABELS[leaveType]) {
    return NextResponse.json({ success: false, message: "Surat permohonan hanya untuk cuti tahunan" }, { status: 400 });
  }
  if (!ISO_DATE.test(startDate) || !ISO_DATE.test(endDate)) {
    return NextResponse.json({ success: false, message: "Isi tanggal mulai dan tanggal selesai cuti" }, { status: 400 });
  }
  if (toDate(endDate) < toDate(startDate)) {
    return NextResponse.json({ success: false, message: "Tanggal selesai tidak boleh sebelum tanggal mulai" }, { status: 400 });
  }
  if (!reason) {
    return NextResponse.json({ success: false, message: "Isi alasan cuti" }, { status: 400 });
  }
  if (!emergency.name || !emergency.mobile) {
    return NextResponse.json({ success: false, message: "Isi nama dan nomor HP kontak darurat" }, { status: 400 });
  }
  // The signature is used for this one letter and never stored.
  const signaturePng = parseSignature(body?.signature);
  if (signaturePng === undefined) {
    return NextResponse.json({ success: false, message: "Tanda tangan tidak valid, silakan ulangi" }, { status: 400 });
  }

  const employee = await prisma.employees.findUnique({
    where: { id: session.id },
    include: {
      positions: { select: { name: true } },
      divisions: { select: { name: true } },
      departments: { select: { name: true } },
    },
  });
  if (!employee) {
    return NextResponse.json({ error: "Data karyawan tidak ditemukan" }, { status: 404 });
  }

  // Same rule as filing the request (api/leave): annual leave unlocks on the first work
  // anniversary, so a letter before then would only be turned down later.
  if (!isLeaveUnlocked(employee.join_date)) {
    const unlock = leaveUnlockDate(employee.join_date);
    return NextResponse.json(
      {
        success: false,
        message: unlock
          ? `Cuti tahunan baru dapat digunakan setelah 1 tahun bekerja, mulai ${longDate(unlock.toISOString().slice(0, 10))}`
          : "Cuti tahunan baru dapat digunakan setelah 1 tahun bekerja",
      },
      { status: 403 },
    );
  }

  // Remember the contact for next time — only when it changed, so downloading the same
  // letter twice does not churn `updated_at`.
  const changed =
    emergency.name !== (employee.emergency_contact_name ?? "") ||
    emergency.address !== (employee.emergency_contact_address ?? "") ||
    emergency.phone !== (employee.emergency_contact_phone ?? "") ||
    emergency.mobile !== (employee.emergency_contact_mobile ?? "");
  if (changed) {
    await prisma.employees.update({
      where: { id: employee.id },
      data: {
        emergency_contact_name: emergency.name,
        emergency_contact_address: emergency.address || null,
        emergency_contact_phone: emergency.phone || null,
        emergency_contact_mobile: emergency.mobile,
        updated_at: dbNow(),
      },
    });
  }

  const company = employee.company_code
    ? await prisma.companies.findFirst({
        where: { company_code: employee.company_code },
        select: { company_name: true, address: true },
      })
    : null;

  // Working days only: the weekend / L-shift days inside the range are not charged.
  const durationDays = await leaveDuration(employee, leaveType, startDate, endDate);
  const joinDate = employee.join_date ? employee.join_date.toISOString().slice(0, 10) : null;

  // The admin box is pre-filled only for annual leave, and only when an entitlement can
  // be computed — the same figures the leave page shows, for the year the leave starts.
  let quota = null;
  if (leaveType === "Annual") {
    const year = Number(startDate.slice(0, 4));
    const total = annualLeaveEntitlement(employee.employment_type, employee.join_date, year);
    if (total !== null) {
      const used = await annualLeaveUsed(employee.nip, year);
      quota = { year, total, used, requested: durationDays, remaining: Math.max(0, total - used - durationDays) };
    }
  }

  const today = localDateISO();

  const pdf = await buildLeaveLetterPdf({
    company: {
      name: company?.company_name ?? employee.company_code ?? "",
      address: company?.address?.trim() || null,
    },
    // Outlet logo, its brand's, or the group's — resolved in CRM, cached per outlet.
    logo: await companyLogo(employee.company_code),
    employee: {
      fullName: employee.full_name,
      position: employee.positions?.name ?? "",
      department: employee.departments?.name ?? "",
      division: employee.divisions?.name ?? "",
      joinDate,
    },
    requestDate: today,
    leaveTypeLabel: LEAVE_TYPE_LABELS[leaveType],
    startDate,
    endDate,
    durationDays,
    reason,
    emergency,
    quota,
    generatedAt: `${longDate(today)} ${localTime().slice(0, 5)}`,
    signaturePng,
  });

  const filename = `Permohonan-Cuti-${employee.nip}-${startDate}.pdf`;
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
