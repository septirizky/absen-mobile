"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Eye, EyeOff } from "lucide-react";
import { useToast } from "@/src/components/ui/Toast";

export default function LoginPage() {
  const router = useRouter();
  const toast = useToast();

  const [form, setForm] = useState({
    NIP: "",
    Password: "",
  });

  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  // NIP selalu enam angka — seluruh karyawan dinomori begitu di HRIS. Huruf dan simbol
  // ditolak di tempat mengetiknya, bukan lewat pesan "NIP atau Password salah" setelah
  // dikirim: salah ketik begitu tidak ada hubungannya dengan password.
  const nipValid = /^\d{6}$/.test(form.NIP);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const clean = name === "NIP" ? value.replace(/\D/g, "").slice(0, 6) : value;
    setForm((prev) => ({ ...prev, [name]: clean }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nipValid) {
      return;
    }
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || "NIP atau Password salah");
      } else {
        localStorage.setItem("employeeData", JSON.stringify(data.employee));
        toast.success("Login berhasil");
        // Langsung pindah halaman: dulu menunggu dialog tertutup dua detik dulu, dan
        // penantian itu tidak menambah apa pun selain jeda.
        router.push("/attendance");
      }
    } catch {
      toast.error("Tidak dapat menghubungi server");
    } finally {
      setLoading(false);
    }
  };

  return (
    // Same shell as admin-web's AuthLayout: the branded photo background (logos
    // baked in at the top), a navy gradient for readability, and a frosted
    // glassmorphism card. The card stays mobile-width — this app is used on a phone.
    <div
      className="relative min-h-screen w-full overflow-hidden bg-slate-950 bg-no-repeat"
      style={{
        backgroundImage: "url('/background.png')",
        backgroundSize: "cover",
        backgroundPosition: "center top",
      }}
    >
      {/* Lighter at the top so the embedded logos stay visible, deeper toward the
          bottom for card contrast. */}
      <div
        className="absolute inset-0 bg-gradient-to-b from-navy-950/18 via-navy-950/40 to-navy-950/68"
        aria-hidden="true"
      />
      <div
        className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-black/10 via-black/0 to-transparent"
        aria-hidden="true"
      />

      <div className="relative z-10 flex min-h-screen items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm rounded-2xl border border-white/50 bg-white/85 p-6 shadow-2xl ring-1 ring-black/5 backdrop-blur-xl sm:p-8">
          <div className="mb-6 text-center">
            <h2>
              <span className="sr-only">Login Absensi</span>
              <Image
                src="/logo_bandar.png"
                alt="Bandar Djakarta dan Seafood Pesisir"
                width={225}
                height={60}
                priority
                className="mx-auto h-auto w-56 max-w-full sm:w-64"
              />
            </h2>
            <p className="mt-4 text-sm text-slate-500">
              Masuk dengan NIP dan password Anda
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="NIP"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                NIP
              </label>
              <input
                id="NIP"
                name="NIP"
                // NIP is an identifier, not a quantity: `type="number"` added
                // spinners and let the browser mangle it. It is a string column.
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                autoComplete="username"
                value={form.NIP}
                onChange={handleChange}
                placeholder="101024"
                aria-describedby="NIP-bantuan"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 tracking-widest text-slate-900 placeholder:tracking-normal placeholder:text-slate-400 focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30"
                required
              />
              <p
                id="NIP-bantuan"
                className={`mt-1.5 text-xs ${form.NIP && !nipValid ? "text-red-600" : "text-slate-500"}`}
              >
                {form.NIP && !nipValid
                  ? `NIP harus 6 angka — baru ${form.NIP.length} angka.`
                  : "NIP terdiri dari 6 angka."}
              </p>
            </div>

            <div>
              <label
                htmlFor="Password"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="Password"
                  name="Password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={form.Password}
                  onChange={handleChange}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 pr-10 text-slate-900 placeholder:text-slate-400 focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  tabIndex={-1}
                  aria-label={
                    showPassword ? "Sembunyikan password" : "Lihat password"
                  }
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || !nipValid || !form.Password}
              className="w-full rounded-lg bg-accent-600 py-2.5 font-semibold text-white shadow-sm transition-colors hover:bg-accent-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? "Memproses..." : "Masuk"}
            </button>
          </form>

          <div className="mt-7 border-t border-slate-200/70 pt-5 text-center">
            <p className="text-xs font-semibold text-slate-600">
              © Bandar Djakarta Group
            </p>
            <p className="text-[11px] text-slate-400">
              Enterprise Operations Platform
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
