"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { User as UserIcon } from "lucide-react";
import { RootState } from "@/src/store";

/**
 * Branded header: live clock, date, and the avatar shortcut to the profile.
 *
 * Ocean-navy gradient, matching the login screen and admin-web, so the two apps
 * read as one product. It curves into the content below rather than sitting as a
 * flat band, which is what made the old purple block feel boxy.
 */
export default function AppHeader() {
  const { user } = useSelector((state: RootState) => state.attendance);
  const [time, setTime] = useState<Date | null>(null);

  useEffect(() => {
    // Set on mount, not during render: the server has no clock for this user's
    // timezone, so rendering one would hydrate-mismatch.
    setTime(new Date());
    const id = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const hour = time?.getHours() ?? 0;
  const greeting =
    hour < 11 ? "Selamat pagi" : hour < 15 ? "Selamat siang" : hour < 19 ? "Selamat sore" : "Selamat malam";

  const photo = user?.Photo
    ? user.Photo.startsWith("http")
      ? user.Photo
      : `/uploads/${user.Photo}`
    : null;

  return (
    <header className="relative overflow-hidden rounded-b-3xl bg-gradient-to-b from-navy-800 to-navy-950 text-white shadow-lg">
      {/* Soft light bloom so the flat navy does not read as a solid slab. */}
      <div
        className="pointer-events-none absolute -top-24 -right-16 h-56 w-56 rounded-full bg-white/10 blur-3xl"
        aria-hidden="true"
      />

      <div className="pt-safe">
        <div className="flex items-start justify-between gap-3 px-5 pt-4">
          {/* Alas putih, bukan logo polos: lingkaran navy pada logo Seafood Pesisir hampir
              sewarna dengan latar indigo di belakangnya dan praktis menghilang. Logo ini
              dibuat untuk latar terang, jadi latar terang yang dibawakan. */}
          <span className="inline-flex rounded-xl bg-white px-2.5 py-1.5 shadow-sm">
            <Image
              src="/logo_bandar.png"
              alt="Bandar Djakarta & Seafood Pesisir"
              width={132}
              height={40}
              className="h-8 w-auto object-contain sm:h-9"
              priority
            />
          </span>

          <Link
            href={user?.id ? `/profile/${user.id}` : "/attendance"}
            aria-label="Buka profil"
            className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white/70 bg-white/15 backdrop-blur transition active:scale-95"
          >
            {photo ? (
              // Remote host is not configured for next/image, so a plain img keeps
              // uploads working regardless of which bucket they came from.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt="" className="h-full w-full object-cover" />
            ) : (
              <UserIcon className="h-5 w-5 text-white" />
            )}
          </Link>
        </div>

        {/* Greeting and clock share one row. Stacked, they cost ~90px of a phone
            screen for information the employee only glances at. */}
        <div className="flex items-end justify-between gap-3 px-5 pb-5 pt-2">
          <div className="min-w-0">
            <p className="text-xs text-white/60">
              {greeting}
              {user?.FullName ? "," : ""}
            </p>
            <p className="truncate text-base font-semibold leading-tight">
              {user?.FullName ?? " "}
            </p>
          </div>

          <div className="shrink-0 text-right">
            <p className="font-mono text-2xl font-bold leading-none tabular-nums">
              {time
                ? time
                    .toLocaleTimeString("id-ID", {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    })
                    .replace(".", ":")
                : "--:--"}
            </p>
            <p className="mt-1 text-[11px] text-white/60">
              {time
                ? time.toLocaleDateString("id-ID", {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })
                : " "}
            </p>
          </div>
        </div>
      </div>
    </header>
  );
}
