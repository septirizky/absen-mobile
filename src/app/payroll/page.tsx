"use client";

import { useEffect, useState } from "react";
import AppShell from "@/src/components/layout/AppShell";
import { Wallet, Download, ChevronDown } from "lucide-react";
import { loadEmployee } from "@/src/lib/session";

type Payslip = {
  id: string;
  period: string;
  companyCode: string | null;
  baseSalary: number;
  positionAllowance: number;
  transportationAllowance: number;
  attendanceAllowance: number;
  overtimeHours: number;
  overtimeAmount: number;
  meal: number;
  thr: number;
  bonus: number;
  gross: number;
  kasbonInstallment: number;
  bpjsTk: number;
  bpjsKes: number;
  pph21: number;
  net: number;
  emailedAt: string | null;
};

const idr = (n: number) => `Rp ${new Intl.NumberFormat("id-ID").format(n ?? 0)}`;

const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
/** `2026-08` → `Agustus 2026`, spelled out rather than left as a machine period. */
const periodLabel = (p: string) => {
  const [y, m] = p.split("-").map(Number);
  return MONTHS[m - 1] ? `${MONTHS[m - 1]} ${y}` : p;
};

/** One line of the breakdown. Zero rows are hidden, as on the printed slip. */
function Line({ label, value, tone }: { label: string; value: number; tone?: "plus" | "minus" }) {
  if (!value) return null;
  return (
    <div className="flex justify-between py-1 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className={tone === "minus" ? "text-red-600" : "text-slate-800"}>
        {tone === "minus" ? "− " : ""}{idr(value)}
      </span>
    </div>
  );
}

export default function PayrollPage() {
  const [rows, setRows] = useState<Payslip[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      // Cookie-first, same as every other screen: the session lives in the cookie, not in
      // localStorage.
      if (!(await loadEmployee())) return;
      const res = await fetch("/api/payslips", { cache: "no-store" });
      const body = await res.json();
      setRows(res.ok ? body.data ?? [] : []);
    })();
  }, []);

  const download = async (p: Payslip) => {
    setDownloading(p.id);
    try {
      const res = await fetch(`/api/payslips/${p.id}/pdf`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        alert(body?.error ?? "Gagal mengunduh slip gaji");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `slip-gaji-${p.period}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(null);
    }
  };

  return (
    <AppShell>
      {rows === null ? (
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-900/5">
          <p className="text-sm text-slate-500">Memuat slip gaji…</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl bg-white p-8 text-center shadow-sm ring-1 ring-slate-900/5">
          <Wallet className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 font-semibold text-slate-900">Belum ada slip gaji</p>
          {/* Says WHY it is empty: the slip appears once HR sends it, not once payroll runs. */}
          <p className="mt-1 text-sm text-slate-500">
            Slip gaji muncul di sini setelah dikirim oleh HR ke email Anda.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((p) => (
            <article key={p.id} className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5">
              <button
                type="button"
                onClick={() => setOpen(open === p.id ? null : p.id)}
                className="flex w-full items-center justify-between gap-3 p-4 text-left"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{periodLabel(p.period)}</p>
                  <p className="text-xs text-slate-400">Diterima bersih</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold tabular-nums text-slate-900">{idr(p.net)}</span>
                  <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${open === p.id ? "rotate-180" : ""}`} />
                </div>
              </button>

              {open === p.id && (
                <div className="border-t border-slate-100 px-4 pb-4 pt-3">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Pendapatan</p>
                  <Line label="Gaji Pokok" value={p.baseSalary} />
                  <Line label="Tunjangan Jabatan" value={p.positionAllowance} />
                  <Line label="Tunjangan Transport" value={p.transportationAllowance} />
                  <Line label="Tunjangan Kehadiran" value={p.attendanceAllowance} />
                  <Line label={p.overtimeHours ? `Lembur (${p.overtimeHours} jam)` : "Lembur"} value={p.overtimeAmount} />
                  <Line label="Uang Makan" value={p.meal} />
                  <Line label="THR" value={p.thr} />
                  <Line label="Bonus" value={p.bonus} />
                  <div className="mt-1 flex justify-between border-t border-slate-100 py-1.5 text-sm font-semibold">
                    <span className="text-slate-600">Bruto</span>
                    <span className="text-slate-900">{idr(p.gross)}</span>
                  </div>

                  <p className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Potongan</p>
                  <Line label="Cicilan Kasbon" value={p.kasbonInstallment} tone="minus" />
                  <Line label="BPJS Ketenagakerjaan" value={p.bpjsTk} tone="minus" />
                  <Line label="BPJS Kesehatan" value={p.bpjsKes} tone="minus" />
                  <Line label="PPh21" value={p.pph21} tone="minus" />

                  <div className="mt-2 flex justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm font-bold">
                    <span className="text-slate-700">Diterima</span>
                    <span className="text-slate-900">{idr(p.net)}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => download(p)}
                    disabled={downloading === p.id}
                    className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 font-semibold text-white transition active:scale-[0.98] disabled:bg-slate-300"
                  >
                    <Download className="h-4 w-4" />
                    {downloading === p.id ? "Menyiapkan…" : "Unduh PDF"}
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </AppShell>
  );
}
