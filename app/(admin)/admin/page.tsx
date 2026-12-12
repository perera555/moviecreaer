import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, Skeleton } from "@/src/components/ui";
import { formatBytes } from "@/src/components/project-badges";
import { requireAdmin } from "@/src/server/admin/guard";
import { getAdminMetrics } from "@/src/server/admin/metrics";
import { db } from "@/src/server/db";

export const metadata: Metadata = { title: "Overview" };

function Stat({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <Card className="card-3d">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
    </Card>
  );
}

const NA = <span className="text-base font-normal text-muted">Not available yet</span>;

async function Overview() {
  const ctx = await requireAdmin("dashboard.view");
  const m = await getAdminMetrics();
  const audit = ctx.perms.has("audit.view")
    ? await db.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 10, select: { id: true, action: true, createdAt: true, actor: { select: { email: true } } } })
    : null;

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Customers" value={m.totalCustomers} note={`${m.newRegistrations7d} new in the last 7 days`} />
        <Stat label="Active customers (30 days)" value={m.activeCustomers30d} />
        <Stat label="Suspended accounts" value={m.suspended} />
        <Stat label="Failed sign-ins (24 h)" value={m.failedLogins24h} />
        <Stat label="Movie projects" value={m.projects.LIVE_ACTION} />
        <Stat label="Animation projects" value={m.projects.ANIMATION} />
        <Stat label="Advertisement projects" value={m.projects.ADVERTISING} />
        <Stat
          label="Uploaded files"
          value={m.storage.files}
          note={`${formatBytes(m.storage.bytes)} used${m.storage.disk ? ` · ${formatBytes(m.storage.disk.freeBytes)} free on disk` : ""}`}
        />
      </div>

      <h2 className="mt-10 text-lg font-semibold">Business</h2>
      <p className="mt-1 text-sm text-muted">These appear when payments (Phase 9) and video generation (Phase 4) are live. No numbers are invented.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Revenue" value={m.revenue ?? NA} />
        <Stat label="Active subscriptions" value={m.activeSubscriptions ?? NA} />
        <Stat label="Generation jobs" value={m.generationJobs ?? NA} />
        <Stat label="AI provider costs" value={m.providerCosts ?? NA} />
      </div>

      <h2 className="mt-10 text-lg font-semibold">System health</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Database" value={m.health.database ? <span className="text-success">Online</span> : <span className="text-danger">Error</span>} />
      </div>

      {audit && (
        <section className="mt-10">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Recent activity</h2>
            <Link href="/admin/audit" className="text-sm text-muted hover:text-text">
              Full audit log →
            </Link>
          </div>
          <ul className="mt-4 divide-y divide-border rounded-2xl border border-border">
            {audit.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <span className="font-mono text-xs">{a.action}</span>
                <span className="text-muted">{a.actor?.email ?? "system"}</span>
                <span className="font-mono text-xs text-muted">{a.createdAt.toISOString().replace("T", " ").slice(0, 16)} UTC</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function AdminOverviewPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <Overview />
        </Suspense>
      </div>
    </div>
  );
}
