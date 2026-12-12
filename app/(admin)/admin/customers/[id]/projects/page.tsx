import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert, Skeleton } from "@/src/components/ui";
import { StatusBadge, StudioBadge } from "@/src/components/project-badges";
import { requireAdmin } from "@/src/server/admin/guard";
import { viewUserProjects } from "@/src/server/admin/customers";
import { requestMeta } from "@/src/server/auth/current";
import { STYLE_LABELS } from "@/src/server/projects/styles";

export const metadata: Metadata = { title: "Customer projects" };

async function Projects({ params }: { params: PageProps<"/admin/customers/[id]/projects">["params"] }) {
  const ctx = await requireAdmin("customers.projects.view");
  const { id } = await params;
  // Every view is written to the audit log with the viewer's identity.
  const projects = await viewUserProjects(ctx.user.id, id, await requestMeta());
  return (
    <>
      <Link href={`/admin/customers/${id}`} className="text-sm text-muted hover:text-text">
        ← Customer
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Customer projects</h1>
      <div className="mt-4">
        <Alert tone="info">This view was recorded in the audit log. Open customer content only for a support or compliance reason.</Alert>
      </div>
      <ul className="mt-6 divide-y divide-border rounded-2xl border border-border">
        {projects.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <span className="font-medium">{p.title}</span>
            <span className="flex flex-wrap items-center gap-2">
              <StudioBadge studio={p.studio} />
              <span className="text-xs text-muted">{STYLE_LABELS[p.visualStyle]}</span>
              <StatusBadge status={p.status} />
            </span>
          </li>
        ))}
        {projects.length === 0 && <li className="px-4 py-8 text-center text-muted">No projects.</li>}
      </ul>
    </>
  );
}

export default function CustomerProjectsPage({ params }: PageProps<"/admin/customers/[id]/projects">) {
  return (
    <div className="mx-auto max-w-4xl">
      <Suspense fallback={<Skeleton className="h-64" />}>
        <Projects params={params} />
      </Suspense>
    </div>
  );
}
