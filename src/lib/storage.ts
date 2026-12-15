import { S3 } from "aws-sdk";

/**
 * Object storage for leave attachments and profile photos. Unchanged by the
 * Postgres migration — only the URL was ever stored in the database — but pulled
 * into one place instead of being configured separately in each route.
 */
const s3 = new S3({
  accessKeyId: process.env.AWS_ACCESS_KEY,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  endpoint: process.env.AWS_DOMAIN,
  s3ForcePathStyle: true,
  signatureVersion: "v4",
});

/**
 * Folder di bucket object storage — semuanya bersarang di bawah `attendance/`.
 *
 * Dikumpulkan di sini, bukan ditulis sebagai teks lepas di tiap route: nama folder ikut
 * tersimpan di dalam URL yang masuk database, jadi salah ketik satu huruf akan membuat
 * berkasnya mendarat di folder baru yang tak seorang pun tahu keberadaannya.
 *
 * `leaveAttachment` sengaja menunjuk folder yang SAMA dengan hris-service
 * (`ATTACHMENT_PATH`, bawaan `attendance/leaves`). Sebelumnya lampiran cuti mendarat di
 * dua tempat berbeda tergantung aplikasi mana yang mengunggahnya — pengajuan lewat
 * aplikasi absensi ke `leave-attachments/`, input HR lewat admin-web ke
 * `attendance/leaves/` — padahal isinya hal yang sama.
 *
 * CATATAN: berkas LAMA tidak ikut berpindah saat nama folder di sini diubah, dan tetap
 * bisa dibuka: yang tersimpan di database adalah URL absolut, bukan nama foldernya.
 */
export const STORAGE_FOLDERS = {
  profilePhoto: "attendance/profile",
  leaveAttachment: "attendance/leaves",
} as const;

/** Upload and return the public URL. `folder` has no trailing slash. */
export async function uploadPublicFile(file: File, folder: string): Promise<string> {
  const buffer = Buffer.from(await file.arrayBuffer());
  // Strip path separators: a crafted filename must not be able to escape the folder.
  // Also cap the length: the URL this builds is what gets stored, and `employees.photo` is
  // varchar(255) — a phone photo named from a long caption would otherwise be uploaded fine
  // and then fail on save, with the file already sitting in the bucket.
  const dot = file.name.lastIndexOf(".");
  const ext = dot > 0 ? file.name.slice(dot, dot + 12) : "";
  const stem = (dot > 0 ? file.name.slice(0, dot) : file.name).slice(0, 80);
  const safeName = `${stem}${ext}`.replace(/[^\w.\-]/g, "_");

  const result = await s3
    .upload({
      Bucket: process.env.AWS_BUCKET_NAME!,
      Key: `${folder}/${Date.now()}-${safeName}`,
      Body: buffer,
      ACL: "public-read",
      ContentType: file.type || "application/octet-stream",
    })
    .promise();

  return result.Location;
}
