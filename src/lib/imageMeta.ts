/**
 * Membaca lebar dan tinggi gambar dari kepala berkasnya, tanpa pustaka tambahan.
 *
 * Server tidak bisa ikut memeriksa wajah — modelnya hanya ada di peramban — tapi ia harus
 * tetap menolak bentuk berkas yang jelas bukan pasfoto, supaya aturan foto profil tidak
 * hilang begitu seseorang memanggil API-nya langsung tanpa lewat aplikasi.
 *
 * Hanya tiga format yang diterima, dan ketiganya menaruh ukuran gambar di awal berkas:
 * PNG di blok IHDR, WebP di potongan VP8/VP8L/VP8X, JPEG di penanda SOFn yang dicari
 * dengan melompati segmen satu per satu.
 */

export type ImageSize = { width: number; height: number };

export function readImageSize(buffer: Buffer): ImageSize | null {
  return readPng(buffer) ?? readWebp(buffer) ?? readJpeg(buffer);
}

function readPng(b: Buffer): ImageSize | null {
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47) {
    return null;
  }

  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

function readWebp(b: Buffer): ImageSize | null {
  if (b.length < 30 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') {
    return null;
  }

  const format = b.toString('ascii', 12, 16);
  if (format === 'VP8 ') {
    // Bingkai kunci VP8: ukurannya 14 bita setelah awal potongan, 14 bit per sisi.
    return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (format === 'VP8L') {
    const bits = b.readUInt32LE(21);

    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (format === 'VP8X') {
    const dim = (offset: number) => (b[offset] | (b[offset + 1] << 8) | (b[offset + 2] << 16)) + 1;

    return { width: dim(24), height: dim(27) };
  }

  return null;
}

function readJpeg(b: Buffer): ImageSize | null {
  if (b.length < 4 || b.readUInt16BE(0) !== 0xffd8) {
    return null;
  }

  let offset = 2;
  while (offset + 9 < b.length) {
    if (b[offset] !== 0xff) {
      offset += 1; // bita pengisi di antara segmen
      continue;
    }

    const marker = b[offset + 1];
    // SOF0–SOF15 memuat ukuran gambar; SOF4, SOF8 dan SOF12 bukan penanda bingkai.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: b.readUInt16BE(offset + 5), width: b.readUInt16BE(offset + 7) };
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) {
      offset += 2; // penanda tanpa muatan
      continue;
    }

    offset += 2 + b.readUInt16BE(offset + 2);
  }

  return null;
}
