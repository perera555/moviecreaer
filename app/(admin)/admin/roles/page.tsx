import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert, Card, Skeleton } from "@/src/components/ui";
import { requireAdmin } from "@/src/server/admin/guard";
import { listRoles, listUsers } from "@/src/server/admin/customers";
import { PERMISSIONS, type PermissionKey } from "@/src/server/rbac/catalog";

export const metadata: Metadata = { title: "Staff & roles" };

async function Roles() {
  await requireAdmin("roles.manage");
  const [roles, staff] = await Promise.all([listRoles(), listUsers({ staff: true })]);
  return (
    <>
      <Alert tone="info">
        To give someone a staff role, open their account under <Link href="/admin/customers" className="underline">Customers</Link> and
        use the Roles box. They must have verified their email. Role permissions are defined in code and reviewed with each release.
      </Alert>

      <h2 className="mt-8 text-lg font-semibold">Staff ({staff.total})</h2>
      <ul className="mt-4 divide-y divide-border rounded-2xl border border-border">
        {staff.users.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
            <Link href={`/admin/customers/${u.id}`} className="font-medium hover:text-brand">
              {u.name} <span className="font-normal text-muted">· {u.email}</span>
            </Link>
            <span className="text-xs text-muted">
              {u.roles.filter((r) => r.role.isStaff).map((r) => r.role.name).join(", ")} · 2FA {u.totpEnabledAt ? "on" : <span className="text-warning">off</span>}
            </span>
          </li>
        ))}
      </ul>

      <h2 className="mt-10 text-lg font-semibold">Roles</h2>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {roles.map((r) => (
          <Card key={r.key}>
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-semibold">{r.name}</h3>
              <span className="text-xs text-muted">
                {r._count.users} user{r._count.users === 1 ? "" : "s"}
              </span>
            </div>
            <p className="mt-1 text-sm text-muted">{r.description}</p>
            <ul className="mt-3 flex flex-col gap-1 text-xs">
              {r.permissions.map((p) => (
                <li key={p.permission.key}>
                  <span className="font-mono">{p.permission.key}</span>{" "}
                  <span className="text-muted">· {PERMISSIONS[p.permission.key as PermissionKey] ?? p.permission.description}</span>
                </li>
              ))}
              {r.permissions.length === 0 && <li className="text-muted">No admin permissions.</li>}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}

export default function RolesPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-2xl font-semibold tracking-tight">Staff & roles</h1>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <Roles />
        </Suspense>
      </div>
    </div>
  );
}
