import { prisma } from "./prisma";
import { internalBaseUrl } from "@/src/lib/internal-url";

/**
 * Memberi tahu HR saat ada pengajuan cuti lewat aplikasi ini.
 *
 * Notifikasi (lonceng admin-web, realtime, web push, dan email) dikelola
 * notification-service. Aplikasi ini cukup menitipkan event-nya lewat endpoint
 * internal, dan penerimanya ditentukan secara LOGIS (peran + perusahaan), jadi kita
 * tidak perlu tahu id pengguna siapa pun.
 *
 * Selalu gagal diam-diam: pengajuan cuti karyawan tidak boleh batal hanya karena
 * notifikasinya tidak terkirim.
 */

const LEAVE_LABELS: Record<string, string> = {
  Annual: "Cuti Tahunan",
  Sick: "Sakit",
  Unpaid: "Izin",
  Maternity: "Cuti Melahirkan",
  Paternity: "Cuti Istri Melahirkan",
  Marriage: "Cuti Pernikahan",
  ChildMarriage: "Cuti Pernikahan Anak",
  Bereavement: "Cuti Kematian Keluarga",
  SickNoCertificate: "Sakit Tanpa Surat Dokter",
};

const splitRoles = (raw?: string, fallback: string[] = []): string[] => {
  const list = (raw ?? "").split(",").map((r) => r.trim()).filter(Boolean);
  return list.length ? list : fallback;
};

/** Peran yang berhak memutuskan cuti: admin personalia outlet karyawan itu. */
function hrRoles(): string[] {
  return splitRoles(process.env.HR_NOTIFY_ROLES, ["HRD-ADM-ADP"]);
}

/**
 * Cadangan, dipakai notification-service HANYA bila outlet itu belum punya satu pun admin
 * personalia. Tanpa ini Head HR korporat ikut menerima setiap pengajuan cuti dari semua
 * outlet, termasuk yang sudah punya admin personalia sendiri.
 */
function hrFallbackRoles(): string[] {
  return splitRoles(process.env.HR_NOTIFY_FALLBACK_ROLES, ["HRD-HRD-HEAD"]);
}

function baseUrl(): string | undefined {
  return internalBaseUrl(process.env.NOTIFICATION_INTERNAL_URL);
}

const fmt = (d: Date) =>
  d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

export type LeaveNotifyEvent = "HRIS_LEAVE_SUBMITTED" | "HRIS_LEAVE_UPDATED";

export async function notifyHrLeave(
  eventCode: LeaveNotifyEvent,
  leave: { id: string; nip: string; leave_type: string; start_date: Date; end_date: Date; duration: number },
): Promise<void> {
  const url = baseUrl();
  const token = process.env.INTERNAL_SYNC_TOKEN;
  if (!url || !token) return; // belum dikonfigurasi — diamkan, jangan ganggu pengajuannya

  try {
    const employee = await prisma.employees.findFirst({
      where: { nip: leave.nip },
      select: { full_name: true, company_code: true },
    });
    // Tanpa perusahaan, penerimanya tidak bisa dibatasi — lebih baik tidak mengirim
    // daripada menyiarkan cuti seseorang ke HR seluruh outlet.
    if (!employee?.company_code) return;

    const company = await prisma.companies.findFirst({
      where: { company_code: employee.company_code },
      select: { location_name: true },
    });

    const range =
      leave.start_date.getTime() === leave.end_date.getTime()
        ? fmt(leave.start_date)
        : `${fmt(leave.start_date)} – ${fmt(leave.end_date)}`;

    await fetch(`${url}/internal/notifications/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-token": token },
      body: JSON.stringify({
        eventCode,
        // Peran HR yang aksesnya mencakup outlet karyawan ini — persis aturan
        // "sesuai akses companies" yang dipakai admin-web.
        resolve: [{ roles: hrRoles(), rolesFallback: hrFallbackRoles(), companyCode: employee.company_code }],
        companyCode: employee.company_code,
        entityId: leave.id,
        // Dibedakan per tanggal supaya pengajuan yang diubah tetap memunculkan
        // notifikasi baru, bukan tertelan dedupe milik pengajuan aslinya.
        dedupeSuffix: `${leave.start_date.toISOString().slice(0, 10)}_${leave.end_date.toISOString().slice(0, 10)}`,
        data: {
          employeeName: employee.full_name ?? leave.nip,
          nip: leave.nip,
          leaveTypeLabel: LEAVE_LABELS[leave.leave_type] ?? leave.leave_type,
          range,
          duration: leave.duration,
          companyCode: employee.company_code,
          companyName: company?.location_name ?? employee.company_code,
        },
      }),
    });
  } catch {
    // Sengaja dibisukan: pengajuan cutinya sudah tersimpan, dan itu yang penting.
  }
}
