import { jwtDecode } from "jwt-decode";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const token = request.cookies.get("token")?.value;
  const { pathname } = request.nextUrl;

  // Expiry is checked here for navigation; API routes verify the signature.
  let active = false;
  if (token) {
    try {
      const { exp } = jwtDecode(token);
      active = typeof exp === "number" && exp * 1000 > Date.now();
    } catch {
      active = false;
    }
  }
  if (!active) {
    const response = pathname === "/login"
      ? NextResponse.next()
      : NextResponse.redirect(new URL("/login", request.url));
    if (token) response.cookies.set("token", "", { path: "/", maxAge: 0 });
    return response;
  }

  // Kalau user sudah login dan mencoba ke /login → redirect ke /attendance
  if (token && pathname === "/login") {
    return NextResponse.redirect(new URL("/attendance", request.url));
  }

  // Kalau belum login dan akses ke halaman lain yang diamankan → redirect ke login
  if (
    !token &&
    (pathname.startsWith("/attendance") || pathname.startsWith("/dashboard"))
  ) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
}

// Middleware akan aktif di semua route yang kamu atur
export const config = {
  matcher: [
    "/login",
    "/attendance/:path*",
    "/history/:path*",
    "/leave/:path*",
    "/potongan/:path*",
    "/payroll/:path*",
    "/profile/:path*",
    "/dashboard/:path*",
  ],
};
