import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Alert, Badge, Card, Field, Skeleton } from "@/src/components/ui";
import { requireAdmin } from "@/src/server/admin/guard";
import { getUserDetail, listRoles } from "@/src/server/admin/customers";
import { ActionForm } from "../../action-form";
import { creditChangeAction, editCustomerAction, reactivateCustomerAction, roleAction, suspendCustomerAction } from "../../admin-actions";

export const metadata: Metadata = { title: "Customer" };

const d = (x: Date | null | undefined) => (x ? x.toISOString().replace("T", " ").slice(0, 16) + " UTC" : "—");

async function Detail({ params }: { params: PageProps<"/admin/customers/[id]">["params"] }) {
  const ctx = await requireAdmin("customers.view");
  const { id } = await params;
  const u = await getUserDetail(id);
  if (!u) notFound();
  const can = (p: Parameters<typeof ctx.perms.has>[0]) => ctx.perms.has(p);
  const roles = can("roles.manage") ? await listRoles() : [];
  const held = new Set(u.roles.map((r) => r.role.key));

  return (
    <>
      <Link href="/admin/customers" className="text-sm text-muted hover:text-text">
        ← Customers
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{u.name}</h1>
        <Badge className={u.status === "SUSPENDED" ? "border-danger/40 text-danger" : ""}>{u.status.toLowerCase()}</Badge>
        {u.roles.map((r) => (
          <Badge key={r.role.key}>{r.role.name}</Badge>
        ))}
      </div>
      <p className="mt-1 text-sm text-muted">{u.email}</p>

      {u.status === "SUSPENDED" && (
        <div className="mt-4">
          <Alert tone="warning">
            Suspended {d(u.suspendedAt)}. Reason: {u.suspendedReason ?? "—"}
          </Alert>
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="font-semibold">Account</h2>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">Email verified</dt>
            <dd>{d(u.emailVerifiedAt)}</dd>
            <dt className="text-muted">Two-factor</dt>
            <dd>{u.totpEnabledAt ? "On" : "Off"}</dd>
            <dt className="text-muted">Last sign-in</dt>
            <dd>{d(u.lastLoginAt)}</dd>
            <dt className="text-muted">Failed sign-ins</dt>
            <dd>
              {u.failedLoginCount}
              {u.lockedUntil && u.lockedUntil > new Date() ? ` · locked until ${d(u.lockedUntil)}` : ""}
            </dd>
            <dt className="text-muted">Active sessions</dt>
            <dd>{u._count.sessions}</dd>
            <dt className="text-muted">Joined</dt>
            <dd>{d(u.createdAt)}</dd>
            <dt className="text-muted">Projects / files</dt>
            <dd>
              {u._count.projects} / {u._count.assets}
              {can("customers.projects.view") && (
                <Link href={`/admin/customers/${u.id}/projects`} className="ml-3 text-brand underline">
                  View projects (audited)
                </Link>
              )}
            </dd>
          </dl>
        </Card>

        {can("finance.view") && (
          <Card>
            <h2 className="font-semibold">Credits</h2>
            <p className="mt-2 text-3xl font-semibold tabular-nums">{u.creditBalance.toLocaleString()}</p>
            {can("finance.plans.manage") && (
              <div className="mt-4">
                <ActionForm action={creditChangeAction} submit="Apply" confirm="Change this customer's credits? It is recorded in their history and the audit log.">
                  <input type="hidden" name="userId" value={u.id} />
                  <div className="flex flex-wrap gap-3">
                    <label className="flex flex-col gap-1 text-sm font-medium" htmlFor="cr-kind">
                      Type
                      <select id="cr-kind" name="kind" className="h-10 rounded-lg border border-border bg-surface px-3 text-sm">
                        <option value="GRANT">Gift (add)</option>
                        <option value="ADJUSTMENT">Correction (+ or −)</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-sm font-medium" htmlFor="cr-amount">
                      Credits
                      <input id="cr-amount" name="amount" type="number" required className="h-10 w-32 rounded-lg border border-border bg-surface px-3 text-sm" />
                    </label>
                  </div>
                  <Field label="Reason (the customer sees this)" name="note" required minLength={3} maxLength={300} />
                </ActionForm>
              </div>
            )}
          </Card>
        )}

        {can("customers.edit") && (
          <Card>
            <h2 className="mb-4 font-semibold">Edit details</h2>
            <ActionForm action={editCustomerAction} submit="Save">
              <input type="hidden" name="id" value={u.id} />
              <Field label="Name" name="name" defaultValue={u.name} required maxLength={100} />
              <Field label="Company" name="companyName" defaultValue={u.profile?.companyName ?? ""} maxLength={120} />
              <Field label="Country code" name="country" defaultValue={u.profile?.country ?? ""} maxLength={2} hint="2 letters, e.g. LK, AU, NZ, GB, US" />
              <p className="text-xs text-muted">Email, password and 2FA can only be changed by the customer.</p>
            </ActionForm>
          </Card>
        )}

        {can("customers.suspend") && (
          <Card>
            <h2 className="mb-4 font-semibold">{u.status === "SUSPENDED" ? "Reactivate" : "Suspend"}</h2>
            {u.status === "SUSPENDED" ? (
              <ActionForm action={reactivateCustomerAction} submit="Reactivate account">
                <input type="hidden" name="id" value={u.id} />
              </ActionForm>
            ) : (
              <ActionForm action={suspendCustomerAction} submit="Suspend account" variant="danger" confirm={`Suspend ${u.email}? They will be signed out everywhere.`}>
                <input type="hidden" name="id" value={u.id} />
                <Field label="Reason (recorded in the audit log)" name="reason" required minLength={5} maxLength={500} />
              </ActionForm>
            )}
          </Card>
        )}

        {can("roles.manage") && (
          <Card>
            <h2 className="mb-4 font-semibold">Roles</h2>
            <ul className="flex flex-col gap-3">
              {roles.map((r) => (
                <li key={r.key} className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3 last:border-0">
                  <div>
                    <p className="text-sm font-medium">{r.name}</p>
                    <p className="text-xs text-muted">{r.description}</p>
                  </div>
                  {r.key !== "CUSTOMER" && (
                    <ActionForm
                      action={roleAction}
                      submit={held.has(r.key) ? "Remove" : "Grant"}
                      variant={held.has(r.key) ? "secondary" : "primary"}
                      confirm={`${held.has(r.key) ? "Remove" : "Grant"} ${r.name} ${held.has(r.key) ? "from" : "to"} ${u.email}?`}
                      inline
                    >
                      <input type="hidden" name="userId" value={u.id} />
                      <input type="hidden" name="role" value={r.key} />
                      <input type="hidden" name="op" value={held.has(r.key) ? "revoke" : "grant"} />
                    </ActionForm>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}

export default function CustomerPage({ params }: PageProps<"/admin/customers/[id]">) {
  return (
    <div className="mx-auto max-w-6xl">
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Detail params={params} />
      </Suspense>
    </div>
  );
}
