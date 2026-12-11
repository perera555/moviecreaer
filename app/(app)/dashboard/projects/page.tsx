import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ButtonLink, Card, Skeleton, cx } from "@/src/components/ui";
import { StatusBadge, StudioBadge, StyleLabel, formatDuration } from "@/src/components/project-badges";
import { requireUser } from "@/src/server/auth/current";
import { listProjects } from "@/src/server/projects/service";
import { STUDIOS, STUDIO_INFO, type StudioKey } from "@/src/server/projects/styles";

export const metadata: Metadata = { title: "My projects" };

type SP = PageProps<"/dashboard/projects">["searchParams"];

async function ProjectList({ searchParams }: { searchParams: SP }) {
  const user = await requireUser();
  const sp = await searchParams;
  const studio = typeof sp.studio === "string" && (STUDIOS as readonly string[]).includes(sp.studio) ? (sp.studio as StudioKey) : undefined;
  const archived = sp.archived === "1";
  const projects = await listProjects(user.id, { ...(studio ? { studio } : {}), includeArchived: archived });

  const tabs: { label: string; href: string; active: boolean }[] = [
    { label: "All projects", href: "/dashboard/projects", active: !studio },
    ...STUDIOS.map((s) => ({ label: `My ${STUDIO_INFO[s].short}`, href: `/dashboard/projects?studio=${s}`, active: studio === s })),
  ];

  return (
    <>
      <nav aria-label="Filter by studio" className="mt-6 flex flex-wrap gap-2">
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            aria-current={t.active ? "page" : undefined}
            className={cx("rounded-full border px-3 py-1.5 text-sm", t.active ? "border-brand text-brand" : "border-border text-muted hover:text-text")}
          >
            {t.label}
          </Link>
        ))}
        <Link
          href={`/dashboard/projects?${new URLSearchParams({ ...(studio ? { studio } : {}), ...(archived ? {} : { archived: "1" }) })}`}
          className="ml-auto self-center text-sm text-muted hover:text-text"
        >
          {archived ? "Hide archived" : "Show archived"}
        </Link>
      </nav>

      {projects.length === 0 ? (
        <Card className="mt-6 text-center">
          <p className="text-muted">{studio ? `No ${STUDIO_INFO[studio].short.toLowerCase()} yet.` : "You have no projects yet."}</p>
          <ButtonLink href={`/dashboard/projects/new${studio ? `?studio=${studio}` : ""}`} className="mt-4">
            Create a project
          </ButtonLink>
        </Card>
      ) : (
        <ul className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => (
            <li key={p.id}>
              <Link
                href={`/dashboard/projects/${p.id}`}
                className="card-3d flex h-full flex-col gap-3 rounded-2xl border border-border bg-surface p-5"
                style={{ borderTop: `3px solid ${STUDIO_INFO[p.studio].accent}` }}
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold">{p.title}</h2>
                  <StatusBadge status={p.status} />
                </div>
                <StudioBadge studio={p.studio} />
                <div className="mt-auto flex flex-wrap gap-x-3 gap-y-1">
                  <StyleLabel style={p.visualStyle} />
                  <span className="text-xs text-muted">{p.aspectRatio}</span>
                  <span className="text-xs text-muted">{formatDuration(p.targetDurationSec)}</span>
                  {p.genre && <span className="text-xs text-muted">{p.genre}</span>}
                </div>
                <p className="text-xs text-muted">Updated {p.updatedAt.toISOString().slice(0, 10)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function ProjectsPage({ searchParams }: PageProps<"/dashboard/projects">) {
  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">My projects</h1>
        <ButtonLink href="/dashboard/projects/new">New project</ButtonLink>
      </div>
      <Suspense fallback={<Skeleton className="mt-6 h-64" />}>
        <ProjectList searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
