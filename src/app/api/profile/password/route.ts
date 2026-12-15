import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";
import { dbNow } from "@/src/lib/walltime";

/**
 * Change your own mobile password (`employee_credentials`).
 *
 * hris-service hashes with PHP bcrypt (`$2y$`) and bcryptjs both verifies that and
 * produces `$2a$`, which PHP's `password_verify` accepts in turn — so the two
 * services stay interoperable whichever one last set the password.
 */
export async function PUT(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const { currentPassword, newPassword } = (await req.json()) ?? {};
  if (!currentPassword || !newPassword) {
    return NextResponse.json({ error: "Missing fields" }, { status: 400 });
  }
  if (String(newPassword).length < 6) {
    return NextResponse.json({ error: "Password baru minimal 6 karakter" }, { status: 400 });
  }

  // Always the session's own credential — the Mongo route took the target id from
  // the request body, so anyone could reset another employee's password.
  const credential = await prisma.employee_credentials.findUnique({
    where: { employee_id: session.id },
  });
  if (!credential) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  if (!(await bcrypt.compare(String(currentPassword), credential.password_hash))) {
    return NextResponse.json({ error: "Password lama salah" }, { status: 401 });
  }

  await prisma.employee_credentials.update({
    where: { employee_id: session.id },
    data: {
      password_hash: await bcrypt.hash(String(newPassword), 10),
      force_password_change: false,
      updated_at: dbNow(),
    },
  });

  return NextResponse.json({ success: true, message: "Password berhasil diperbarui" });
}
