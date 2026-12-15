"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch, RootState } from "@/src/store";
import { fetchLeaves, submitLeave } from "@/src/features/leave/leaveSlice";
import AppShell from "@/src/components/layout/AppShell";
import { CalendarDays, CalendarX, FileDown, Lock, Pencil, Plus } from "lucide-react";
import LeaveLetterSheet from "@/src/features/leave/LeaveLetterSheet";
import { clearLetterDraft, loadLetterDraft } from "@/src/features/leave/letterDraft";
import { useToast } from "@/src/components/ui/Toast";
import { setUser } from "@/src/features/attendance/attendanceSlice";
import { formatDate } from "@/src/utils/formatDate";
import DatePicker, { registerLocale } from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { id as idLocale } from "date-fns/locale";
import { useHolidays, localKey } from "@/src/hooks/useHolidays";
import { loadEmployee } from "@/src/lib/session";

// Indonesian month/day names inside the calendar popup.
registerLocale("id", idLocale);

export default function LeavePage() {
  const toast = useToast();
  const router = useRouter();

  const dispatch = useDispatch<AppDispatch>();
  const { leaves, loading } = useSelector((state: RootState) => state.leave);
  const { user } = useSelector((state: RootState) => state.attendance);

  // Annual leave only unlocks on the first work anniversary (also enforced by the API).
  // Only ANNUAL leave is locked: sick leave, izin, maternity and the rest stay available
  // to new staff, so the request button itself is never disabled.
  const annualLocked = user?.LeaveUnlocked === false;
  const defaultLeaveType = annualLocked ? "Sick" : "Annual";

  const [showForm, setShowForm] = useState(false);
  const [leaveType, setLeaveType] = useState("Annual");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [notes, setNotes] = useState("");
  const [attachment, setAttachment] = useState<File | null>(null);
  const [editingLeaveId, setEditingLeaveId] = useState<string | null>(null);
  const [showLetter, setShowLetter] = useState(false);
  // Days the chosen range is charged, from the server: the employee's days off inside it
  // (weekend for back office, L shifts, holidays) are not counted.
  const [counted, setCounted] = useState<{ days: number; offDays: number } | null>(null);
  // Set when the new-request form was pre-filled from the last downloaded letter.
  const [draftFrom, setDraftFrom] = useState<string | null>(null);

  /**
   * Open a NEW request. The letter is step 1 and is usually signed days earlier, so the
   * form starts from what that letter said rather than asking for it all again.
   */
  const openNewRequest = () => {
    const draft = loadLetterDraft();
    if (draft) {
      setLeaveType(draft.leaveType);
      setStartDate(draft.startDate);
      setEndDate(draft.endDate);
      setNotes(draft.notes);
      setDraftFrom(draft.savedAt);
    } else {
      setLeaveType(defaultLeaveType);
      setDraftFrom(null);
    }
    setShowForm(true);
  };

  const discardDraft = () => {
    clearLetterDraft();
    setLeaveType(defaultLeaveType);
    setStartDate("");
    setEndDate("");
    setNotes("");
    setDraftFrom(null);
  };

  const resetFrom = () => {
    setLeaveType(defaultLeaveType);
    setStartDate("");
    setEndDate("");
    setNotes("");
    setAttachment(null);
    setEditingLeaveId(null);
    setDraftFrom(null);
    setShowForm(false);
  };

  const leaveTypeLabels: Record<string, string> = {
    Annual: "Cuti Tahunan",
    Sick: "Cuti Sakit",
    Unpaid: "Cuti Potong Gaji",
    Maternity: "Cuti Melahirkan",
    Paternity: "Cuti Istri Melahirkan",
    Marriage: "Cuti Pernikahan",
    ChildMarriage: "Cuti Pernikahan Anak",
    Bereavement: "Cuti Kematian Keluarga",
    // Hanya untuk MENAMPILKAN riwayat: kedua jenis ini disetel HR, tidak ada di pilihan
    // di bawah. Tanpa labelnya, riwayat karyawan akan menampilkan kode mentahnya.
    SickNoCertificate: "Sakit Tanpa Surat Dokter",
    ReplacementDayOff: "Libur Pengganti",
  };

  const leaveTypeLimits: Record<string, number | null> = {
    Annual: null,
    Sick: null,
    Maternity: 90,
    Paternity: 2,
    Marriage: 3,
    ChildMarriage: 2,
    Bereavement: 2,
    Unpaid: null,
  };

  const leaveOptions = [
    { value: "Sick", label: "Sakit" },
    { value: "Unpaid", label: "Izin" },
    { value: "Annual", label: "Cuti Tahunan" },
    { value: "Maternity", label: "Cuti Melahirkan" },
    { value: "Paternity", label: "Cuti Istri Melahirkan" },
    { value: "Marriage", label: "Cuti Pernikahan" },
    { value: "ChildMarriage", label: "Cuti Pernikahan Anak" },
    { value: "Bereavement", label: "Cuti Kematian Keluarga" },
  ];

  useEffect(() => {
    let cancelled = false;
    // Cookie-first — see src/lib/session.ts. A missing localStorage cache is recoverable.
    (async () => {
      const parsed = await loadEmployee();
      if (cancelled) return;
      if (!parsed) {
        router.push("/login");
        return;
      }
      dispatch(setUser(parsed));
      dispatch(fetchLeaves(parsed.NIP as string));
    })();

    return () => {
      cancelled = true;
    };
  }, [router, dispatch]);

  useEffect(() => {
    if (!startDate || !endDate) {
      setCounted(null);
      return;
    }
    let cancelled = false;
    (async () => {
      let result: { days: number; offDays: number } | null = null;
      try {
        const res = await fetch(
          `/api/leave/days?type=${encodeURIComponent(leaveType)}&start=${startDate}&end=${endDate}`,
          { credentials: "include" },
        );
        const json = await res.json();
        if (res.ok && json?.data) result = { days: json.data.days, offDays: json.data.offDays };
      } catch {
        /* offline: fall back to the calendar span below */
      }
      if (cancelled) return;
      const calendar =
        (new Date(endDate).getTime() - new Date(startDate).getTime()) / (1000 * 60 * 60 * 24) + 1;
      const duration = result?.days ?? calendar;
      setCounted(result);

      const limit =
        leaveType === "Annual" ? remainingLeave : leaveTypeLimits[leaveType];

      if (limit !== null && duration > limit) {
        toast.error(`${leaveTypeLabels[leaveType]} maksimal ${limit} hari.`);
        setEndDate("");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [startDate, endDate, leaveType]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const nip = user?.NIP;
    if (!nip) {
      toast.error("Data pengguna tidak ditemukan. Silakan login ulang.");
      return;
    }

    const formData = new FormData();
    formData.append("NIP", nip.toString());
    formData.append("LeaveType", leaveType);
    formData.append("StartDate", startDate);
    formData.append("EndDate", endDate);
    formData.append("Notes", notes);
    if (attachment) {
      formData.append("AttachmentURL", attachment);
    }

    if (editingLeaveId) {
      formData.append("LeaveID", editingLeaveId);
    }

    dispatch(submitLeave(formData));
    // The letter has become a request; the next one should start clean.
    if (!editingLeaveId) clearLetterDraft();
    resetFrom();
  };

  // Entitlement and usage are computed server-side from the HR rules and the
  // `leaves` table (lib/leave-quota + lib/employee). Recomputing them here from
  // the loaded page of requests would drift — the list is filtered, the rule is not.
  const totalLeave = user?.TotalLeave ?? null;
  const approvedDays = user?.LeaveUsed ?? 0;
  const remainingLeave = user?.LeaveRemaining ?? null;

  // Red days, like a wall calendar: weekends plus national holidays.
  const holidays = useHolidays(new Date().getFullYear());
  const dayClassName = (date: Date) => {
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    return weekend || holidays[localKey(date)] ? "dp-red-day" : "";
  };

  const leaveLabel = (type: string) =>
    ({
      Annual: "Cuti Tahunan",
      Sick: "Sakit",
      Unpaid: "Cuti Tanpa Gaji",
      Maternity: "Cuti Melahirkan",
      Paternity: "Cuti Ayah",
      Marriage: "Cuti Menikah",
      ChildMarriage: "Menikahkan Anak",
      Bereavement: "Duka Cita",
      SickNoCertificate: "Sakit Tanpa Surat",
    })[type] ?? "Izin";

  const statusChip = (status: string) =>
    status === "Approved"
      ? "bg-sea-50 text-sea-700"
      : status === "Rejected"
        ? "bg-brand-50 text-brand-700"
        : "bg-amber-50 text-amber-700";

  const statusLabel = (status: string) =>
    status === "Approved" ? "Disetujui" : status === "Rejected" ? "Ditolak" : "Menunggu";

  const field =
    "min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

  return (
    <AppShell>
      {/* Summary + primary action. The button is full width on its own row: side
          by side with the text it wrapped badly on narrow phones. */}
      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5">
        <p className="text-sm text-slate-500">
          {remainingLeave === null ? "Cuti Terpakai" : "Sisa Cuti Tahunan"}
        </p>
        <p className="mt-0.5 text-3xl font-bold text-slate-900">
          {remainingLeave === null ? approvedDays : remainingLeave}
          <span className="ml-1 text-base font-medium text-slate-400">hari</span>
        </p>
        <p className="mt-0.5 text-xs text-slate-400">
          {remainingLeave === null
            ? "tahun ini — tanggal bergabung belum diisi"
            : `dari total ${totalLeave} hari · terpakai ${approvedDays} hari`}
        </p>

        {/* The allowance exists from day one but only unlocks on the first work
            anniversary, so show both numbers rather than a bare 0. */}
        {user && !user.LeaveUnlocked && user.LeaveUnlockDate && (
          <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Cuti tahunan dapat digunakan mulai {formatDate(user.LeaveUnlockDate)} (setelah
              1 tahun bekerja).
            </span>
          </p>
        )}

        {!showForm && (
          <div className="mt-4 space-y-2">
            {/* Two separate steps: the letter is printed or shared and signed by the
                division head and operational manager first — many of them on paper —
                and only the signed copy goes with the request. */}
            <button
              onClick={openNewRequest}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 font-semibold text-white shadow-sm transition active:scale-[0.99]"
            >
              <Plus className="h-5 w-5" />
              Ajukan Cuti / Perizinan
            </button>
            {/* Disabled, not hidden, before the first work anniversary: the date it
                unlocks is shown in the amber note above. */}
            <button
              onClick={() => setShowLetter(true)}
              disabled={annualLocked}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-brand-600 bg-white font-semibold text-brand-700 transition active:scale-[0.99] disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400"
            >
              <FileDown className="h-5 w-5" />
              Unduh Surat Cuti Tahunan
            </button>
            {!annualLocked && (
            <p className="text-xs text-slate-500">
              Untuk cuti tahunan: unduh surat terlebih dahulu, minta tanda tangan Kepala Divisi dan
              Manajer Operasional, lalu ajukan cuti dengan melampirkan surat yang sudah ditandatangani.
            </p>
            )}
          </div>
        )}
      </section>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="mt-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5"
        >
          <h2 className="mb-3 font-semibold text-slate-900">
            {editingLeaveId ? "Ubah Pengajuan" : "Pengajuan Baru"}
          </h2>

          {draftFrom && !editingLeaveId && (
            <div className="mb-3 flex items-start justify-between gap-2 rounded-xl bg-sea-50 px-3 py-2 text-xs text-sea-700">
              <span>Diisi dari surat yang Anda unduh pada {formatDate(draftFrom)}.</span>
              <button type="button" onClick={discardDraft} className="shrink-0 font-semibold underline">
                Kosongkan
              </button>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Jenis Cuti / Perizinan
              </label>
              <select
                className={field}
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value)}
              >
                {leaveOptions.map((opt) => {
                  const locked = annualLocked && opt.value === "Annual";
                  return (
                    <option key={opt.value} value={opt.value} disabled={locked}>
                      {locked ? `${opt.label} (belum tersedia)` : opt.label}
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Stacked, not side by side: two date pickers in half-width columns
                were unusable at 320px. */}
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Tanggal Mulai
              </label>
              <DatePicker
                selected={startDate ? new Date(startDate) : null}
                onChange={(date: Date | null) =>
                  setStartDate(
                    date
                      ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
                      : "",
                  )
                }
                dateFormat="dd/MM/yyyy"
                locale="id"
                calendarStartDay={0}
                dayClassName={dayClassName}
                className={field}
                placeholderText="Pilih tanggal"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Tanggal Selesai
              </label>
              <DatePicker
                selected={endDate ? new Date(endDate) : null}
                onChange={(date: Date | null) =>
                  setEndDate(
                    date
                      ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
                      : "",
                  )
                }
                minDate={startDate ? new Date(startDate) : undefined}
                dateFormat="dd/MM/yyyy"
                locale="id"
                calendarStartDay={0}
                dayClassName={dayClassName}
                className={field}
                placeholderText="Pilih tanggal"
                disabled={!startDate}
              />
              {counted && (
                <p className="mt-1.5 text-xs text-slate-500">
                  Dihitung <span className="font-semibold text-slate-700">{counted.days} hari</span>
                  {counted.offDays > 0 && ` — ${counted.offDays} hari libur tidak dipotong`}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Alasan Cuti / Perizinan
              </label>
              <textarea
                className="w-full rounded-xl border border-slate-300 bg-white p-3 text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
                rows={3}
                placeholder="Jelaskan alasan cuti / perizinan Anda..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                {leaveType === "Annual"
                  ? "Surat Cuti Tahunan yang Sudah Ditandatangani (Opsional)"
                  : leaveType === "Sick"
                    ? "Surat Dokter (Opsional)"
                    : "Bukti Lampiran (Opsional)"}
              </label>
              {leaveType === "Annual" && (
                <p className="mb-1.5 text-xs text-slate-500">
                  Unggah foto atau PDF surat yang sudah ditandatangani atasan.
                </p>
              )}
              <input
                type="file"
                accept="image/*,application/pdf"
                className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-700"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    setAttachment(e.target.files[0]);
                  }
                }}
              />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-12 rounded-xl bg-slate-100 font-medium text-slate-700 transition active:scale-[0.99]"
            >
              Batal
            </button>
            <button
              type="submit"
              className="min-h-12 rounded-xl bg-brand-600 font-semibold text-white shadow-sm transition active:scale-[0.99]"
            >
              Ajukan
            </button>
          </div>
        </form>
      )}

      <LeaveLetterSheet
        open={showLetter}
        onClose={() => setShowLetter(false)}
        dayClassName={dayClassName}
      />

      <section className="mt-4 space-y-3">
        {loading ? (
          <p className="py-6 text-center text-sm text-slate-500">Memuat data cuti...</p>
        ) : leaves.length === 0 ? (
          <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-900/5">
            <CalendarX className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm text-slate-500">Belum ada pengajuan cuti</p>
          </div>
        ) : (
          leaves.map((leave: any, idx: number) => (
            <article
              key={idx}
              className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="truncate font-semibold text-slate-900">
                  {leaveLabel(leave.LeaveType)}
                </p>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${statusChip(leave.Status)}`}
                >
                  {statusLabel(leave.Status)}
                </span>
              </div>

              <div className="mt-2 flex items-center gap-2 text-sm text-slate-600">
                <CalendarDays className="h-4 w-4 shrink-0 text-slate-400" />
                <span>
                  {formatDate(leave.StartDate)} — {formatDate(leave.EndDate)}
                </span>
                <span className="ml-auto shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                  {leave.Duration} hari
                </span>
              </div>

              {leave.Notes && (
                <p className="mt-2 text-sm text-slate-600">{leave.Notes}</p>
              )}
              {leave.Reason && (
                <p className="mt-1 text-sm text-brand-700">Alasan: {leave.Reason}</p>
              )}

              {leave.Status === "Pending" && (
                <button
                  onClick={() => {
                    setLeaveType(leave.LeaveType);
                    setStartDate(leave.StartDate?.split("T")[0]);
                    setEndDate(leave.EndDate?.split("T")[0]);
                    setNotes(leave.Notes || "");
                    setEditingLeaveId(leave._id || leave.id);
                    setShowForm(true);
                  }}
                  className="mt-3 flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-slate-50 text-sm font-medium text-slate-700 transition active:scale-[0.99]"
                >
                  <Pencil className="h-4 w-4" />
                  Ubah Pengajuan
                </button>
              )}
            </article>
          ))
        )}
      </section>
    </AppShell>
  );
}
