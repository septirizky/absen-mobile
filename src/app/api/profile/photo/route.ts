import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/src/lib/prisma";
import { getSession } from "@/src/lib/auth";
import { STORAGE_FOLDERS, uploadPublicFile } from "@/src/lib/storage";
import { companyNameOf, findEmployeeById, mapEmployee } from "@/src/lib/employee";
import { dbNow } from "@/src/lib/walltime";
import { readImageSize } from "@/src/lib/imageMeta";

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MIN_SIDE = 300;
const MIN_ASPECT = 0.6;
const MAX_ASPECT = 1.35;

/**
 * Upload your own profile photo. The file goes to object storage; only its URL is
 * kept, in `employees.photo` (added for this migration — the column did not exist,
 * since the Mongo document carried `Photo` inline).
 */
export async function PUT(req: NextRequest) {
  const session = getSession(req);
  if (!session) {
    return NextResponse.json({ error: "Sesi tidak valid, silakan login ulang" }, { status: 401 });
  }

  const form = await req.formData();
  const file = form.get("photo") as File | null;
  if (!file) {
    return NextResponse.json({ message: "Missing data" }, { status: 400 });
  }
  if (!ALLOWED_TYPES.includes(file.type)) {
    return NextResponse.json({ message: "Format foto harus JPG, PNG, atau WEBP" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ message: "Ukuran gambar maksimal 5 MB" }, { status: 400 });
  }

  // Standar foto profil diperiksa di HP (src/lib/photoCheck.ts), termasuk wajahnya. Yang
  // diulang di sini hanya bentuk berkasnya, karena pemeriksaan di HP bisa dilewati dengan
  // memanggil endpoint ini langsung — dan tangkapan layar, yang jadi alasan aturan ini
  // dibuat, memang tertangkap dari rasionya saja.
  const bytes = Buffer.from(await file.arrayBuffer());
  const size = readImageSize(bytes);
  if (!size || size.width < MIN_SIDE || size.height < MIN_SIDE) {
    return NextResponse.json(
      { message: `Foto terlalu kecil. Ukuran minimal ${MIN_SIDE} × ${MIN_SIDE} piksel` },
      { status: 400 },
    );
  }

  const aspect = size.width / size.height;
  if (aspect < MIN_ASPECT || aspect > MAX_ASPECT) {
    return NextResponse.json(
      { message: "Bentuk gambar tidak sesuai foto profil. Gunakan foto potret (3:4) atau persegi" },
      { status: 400 },
    );
  }

  const url = await uploadPublicFile(file, STORAGE_FOLDERS.profilePhoto);

  // Target is always the session's own row; the id in the form is ignored.
  await prisma.employees.update({
    where: { id: session.id },
    data: { photo: url, updated_at: dbNow() },
  });

  const found = await findEmployeeById(session.id);
  return NextResponse.json({
    success: true,
    data: found ? await mapEmployee(found.row, await companyNameOf(found.row.company_code)) : null,
  });
}
