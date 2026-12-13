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

/**
 * Content-Security-Policy (Phase 13). Everything loads from our own origin; nothing third-party.
 * Pages are partially prerendered (cacheComponents), which cannot carry per-request nonces, so inline
 * scripts are allowed ('unsafe-inline', the documented no-nonce policy) — see SECURITY.md. Dev mode
 * also needs 'unsafe-eval' and a websocket for hot reload. media-src allows https: for provider voice
 * previews (e.g. ElevenLabs sample clips); generated videos and audio are served from our own API.
 */
const DEV = process.env.NODE_ENV !== "production";
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${DEV ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob: https:",
  "font-src 'self'",
  `connect-src 'self'${DEV ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

function withSecurityHeaders(res: NextResponse): NextResponse {
  const h = res.headers;
  h.set("Content-Security-Policy", CSP);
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

  // "Admin login" buttons: in production go to the separate admin host (its own sign-in, its own
  // cookies). Otherwise app/(auth)/admin-login handles it (customer signed in → offer to sign out).
  if (pathname === "/admin-login" && adminHost && host !== adminHost) {
    return withSecurityHeaders(NextResponse.redirect(`https://${adminHost}/`));
  }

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
  matcher: ["/((?!_next/static|_next/image|api/v1/assets|api/v1/share|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
