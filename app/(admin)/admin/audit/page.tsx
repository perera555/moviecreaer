import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Skeleton } from "@/src/components/ui";
import { requireAdmin } from "@/src/server/admin/guard";
import { searchAudit } from "@/src/server/admin/audit-log";

export const metadata: Metadata = { title: "Audit log" };

type SP = PageProps<"/admin/audit">["searchParams"];
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const input = "h-10 rounded-lg border border-border bg-surface px-3 text-sm";

async function AuditTable({ searchParams }: { searchParams: SP }) {
  await requireAdmin("audit.view");
  const sp = await searchParams;
  const f = { action: one(sp.action), actor: one(sp.actor), from: one(sp.from), to: one(sp.to) };
  const res = await searchAudit({ ...f, page: Number(one(sp.page)) || 1 });
  const link = (p: number) => `/admin/audit?${new URLSearchParams({ ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), page: String(p) })}`;

  return (
    <>
      <form className="flex flex-wrap items-end gap-3" role="search">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="action" className="text-sm font-medium">
            Action starts with
          </label>
          <input id="action" name="action" defaultValue={f.action} placeholder="e.g. auth.login, admin., provider." className={`${input} w-56`} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="actor" className="text-sm font-medium">
            Actor email
          </label>
          <input id="actor" name="actor" defaultValue={f.actor} className={`${input} w-56`} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="from" className="text-sm font-medium">
            From (UTC)
          </label>
          <input id="from" name="from" type="date" defaultValue={f.from} className={input} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="to" className="text-sm font-medium">
            To (UTC)
          </label>
          <input id="to" name="to" type="date" defaultValue={f.to} className={input} />
        </div>
        <button type="submit" className="h-10 rounded-lg border border-border px-4 text-sm hover:bg-surface-2">
          Filter
        </button>
      </form>

      <p className="mt-4 text-sm text-muted">{res.total} entries</p>
      <div className="mt-2 overflow-x-auto rounded-2xl border border-border">
        <table className="w-full min-w-200 text-left text-sm">
          <thead className="bg-surface-2 text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Time (UTC)</th>
              <th className="px-4 py-2 font-medium">Action</th>
              <th className="px-4 py-2 font-medium">Actor</th>
              <th className="px-4 py-2 font-medium">Target</th>
              <th className="px-4 py-2 font-medium">IP</th>
              <th className="px-4 py-2 font-medium">Details</th>
            </tr>
          </thead>
          <tbody>
            {res.rows.map((a) => (
              <tr key={a.id} className="border-t border-border align-top">
                <td className="whitespace-nowrap px-4 py-2 font-mono text-xs">{a.createdAt.toISOString().replace("T", " ").slice(0, 19)}</td>
                <td className="px-4 py-2 font-mono text-xs">{a.action}</td>
                <td className="px-4 py-2">{a.actor?.email ?? "—"}</td>
                <td className="px-4 py-2 font-mono text-xs">
                  {a.targetType === "User" && a.targetId ? (
                    <Link href={`/admin/customers/${a.targetId}`} className="hover:text-brand">
                      User
                    </Link>
                  ) : (
                    (a.targetType ?? "—")
                  )}
                </td>
                <td className="px-4 py-2 font-mono text-xs">{a.ipAddress ?? "—"}</td>
                <td className="max-w-80 truncate px-4 py-2 font-mono text-xs text-muted" title={a.metadata ? JSON.stringify(a.metadata) : ""}>
                  {a.metadata ? JSON.stringify(a.metadata) : ""}
                </td>
              </tr>
            ))}
            {res.rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  No entries match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {res.pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
          {res.page > 1 && <Link href={link(res.page - 1)}>← Newer</Link>}
          <span className="text-muted">
            Page {res.page} of {res.pages}
          </span>
          {res.page < res.pages && <Link href={link(res.page + 1)}>Older →</Link>}
        </nav>
      )}
    </>
  );
}

export default function AuditPage({ searchParams }: PageProps<"/admin/audit">) {
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
      <p className="mt-1 text-sm text-muted">Every security-relevant and admin action. Entries cannot be edited or deleted.</p>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <AuditTable searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}
