import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Logo, Skeleton } from "@/src/components/ui";
import { ThemeToggle } from "@/src/components/theme-toggle";
import { adminContext } from "@/src/server/admin/guard";
import { adminPinConfigured } from "@/src/server/auth/admin-pin";
import type { PermissionKey } from "@/src/server/rbac/catalog";
import { AdminGate } from "./admin-gate";
import { lockAdminAction } from "./actions";
import { logoutAction } from "@/app/(auth)/actions";

export const metadata: Metadata = { title: { default: "Super Admin", template: "%s · Super Admin" }, robots: { index: false, follow: false } };

const NAV: { href: string; label: string; perm: PermissionKey }[] = [
  { href: "/admin", label: "Overview", perm: "dashboard.view" },
  { href: "/admin/customers", label: "Customers", perm: "customers.view" },
  { href: "/admin/providers", label: "AI providers", perm: "providers.view" },
  { href: "/admin/credits", label: "Payments & credits", perm: "finance.view" },
  { href: "/admin/roles", label: "Staff & roles", perm: "roles.manage" },
  { href: "/admin/settings", label: "Settings", perm: "settings.manage" },
  { href: "/admin/legal", label: "Legal Centre", perm: "legal.view" },
  { href: "/admin/audit", label: "Audit log", perm: "audit.view" },
];

const LATER = [
  ["Moderation", 12],
  ["Support", 13],
] as const;

/**
 * Every /admin page sits behind: a session (password, plus TOTP when enabled) with `admin.access`,
 * then a PIN unlock on this session. Pages re-check their own permission with requireAdmin().
 */
async function Shell({ children }: { children: React.ReactNode }) {
  const ctx = await adminContext();
  if (ctx.status !== "ok") {
    return (
      <div className="flex justify-center px-4 py-12">
        {/* `key` remounts the gate after sign-in so it opens on the PIN tab. */}
        <AdminGate key={ctx.status} signedInEmail={ctx.status === "locked" ? ctx.user.email : null} pinConfigured={adminPinConfigured()} />
      </div>
    );
  }
  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <nav aria-label="Admin" className="border-b border-border p-3 md:w-60 md:border-b-0 md:border-r">
        <ul className="flex gap-1 overflow-x-auto md:flex-col">
          {NAV.filter((n) => ctx.perms.has(n.perm)).map((n) => (
            <li key={n.href} className="shrink-0">
              <Link href={n.href} className="block rounded-lg px-3 py-2 text-sm hover:bg-surface-2">
                {n.label}
              </Link>
            </li>
          ))}
          {LATER.map(([label, phase]) => (
            <li key={label} className="shrink-0">
              <span className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm text-muted/70" title={`Planned for Phase ${phase}`}>
                {label}
                <span className="text-[10px] uppercase tracking-wide">Phase {phase}</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="mt-3 border-t border-border pt-3 text-xs text-muted md:mt-4 md:pt-4">
          <p className="hidden truncate md:block">{ctx.user.email}</p>
          {!ctx.user.totpEnabled && <p className="mt-1 hidden text-warning md:block">Turn on 2FA (Dashboard → Security).</p>}
          <div className="flex gap-2 md:mt-3 md:flex-col">
            <form action={lockAdminAction} className="flex-1">
              <button type="submit" className="h-8 w-full rounded-lg border border-border text-xs hover:bg-surface-2">
                Lock admin panel
              </button>
            </form>
            <form action={logoutAction} className="flex-1">
              <button type="submit" className="h-8 w-full rounded-lg border border-border text-xs hover:bg-surface-2">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </nav>
      <main className="min-w-0 flex-1 p-4 sm:p-8">{children}</main>
    </div>
  );
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center justify-between border-b border-border bg-surface px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <Logo />
          <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-brand-fg">Super Admin</span>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/dashboard/projects" className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:border-brand hover:text-brand">
            ← Back to my projects
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <Suspense fallback={<Skeleton className="m-8 h-64" />}>
        <Shell>{children}</Shell>
      </Suspense>
    </div>
  );
}
