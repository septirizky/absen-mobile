"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch, RootState } from "@/src/store";
import AppShell from "@/src/components/layout/AppShell";
import { CalendarX } from "lucide-react";
import { localDateISO, periodOf, periodWindow } from "@/src/lib/walltime";
import { formatDate2 } from "@/src/utils/formatDate";
import { formatTime } from "@/src/utils/formatTime";
import {
  fetchAttendanceHistory,
  setSelectedMonth,
} from "@/src/features/attendance/attendanceSlice";
import { loadEmployee } from "@/src/lib/session";

type Recap = {
  periodDays: number;
  activeDays: number;
  presentDays: number;
  offDays: number;
  leaveDays: number;
  sickDays: number;
  permitDays: number;
  absentDays: number;
  lateDays: number;
  /** Deteksi otomatis — yang cocok dengan chip "Terlambat" di daftar hari. */
  lateDetectedDays: number;
  overtimeHours: number;
};

/** Satu angka rekap. Warna hanya untuk tiga hal yang perlu menonjol; sisanya netral. */
function Stat({ value, label, tone }: { value: number; label: string; tone?: "sea" | "brand" | "amber" }) {
  const box =
    tone === "sea" ? "bg-sea-50" : tone === "brand" ? "bg-brand-50" : tone === "amber" ? "bg-amber-50" : "bg-slate-50";
  const num =
    tone === "sea" ? "text-sea-700" : tone === "brand" ? "text-brand-700" : tone === "amber" ? "text-amber-700" : "text-slate-900";

  return (
    <div className={`rounded-xl ${box} p-2.5 text-center`}>
      <p className={`text-lg font-bold ${num}`}>{value}</p>
      <p className="text-[11px] text-slate-500">{label}</p>
    </div>
  );
}

export default function HistoryPage() {
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();

  const { user, history, selectedMonth } = useSelector(
    (state: RootState) => state.attendance
  );

  const prensentStatuses = ["Present", "Tepat Waktu", "Terlambat"];

  /**
   * Rekap periode, diambil dari hris-service lewat /api/recap.
   *
   * Tidak dihitung di sini walau datanya ada di database yang sama: hitungannya halus —
   * cuti dijumlahkan per tanggal unik, hari libur dan hari hadir diambil dari kalkulator
   * yang dipakai payroll — dan implementasi kedua cepat atau lambat akan berbeda dari slip
   * gaji. Karyawan tidak boleh melihat dua kebenaran tentang bulannya sendiri.
   */
  const [recap, setRecap] = useState<Recap | null>(null);

  // Status is null while a tap waits for its shift, so guard before matching.
  const present = history.filter(
    (a) => a.Status !== null && prensentStatuses.includes(a.Status)
  ).length;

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
      if (!user) {
        dispatch({ type: "attendance/setUser", payload: parsed });
      }
      dispatch(
        fetchAttendanceHistory({
          nip: parsed.NIP as string,
          period: selectedMonth,
        })
      );

      setRecap(null);
      try {
        const res = await axios.get("/api/recap", { params: { period: selectedMonth } });
        if (!cancelled) setRecap(res.data?.data ?? null);
      } catch {
        // Rekap gagal dimuat bukan alasan menyembunyikan daftar harinya — bagian itu
        // datang dari sumber lain dan tetap berguna sendirian.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedMonth, router, dispatch]);

  const getMonthName = (dateStr: string) => {
    const date = new Date(dateStr + "-01");
    return date.toLocaleString("id-ID", { month: "long", year: "numeric" });
  };

  /**
   * Rentang periode dieja di sisi pilihan, bukan hanya nama bulannya.
   *
   * "Agustus 2026" sendirian membuat orang membacanya sebagai 1–31 Agustus, padahal
   * periodenya 26 Juli–25 Agustus. Ketidakcocokan itulah yang membuat layar beranda
   * menampilkan 0 keterlambatan sementara gaji sudah dipotong atas tiga di antaranya.
   */
  const periodLabel = (period: string) => {
    const { from, to } = periodWindow(period);
    const d = (iso: string) =>
      new Date(iso + "T00:00:00").toLocaleDateString("id-ID", { day: "numeric", month: "short" });

    return `${getMonthName(period)} (${d(from)} – ${d(to)})`;
  };

  /** Status chip colours. `null` = tap recorded, hours not computed yet. */
  const statusChip = (status: string | null, pending?: boolean) => {
    if (pending || !status) return "bg-amber-50 text-amber-700";
    if (status === "Terlambat") return "bg-amber-50 text-amber-700";
    if (status === "Tidak Hadir") return "bg-brand-50 text-brand-700";
    return "bg-sea-50 text-sea-700";
  };

  return (
    <AppShell>
      {/* Month picker + totals */}
      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5">
        <label htmlFor="month" className="mb-1.5 block text-sm font-medium text-slate-700">
          Periode
        </label>
        <select
          id="month"
          value={selectedMonth}
          onChange={(e) => dispatch(setSelectedMonth(e.target.value))}
          className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
        >
          {[...Array(6)].map((_, i) => {
            // Mundur dari periode BERJALAN, bukan dari bulan kalender: pada tanggal 26 ke
            // atas keduanya sudah berbeda.
            const [py, pm] = periodOf(localDateISO()).split("-").map(Number);
            const date = new Date(py, pm - 1 - i, 1);
            const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
            return (
              <option key={i} value={value}>
                {periodLabel(value)}
              </option>
            );
          })}
        </select>

        {recap ? (
          <>
            {/* Enam kotak ini adalah PARTISI hari aktif: hadir + libur + cuti + sakit +
                izin + alpa = hari aktif. Alpa ikut ditampilkan justru supaya jumlahnya pas
                — daftar tanpa alpa terlihat seperti ada hari yang hilang. */}
            <p className="mt-3 text-xs text-slate-500">
              {recap.activeDays} hari aktif dari {recap.periodDays} hari periode
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <Stat value={recap.presentDays} label="Hadir" tone="sea" />
              <Stat value={recap.offDays} label="Libur" />
              <Stat value={recap.leaveDays} label="Cuti" />
              <Stat value={recap.sickDays} label="Sakit" />
              <Stat value={recap.permitDays} label="Izin" />
              <Stat value={recap.absentDays} label="Alpa" tone="brand" />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Stat value={recap.lateDetectedDays ?? recap.lateDays} label="Terlambat" tone="amber" />
              <Stat value={recap.overtimeHours} label="Lembur (jam)" />
            </div>
          </>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-slate-50 p-3 text-center">
              <p className="text-xl font-bold text-slate-900">{history.length}</p>
              <p className="text-xs text-slate-500">Hari Tercatat</p>
            </div>
            <div className="rounded-xl bg-sea-50 p-3 text-center">
              <p className="text-xl font-bold text-sea-700">{present}</p>
              <p className="text-xs text-sea-700/80">Hari Hadir</p>
            </div>
          </div>
        )}
      </section>

      {/* One card per day. The old 5-column table forced a horizontal squeeze on
          a phone, making every cell unreadable. */}
      <section className="mt-4 space-y-3">
        {history.length === 0 ? (
          <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-900/5">
            <CalendarX className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm text-slate-500">Belum ada absensi pada periode ini</p>
          </div>
        ) : (
          history.map((item, idx) => (
            <article
              key={idx}
              className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-slate-900">{formatDate2(item.DateIn)}</p>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${statusChip(
                    item.Status,
                    item.Pending,
                  )}`}
                >
                  {item.Pending || !item.Status ? "Menunggu shift" : item.Status}
                </span>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-slate-400">Masuk</p>
                  <p className="font-mono font-semibold tabular-nums text-slate-800">
                    {item.CheckInTime ? formatTime(item.CheckInTime) : "--:--"}
                  </p>
                  <p className="truncate text-xs text-slate-400">
                    {item.CheckInLocation ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Pulang</p>
                  <p className="font-mono font-semibold tabular-nums text-slate-800">
                    {item.CheckOutTime ? formatTime(item.CheckOutTime) : "--:--"}
                  </p>
                  <p className="truncate text-xs text-slate-400">
                    {item.CheckOutLocation ?? "—"}
                  </p>
                </div>
              </div>

              {item.TotalWorkHour && (
                <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500">
                  Total jam kerja{" "}
                  <span className="font-mono font-semibold text-slate-700">
                    {item.TotalWorkHour}
                  </span>
                </p>
              )}
            </article>
          ))
        )}
      </section>
    </AppShell>
  );
}
