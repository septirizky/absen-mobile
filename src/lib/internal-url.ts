/**
 * Alamat dasar layanan internal lain (hris-service, notification-service).
 *
 * `HRIS_INTERNAL_URL` dan `NOTIFICATION_INTERNAL_URL` ditulis dengan dua gaya di lingkungan yang berbeda — ada yang sudah
 * memuat `/api/v1`, ada yang belum. Perbedaan itu pernah membuat pembuatan akun di
 * auth-service gagal karena alamatnya 404, dan gagalnya terbaca sebagai "HRIS sedang tidak
 * bisa dihubungi". Di sini awalannya dirapikan sekali di satu tempat, supaya kedua bentuk
 * sama-sama bekerja dan tidak ada yang menempel dua kali.
 */
export function internalBaseUrl(raw: string | undefined): string | undefined {
  const url = raw?.trim().replace(/\/+$/, "");
  if (!url) return undefined;

  return /\/api\/v\d+$/.test(url) ? url : `${url}/api/v1`;
}
