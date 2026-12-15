"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDispatch, useSelector } from "react-redux";
import {
  fetchProfile,
  updatePassword,
  updatePhoto,
  updateProfile,
} from "@/src/features/profile/profileSlice";
import { AppDispatch, RootState } from "@/src/store";
import Footer from "@/src/components/layout/Footer";
import Image from "next/image";
import { ArrowLeft, Pencil } from "lucide-react";
import { useToast } from "@/src/components/ui/Toast";
import { Eye, EyeOff } from "lucide-react";
import { formatDate } from "@/src/utils/formatDate";
import { loadEmployee } from "@/src/lib/session";
import { checkProfilePhoto } from "@/src/lib/photoCheck";

export default function ProfilePage() {
  const toast = useToast();
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const { data: user } = useSelector((state: RootState) => state.profile);

  const [tab, setTab] = useState<"profile" | "password">("profile");
  const [form, setForm] = useState({
    FullName: "",
    Email: "",
    PhoneNumber: "",
  });

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const [showPassword, setShowPassword] = useState({
    current: false,
    new: false,
    confirm: false,
  });
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const closePreview = () => setIsPreviewOpen(false);
  const openPreview = () => setIsPreviewOpen(true);

  useEffect(() => {
    let cancelled = false;
    // Cookie-first — see src/lib/session.ts. A missing localStorage cache is recoverable.
    (async () => {
      const parsed = await loadEmployee();
      if (!cancelled && parsed?.id) dispatch(fetchProfile(parsed.id as string));
    })();

    return () => {
      cancelled = true;
    };
  }, [dispatch]);

  useEffect(() => {
    if (user) {
      setForm({
        FullName: user.FullName || "",
        Email: user.Email || "",
        PhoneNumber: user.PhoneNumber || "",
      });
    }
  }, [user]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleSave = async () => {
    if (user) {
      const resultAction = await dispatch(
        updateProfile({ id: user._id, ...form })
      );

      if (updateProfile.fulfilled.match(resultAction)) {
        const updatedUser = resultAction.payload;

        const currentStorage = localStorage.getItem("employeeData");
        if (currentStorage) {
          const parsed = JSON.parse(currentStorage);
          parsed.FullName = updatedUser.FullName;
          parsed.Email = updatedUser.Email;
          parsed.PhoneNumber = updatedUser.PhoneNumber;

          localStorage.setItem("employeeData", JSON.stringify(parsed));
        }

        toast.success("Profil berhasil diperbarui.");
      } else {
        toast.error("Gagal memperbarui profil.");
      }
    }
  };

  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPasswordForm({ ...passwordForm, [e.target.name]: e.target.value });
  };

  const handlePasswordUpdate = async () => {
    if (!user) return;

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      toast.error("Password baru dan konfirmasi tidak cocok.");
      return;
    }

    const resultAction = await dispatch(
      updatePassword({
        id: user._id!,
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword,
      })
    );

    if (updatePassword.fulfilled.match(resultAction)) {
      toast.success("Password berhasil diperbarui.");
      setPasswordForm({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
    } else {
      toast.error(
        (typeof resultAction.payload === "string"
          ? resultAction.payload
          : "") || "Terjadi kesalahan saat memperbarui password.",
      );
    }
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Dikosongkan supaya memilih berkas yang SAMA sesudah ditolak tetap memicu pemeriksaan
    // ulang; tanpa ini onChange tidak berbunyi untuk berkas yang sama.
    e.target.value = "";
    if (!file || !user?._id) return;

    // Foto diperiksa sebelum diunggah: pasfoto wajah sendiri, bukan tangkapan layar atau
    // gambar dari internet. Pemeriksaannya memuat model deteksi wajah pada pemakaian
    // pertama, jadi karyawan diberi tahu kalau prosesnya sempat menunggu.
    // Pemeriksaan foto bisa memakan beberapa detik pada pemakaian pertama (model
    // deteksi wajah diunduh), jadi kabarnya ditahan sampai hasilnya keluar — bukan
    // menghilang sendiri seperti toast biasa.
    const memeriksa = toast.notify({
      tone: "info",
      message: "Sebentar, foto sedang diperiksa…",
      duration: null,
    });
    const verdict = await checkProfilePhoto(file);
    toast.dismiss(memeriksa);

    if (!verdict.ok) {
      toast.notify({
        tone: "error",
        message: `${verdict.reason} Gunakan pasfoto: wajah menghadap kamera, terlihat jelas, dan berpakaian rapi.`,
        duration: 7000,
      });
      return;
    }

    const resultAction = await dispatch(updatePhoto({ id: user._id, file }));

    if (updatePhoto.fulfilled.match(resultAction)) {
      const updatedUser = resultAction.payload;
      const local = localStorage.getItem("employeeData");
      if (local) {
        const parsed = JSON.parse(local);
        parsed.Photo = updatedUser.Photo;
        localStorage.setItem("employeeData", JSON.stringify(parsed));
      }

      toast.success("Foto profil diperbarui");
    } else {
      toast.error(
        typeof resultAction.payload === "string" ? resultAction.payload : "Upload foto gagal",
      );
    }
  };

  return (
    <div className="pb-safe min-h-screen bg-slate-100 px-4 pt-safe">
      <div className="mx-auto w-full max-w-md overflow-hidden rounded-2xl bg-white text-black shadow-sm ring-1 ring-slate-900/5 sm:mt-6">
        <div className="relative">
          <button
            onClick={() => router.push("/attendance")}
            className="absolute left-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white text-slate-700 shadow-sm ring-1 ring-slate-900/10 transition active:scale-95"
            aria-label="Kembali ke Beranda"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
        </div>

        {/* Logo saja, menggantikan bidang navy dan judul "Profil Pengguna" yang dulu ada
            di sini: halaman ini hanya dicapai lewat tombol profil, jadi labelnya memberi
            tahu apa yang sudah jelas sambil memakan ruang layar ponsel. Satu berkas ini
            memuat kedua merek (Bandar Djakarta dan Seafood Pesisir) berdampingan — berkas
            yang sama dengan header beranda.

            `max-w` menjaga jarak dari tombol kembali: di ponsel 360px, logo setinggi h-14
            tumbuh sampai hampir menyentuhnya. */}
        <div className="relative border-b border-slate-100 bg-white pt-8 pb-16 text-center">
          <Image
            src="/logo_bandar.png"
            alt="Bandar Djakarta & Seafood Pesisir"
            width={440}
            height={132}
            className="mx-auto h-12 w-auto max-w-[62%] object-contain sm:h-14"
            priority
          />
          <div className="absolute top-full -mt-10 left-1/2 transform -translate-x-1/2">
            <div className="relative w-20 h-20">
              <img
                src={user?.Photo || "/default-avatar.png"}
                alt="Foto Profil"
                className="h-full w-full cursor-pointer rounded-full border-4 border-white object-cover shadow-md ring-1 ring-slate-200"
                onClick={openPreview}
              />
              <input
                type="file"
                accept="image/*"
                ref={fileInputRef}
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                onClick={handleUploadClick}
                className="absolute bottom-0 right-0 bg-accent-600 p-1.5 rounded-full text-white hover:bg-accent-700 transition"
                aria-label="Ubah Foto"
              >
                <Pencil size={16} />
              </button>
            </div>
          </div>
        </div>

        <div className="mt-16 px-6 pt-6">
          <div className="flex border-b mb-4">
            <button
              className={`w-1/2 py-2 ${
                tab === "profile" ? "border-b-2 border-accent-500" : ""
              }`}
              onClick={() => setTab("profile")}
            >
              Profil
            </button>
            <button
              className={`w-1/2 py-2 ${
                tab === "password" ? "border-b-2 border-accent-500" : ""
              }`}
              onClick={() => setTab("password")}
            >
              Ubah Password
            </button>
          </div>

          {tab === "profile" && (
            <div className="space-y-3 mt-4">
              <div>
                <label className="block text-sm font-medium mb-1">
                  Nama Lengkap
                </label>
                <input
                  name="FullName"
                  value={form.FullName}
                  onChange={handleChange}
                  className="w-full border rounded px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">
                  ID Karyawan
                </label>
                <input
                  value={user?.NIP ?? ""}
                  className="w-full border px-3 py-2 rounded bg-gray-100"
                  disabled
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Email</label>
                <input
                  name="Email"
                  value={form.Email}
                  onChange={handleChange}
                  className="w-full border rounded px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">
                  Nomor Telepon
                </label>
                <input
                  name="PhoneNumber"
                  value={form.PhoneNumber}
                  onChange={handleChange}
                  className="w-full border rounded px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">
                  Departemen
                </label>
                <input
                  value={user?.DepartmentName ?? ""}
                  className="w-full border px-3 py-2 rounded bg-gray-100"
                  disabled
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Divisi</label>
                <input
                  value={user?.DivisionName ?? ""}
                  className="w-full border px-3 py-2 rounded bg-gray-100"
                  disabled
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Posisi</label>
                <input
                  value={user?.PositionName ?? ""}
                  className="w-full border px-3 py-2 rounded bg-gray-100"
                  disabled
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Level</label>
                <input
                  value={user?.LevelName ?? ""}
                  className="w-full border px-3 py-2 rounded bg-gray-100"
                  disabled
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Tanggal Bergabung</label>
                <input
                  value={user?.JoinDate ? formatDate(user.JoinDate) : "—"}
                  className="w-full border px-3 py-2 rounded bg-gray-100"
                  disabled
                />
              </div>

              <button
                onClick={handleSave}
                className="bg-accent-600 text-white px-4 py-2 rounded w-full"
              >
                Simpan Perubahan
              </button>
            </div>
          )}

          {tab === "password" && (
            <div className="space-y-3 mt-4">
              <div>
                <label className="block text-sm font-medium mb-1">
                  Password Saat Ini
                </label>
                <div className="relative">
                  <input
                    type={showPassword.current ? "text" : "password"}
                    name="currentPassword"
                    value={passwordForm.currentPassword}
                    onChange={handlePasswordChange}
                    className="w-full border rounded px-3 py-2 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setShowPassword((prev) => ({
                        ...prev,
                        current: !prev.current,
                      }))
                    }
                    className="absolute right-2 top-2 text-gray-500"
                  >
                    {showPassword.current ? (
                      <EyeOff size={20} />
                    ) : (
                      <Eye size={20} />
                    )}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">
                  Password Baru
                </label>
                <div className="relative">
                  <input
                    type={showPassword.new ? "text" : "password"}
                    name="newPassword"
                    value={passwordForm.newPassword}
                    onChange={handlePasswordChange}
                    className="w-full border rounded px-3 py-2 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setShowPassword((prev) => ({ ...prev, new: !prev.new }))
                    }
                    className="absolute right-2 top-2 text-gray-500"
                  >
                    {showPassword.new ? (
                      <EyeOff size={20} />
                    ) : (
                      <Eye size={20} />
                    )}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">
                  Konfirmasi Password Baru
                </label>
                <div className="relative">
                  <input
                    type={showPassword.confirm ? "text" : "password"}
                    name="confirmPassword"
                    value={passwordForm.confirmPassword}
                    onChange={handlePasswordChange}
                    className="w-full border rounded px-3 py-2 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setShowPassword((prev) => ({
                        ...prev,
                        confirm: !prev.confirm,
                      }))
                    }
                    className="absolute right-2 top-2 text-gray-500"
                  >
                    {showPassword.confirm ? (
                      <EyeOff size={20} />
                    ) : (
                      <Eye size={20} />
                    )}
                  </button>
                </div>
              </div>
              <button
                onClick={handlePasswordUpdate}
                className="bg-accent-600 text-white px-4 py-2 rounded w-full"
              >
                Perbarui Password
              </button>
            </div>
          )}
        </div>

        {isPreviewOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-70">
            <div className="relative bg-white rounded-lg p-4 max-w-md w-full mx-4">
              <button
                onClick={closePreview}
                className="absolute top-2 right-2 text-gray-600 hover:text-red-500 text-xl font-bold"
              >
                ×
              </button>
              <img
                src={user?.Photo || "/default-avatar.png"}
                alt="Preview Foto Profil"
                className="w-full rounded"
              />
            </div>
          </div>
        )}

        <Footer />
      </div>
    </div>
  );
}
