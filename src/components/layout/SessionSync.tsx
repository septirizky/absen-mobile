"use client";

import { useEffect } from "react";
import { useDispatch } from "react-redux";
import { setUser } from "@/src/features/attendance/attendanceSlice";

/**
 * Refresh the signed-in employee from the server on every page load.
 *
 * The app used to keep only the login-time snapshot in `localStorage`, so any
 * change made in admin-web — join date, employment type, division, mobile access —
 * stayed invisible until the employee logged out and back in. That also meant new
 * fields (e.g. the derived leave entitlement) were missing for everyone already
 * signed in, which looked exactly like a broken calculation.
 *
 * `/api/profile` resolves the employee from the session cookie, so this is
 * authoritative; localStorage is kept only as the offline/initial-render cache.
 */
export default function SessionSync() {
  const dispatch = useDispatch();

  useEffect(() => {
    let cancelled = false;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    let loggingOut = false;

    const logout = async () => {
      if (cancelled || loggingOut) return;
      loggingOut = true;
      localStorage.removeItem("employeeData");
      dispatch(setUser(null));
      await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
      if (!cancelled) window.location.replace("/login");
    };

    const sync = async () => {
      try {
        const res = await fetch("/api/profile", { cache: "no-store" });
        if (cancelled) return;
        if (res.status === 401) {
          await logout();
          return;
        }
        if (!res.ok) return;
        const expiresAt = Number(res.headers.get("X-Session-Expires-At"));
        if (expiresAt > 0) {
          if (expiryTimer) clearTimeout(expiryTimer);
          expiryTimer = setTimeout(() => { void logout(); }, Math.max(0, expiresAt - Date.now()));
        }
        const fresh = await res.json();
        if (cancelled || !fresh?.NIP) return;

        localStorage.setItem("employeeData", JSON.stringify(fresh));
        dispatch(setUser(fresh));
      } catch {
        // Offline: keep whatever localStorage already had.
      }
    };
    void sync();
    const onVisible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      if (expiryTimer) clearTimeout(expiryTimer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [dispatch]);

  return null;
}
