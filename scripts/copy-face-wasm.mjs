/**
 * Menyalin runtime WASM MediaPipe ke `public/vendor/mediapipe/`.
 *
 * Pemeriksaan foto profil berjalan DI DALAM HP karyawan, dan berkas WASM-nya dilayani
 * dari domain kita sendiri — bukan CDN pihak ketiga: absensi dipakai di outlet dengan
 * jaringan seadanya, dan satu CDN yang tidak bisa diakses tidak boleh membuat orang
 * gagal ganti foto. Berkasnya tidak ikut masuk git (lihat .gitignore); skrip ini jalan
 * otomatis sebelum `npm run build`, termasuk di dalam Docker.
 */
import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

// Paketnya tidak mengekspor path internal lewat `exports`, jadi node_modules ditunjuk
// langsung — skrip ini memang hanya jalan saat build, bukan di peramban.
const source = join(process.cwd(), 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const target = join(process.cwd(), 'public', 'vendor', 'mediapipe');

// Hanya yang dipakai FilesetResolver.forVisionTasks: varian SIMD dan cadangan non-SIMD
// untuk peramban lama. Dua berkas sisanya di paket itu untuk pemuat yang tidak kita pakai.
const files = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_nosimd_internal.js',
  'vision_wasm_nosimd_internal.wasm',
];

await mkdir(target, { recursive: true });
await Promise.all(files.map((f) => copyFile(join(source, f), join(target, f))));
console.log(`[face-wasm] ${files.length} berkas disalin ke public/vendor/mediapipe`);
