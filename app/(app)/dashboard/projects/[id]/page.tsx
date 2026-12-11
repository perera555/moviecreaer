import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Alert, Button, Card, Skeleton } from "@/src/components/ui";
import { StatusBadge, StudioBadge } from "@/src/components/project-badges";
import { requireUser } from "@/src/server/auth/current";
import { getProject } from "@/src/server/projects/service";
import { ProjectForm } from "../project-form";
import { deleteProjectAction, duplicateProjectAction } from "../actions";
import { ConfirmDelete } from "./confirm-delete";

export const metadata: Metadata = { title: "Project" };

async function ProjectDetail({ params }: { params: PageProps<"/dashboard/projects/[id]">["params"] }) {
  const user = await requireUser();
  const { id } = await params;
  const p = await getProject(user.id, id);
  if (!p) notFound();

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/dashboard/projects" className="text-sm text-muted hover:text-text">
            ← My projects
          </Link>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{p.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StudioBadge studio={p.studio} />
            <StatusBadge status={p.status} />
          </div>
        </div>
        <div className="flex gap-2">
          <form action={duplicateProjectAction}>
            <input type="hidden" name="id" value={p.id} />
            <Button type="submit" variant="secondary">
              Duplicate
            </Button>
          </form>
          <ConfirmDelete id={p.id} title={p.title} action={deleteProjectAction} />
        </div>
      </div>

      <div className="mt-6">
        <Alert tone="info">
          Production tools (AI Creative Director, scenes, storyboard and the timeline editor) arrive in Phases 4–8. Your
          project settings are saved, so you can come back and continue at any time.
        </Alert>
      </div>

      <Card className="mt-6">
        <h2 className="mb-4 font-semibold">Project settings</h2>
        <ProjectForm
          mode="edit"
          initial={{
            id: p.id,
            title: p.title,
            description: p.description ?? "",
            studio: p.studio,
            visualStyle: p.visualStyle,
            mixedStyleRequested: p.mixedStyleRequested,
            genre: p.genre ?? "",
            aspectRatio: p.aspectRatio,
            targetDurationSec: p.targetDurationSec,
            status: p.status,
          }}
        />
      </Card>
    </>
  );
}

export default function ProjectPage({ params }: PageProps<"/dashboard/projects/[id]">) {
  return (
    <div className="mx-auto max-w-3xl">
      <Suspense fallback={<Skeleton className="h-96" />}>
        <ProjectDetail params={params} />
      </Suspense>
    </div>
  );
}
