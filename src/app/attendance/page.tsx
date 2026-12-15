"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import axios from "axios";
import { useDispatch, useSelector } from "react-redux";
import { AppDispatch, RootState } from "@/src/store";
import AppShell from "@/src/components/layout/AppShell";
import { LogIn, LogOut, MapPin } from "lucide-react";
import { useToast } from "@/src/components/ui/Toast";
import { formatDate } from "@/src/utils/formatDate";
import { formatTime } from "@/src/utils/formatTime";
import { loadEmployee } from "@/src/lib/session";
import { GeoFailure, describeGeoError, geolocationBlocked, getPosition } from "@/src/lib/geolocation";
import {
  setUser,
  setCanCheckIn,
  setCanCheckOut,
  setLocationName,
  setTodayAttendance,
  setLoading,
  fetchTodayAttendance,
} from "@/src/features/attendance/attendanceSlice";

function isSameHourAndMinute(time1: string, time2: string): boolean {
  const [h1, m1] = time1.split(":");
  const [h2, m2] = time2.split(":");
  return h1 === h2 && m1 === m2;
}

// Helper agar aman menghadapi berbagai penamaan properti nip di localStorage
function getNipFrom(obj: any): string | undefined {
  return (
    obj?.NIP ??
    obj?.nip ??
    obj?.employeeNip ??
    obj?.EmployeeNIP ??
    obj?.employee?.NIP
  );
}

type PunchMode = "checkin" | "checkout";
/** Tombol yang diaktifkan setelah lokasi lolos — satu, atau keduanya. */
type AreaMode = PunchMode | PunchMode[];

export default function AttendancePage() {
  const toast = useToast();
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();

  const {
    user,
    todayAttendance,
    canCheckIn,
    canCheckOut,
    locationName,
    loading,
  } = useSelector((state: RootState) => state.attendance);

  /**
   * Keterlambatan pada PERIODE GAJI berjalan (26→25), bukan bulan kalender.
   *
   * Dulu dihitung dari riwayat sebulan kalender yang sudah dimuat halaman ini. Dua
   * masalah: ia menarik seluruh riwayat plus query tap mentah hanya untuk satu angka, dan
   * rentangnya tidak sama dengan yang dipakai payroll — dari tanggal 26 sampai akhir bulan,
   * layar ini menampilkan 0 sementara gaji sudah dihitung atas keterlambatan itu.
   */
  const [late, setLate] = useState(0);

  /**
   * Kegagalan deteksi lokasi, ditahan di layar sampai berhasil.
   *
   * Dulu hanya lewat toast: toast-nya hilang beberapa detik kemudian dan kartu lokasi
   * tertinggal berbunyi "Mendeteksi lokasi…" selamanya, tanpa cara mencoba lagi selain
   * memuat ulang halaman. Padahal justru penolakan izin yang paling sering terjadi di
   * Safari dan browser bawaan Android, dan itu perlu dibaca sampai diperbaiki.
   */
  const [geoError, setGeoError] = useState<GeoFailure | null>(null);
  const [areaMode, setAreaMode] = useState<AreaMode>("checkin");

  useEffect(() => {
    let cancelled = false;

    (async () => {
      // Cookie-first: a missing localStorage cache is recoverable from /api/profile, so a
      // reload after Safari evicted it no longer bounces between /login and /attendance.
      const parsed = await loadEmployee();
      if (cancelled) return;
      if (!parsed) {
        router.push("/login");
        return;
      }

      const nip = getNipFrom(parsed);

      if (!nip) {
        toast.error("Data NIP tidak ditemukan. Silakan login ulang.");
        router.push("/login");
        return;
      }

      // Simpan user apa adanya (agar nama/divisi dsb tetap muncul)
      dispatch(setUser({ ...parsed, NIP: nip }));

      // Panggil data berdasarkan NIP
      dispatch(fetchTodayAttendance(nip));

      try {
        const res = await axios.get("/api/late-summary");
        if (!cancelled) setLate(Number(res.data?.data?.late ?? 0));
      } catch {
        // Angka pelengkap, bukan inti layar ini: gagal memuatnya tidak boleh menghalangi
        // tombol absen. Tetap 0, dan riwayat lengkapnya ada di tab Riwayat.
      }

      // Cek akses area & status hari ini
      checkToday(nip);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const checkToday = async (nip: string) => {
    const res = await fetch(
      `/api/attendance/today?nip=${encodeURIComponent(nip)}`
    );
    const result = await res.json();

    // `nextAction` is only sent for employees allowed to punch repeatedly (tier 5). For
    // them the attendance row cannot answer "what comes next" — it shows the first tap as
    // in and the last as out however many pairs there were — so the server decides from the
    // tap parity and this screen just follows it.
    const nextAction = result?.nextAction ?? result?.data?.nextAction ?? null;

    if (result?.data) {
      dispatch(setTodayAttendance(result.data));
      if (result.data.previousOpen && nextAction === "checkin") {
        // Tier 5 (multi-punch) dengan hari lama yang belum ditutup: hari ini belum ada tap,
        // jadi server menyarankan Masuk — tetapi Pulang tetap harus bisa ditekan untuk
        // menutup hari lama itu lebih dulu. Selain tier 5, cabang di bawah sudah hanya
        // menawarkan Pulang, dan Masuk terbuka setelah hari lama tertutup.
        detectAreaAccess(nip, ["checkin", "checkout"]);
      } else if (nextAction) {
        dispatch(nextAction === "checkin" ? setCanCheckOut(false) : setCanCheckIn(false));
        detectAreaAccess(nip, nextAction);
      } else if (!result.data.CheckOutTime) {
        detectAreaAccess(nip, "checkout");
      }
    } else {
      detectAreaAccess(nip, nextAction ?? "checkin");
    }
  };

  const detectAreaAccess = async (
    nip: string,
    modeOrModes: AreaMode,
  ) => {
    // Satu pemeriksaan lokasi cukup untuk dua tombol: endpoint Masuk dan Pulang memakai
    // aturan area yang sama.
    const modes = Array.isArray(modeOrModes) ? modeOrModes : [modeOrModes];
    const mode = modes[0];
    setAreaMode(modeOrModes);

    const blocked = geolocationBlocked();
    if (blocked) {
      setGeoError(blocked);
      return;
    }

    let coords: GeolocationCoordinates;
    try {
      ({ coords } = await getPosition());
      setGeoError(null);
    } catch (err) {
      // Pesannya tinggal di kartu lokasi, bukan di toast yang keburu hilang.
      setGeoError(describeGeoError(err));
      return;
    }

    const res = await fetch(`/api/attendance/${mode}`, {
      method: mode === "checkin" ? "POST" : "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        employee: { NIP: nip },
        latitude: coords.latitude,
        longitude: coords.longitude,
        _validateOnly: true,
      }),
    });

    const result = await res.json();

    if (res.ok && result.locationMatch) {
      dispatch(setLocationName(result.locationName));
      if (modes.includes("checkin")) dispatch(setCanCheckIn(true));
      if (modes.includes("checkout")) dispatch(setCanCheckOut(true));
    } else {
      // Show what the server actually said. Reporting every failure as
      // "di luar area kantor" made an access problem (403 — mobile attendance
      // switched off) look like a GPS problem, sending people to the wrong fix.
      toast.notify({
        tone: "error",
        message:
          result?.error ??
          (res.ok
            ? "Anda di luar area kantor. Tidak bisa absen."
            : "Tidak dapat memeriksa lokasi. Coba lagi."),
        duration: 5000,
      });
    }
  };

  /** Dari tombol "Coba lagi": permintaan izin yang berangkat dari ketukan karyawan. */
  const retryLocation = () => {
    const nip = getNipFrom(user);
    if (!nip) return;
    setGeoError(null);
    detectAreaAccess(nip, areaMode);
  };

  const handleAction = async (type: "checkin" | "checkout") => {
    if (!user) return;

    const nip = getNipFrom(user);
    if (!nip) {
      toast.error("NIP tidak ditemukan pada sesi pengguna.");
      return;
    }

    dispatch(setLoading(true));

    const now = new Date();
    const nowTime = now.toTimeString().split(" ")[0].slice(0, 5);

    if (type === "checkin" && todayAttendance?.CheckOutTime) {
      const checkoutTime = todayAttendance.CheckOutTime.slice(0, 5);
      if (isSameHourAndMinute(nowTime, checkoutTime)) {
        toast.error("Tidak dapat Check-In di menit yang sama dengan Check-Out.");
        dispatch(setLoading(false));
        return;
      }
    }

    if (type === "checkout" && todayAttendance?.CheckInTime) {
      const checkinTime = todayAttendance.CheckInTime.slice(0, 5);
      if (isSameHourAndMinute(nowTime, checkinTime)) {
        toast.error("Tidak dapat Check-Out di menit yang sama dengan Check-In.");
        dispatch(setLoading(false));
        return;
      }
    }

    const blocked = geolocationBlocked();
    if (blocked) {
      setGeoError(blocked);
      toast.error(blocked.message);
      dispatch(setLoading(false));
      return;
    }

    let coords: GeolocationCoordinates;
    try {
      ({ coords } = await getPosition());
      setGeoError(null);
    } catch (err) {
      const failure = describeGeoError(err);
      setGeoError(failure);
      toast.error(failure.message);
      dispatch(setLoading(false));
      return;
    }

    try {
      const res = await fetch(`/api/attendance/${type}`, {
        method: type === "checkin" ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          employee: { NIP: nip },
          latitude: coords.latitude,
          longitude: coords.longitude,
        }),
      });

      const data = await res.json();

      if (res.ok) {
        // A retroactive close settles an EARLIER day, not today. Saying "Check-Out
        // berhasil" would read as if today were done, so name the date and the hour
        // that was filled in — and leave today's state alone, because today still has
        // no check-in.
        const retro = data.retroactive;
        // The location can legitimately be absent (a radius-free employee tapping from
        // outside every registered area), so it is appended only when there is one —
        // interpolating it unconditionally printed "berhasil di null".
        const where =
          data.data?.[
            type === "checkin" ? "CheckInLocation" : "CheckOutLocation"
          ];
        const label = type === "checkin" ? "Check-In" : "Check-Out";
        toast.notify({
          tone: "success",
          message: retro
            ? `Absensi ${retro.dateLabel} ditutup pada ${retro.checkOutTime.slice(0, 5)} sesuai jadwal shift. Silakan absen masuk untuk hari ini.`
            : where
              ? `${label} berhasil di ${where}`
              : `${label} berhasil`,
          // Kabar penutupan absensi kemarin lebih panjang dan perlu dibaca sampai habis.
          duration: retro ? 6000 : 4000,
        });

        if (retro) {
          // Hari lama sudah tertutup: Pulang tidak berlaku lagi, Masuk menyusul dari checkToday.
          dispatch(setCanCheckOut(false));
          checkToday(nip);
          return;
        }

        // Both buttons go dead for a moment; checkToday re-enables whichever one is
        // next. For a multi-punch employee that is the OTHER button, not neither.
        dispatch(setCanCheckIn(false));
        dispatch(setCanCheckOut(false));

        dispatch(setTodayAttendance(data.data));
        checkToday(nip);
      } else {
        toast.error(data.error);
      }
    } catch (err) {
      toast.error("Terjadi kesalahan saat absen.");
    } finally {
      dispatch(setLoading(false));
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    localStorage.removeItem("employeeData");
    router.push("/login");
  };

  // Kartu sedang memuat hari SEBELUMNYA yang belum ditutup (lupa Pulang).
  const staleOpenDay = Boolean(todayAttendance?.previousOpen);
  const checkedIn = Boolean(todayAttendance?.CheckInTime);
  const checkedOut = Boolean(todayAttendance?.CheckOutTime);

  return (
    <AppShell>
      {/* Role + status + where the phone thinks it is. The name is deliberately absent:
          the header already greets the employee by name one line above. */}
      <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-slate-800">
              {[user?.DivisionName, user?.PositionName].filter(Boolean).join(" · ") || "—"}
            </p>
          </div>
          <span
            className={[
              "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold",
              checkedOut
                ? "bg-slate-100 text-slate-600"
                : checkedIn
                  ? "bg-sea-50 text-sea-700"
                  : "bg-amber-50 text-amber-700",
            ].join(" ")}
          >
            {staleOpenDay ? "Belum pulang" : checkedOut ? "Selesai" : checkedIn ? "Sedang bekerja" : "Belum absen"}
          </span>
        </div>

        {geoError ? (
          /* Kegagalan lokasi berhenti di sini, lengkap dengan cara memperbaikinya dan
             tombol untuk mencoba lagi — di Safari permintaan izin yang berangkat dari
             ketukan jauh lebih sering memunculkan dialognya daripada yang otomatis. */
          <div className="mt-3 rounded-xl bg-brand-50 px-3 py-2.5 text-sm ring-1 ring-brand-600/20">
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
              <div className="min-w-0">
                <p className="font-medium text-brand-700">{geoError.message}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{geoError.hint}</p>
              </div>
            </div>
            <button
              onClick={retryLocation}
              className="mt-2.5 min-h-9 w-full rounded-lg bg-brand-600 px-3 text-sm font-semibold text-white transition active:scale-[0.99]"
            >
              Coba lagi
            </button>
          </div>
        ) : (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm">
            <MapPin className="h-4 w-4 shrink-0 text-brand-600" />
            <span className="truncate text-slate-600">
              {locationName ?? "Mendeteksi lokasi…"}
            </span>
          </div>
        )}
      </section>

      {/* Primary actions. Stacked full-width targets — reachable by thumb and
          impossible to mis-tap, unlike the old side-by-side pair. */}
      {user?.MobileAttendance && (
        <section className="mt-4 grid grid-cols-2 gap-3">
          <button
            onClick={() => handleAction("checkin")}
            disabled={!canCheckIn || loading}
            className="flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-2xl bg-sea-600 font-semibold text-white shadow-sm transition active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
          >
            <LogIn className="h-6 w-6" />
            Masuk
          </button>
          <button
            onClick={() => handleAction("checkout")}
            disabled={!canCheckOut || loading}
            className="flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-2xl bg-brand-600 font-semibold text-white shadow-sm transition active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
          >
            <LogOut className="h-6 w-6" />
            Pulang
          </button>
        </section>
      )}

      {/* Today */}
      <section className="mt-4 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-semibold text-slate-900">
            {todayAttendance?.previousOpen ? "Absensi Belum Ditutup" : "Absensi Hari Ini"}
          </h2>
          <span className="text-xs text-slate-400">
            {todayAttendance?.DateIn ? formatDate(todayAttendance.DateIn) : ""}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-sea-50 p-3">
            <p className="text-xs font-medium text-sea-700">Masuk</p>
            <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-sea-700">
              {todayAttendance?.CheckInTime ? formatTime(todayAttendance.CheckInTime) : "--:--"}
            </p>
          </div>
          <div className="rounded-xl bg-brand-50 p-3">
            <p className="text-xs font-medium text-brand-700">Pulang</p>
            <p className="mt-0.5 font-mono text-xl font-bold tabular-nums text-brand-700">
              {todayAttendance?.CheckOutTime ? formatTime(todayAttendance.CheckOutTime) : "--:--"}
            </p>
          </div>
        </div>

        {/* Hari lama yang belum ada jam pulangnya. Dua jalan keluar, keduanya disebut. */}
        {staleOpenDay && (
          <p className="mt-3 rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-800">
            Absensi {formatDate(todayAttendance!.DateIn)} belum ada jam pulang. Tekan Pulang
            untuk menutupnya sesuai jadwal shift, lalu tekan Masuk untuk absen hari ini.
          </p>
        )}

        {/* Taps recorded but not yet computed — the employee should know the tap
            landed, and that the hours appear once HR enters the shift. */}
        {todayAttendance?.Pending && (
          <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Absensi tercatat. Jam kerja dihitung setelah jadwal shift diinput.
          </p>
        )}

        {/* Check-out is in, the daily recalculation is not. Says so plainly, otherwise a
            blank total work hour next to a filled check-out reads as a failure. */}
        {!todayAttendance?.Pending && todayAttendance?.CheckOutPending && (
          <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Absensi pulang tercatat. Total jam kerja diperbarui setelah sistem menghitung ulang.
          </p>
        )}
      </section>

      {/* Stats */}
      <section className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-900/5">
          <p className="text-2xl font-bold text-slate-900">
            {user?.LeaveRemaining ?? "—"}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Sisa Cuti
            {user?.TotalLeave != null && (
              <span className="text-slate-400"> / {user.TotalLeave}</span>
            )}
          </p>
        </div>
        <div className="rounded-2xl bg-white p-4 text-center shadow-sm ring-1 ring-slate-900/5">
          <p className="text-2xl font-bold text-amber-600">{late}</p>
          <p className="mt-0.5 text-xs text-slate-500">Terlambat Periode Ini</p>
        </div>
      </section>

      {/* Merah pada teks dan garisnya, bukan latar pekat: `brand` adalah warna MEREK di
          aplikasi ini, jadi tombol merah selebar layar jadi lebih berat secara visual
          daripada tombol Masuk yang hijau — menarik perhatian ke aksi yang paling tidak
          ingin ditekan orang saat membuka aplikasi absensi. */}
      <button
        onClick={handleLogout}
        className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white font-medium text-brand-600 shadow-sm ring-1 ring-brand-600/25 transition active:scale-[0.99]"
      >
        <LogOut className="h-4 w-4" />
        Keluar
      </button>

      <p className="mt-4 text-center text-[11px] text-slate-400">
        © {new Date().getFullYear()} Bandar Djakarta Group
      </p>
    </AppShell>
  );
}
