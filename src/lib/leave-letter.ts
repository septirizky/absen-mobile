import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb } from "pdf-lib";
import type { CompanyLogo } from "@/src/lib/company-logo";

/**
 * Surat "Permohonan Cuti" as a PDF, laid out after the paper form HR used to hand out.
 *
 * Everything that identifies the employee (name, position, division, join date,
 * company) comes from the database on the server; the employee only supplies the
 * dates, the reason and the emergency contact. The "Diisi oleh bagian Administrasi"
 * box is pre-filled for annual leave from the same entitlement numbers the app shows,
 * so HR checks figures instead of computing them by hand.
 *
 * The employee may sign on the phone before downloading; that PNG is placed above the
 * "Pemohon" line. The division head's and operational manager's signatures stay blank.
 *
 * The letterhead carries the outlet's logo — its own, its brand's, or the group's — so a
 * letter printed on plain paper still looks like it came from the company.
 */

export type LeaveLetterData = {
  company: { name: string; address: string | null };
  /** Letterhead logo, already resolved and fetched. Null prints the name alone. */
  logo: CompanyLogo | null;
  employee: { fullName: string; position: string; department: string; division: string; joinDate: string | null };
  requestDate: string; // ISO yyyy-mm-dd
  leaveTypeLabel: string;
  startDate: string; // ISO
  endDate: string; // ISO
  durationDays: number;
  reason: string;
  emergency: { name: string; address: string; phone: string; mobile: string };
  /** Only for annual leave with a known join date; otherwise the box is left for HR. */
  quota: { year: number; total: number; used: number; requested: number; remaining: number } | null;
  generatedAt: string; // "26 Oktober 2026 14:30", wall clock
  /** The employee's drawn signature (PNG bytes), or null to leave the line for ink. */
  signaturePng: Uint8Array | null;
};

const A4: [number, number] = [595.28, 841.89];
/** Letterhead logo box — the logo is fitted inside it, keeping its proportions. */
const LOGO_BOX = { width: 110, height: 44, gap: 14 };
const MARGIN = 50;
const INK = rgb(0, 0, 0);
const MUTED = rgb(0.35, 0.35, 0.35);

const MONTHS_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

/**
 * "26 Oktober 2026" from an ISO `yyyy-mm-dd`. Spelled out by hand rather than through
 * Intl so the letter reads the same whatever ICU data the server image ships with.
 */
export function longDate(iso: string | null): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} ${MONTHS_ID[m - 1]} ${y}`;
}

/**
 * The standard PDF fonts only encode WinAnsi. Anything outside it (emoji, other
 * scripts) would make pdf-lib throw mid-render, so fold accents and drop the rest —
 * a letter with a missing emoji beats no letter.
 */
function safe(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7e\xa0-\xff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const words = safe(text).split(" ").filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) <= width || !line) {
      line = next;
    } else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function buildLeaveLetterPdf(data: LeaveLetterData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Permohonan Cuti - ${safe(data.employee.fullName)}`);
  doc.setCreator("Absensi Bandar Djakarta");

  const page: PDFPage = doc.addPage(A4);
  const regular = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const right = A4[0] - MARGIN;
  let y = A4[1] - MARGIN;

  const text = (s: string, x: number, yy: number, opts: { font?: PDFFont; size?: number; color?: typeof INK } = {}) =>
    page.drawText(safe(s), { x, y: yy, font: opts.font ?? regular, size: opts.size ?? 11, color: opts.color ?? INK });
  const line = (x1: number, x2: number, yy: number) =>
    page.drawLine({ start: { x: x1, y: yy - 3 }, end: { x: x2, y: yy - 3 }, thickness: 0.6, color: INK });
  /**
   * `Label : value` with the value underlined up to `x2`, like the paper blanks. A value
   * too long for its blank is shrunk (down to 8pt) and only then cut with an ellipsis —
   * "Information Technology / Software Development" ran off the page at 11pt.
   */
  const field = (label: string, value: string, x: number, colon: number, x2: number, yy: number) => {
    text(label, x, yy);
    text(":", colon, yy);
    const room = x2 - colon - 12;
    let v = safe(value);
    let size = 11;
    while (size > 8 && regular.widthOfTextAtSize(v, size) > room) size -= 0.5;
    while (v.length > 1 && regular.widthOfTextAtSize(v, size) > room) v = `${v.slice(0, -2)}…`;
    // Already sanitised; drawn directly so safe() does not strip the WinAnsi ellipsis.
    page.drawText(v, { x: colon + 10, y: yy, font: regular, size, color: INK });
    line(colon + 6, x2, yy);
  };

  // --- Letterhead -------------------------------------------------------------
  // Logo at the left, company name and address beside it. Company name only — the outlet's
  // location_name is not part of the letterhead. No address line at all while the company
  // has none on file.
  const headTop = y;
  // Wrapped against the narrower column even without a logo, so both letterheads break the
  // address in the same place.
  const addressLines = data.company.address
    ? wrap(data.company.address, regular, 10, right - MARGIN - LOGO_BOX.width - LOGO_BOX.gap).slice(0, 2)
    : [];

  const logo = data.logo
    ? data.logo.format === "png"
      ? await doc.embedPng(data.logo.bytes)
      : await doc.embedJpg(data.logo.bytes)
    : null;

  let textX = MARGIN;
  let logoBottom = headTop;
  if (logo) {
    // Scaled to fit the box either way: a brand mark is nearly square, while an outlet's
    // own logo is a wide banner with its name already drawn in.
    const scale = Math.min(LOGO_BOX.width / logo.width, LOGO_BOX.height / logo.height);
    const w = logo.width * scale;
    const h = logo.height * scale;
    // Centred against the name + address block, so neither one hangs below the other.
    const blockHeight = 12 + addressLines.length * 14;
    const top = headTop + Math.max(0, (blockHeight - h) / 2);
    page.drawImage(logo, { x: MARGIN, y: top - h, width: w, height: h });
    textX = MARGIN + w + LOGO_BOX.gap;
    logoBottom = top - h;
  }

  // Dropped by one line height: the name's ascenders used to sit on the top margin.
  y -= 10;
  text(data.company.name.toUpperCase(), textX, y, { font: bold, size: 12 });
  for (const l of addressLines) {
    y -= 14;
    text(l, textX, y, { size: 10 });
  }

  y = Math.min(y, logoBottom + 10) - 24;
  const title = "PERMOHONAN CUTI";
  page.drawText(title, { x: (A4[0] - bold.widthOfTextAtSize(title, 13)) / 2, y, font: bold, size: 13 });

  // --- Employee + request -----------------------------------------------------
  const lx = MARGIN, lColon = MARGIN + 85, lEnd = 290;
  const rx = 305, rColon = 395, rEnd = right;

  // Department and division on their own blanks: joined as "Dept / Divisi" they ran off
  // the page for names like "Information Technology / Software Development".
  y -= 32;
  field("Nama", data.employee.fullName, lx, lColon, lEnd, y);
  field("Tgl Permohonan", longDate(data.requestDate), rx, rColon, rEnd, y);
  y -= 24;
  field("Posisi", data.employee.position, lx, lColon, lEnd, y);
  field("Tgl. Mulai Kerja", longDate(data.employee.joinDate), rx, rColon, rEnd, y);
  y -= 24;
  field("Departemen", data.employee.department, lx, lColon, lEnd, y);
  field("Divisi", data.employee.division, rx, rColon, rEnd, y);

  y -= 30;
  field("Lamanya Cuti", `${data.durationDays} hari`, lx, lColon, lEnd, y);
  field("Dari Tgl", longDate(data.startDate), rx, rColon, rEnd, y);
  y -= 24;
  // Start and end on their own blanks: spelled-out dates are too long to share one.
  field("Jenis Cuti", data.leaveTypeLabel, lx, lColon, lEnd, y);
  field("Sampai Tgl", longDate(data.endDate), rx, rColon, rEnd, y);

  y -= 24;
  text("Alasan Cuti", lx, y);
  text(":", lColon, y);
  const reasonLines = wrap(data.reason, regular, 11, rEnd - lColon - 10).slice(0, 3);
  for (let i = 0; i < 3; i++) {
    if (reasonLines[i]) text(reasonLines[i], lColon + 10, y);
    line(lColon + 6, rEnd, y);
    y -= 20;
  }

  // --- Emergency contact --------------------------------------------------------
  y -= 8;
  text("Dalam Keadaan Darurat, Yang Dapat Dihubungi:", lx, y);
  const eColon = MARGIN + 60;
  y -= 24;
  field("Nama", data.emergency.name, lx, eColon, lEnd, y);
  y -= 22;
  field("Alamat", wrap(data.emergency.address, regular, 11, rEnd - eColon - 10)[0] ?? "", lx, eColon, rEnd, y);
  y -= 22;
  field("Telepon", data.emergency.phone || "-", lx, eColon, lEnd, y);
  field("Hp", data.emergency.mobile, rx + 60, rx + 85, rEnd, y);

  // --- Administration box -------------------------------------------------------
  y -= 26;
  const boxTop = y;
  const bx = MARGIN + 5, bColon = MARGIN + 165, bEnd = right - 10;
  const q = data.quota;
  y -= 18;
  text("Diisi oleh bagian Administrasi :", bx, y);
  y -= 24;
  field("Jatah tahun ini", q ? `Jan  s/d  Des ${q.year}` : "", bx, bColon, 330, y);
  text("Jumlah hari", 345, y);
  text(q ? String(q.total) : "", 420, y);
  line(415, bEnd, y);
  y -= 22;
  field("TOTAL", q ? `${q.total} hari` : "", bx, bColon, bEnd, y);
  y -= 22;
  field("Cuti yang Sudah diambil", q ? `${q.used} hari` : "", bx, bColon, bEnd, y);
  y -= 22;
  field("Cuti yang akan diambil", q ? `${q.requested} hari` : "", bx, bColon, bEnd, y);
  y -= 22;
  field("Sisa Cuti", q ? `${q.remaining} hari` : "", bx, bColon, 330, y);
  y -= 22;
  field("Catatan", "", bx, bColon, bEnd, y);
  y -= 20;
  line(bColon + 6, bEnd, y);
  y -= 12;
  page.drawRectangle({ x: MARGIN, y, width: right - MARGIN, height: boxTop - y, borderColor: INK, borderWidth: 0.8 });

  // --- Checked by ---------------------------------------------------------------
  y -= 26;
  field("Diperiksa oleh", "", bx, bColon, 330, y);
  text("Tanggal", 345, y);
  text(":", 395, y);
  line(400, bEnd, y);
  y -= 22;
  field("Catatan", "", bx, bColon, bEnd, y);
  y -= 20;
  line(bColon + 6, bEnd, y);

  // --- Signatures ---------------------------------------------------------------
  const signature = data.signaturePng ? await doc.embedPng(data.signaturePng) : null;
  y -= 36;
  const cols = [
    { x: MARGIN + 80, top: "Pemohon,", name: data.employee.fullName, role: "Pemohon" },
    { x: A4[0] / 2, top: "Diperiksa oleh,", name: "", role: "Kepala Divisi" },
    { x: right - 80, top: "Disetujui/Tdk disetujui", name: "", role: "Manajer Operasional" },
  ];
  for (const c of cols) {
    const center = (s: string, yy: number, f: PDFFont = regular) =>
      page.drawText(safe(s), { x: c.x - f.widthOfTextAtSize(safe(s), 11) / 2, y: yy, font: f, size: 11 });
    center(c.top, y);
    if (c.name) center(c.name, y - 66);
    if (c.role === "Pemohon" && signature) {
      // Fit inside a 130×38 box between "Pemohon," and the name, keeping the drawing's
      // proportions. The box ends ~8pt above the name's cap height (name baseline is
      // y-66): anchored at y-60 the ink sat right on the letters.
      const boxBottom = y - 50;
      const scale = Math.min(130 / signature.width, 38 / signature.height);
      const w = signature.width * scale, h = signature.height * scale;
      page.drawImage(signature, { x: c.x - w / 2, y: boxBottom, width: w, height: h });
    }
    page.drawLine({ start: { x: c.x - 70, y: y - 72 }, end: { x: c.x + 70, y: y - 72 }, thickness: 0.6 });
    center(c.role, y - 86);
  }

  text(`Dibuat dari aplikasi Absensi pada ${data.generatedAt}`, MARGIN, 22, { size: 8, color: MUTED });

  return doc.save();
}
