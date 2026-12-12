import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge, Skeleton } from "@/src/components/ui";
import { requireAdmin } from "@/src/server/admin/guard";
import { listUsers } from "@/src/server/admin/customers";

export const metadata: Metadata = { title: "Customers" };

type SP = PageProps<"/admin/customers">["searchParams"];
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

async function CustomerTable({ searchParams }: { searchParams: SP }) {
  await requireAdmin("customers.view");
  const sp = await searchParams;
  const q = one(sp.q) ?? "";
  const status = one(sp.status);
  const who = one(sp.who);
  const page = Number(one(sp.page)) || 1;
  const res = await listUsers({
    q,
    page,
    status: status === "ACTIVE" || status === "SUSPENDED" ? status : undefined,
    staff: who === "staff" ? true : who === "customers" ? false : undefined,
  });
  const link = (p: number) => `/admin/customers?${new URLSearchParams({ ...(q ? { q } : {}), ...(status ? { status } : {}), ...(who ? { who } : {}), page: String(p) })}`;

  return (
    <>
      <form className="flex flex-wrap items-end gap-3" role="search">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="q" className="text-sm font-medium">
            Search
          </label>
          <input id="q" name="q" defaultValue={q} placeholder="Name or email" className="h-10 w-64 rounded-lg border border-border bg-surface px-3 text-sm" />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="status" className="text-sm font-medium">
            Status
          </label>
          <select id="status" name="status" defaultValue={status ?? ""} className="h-10 rounded-lg border border-border bg-surface px-3 text-sm">
            <option value="">Any</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="who" className="text-sm font-medium">
            Type
          </label>
          <select id="who" name="who" defaultValue={who ?? ""} className="h-10 rounded-lg border border-border bg-surface px-3 text-sm">
            <option value="">Everyone</option>
            <option value="customers">Customers</option>
            <option value="staff">Staff</option>
          </select>
        </div>
        <button type="submit" className="h-10 rounded-lg border border-border px-4 text-sm hover:bg-surface-2">
          Filter
        </button>
      </form>

      <p className="mt-4 text-sm text-muted">
        {res.total} account{res.total === 1 ? "" : "s"}
      </p>
      <div className="mt-2 overflow-x-auto rounded-2xl border border-border">
        <table className="w-full min-w-180 text-left text-sm">
          <thead className="bg-surface-2 text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Name</th>
              <th className="px-4 py-2 font-medium">Email</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Roles</th>
              <th className="px-4 py-2 font-medium">Projects</th>
              <th className="px-4 py-2 font-medium">Joined</th>
            </tr>
          </thead>
          <tbody>
            {res.users.map((u) => (
              <tr key={u.id} className="border-t border-border hover:bg-surface-2">
                <td className="px-4 py-2">
                  <Link href={`/admin/customers/${u.id}`} className="font-medium hover:text-brand">
                    {u.name}
                  </Link>
                </td>
                <td className="px-4 py-2">
                  {u.email}
                  {!u.emailVerifiedAt && <span className="ml-2 text-xs text-warning">unverified</span>}
                </td>
                <td className="px-4 py-2">
                  <Badge className={u.status === "SUSPENDED" ? "border-danger/40 text-danger" : ""}>{u.status.toLowerCase()}</Badge>
                </td>
                <td className="px-4 py-2 text-xs">{u.roles.map((r) => r.role.name).join(", ")}</td>
                <td className="px-4 py-2 tabular-nums">{u._count.projects}</td>
                <td className="px-4 py-2 font-mono text-xs">{u.createdAt.toISOString().slice(0, 10)}</td>
              </tr>
            ))}
            {res.users.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  No accounts match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {res.pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
          {res.page > 1 && <Link href={link(res.page - 1)}>← Previous</Link>}
          <span className="text-muted">
            Page {res.page} of {res.pages}
          </span>
          {res.page < res.pages && <Link href={link(res.page + 1)}>Next →</Link>}
        </nav>
      )}
    </>
  );
}

export default function CustomersPage({ searchParams }: PageProps<"/admin/customers">) {
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-2xl font-semibold tracking-tight">Customers</h1>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <CustomerTable searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}
