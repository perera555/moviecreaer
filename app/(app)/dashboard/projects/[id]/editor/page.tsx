import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Alert, Card, Skeleton } from "@/src/components/ui";
import { requireUser } from "@/src/server/auth/current";
import { loadEditor } from "@/src/server/editor/timeline";
import { TimelineEditor } from "./timeline-editor";
import { saveTimelineAction } from "./actions";
import { ExportSection } from "./export-section";

export const metadata: Metadata = { title: "Video editor" };

async function Editor({ params }: { params: PageProps<"/dashboard/projects/[id]/editor">["params"] }) {
  const user = await requireUser();
  const { id } = await params;
  const data = await loadEditor(user.id, id);
  if (!data) notFound();
  const ready = data.scenes.filter((s) => s.videoId).length;

  return (
    <>
      <Link href={`/dashboard/projects/${data.project.id}`} className="text-sm text-muted hover:text-text">
        ← Back to {data.project.title}
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Video editor</h1>
      <p className="mt-1 text-sm text-muted">
        Re-order scenes, trim clips, add transitions and on-screen text, choose background music, then preview. Save your edits, then export one
        downloadable movie file below.
      </p>
      {data.scenes.length === 0 ? (
        <Card className="mt-6">
          <p className="text-sm">This project has no scenes yet. Plan your movie first, then come back to edit it.</p>
        </Card>
      ) : (
        <>
          {ready < data.scenes.length && (
            <div className="mt-4">
              <Alert tone="info">
                {ready} of {data.scenes.length} scenes have a video. Scenes without a video show as a placeholder and are skipped in the preview.
              </Alert>
            </div>
          )}
          <div className="mt-6">
            <TimelineEditor scenes={data.scenes} timeline={data.timeline} music={data.music} save={saveTimelineAction.bind(null, data.project.id)} />
          </div>
          <ExportSection userId={user.id} projectId={data.project.id} ready={ready} />
        </>
      )}
    </>
  );
}

export default function EditorPage({ params }: PageProps<"/dashboard/projects/[id]/editor">) {
  return (
    <div className="mx-auto max-w-5xl">
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Editor params={params} />
      </Suspense>
    </div>
  );
}
