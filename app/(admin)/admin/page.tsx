import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, Logo, Skeleton } from "@/src/components/ui";
import { notFound } from "next/navigation";
import { getSession } from "@/src/server/auth/current";
import { getUserPermissions, getUserRoleKeys } from "@/src/server/rbac/permissions";
import { adminPinConfigured, isAdminUnlocked } from "@/src/server/auth/admin-pin";
import { db } from "@/src/server/db";
import { AdminGate } from "./admin-gate";
import { lockAdminAction } from "./actions";

export const metadata: Metadata = { title: "Super Admin", robots: { index: false, follow: false } };

/**
 * Access requires all of: a valid session (password, plus TOTP when enabled), the `admin.access`
 * permission, and a PIN unlock on this session within the last 12 hours.
 */
async function AdminHome() {
  const session = await getSession();
  if (!session) return <Centered><AdminGate key="signed-out" signedInEmail={null} pinConfigured={adminPinConfigured()} /></Centered>;

  const user = session.user;
  const perms = await getUserPermissions(user.id);
  if (!perms.has("admin.access")) notFound();

  if (!(await isAdminUnlocked(session.sessionId))) {
    // `key` remounts the gate after sign-in so it opens on the PIN tab.
    return <Centered><AdminGate key="signed-in" signedInEmail={user.email} pinConfigured={adminPinConfigured()} /></Centered>;
  }

  return <AdminContent userId={user.id} email={user.email} totpEnabled={user.totpEnabled} perms={perms} />;
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex justify-center py-8">{children}</div>;
}

async function AdminContent({
  userId,
  email,
  totpEnabled,
  perms,
}: {
  userId: string;
  email: string;
  totpEnabled: boolean;
  perms: Set<string>;
}) {
  const user = { email, totpEnabled };
  const [roles, totalUsers, verifiedUsers, suspended] = await Promise.all([
    getUserRoleKeys(userId),
    db.user.count({ where: { status: { not: "DELETED" } } }),
    db.user.count({ where: { emailVerifiedAt: { not: null }, status: "ACTIVE" } }),
    db.user.count({ where: { status: "SUSPENDED" } }),
  ]);
  const audit = perms.has("audit.view")
    ? await db.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 25,
        select: { id: true, action: true, createdAt: true, ipAddress: true, actor: { select: { email: true } } },
      })
    : null;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          Signed in as {user.email} · Roles: {roles.join(", ")}
        </p>
        <form action={lockAdminAction}>
          <button type="submit" className="h-9 rounded-lg border border-border px-3 text-sm hover:bg-surface-2">
            Lock admin panel
          </button>
        </form>
      </div>
      {!user.totpEnabled && (
        <p className="mt-2 text-sm text-warning">Staff accounts should turn on two-factor authentication (Dashboard → Security).</p>
      )}

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {[
          ["Registered accounts", totalUsers],
          ["Verified & active", verifiedUsers],
          ["Suspended", suspended],
        ].map(([label, value]) => (
          <Card key={label as string}>
            <p className="text-sm text-muted">{label}</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
          </Card>
        ))}
      </div>

      {audit && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">Recent audit events</h2>
          <div className="mt-4 overflow-x-auto rounded-2xl border border-border">
            <table className="w-full min-w-140 text-left text-sm">
              <thead className="bg-surface-2 text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Time (UTC)</th>
                  <th className="px-4 py-2 font-medium">Action</th>
                  <th className="px-4 py-2 font-medium">Actor</th>
                  <th className="px-4 py-2 font-medium">IP</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id} className="border-t border-border">
                    <td className="whitespace-nowrap px-4 py-2 font-mono text-xs">{a.createdAt.toISOString().replace("T", " ").slice(0, 19)}</td>
                    <td className="px-4 py-2 font-mono text-xs">{a.action}</td>
                    <td className="px-4 py-2">{a.actor?.email ?? "—"}</td>
                    <td className="px-4 py-2 font-mono text-xs">{a.ipAddress ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

export default function AdminPage() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center justify-between border-b border-border bg-surface px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <Logo />
          <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-semibold text-brand-fg">Super Admin</span>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-8">
        <h1 className="text-2xl font-semibold tracking-tight">Administration</h1>
        <p className="mt-1 text-sm text-muted">
          Phase 1: protected admin entry with live metrics and the audit log. Customer, provider, finance and moderation
          modules arrive in Phase 3.
        </p>
        <div className="mt-6">
          <Suspense fallback={<Skeleton className="h-64" />}>
            <AdminHome />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
