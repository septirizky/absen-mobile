import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";

/**
 * The signed-in employee's payslips — but ONLY the periods whose payslip email actually
 * went out.
 *
 * That gate is deliberate (HR's rule): a payslip exists the moment payroll runs, which can
 * be days before anyone has checked the figures. Sending the email is the act that
 * publishes it, so it is also what unlocks it here.
 *
 * The consequence worth knowing: an employee with no address on file never gets an email,
 * so they never see a payslip here either. Fixing that means filling in their email, not
 * changing this rule.
 */
export async function GET(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const delivered = await prisma.payslip_email_recipients.findMany({
    where: { nip: session.nip, status: "sent" },
    select: { payslip_id: true, sent_at: true },
    orderBy: { sent_at: "desc" },
  });

  const ids = delivered.map((d) => d.payslip_id).filter((v): v is string => Boolean(v));
  if (ids.length === 0) {
    return NextResponse.json({ data: [] });
  }

  // Newest email per payslip: a retry writes a second row for the same slip.
  const sentAt = new Map<string, Date | null>();
  for (const d of delivered) {
    if (d.payslip_id && !sentAt.has(d.payslip_id)) sentAt.set(d.payslip_id, d.sent_at);
  }

  const rows = await prisma.payslips.findMany({
    where: { id: { in: ids }, nip: session.nip },
    orderBy: { period: "desc" },
  });

  return NextResponse.json({
    // BigInt cannot be serialised to JSON, and every money column is one.
    data: rows.map((p) => ({
      id: p.id,
      period: p.period,
      companyCode: p.company_code,
      fullName: p.full_name,
      divisionName: p.division_name,
      positionName: p.position_name,
      baseSalary: Number(p.base_salary),
      positionAllowance: Number(p.position_allowance),
      transportationAllowance: Number(p.transportation_allowance),
      attendanceAllowance: Number(p.attendance_allowance),
      overtimeHours: p.overtime_hours,
      overtimeAmount: Number(p.overtime_amount),
      meal: Number(p.meal),
      thr: Number(p.thr),
      bonus: Number(p.bonus),
      gross: Number(p.gross),
      kasbonInstallment: Number(p.kasbon_installment),
      // JHT + Jaminan Pensiun: keduanya BPJS Ketenagakerjaan, dan slip gaji — baik yang
      // di sini maupun PDF dari hris-service — menampilkannya sebagai satu potongan.
      bpjsTk: Number(p.bpjs_tk_amount) + Number(p.jp_amount),
      bpjsKes: Number(p.bpjs_kes_amount),
      pph21: Number(p.pph21_amount),
      net: Number(p.net),
      emailedAt: sentAt.get(p.id)?.toISOString() ?? null,
    })),
  });
}
