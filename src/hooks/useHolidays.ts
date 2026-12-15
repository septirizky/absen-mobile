"use client";

import { useEffect, useState } from "react";

/**
 * Public holidays for a year, keyed by `yyyy-mm-dd`.
 *
 * Cached per year for the page's lifetime — the national calendar does not change
 * while someone is filling in a leave form. Fails soft: on any error the picker
 * simply falls back to marking weekends only.
 */
const cache = new Map<number, Record<string, string>>();

export function useHolidays(year: number = new Date().getFullYear()) {
  const [map, setMap] = useState<Record<string, string>>(() => cache.get(year) ?? {});

  useEffect(() => {
    const cached = cache.get(year);
    if (cached) {
      setMap(cached);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/holidays?year=${year}`);
        if (!res.ok) return;
        const json = await res.json();
        const data = (json?.data ?? {}) as Record<string, string>;
        cache.set(year, data);
        if (!cancelled) setMap(data);
      } catch {
        // Offline: weekends are still marked.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [year]);

  return map;
}

/** Local `yyyy-mm-dd` for a Date — never UTC, which flips the day near midnight. */
export function localKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
