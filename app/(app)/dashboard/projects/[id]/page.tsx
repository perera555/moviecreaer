import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Alert, Button, Card, Skeleton } from "@/src/components/ui";
import { StatusBadge, StudioBadge } from "@/src/components/project-badges";
import { requireUser } from "@/src/server/auth/current";
import { getProject } from "@/src/server/projects/service";
import { listAssets } from "@/src/server/assets/service";
import { STYLE_LABELS } from "@/src/server/projects/styles";
import { UploadForm } from "../../media/upload-form";
import { ProjectForm } from "../project-form";
import { deleteProjectAction, duplicateProjectAction } from "../actions";
import { ConfirmDelete } from "./confirm-delete";

export const metadata: Metadata = { title: "Project" };

const KIND_LABEL: Record<string, string> = {
  LOGO: "Logo",
  PRODUCT: "Product",
  IMAGE: "Reference",
  PERSON: "Person",
  VIDEO: "Video",
  AUDIO: "Audio",
};

async function ProjectDetail({
  params,
  searchParams,
}: {
  params: PageProps<"/dashboard/projects/[id]">["params"];
  searchParams: PageProps<"/dashboard/projects/[id]">["searchParams"];
}) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const p = await getProject(user.id, id);
  if (!p) notFound();
  const files = await listAssets(user.id, undefined, p.id);
  const failed = typeof sp.failed === "string" ? Number(sp.failed) || 0 : 0;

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
            <span className="text-xs text-muted">
              {STYLE_LABELS[p.visualStyle]} · {p.aspectRatio} · {p.targetDurationSec}s
            </span>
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

      {sp.created === "1" && (
        <div className="mt-6">
          <Alert tone="success">
            Your project is saved{files.length ? ` with ${files.length} file${files.length === 1 ? "" : "s"}` : ""}.
            {failed > 0 && ` ${failed} file${failed === 1 ? "" : "s"} could not be added. Check the format and size, then add them again below.`}
          </Alert>
        </div>
      )}

      <Card className="mt-6">
        <h2 className="font-semibold">Your idea</h2>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{p.description || <span className="text-muted">No idea written yet. Add it under “Edit project details”.</span>}</p>
      </Card>

      <Card className="mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Your photos & logo</h2>
          <span className="text-xs text-muted">
            {files.length} file{files.length === 1 ? "" : "s"} · also in your{" "}
            <Link href="/dashboard/media" className="text-brand underline">
              media library
            </Link>
          </span>
        </div>
        {files.length > 0 && (
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {files.map((f) => (
              <li key={f.id} className="overflow-hidden rounded-lg border border-border">
                {f.mimeType.startsWith("image/") ? (
                  // eslint-disable-next-line @next/next/no-img-element -- private owner-only file route, not optimisable
                  <img src={`/api/v1/assets/${f.id}/file`} alt={f.originalName} className="aspect-square w-full object-cover" />
                ) : (
                  <div className="flex aspect-square items-center justify-center text-3xl" aria-hidden>
                    {f.kind === "AUDIO" ? "🎵" : "🎞️"}
                  </div>
                )}
                <div className="p-2">
                  <p className="truncate text-xs font-medium">{f.originalName}</p>
                  <p className="text-xs text-muted">{KIND_LABEL[f.kind] ?? f.kind}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <details className="mt-4" open={files.length === 0}>
          <summary className="cursor-pointer text-sm font-medium text-brand">+ Add a photo, logo, clip or music</summary>
          <div className="mt-4">
            <UploadForm projectId={p.id} defaultKind={p.studio === "ADVERTISING" ? "LOGO" : "IMAGE"} />
          </div>
        </details>
      </Card>

      <Card className="card-3d mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-semibold">Make the video</h2>
          <p className="mt-1 text-sm text-muted">
            Not available yet: no AI video service is connected. When it is, this button will turn your idea and files into a
            video. Your project is saved, so you can come back any time.
          </p>
        </div>
        <Button type="button" disabled aria-describedby="gen-note" className="h-11 shrink-0 px-6 text-base">
          🎬 Generate my video
        </Button>
      </Card>
      <p id="gen-note" className="mt-2 text-xs text-muted">
        Coming soon. Video generation needs an approved AI video provider with commercial-use rights, and it will show the credit cost before anything is generated.
      </p>

      <details className="mt-6">
        <summary className="cursor-pointer text-sm font-medium">Edit project details</summary>
        <Card className="mt-3">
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
      </details>
    </>
  );
}

export default function ProjectPage({ params, searchParams }: PageProps<"/dashboard/projects/[id]">) {
  return (
    <div className="mx-auto max-w-3xl">
      <Suspense fallback={<Skeleton className="h-96" />}>
        <ProjectDetail params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
