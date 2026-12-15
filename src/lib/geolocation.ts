/**
 * Pengambilan lokasi untuk layar absensi, beserta terjemahan kegagalannya.
 *
 * Browser ponsel menolak lokasi karena beberapa sebab yang berbeda, dan semuanya sampai
 * ke halaman sebagai satu kalimat Inggris ("User denied Geolocation") yang tidak memberi
 * tahu karyawan apa yang harus dilakukan:
 *
 *   - izin situs pernah ditolak dan browser mengingatnya (Safari iOS menahannya sampai
 *     diubah dari Pengaturan — permintaan berikutnya langsung gagal tanpa dialog);
 *   - browser-nya sendiri belum diberi izin lokasi oleh Android, jadi situs ditolak
 *     meski izin situsnya "Izinkan";
 *   - halaman dibuka di browser dalam aplikasi (WhatsApp, Instagram, dan sejenisnya)
 *     yang memang memblokir lokasi;
 *   - GPS mati atau sinyalnya lemah, yang muncul sebagai timeout, bukan penolakan.
 *
 * Karena itu kegagalannya dipetakan ke pesan Indonesia yang menyebut langkah perbaikannya,
 * dan permintaan yang gagal karena akurasi tinggi dicoba ulang sekali dengan akurasi
 * rendah — di dalam gedung, fix GPS presisi sering tidak pernah datang sementara lokasi
 * dari jaringan sudah lebih dari cukup untuk memeriksa radius kantor.
 */

export type GeoFailureCode = "unsupported" | "insecure" | "inapp" | "denied" | "unavailable" | "timeout";

export type GeoFailure = {
  code: GeoFailureCode;
  /** Satu kalimat untuk toast. */
  message: string;
  /** Langkah perbaikannya, ditampilkan di kartu lokasi. */
  hint: string;
};

const HIGH: PositionOptions = { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 };
const LOW: PositionOptions = { enableHighAccuracy: false, timeout: 15_000, maximumAge: 30_000 };

/** Browser dalam aplikasi: Instagram, Facebook, Line, TikTok, dan WebView Android. */
const IN_APP = /\bFBAN\b|\bFBAV\b|Instagram|Line\/|TikTok|Twitter|; wv\)/i;

const isIos = () => typeof navigator !== "undefined" && /iPad|iPhone|iPod/.test(navigator.userAgent);

/** Jalur perbaikan izin situs berbeda di iOS dan Android, jadi disebut per perangkat. */
function permissionHint(): string {
  return isIos()
    ? "Buka Pengaturan iPhone → Safari → Lokasi → Tanya atau Izinkan, lalu muat ulang halaman ini. Pastikan juga Layanan Lokasi menyala."
    : "Ketuk ikon gembok di bilah alamat → Izin situs → Lokasi → Izinkan, lalu coba lagi. Pastikan juga izin lokasi untuk browser ini menyala di Pengaturan ponsel.";
}

/**
 * Alasan yang bisa diketahui SEBELUM meminta lokasi. null berarti silakan dicoba.
 */
export function geolocationBlocked(): GeoFailure | null {
  if (typeof window === "undefined") return null;

  if (!window.isSecureContext) {
    return {
      code: "insecure",
      message: "Halaman ini tidak dibuka lewat koneksi aman.",
      hint: "Buka alamatnya dengan https:// agar browser mengizinkan deteksi lokasi.",
    };
  }
  if (!("geolocation" in navigator)) {
    return {
      code: "unsupported",
      message: "Browser ini tidak mendukung deteksi lokasi.",
      hint: "Buka absen.bandjak.com di Chrome atau Safari versi terbaru.",
    };
  }
  if (IN_APP.test(navigator.userAgent)) {
    return {
      code: "inapp",
      message: "Lokasi diblokir oleh browser di dalam aplikasi.",
      hint: "Ketuk menu ⋮ atau ⋯ di pojok, pilih \"Buka di browser\" (Chrome atau Safari), lalu absen dari sana.",
    };
  }

  return null;
}

/** Menerjemahkan kegagalan dari browser ke pesan yang bisa ditindaklanjuti. */
export function describeGeoError(err: unknown): GeoFailure {
  const code = (err as GeolocationPositionError | undefined)?.code;

  if (code === 1 /* PERMISSION_DENIED */) {
    return {
      code: "denied",
      message: "Izin lokasi ditolak, jadi absen belum bisa diproses.",
      hint: permissionHint(),
    };
  }
  if (code === 3 /* TIMEOUT */) {
    return {
      code: "timeout",
      message: "Terlalu lama mendeteksi lokasi.",
      hint: "Pastikan GPS menyala, lalu coba lagi — di dalam gedung kadang perlu mendekat ke jendela atau pintu.",
    };
  }

  return {
    code: "unavailable",
    message: "Lokasi tidak terdeteksi.",
    hint: "Nyalakan GPS / Layanan Lokasi di ponsel, lalu coba lagi.",
  };
}

function once(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

/**
 * Satu posisi, dengan satu percobaan ulang berakurasi rendah.
 *
 * Penolakan izin tidak dicoba ulang: jawabannya tidak akan berubah dalam permintaan yang
 * sama, dan percobaan kedua hanya menunda pesan yang perlu dibaca karyawan.
 */
export async function getPosition(): Promise<GeolocationPosition> {
  try {
    return await once(HIGH);
  } catch (err) {
    if ((err as GeolocationPositionError)?.code === 1) throw err;

    return once(LOW);
  }
}
