/**
 * Resolve the signed-in employee for a client page.
 *
 * The pages used to read `localStorage.employeeData` and treat its absence as "not logged
 * in". But the SESSION lives in the `token` cookie, not in localStorage — the two can
 * disagree, and on iOS Safari they routinely do: ITP wipes script-writable storage after
 * a week of no visits, Private Browsing drops it on tab close, and a Home Screen shortcut
 * gets its own storage container. The cookie survives all of that.
 *
 * The disagreement did not merely log people out, it bounced them:
 *
 *     page: no localStorage        -> router.push("/login")
 *     middleware: cookie IS there  -> redirect back to /attendance
 *     page: still no localStorage  -> "/login" ... and round again
 *
 * So the cookie is the source of truth here. localStorage is only a cache for the first
 * paint; when it is missing we ask the server instead of assuming the worst. A 401 is the
 * one honest "you are logged out" — and it clears the cookie on the way to /login, so the
 * middleware cannot send the browser straight back.
 */

type StoredEmployee = Record<string, unknown>;

const KEY = "employeeData";

function readCache(): StoredEmployee | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as StoredEmployee) : null;
  } catch {
    // Corrupt JSON is the same as no cache — fall through to the server.
    return null;
  }
}

/**
 * Returns the employee, or `null` when the session is genuinely gone (caller should send
 * the user to /login). Never returns null for a transient network failure while a cache
 * exists: throwing somebody out to the login screen because a request timed out is worse
 * than showing slightly stale data.
 */
export async function loadEmployee(): Promise<StoredEmployee | null> {
  const cached = readCache();
  if (cached) return cached;

  try {
    const res = await fetch("/api/profile", { cache: "no-store" });
    if (res.status === 401) {
      // Cookie present but not valid (expired, or signed with an old secret). Clearing it
      // is what stops the middleware from redirecting /login back to /attendance.
      await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
      return null;
    }
    if (!res.ok) return null;

    const fresh = (await res.json()) as StoredEmployee;
    if (!fresh?.NIP) return null;

    localStorage.setItem(KEY, JSON.stringify(fresh));
    return fresh;
  } catch {
    // Offline with no cache: nothing to show, but do not clear the session.
    return null;
  }
}

export const EMPLOYEE_CACHE_KEY = KEY;
