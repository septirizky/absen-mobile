import { NextRequest } from "next/server";
import jwt from "jsonwebtoken";

const SECRET = process.env.JWT_SECRET || "rahasia";
const COOKIE = "token";

export const SESSION_MAX_AGE = 7 * 24 * 60 * 60;

export type Session = { id: string; nip: string; expiresAt?: number };

/**
 * Slim session token. The old token embedded the entire employee document; the UI
 * never decoded it (it stores the login response in localStorage instead), so the
 * copy only bloated the cookie and went stale the moment a field changed.
 */
export function signSession(session: Session): string {
  return jwt.sign(session, SECRET, { expiresIn: SESSION_MAX_AGE });
}

/**
 * The signed-in employee, or null.
 *
 * SECURITY: every route must take the NIP from here, never from the request body
 * or query string. The Mongo routes trusted a client-supplied `nip`, so any
 * logged-in employee could check in — or read attendance and payslip data — as
 * somebody else just by changing it.
 */
export function getSession(req: NextRequest): Session | null {
  const token = req.cookies.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const claims = jwt.verify(token, SECRET) as jwt.JwtPayload;
    if (typeof claims.id !== "string" || typeof claims.nip !== "string") return null;
    if (typeof claims.exp !== "number") return null;
    return { id: claims.id, nip: claims.nip, expiresAt: claims.exp * 1000 };
  } catch {
    return null;
  }
}

export const AUTH_COOKIE = COOKIE;
