"use client";

import { useEffect, useState } from "react";
import axios from "axios";
import { Download, X } from "lucide-react";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { useToast } from "@/src/components/ui/Toast";
import SignaturePad from "@/src/features/leave/SignaturePad";
import { saveLetterDraft } from "@/src/features/leave/letterDraft";

/**
 * Step 1 of an ANNUAL leave request: download the "Permohonan Cuti" letter as a PDF.
 * Other leave types (sick, izin, maternity, …) have no such letter and are filed
 * directly with their own proof.
 *
 * Deliberately separate from the request form. Division heads and operational
 * managers still sign it — most on paper, some digitally — so the letter has to exist
 * before the request, which then carries the SIGNED copy as its attachment.
 *
 * The sheet asks for the leave itself (dates, reason), the emergency contact
 * (pre-filled from what the employee saved last time; the server stores it again) and
 * an optional drawn signature (used for this letter only). The leave details are kept
 * on the phone so the request form can start from them.
 */

type Emergency = { name: string; address: string; phone: string; mobile: string };

type Props = {
  open: boolean;
  onClose: () => void;
  dayClassName: (date: Date) => string;
};

const EMPTY: Emergency = { name: "", address: "", phone: "", mobile: "" };

const field =
  "min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";
const area =
  "w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

const toISO = (date: Date | null) =>
  date
    ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
    : "";

/** Pull the server's message out of a failed blob request (the body is a Blob, not JSON). */
async function errorMessage(err: unknown): Promise<string> {
  const data = axios.isAxiosError(err) ? err.response?.data : null;
  if (data instanceof Blob) {
    try {
      const json = JSON.parse(await data.text());
      return json.message ?? json.error ?? "Gagal membuat surat";
    } catch {
      /* not JSON */
    }
  }
  return "Gagal membuat surat";
}

/** The letter is the annual-leave form only. */
const LEAVE_TYPE = "Annual";

export default function LeaveLetterSheet({ open, onClose, dayClassName }: Props) {
  const toast = useToast();
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");
  const [emergency, setEmergency] = useState<Emergency>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);

  // Load the saved contact once per page visit; later openings keep any edits.
  useEffect(() => {
    if (!open || loaded) return;
    axios
      .get("/api/leave/letter")
      .then((res) => setEmergency({ ...EMPTY, ...res.data.data }))
      .catch(() => {
        /* first time or offline: start empty */
      })
      .finally(() => setLoaded(true));
  }, [open, loaded]);

  if (!open) return null;

  const set = (key: keyof Emergency) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setEmergency((c) => ({ ...c, [key]: e.target.value }));

  const download = async () => {
    if (!startDate || !endDate) {
      toast.error("Isi tanggal mulai dan tanggal selesai cuti.");
      return;
    }
    if (!reason.trim()) {
      toast.error("Isi alasan cuti.");
      return;
    }
    if (!emergency.name.trim() || !emergency.mobile.trim()) {
      toast.error("Isi nama dan nomor HP kontak darurat.");
      return;
    }
    setDownloading(true);
    try {
      const res = await axios.post(
        "/api/leave/letter",
        { leaveType: LEAVE_TYPE, startDate, endDate, reason, emergency, signature },
        { responseType: "blob" },
      );
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Permohonan-Cuti-${startDate}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      saveLetterDraft({ leaveType: LEAVE_TYPE, startDate, endDate, notes: reason.trim(), savedAt: toISO(new Date()) });
      toast.success("Surat diunduh. Minta tanda tangan atasan, lalu ajukan cuti dengan surat tersebut.");
      onClose();
    } catch (err) {
      toast.error(await errorMessage(err));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-slate-900/50" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Unduh surat permohonan cuti"
        className="relative z-10 max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:rounded-2xl"
      >
        <div className="mb-1 flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">Surat Permohonan Cuti Tahunan</h2>
          <button onClick={onClose} aria-label="Tutup" className="rounded-lg p-1 text-slate-400">
            <X className="h-5 w-5" />
          </button>
        </div>
        <p className="mb-4 text-xs text-slate-500">
          Data Anda (nama, jabatan, divisi, tanggal masuk) terisi otomatis di surat.
        </p>

        {!loaded ? (
          <p className="py-6 text-center text-sm text-slate-500">Memuat data...</p>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Tanggal Mulai</label>
              <DatePicker
                selected={startDate ? new Date(startDate) : null}
                onChange={(d: Date | null) => {
                  setStartDate(toISO(d));
                  if (endDate && d && toISO(d) > endDate) setEndDate("");
                }}
                dateFormat="dd/MM/yyyy"
                locale="id"
                calendarStartDay={0}
                dayClassName={dayClassName}
                className={field}
                placeholderText="Pilih tanggal"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Tanggal Selesai</label>
              <DatePicker
                selected={endDate ? new Date(endDate) : null}
                onChange={(d: Date | null) => setEndDate(toISO(d))}
                minDate={startDate ? new Date(startDate) : undefined}
                dateFormat="dd/MM/yyyy"
                locale="id"
                calendarStartDay={0}
                dayClassName={dayClassName}
                className={field}
                placeholderText="Pilih tanggal"
                disabled={!startDate}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Alasan Cuti</label>
              <textarea
                className={area}
                rows={2}
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Jelaskan alasan cuti Anda..."
              />
            </div>

            <div className="space-y-3 border-t border-slate-100 pt-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-800">Kontak Darurat</h3>
                <p className="text-xs text-slate-500">Disimpan untuk surat berikutnya.</p>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">Nama</label>
                <input className={field} value={emergency.name} onChange={set("name")} placeholder="Nama kontak darurat" />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">Alamat</label>
                <textarea className={area} rows={2} value={emergency.address} onChange={set("address")} placeholder="Alamat kontak darurat" />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">Nomor HP</label>
                <input className={field} inputMode="tel" value={emergency.mobile} onChange={set("mobile")} placeholder="08xxxxxxxxxx" />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">Telepon Rumah (Opsional)</label>
                <input className={field} inputMode="tel" value={emergency.phone} onChange={set("phone")} placeholder="021xxxxxxx" />
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3">
              <label className="mb-1 block text-sm font-medium text-slate-700">Tanda Tangan Pemohon (Opsional)</label>
              <p className="mb-2 text-xs text-slate-500">
                Dicantumkan di atas nama Anda pada surat. Kosongkan bila ingin menandatangani di kertas.
              </p>
              <SignaturePad onChange={setSignature} />
            </div>
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 rounded-xl bg-slate-100 font-medium text-slate-700 transition active:scale-[0.99]"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={download}
            disabled={!loaded || downloading}
            className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand-600 font-semibold text-white shadow-sm transition active:scale-[0.99] disabled:opacity-60"
          >
            <Download className="h-5 w-5" />
            {downloading ? "Membuat..." : "Unduh Surat"}
          </button>
        </div>
      </div>
    </div>
  );
}
