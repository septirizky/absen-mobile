"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Clock, Home } from "lucide-react";

/**
 * Fixed bottom navigation — the native pattern on phones, where the top of a tall
 * screen is out of thumb reach. Replaces the old text tab strip.
 *
 * Each target is a full 44px+ tap area (Apple/Android minimum); the old strip had
 * ~30px rows that were easy to mis-tap.
 */
const ITEMS = [
  { href: "/attendance", label: "Absensi", icon: Home },
  { href: "/history", label: "Riwayat", icon: Clock },
  { href: "/leave", label: "Cuti", icon: CalendarDays },
];

export default function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur-lg"
      aria-label="Navigasi utama"
    >
      <div className="mx-auto flex max-w-md items-stretch justify-around px-2 pb-safe">
        {ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={[
                "flex min-h-16 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium transition-colors",
                active ? "text-brand-600" : "text-slate-400 active:text-slate-600",
              ].join(" ")}
            >
              <Icon className={active ? "h-6 w-6" : "h-5 w-5"} strokeWidth={active ? 2.4 : 2} />
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
