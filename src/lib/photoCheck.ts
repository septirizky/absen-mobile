/**
 * Standar foto profil, diperiksa DI HP sebelum apa pun diunggah.
 *
 * Sebelum ini kolom foto menerima gambar apa saja asal bertipe image dan di bawah 5 MB —
 * tangkapan layar Instagram, meme, dan karikatur ikut masuk ke daftar karyawan di
 * admin-web. Pemeriksaannya dua lapis:
 *
 *   1. Bentuk berkasnya — format, ukuran, dimensi, dan rasio. Tangkapan layar ponsel
 *      hampir selalu gugur di sini: rasionya sekitar 9:20, jauh dari foto potret.
 *   2. Wajahnya — model deteksi wajah (BlazeFace, lewat MediaPipe) yang jalan offline di
 *      peramban. Harus ada TEPAT satu wajah, cukup besar, utuh, dan kira-kira di tengah.
 *
 * Lapis pertama diulang di server (`src/lib/imageMeta.ts`), karena pemeriksaan di HP bisa
 * dilewati siapa pun yang memanggil API-nya langsung. Lapis kedua tidak: modelnya hanya
 * ada di sisi peramban, dan itu memang ditujukan untuk menolong karyawan memilih foto
 * yang benar, bukan untuk menahan serangan.
 */

export const PHOTO_RULES = {
  /** Sejalan dengan batas di PUT /api/profile/photo. */
  maxBytes: 5 * 1024 * 1024,
  types: ['image/jpeg', 'image/png', 'image/webp'] as const,
  minSide: 300,
  /** 0,6 ≈ potret 3:5; 1,35 memberi ruang untuk foto mendatar yang masih wajar. */
  minAspect: 0.6,
  maxAspect: 1.35,
  /** Lebar wajah dibanding lebar foto. Di bawah ini wajahnya tenggelam oleh latar. */
  minFaceWidth: 0.18,
};

export type PhotoVerdict = { ok: true } | { ok: false; reason: string };

type Detection = {
  boundingBox?: { originX: number; originY: number; width: number; height: number };
};

let detectorPromise: Promise<{ detect: (image: ImageBitmap) => { detections: Detection[] } } | null> | null = null;

/**
 * Model dimuat sekali per sesi, dan HANYA saat ada foto yang mau diperiksa — berkas
 * WASM-nya belasan megabita sebelum dipadatkan, jadi ia tidak boleh ikut membebani
 * pembukaan halaman absen sehari-hari.
 *
 * Gagal memuat TIDAK memblokir karyawan: ponsel lawas tanpa WASM, atau jaringan outlet
 * yang putus di tengah, akan jatuh ke pemeriksaan bentuk berkas saja. Menolak semua orang
 * karena modelnya tidak terunduh jauh lebih merugikan daripada meloloskan sesekali foto
 * yang kurang pas.
 */
async function loadDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      try {
        const { FilesetResolver, FaceDetector } = await import('@mediapipe/tasks-vision');
        const vision = await FilesetResolver.forVisionTasks('/vendor/mediapipe');
        const options = {
          baseOptions: { modelAssetPath: '/models/blaze_face_short_range.tflite' },
          runningMode: 'IMAGE' as const,
          minDetectionConfidence: 0.5,
        };

        try {
          return await FaceDetector.createFromOptions(vision, {
            ...options,
            baseOptions: { ...options.baseOptions, delegate: 'GPU' as const },
          });
        } catch {
          // Banyak ponsel kelas bawah menolak delegasi GPU; CPU lebih lambat tapi ada di
          // semua perangkat, dan satu gambar diam tetap selesai dalam hitungan detik.
          return await FaceDetector.createFromOptions(vision, options);
        }
      } catch {
        return null;
      }
    })();
  }

  return detectorPromise;
}

async function decode(file: File): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(file);
  } catch {
    return null;
  }
}

/** Memeriksa satu berkas calon foto profil. Pesannya langsung ditampilkan ke karyawan. */
export async function checkProfilePhoto(file: File): Promise<PhotoVerdict> {
  if (!PHOTO_RULES.types.includes(file.type as (typeof PHOTO_RULES.types)[number])) {
    return { ok: false, reason: 'Format foto harus JPG, PNG, atau WEBP.' };
  }
  if (file.size > PHOTO_RULES.maxBytes) {
    return { ok: false, reason: 'Ukuran foto maksimal 5 MB.' };
  }

  const image = await decode(file);
  if (!image) {
    return { ok: false, reason: 'Gambar tidak bisa dibaca. Coba foto lain.' };
  }

  try {
    const { width, height } = image;
    if (width < PHOTO_RULES.minSide || height < PHOTO_RULES.minSide) {
      return { ok: false, reason: `Foto terlalu kecil. Ukuran minimal ${PHOTO_RULES.minSide} × ${PHOTO_RULES.minSide} piksel.` };
    }

    const aspect = width / height;
    if (aspect < PHOTO_RULES.minAspect || aspect > PHOTO_RULES.maxAspect) {
      return {
        ok: false,
        reason: 'Bentuk gambar tidak sesuai foto profil. Tangkapan layar tidak bisa dipakai — gunakan foto potret (3:4) atau persegi.',
      };
    }

    const detector = await loadDetector();
    if (!detector) {
      return { ok: true };
    }

    const faces = detector.detect(image).detections ?? [];
    if (faces.length === 0) {
      // Wajah yang lebarnya di bawah ±15% foto tidak terdeteksi sama sekali oleh model
      // jarak-dekat ini, jadi pesannya menyebut jarak — penyebab paling sering, selain
      // gambar yang memang bukan foto orang.
      return {
        ok: false,
        reason: 'Wajah tidak terdeteksi. Gunakan pasfoto Anda sendiri: menghadap kamera, terlihat jelas, dan diambil dari dada ke atas.',
      };
    }
    if (faces.length > 1) {
      return { ok: false, reason: 'Ada lebih dari satu wajah di foto. Gunakan foto Anda sendiri saja.' };
    }

    const box = faces[0].boundingBox;
    if (!box) {
      return { ok: true };
    }

    if (box.width / width < PHOTO_RULES.minFaceWidth) {
      return { ok: false, reason: 'Wajah terlalu kecil di dalam foto. Ambil dari jarak lebih dekat, dari dada ke atas.' };
    }

    // Toleransi 2% tepi: pendeteksi kerap melaporkan kotak yang sedikit melewati bingkai
    // pada wajah yang sebenarnya utuh.
    const margin = 0.02;
    const cropped = box.originX < -margin * width
      || box.originY < -margin * height
      || box.originX + box.width > width * (1 + margin)
      || box.originY + box.height > height * (1 + margin);
    if (cropped) {
      return { ok: false, reason: 'Wajah terpotong. Pastikan seluruh wajah masuk ke dalam foto.' };
    }

    const centerX = (box.originX + box.width / 2) / width;
    const centerY = (box.originY + box.height / 2) / height;
    if (centerX < 0.2 || centerX > 0.8 || centerY < 0.1 || centerY > 0.8) {
      return { ok: false, reason: 'Posisi wajah terlalu ke pinggir. Letakkan wajah di tengah foto.' };
    }

    return { ok: true };
  } finally {
    image.close();
  }
}
