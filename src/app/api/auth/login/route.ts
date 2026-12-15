import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/src/lib/prisma";
import { signSession, AUTH_COOKIE, SESSION_MAX_AGE } from "@/src/lib/auth";
import { companyNameOf, mapEmployee } from "@/src/lib/employee";

/**
 * Employee login against hris-service's Postgres.
 *
 * The password hash lives in `employee_credentials`, not on `employees` — a
 * `SELECT *` on the employee row must never be able to carry a hash into a
 * response. hris-service writes it with PHP bcrypt (`$2y$`), which bcryptjs
 * verifies natively.
 */
export async function POST(req: NextRequest) {
  const { NIP, Password } = await req.json();

  const nip = String(NIP ?? "").trim();
  const password = String(Password ?? "");
  if (!nip || !password) {
    return NextResponse.json({ error: "NIP dan Password wajib diisi" }, { status: 400 });
  }
  // NIP adalah enam angka, tanpa kecuali — seluruh karyawan di HRIS dinomori begitu.
  // Bentuk yang salah ditolak sebelum menyentuh database: tidak ada gunanya mencari baris
  // yang tidak mungkin ada, dan ini bukan kebocoran NIP mana yang terdaftar karena yang
  // diberitahukan hanya bentuknya.
  if (!/^\d{6}$/.test(nip)) {
    return NextResponse.json({ error: "NIP harus 6 angka" }, { status: 400 });
  }

  const employee = await prisma.employees.findUnique({
    where: { nip },
    include: {
      employee_credentials: true,
      divisions: { select: { code: true, name: true } },
      departments: { select: { code: true, name: true } },
      positions: { select: { code: true, name: true } },
      levels: { select: { name: true } },
      employee_banks: true,
      employee_salary_components: true,
    },
  });

  const credential = employee?.employee_credentials;

  // One message for unknown NIP and wrong password alike: distinguishing them
  // would let anyone enumerate valid NIPs.
  if (!employee || !credential) {
    // Spend comparable work so the reply time does not reveal which case it was.
    await bcrypt.compare(password, "$2a$10$" + "0".repeat(53));
    return NextResponse.json({ error: "NIP atau Password salah" }, { status: 401 });
  }
  if (!(await bcrypt.compare(password, credential.password_hash))) {
    return NextResponse.json({ error: "NIP atau Password salah" }, { status: 401 });
  }

  if (employee.resign_date) {
    return NextResponse.json({ error: "Akun karyawan sudah tidak aktif" }, { status: 403 });
  }
  if (!employee.mobile_attendance) {
    return NextResponse.json(
      { error: "Absensi via aplikasi belum diaktifkan untuk akun ini" },
      { status: 403 },
    );
  }

  await prisma.employee_credentials.update({
    where: { employee_id: employee.id },
    data: { last_login_at: new Date() },
  });

  const body = await mapEmployee(employee, await companyNameOf(employee.company_code));

  const response = NextResponse.json({
    success: true,
    forcePasswordChange: credential.force_password_change,
    employee: body,
  });

  response.cookies.set(AUTH_COOKIE, signSession({ id: employee.id, nip: employee.nip }), {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge: SESSION_MAX_AGE,
    secure: process.env.NODE_ENV === "production",
  });

  return response;
}
