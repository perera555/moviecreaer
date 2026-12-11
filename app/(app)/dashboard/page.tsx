import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert, ButtonLink, Card, Skeleton } from "@/src/components/ui";
import { StatusBadge, formatBytes } from "@/src/components/project-badges";
import { requireUser } from "@/src/server/auth/current";
import { listProjects, projectCounts } from "@/src/server/projects/service";
import { storageUsage } from "@/src/server/assets/service";
import { STUDIOS, STUDIO_INFO } from "@/src/server/projects/styles";

export const metadata: Metadata = { title: "Dashboard" };

async function Overview() {
  const user = await requireUser();
  const [counts, recent, usage] = await Promise.all([projectCounts(user.id), listProjects(user.id), storageUsage(user.id)]);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user.name}</h1>
      {!user.totpEnabled && (
        <div className="mt-4">
          <Alert tone="warning">
            Protect your account with two-factor authentication.{" "}
            <Link href="/dashboard/security" className="underline">
              Set it up
            </Link>
          </Alert>
        </div>
      )}

      <Card className="card-3d mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold">What do you want to create today?</h2>
          <p className="mt-1 text-sm text-muted">Describe your idea, add your photos or logo, and we&apos;ll build the movie, cartoon or ad around it.</p>
        </div>
        <ButtonLink href="/dashboard/projects/new" className="h-11 shrink-0 px-6 text-base">
          + Create
        </ButtonLink>
      </Card>

      <h2 className="mt-10 text-lg font-semibold">Studios</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {STUDIOS.map((s) => {
          const info = STUDIO_INFO[s];
          return (
            <Card key={s} style={{ borderTop: `3px solid ${info.accent}` }} className="card-3d flex flex-col">
              <h3 className="font-semibold">{info.name}</h3>
              <p className="mt-1 text-sm text-muted">{info.desc}</p>
              <p className="mt-4 text-3xl font-semibold tabular-nums">{counts[s]}</p>
              <p className="text-xs text-muted">{info.short.toLowerCase()}</p>
              <div className="mt-4 flex gap-3 text-sm">
                <Link href={`/dashboard/projects/new?studio=${s}`} style={{ color: info.accent }}>
                  New
                </Link>
                <Link href={`/dashboard/projects?studio=${s}`} className="text-muted hover:text-text">
                  View all
                </Link>
              </div>
            </Card>
          );
        })}
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Recent projects</h2>
            <Link href="/dashboard/projects" className="text-sm text-muted hover:text-text">
              All projects
            </Link>
          </div>
          {recent.length === 0 ? (
            <div className="mt-4 text-sm text-muted">
              No projects yet. <ButtonLink href="/dashboard/projects/new" className="ml-2 h-8">Create one</ButtonLink>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-border">
              {recent.slice(0, 5).map((p) => (
                <li key={p.id}>
                  <Link href={`/dashboard/projects/${p.id}`} className="flex items-center justify-between gap-3 py-3 hover:text-brand">
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className="size-2 rounded-full" style={{ background: STUDIO_INFO[p.studio].accent }} />
                      {p.title}
                    </span>
                    <StatusBadge status={p.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h2 className="font-semibold">Media library</h2>
          <p className="mt-4 text-3xl font-semibold tabular-nums">{usage.count}</p>
          <p className="text-xs text-muted">files · {formatBytes(usage.bytes)}</p>
          <Link href="/dashboard/media" className="mt-4 inline-block text-sm text-brand">
            Open media library →
          </Link>
        </Card>
      </div>
    </>
  );
}

export default function DashboardPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Overview />
      </Suspense>
    </div>
  );
}
