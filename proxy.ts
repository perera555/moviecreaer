import { NextResponse, type NextRequest } from "next/server";

/**
 * Runs before every page request (Node.js runtime; `middleware` is deprecated in Next.js 16).
 *
 * 1. Host routing: when ADMIN_HOST is set (e.g. admin.cineforge.com), the admin panel is only
 *    served on that host, and that host only serves the admin panel and auth pages.
 * 2. Optimistic auth redirect: protected areas without a session cookie go to /login.
 *    This is a UX shortcut only. Every page, action and route handler re-checks the session
 *    and permissions against the database.
 * 3. Security headers.
 */
const SESSION_COOKIE = "cf_session";
// /admin is not listed: it renders its own two-step sign-in (password → PIN) for signed-out visitors.
const PROTECTED = ["/dashboard"];
const AUTH_PATHS = ["/login", "/two-factor", "/forgot-password", "/reset-password", "/verify-email"];

function withSecurityHeaders(res: NextResponse): NextResponse {
  const h = res.headers;
  // frame-ancestors/object-src/base-uri/form-action are enforced now. A nonce-based script-src
  // policy will be added once third-party scripts (payments, analytics) are decided.
  h.set("Content-Security-Policy", "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'");
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "strict-origin-when-cross-origin");
  h.set("X-Frame-Options", "DENY");
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  if (process.env.NODE_ENV === "production") {
    h.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
  return res;
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const host = request.headers.get("host")?.split(":")[0]?.toLowerCase();
  const adminHost = process.env.ADMIN_HOST?.toLowerCase();

  if (adminHost) {
    const onAdminHost = host === adminHost;
    const isAdminPath = pathname === "/admin" || pathname.startsWith("/admin/");
    if (!onAdminHost && isAdminPath) {
      return withSecurityHeaders(NextResponse.rewrite(new URL("/404-not-found", request.url)));
    }
    if (onAdminHost && !isAdminPath && !AUTH_PATHS.some((p) => pathname.startsWith(p))) {
      return withSecurityHeaders(NextResponse.rewrite(new URL(`/admin${pathname === "/" ? "" : pathname}${search}`, request.url)));
    }
  }

  if (PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`)) && !request.cookies.has(SESSION_COOKIE)) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", pathname);
    return withSecurityHeaders(NextResponse.redirect(login));
  }

  return withSecurityHeaders(NextResponse.next());
}

export const config = {
  // api/v1/assets is excluded: Proxy buffers request bodies and silently truncates them past 10 MB
  // (proxyClientMaxBodySize), which would corrupt uploads. Those handlers set their own headers
  // and do their own auth checks.
  matcher: ["/((?!_next/static|_next/image|api/v1/assets|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
