import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";
import { companyNameOf, findEmployeeById, mapEmployee } from "@/src/lib/employee";
import { dbNow } from "@/src/lib/walltime";

/**
 * The signed-in employee's own profile.
 *
 * The `?id=` query the UI still sends is ignored: identity comes from the session
 * cookie. The Mongo route looked the employee up by that id, so changing it in the
 * URL returned somebody else's full record — salary, bank account and all.
 */
export async function GET(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const found = await findEmployeeById(session.id);
  if (!found) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  return NextResponse.json(
    await mapEmployee(found.row, await companyNameOf(found.row.company_code)),
    { headers: { "X-Session-Expires-At": String(session.expiresAt), "Cache-Control": "no-store" } },
  );
}

/** Self-service edit. Only contact details — never company, division or salary. */
export async function PUT(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const body = await req.json();
  const { FullName, Email, PhoneNumber } = body ?? {};

  await prisma.employees.update({
    where: { id: session.id },
    data: {
      ...(typeof FullName === "string" && FullName.trim() !== "" && { full_name: FullName.trim() }),
      ...(typeof Email === "string" && { email: Email.trim() || null }),
      ...(typeof PhoneNumber === "string" && { phone: PhoneNumber.trim() || null }),
      updated_at: dbNow(),
    },
  });

  const found = await findEmployeeById(session.id);
  return NextResponse.json({
    success: true,
    data: found ? await mapEmployee(found.row, await companyNameOf(found.row.company_code)) : null,
  });
}
