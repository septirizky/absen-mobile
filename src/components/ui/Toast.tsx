"use client";

/**
 * Toast — pemberitahuan kecil di pojok kanan atas, menggantikan dialog SweetAlert.
 *
 * Dialog di tengah layar menghentikan orangnya: ia harus menutupnya sebelum bisa
 * melakukan apa pun, padahal hampir semua pesan di aplikasi ini sekadar kabar — "absen
 * masuk tersimpan", "lokasi tidak terjangkau". Toast menyampaikan hal yang sama tanpa
 * merebut layar, dan hilang sendiri.
 *
 * Bentuknya sengaja disamakan dengan admin-web (ikon, nada warna, tombol silang) supaya
 * dua aplikasi yang dipakai orang yang sama tidak terasa seperti dua produk berbeda.
 */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertCircle, CheckCircle, Info, X } from "lucide-react";

export type ToastTone = "success" | "error" | "info";

type ToastItem = { id: number; tone: ToastTone; message: string };

type NotifyInput = { tone?: ToastTone; message: string; duration?: number | null };

type ToastApi = {
  notify: (input: NotifyInput) => number;
  dismiss: (id: number) => void;
  success: (message: string) => number;
  error: (message: string) => number;
  info: (message: string) => number;
};

const ToastContext = createContext<ToastApi | null>(null);

const TONES: Record<ToastTone, { cls: string; Icon: typeof Info }> = {
  success: { cls: "border-green-200 bg-green-50 text-green-800", Icon: CheckCircle },
  error: { cls: "border-red-200 bg-red-50 text-red-800", Icon: AlertCircle },
  info: { cls: "border-slate-200 bg-white text-slate-800", Icon: Info },
};

/** Bawaan 4 detik; `duration: null` membuatnya menetap sampai ditutup oleh kode. */
const DEFAULT_DURATION = 4000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    ({ tone = "info", message, duration = DEFAULT_DURATION }: NotifyInput) => {
      const id = (nextId.current += 1);
      setToasts((list) => [...list, { id, tone, message }]);
      if (duration) {
        setTimeout(() => dismiss(id), duration);
      }

      return id;
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      notify,
      dismiss,
      success: (message) => notify({ tone: "success", message }),
      error: (message) => notify({ tone: "error", message }),
      info: (message) => notify({ tone: "info", message }),
    }),
    [notify, dismiss],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/* Menempel di kanan atas, di bawah takik layar. `pointer-events-none` pada
          wadahnya supaya area kosong di sekitarnya tidak menghalangi ketukan. */}
      <div
        className="pointer-events-none fixed right-3 z-[100] flex w-[calc(100%-1.5rem)] max-w-sm flex-col gap-2"
        style={{ top: "calc(env(safe-area-inset-top, 0px) + 12px)" }}
      >
        {toasts.map((t) => {
          const { cls, Icon } = TONES[t.tone] ?? TONES.info;

          return (
            <div
              key={t.id}
              role="status"
              className={`pointer-events-auto flex items-start gap-2 rounded-lg border px-4 py-3 text-sm shadow-lg ${cls}`}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex-1">{t.message}</span>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Tutup"
                className="opacity-60 transition hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast harus dipakai di dalam <ToastProvider>");
  }

  return ctx;
}
