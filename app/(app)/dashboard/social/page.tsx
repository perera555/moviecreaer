import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert, Button, Card, Skeleton } from "@/src/components/ui";
import { requireUser } from "@/src/server/auth/current";
import { db } from "@/src/server/db";
import { listShareLinks } from "@/src/server/social/share";
import { checkFit, PLATFORM_LIMITS_NOTE, PLATFORMS } from "@/src/server/social/platforms";
import { CaptionComposer, ShareForm } from "./social-ui";
import { revokeShareAction } from "./actions";

export const metadata: Metadata = { title: "Social media" };

const DIRECT_POSTING = ["YouTube", "TikTok", "Instagram", "Facebook", "LinkedIn"];

async function Social({ searchParams }: { searchParams: PageProps<"/dashboard/social">["searchParams"] }) {
  const user = await requireUser();
  const sp = await searchParams;
  const projects = await db.project.findMany({
    where: { ownerId: user.id, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: {
      id: true,
      title: true,
      description: true,
      aspectRatio: true,
      scenes: { select: { durationSec: true, jobs: { where: { status: "SUCCEEDED" }, take: 1, select: { id: true } } } },
    },
  });
  const chosen = projects.find((p) => p.id === sp.project) ?? projects[0];
  if (!chosen) {
    return (
      <Card>
        <p className="text-sm">
          Create a movie first. <Link href="/dashboard/projects/new" className="text-brand underline">Start a project</Link>
        </p>
      </Card>
    );
  }
  const readySec = chosen.scenes.filter((s) => s.jobs.length).reduce((t, s) => t + s.durationSec, 0);
  const links = await listShareLinks(user.id, chosen.id);
  const now = new Date();

  return (
    <div className="flex flex-col gap-6">
      <form className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="project">Movie</label>
        <select id="project" name="project" defaultValue={chosen.id} className="rounded-lg border border-border bg-surface-2 p-2">
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        <Button type="submit" variant="secondary">
          Show
        </Button>
      </form>

      <Card>
        <h2 className="font-semibold">1. Does it fit each platform?</h2>
        <p className="mt-1 mb-3 text-sm text-muted">
          Screen shape {chosen.aspectRatio} · {readySec}s of finished scenes. {PLATFORM_LIMITS_NOTE}
        </p>
        <ul className="flex flex-col gap-1 text-sm">
          {PLATFORMS.map((p) => {
            const fit = checkFit(p, chosen.aspectRatio, readySec);
            return (
              <li key={p.key}>
                {fit.ok ? "✅" : "⚠️"} <span className="font-medium">{p.name}</span>
                <span className="text-muted"> — {fit.ok ? p.note : fit.problems.join(" ")}</span>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card>
        <h2 className="mb-3 font-semibold">2. Write your caption</h2>
        <CaptionComposer initial={chosen.description?.slice(0, 300) ?? ""} />
      </Card>

      <Card>
        <h2 className="font-semibold">3. Share a private link</h2>
        <p className="mt-1 mb-3 text-sm text-muted">
          Anyone with the link can watch the finished scenes (not search engines). You can revoke it at any time.
        </p>
        <ShareForm projectId={chosen.id} />
        {links.length > 0 && (
          <ul className="mt-4 flex flex-col gap-2 text-sm">
            {links.map((l) => {
              const live = !l.revokedAt && l.expiresAt > now;
              return (
                <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-2">
                  <span>
                    Created {l.createdAt.toLocaleDateString("en-GB")} · {l.views} views ·{" "}
                    {l.revokedAt ? "revoked" : live ? `works until ${l.expiresAt.toLocaleDateString("en-GB")}` : "expired"}
                  </span>
                  {live && (
                    <form action={revokeShareAction}>
                      <input type="hidden" name="linkId" value={l.id} />
                      <Button type="submit" variant="danger">
                        Revoke
                      </Button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="font-semibold">4. Post directly (not connected)</h2>
        <p className="mt-1 mb-3 text-sm text-muted">
          Posting straight to your accounts needs each platform to approve CINEFORGE AI as an app. Until then, download your scenes and upload them
          yourself. Exporting one movie file arrives with Phase 8.
        </p>
        <ul className="flex flex-wrap gap-2 text-sm">
          {DIRECT_POSTING.map((n) => (
            <li key={n} className="rounded-full border border-border px-3 py-1 text-muted">
              {n}: not connected
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

export default function SocialPage({ searchParams }: PageProps<"/dashboard/social">) {
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Social media</h1>
      <div className="mb-6">
        <Alert tone="info">Check your movie against each platform, write a caption, and share a private watch link.</Alert>
      </div>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Social searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
