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
import { cancelJobAction, deleteProjectAction, duplicateProjectAction } from "../actions";
import { generationAvailability, listProjectJobs } from "@/src/server/ai/jobs";
import { GeneratePanel, JobAutoRefresh } from "./generate-panel";
import { ConfirmDelete } from "./confirm-delete";
import { directorAvailability, listScenes } from "@/src/server/ai/director";
import { getBalance } from "@/src/server/billing/credits";
import { deleteSceneAction, moveSceneAction } from "./scene-actions";
import { GenerateScenesForm, MoviePlayer, PhotoPreviewForm, PlanButton, SceneEditor, VoiceoverForm, type VoiceModelChoice } from "./scenes-ui";
import { hasPermission } from "@/src/server/rbac/permissions";
import { previewAvailability } from "@/src/server/preview/photo-preview";
import { PREVIEW_PROVIDER } from "@/src/server/preview/photo-preview-plan";
import { listVoices, usableVoiceModels, voiceAvailability, VOICE_LANGUAGES } from "@/src/server/ai/voiceover";

/** Voice services with their ready-made voices (a failed voice list just hides that service). */
async function voiceChoices(): Promise<VoiceModelChoice[]> {
  const models = await usableVoiceModels();
  const out = await Promise.all(
    models.map(async (m) => {
      const voices = await listVoices(m.id).catch(() => []);
      return {
        id: m.id,
        name: m.name,
        creditCost: m.creditCost,
        costUnit: m.costUnit,
        voices: voices.map((v) => ({ id: v.id, name: v.name, hint: [v.labels.gender, v.labels.accent, v.labels.age].filter(Boolean).join(", "), previewUrl: v.previewUrl })),
      };
    }),
  );
  return out.filter((m) => m.voices.length > 0);
}

export const metadata: Metadata = { title: "Project" };

const MODE_LABEL: Record<string, string> = {
  REFERENCE: "puts your photo's subject into a new scene",
  FIRST_FRAME: "starts from your photo and brings it to life",
  NONE: "no photo",
};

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
  const [allFiles, avail, allJobs, scenes, director, balance] = await Promise.all([
    listAssets(user.id, undefined, p.id),
    generationAvailability(user.id, p.targetDurationSec),
    listProjectJobs(user.id, p.id),
    listScenes(user.id, p.id),
    directorAvailability(user.id),
    getBalance(user.id),
  ]);
  // Generated videos are shown with their scene (or under "Quick clips"), not with the customer's own uploads.
  const files = allFiles.filter((f) => !f.generated);
  const jobs = allJobs.filter((j) => !j.sceneId);
  const photoOptions = files.filter((f) => f.mimeType.startsWith("image/")).map((f) => ({ id: f.id, name: f.originalName, kind: KIND_LABEL[f.kind] ?? f.kind }));
  const sceneBusy = scenes.some((s) => s.jobs[0] && (s.jobs[0].status === "QUEUED" || s.jobs[0].status === "RUNNING"));
  const missing = scenes.filter((s) => !s.jobs.some((j) => j.status === "SUCCEEDED" || j.status === "QUEUED" || j.status === "RUNNING"));
  const readyClips = scenes.flatMap((s) => {
    const done = s.jobs.find((j) => j.status === "SUCCEEDED" && j.resultAsset && !j.resultAsset.deletedAt);
    return done?.resultAsset ? [{ id: done.resultAsset.id, title: s.title, voiceId: s.voiceAssetId, vtt: s.subtitlesVtt }] : [];
  });
  const narrated = scenes.filter((s) => s.narration?.trim());
  const needVoice = narrated.filter((s) => !s.voiceAssetId || s.voiceText !== s.narration);
  const voiced = narrated.length - needVoice.length;
  const [voiceAvail, isStaff, voiceModels, preview] = await Promise.all([
    voiceAvailability(user.id),
    hasPermission(user.id, "admin.access"),
    narrated.length ? voiceChoices() : Promise.resolve([]),
    previewAvailability(user.id),
  ]);
  const poweredByRunway = allJobs.some((j) => j.providerKey === "runway") || (avail.ok && avail.models.some((m) => m.provider.toLowerCase().includes("runway")));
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

      <Card className="card-3d mt-6">
        <h2 className="font-semibold">1. Plan your movie</h2>
        <p className="mt-1 mb-4 text-sm text-muted">
          The AI Creative Director studies your photos and idea, then splits the movie into scenes. Each scene becomes a newly generated AI video that features the
          person, product or place in your photos — not a slideshow.
        </p>
        {director.ok ? (
          <PlanButton projectId={p.id} credits={director.credits} model={director.model} hasScenes={scenes.length > 0} builtIn={director.builtIn} />
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted">{director.reason}</p>
            <Button type="button" disabled className="h-11 shrink-0 px-6 text-base">
              ✨ Plan my movie with AI
            </Button>
          </div>
        )}
        {p.photoAnalysis && (
          <div className="mt-4 rounded-lg bg-surface-2 p-3 text-sm">
            <p className="font-medium">What the AI saw in your photos</p>
            <p className="mt-1 whitespace-pre-wrap text-muted">{p.photoAnalysis}</p>
          </div>
        )}
      </Card>

      {scenes.length > 0 && (
        <Card className="mt-6">
          <JobAutoRefresh active={sceneBusy} />
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">2. Your scenes</h2>
            <span className="text-xs text-muted">
              {scenes.length} scenes · {scenes.reduce((t, s) => t + s.durationSec, 0)}s · {readyClips.length} ready
            </span>
          </div>
          <ol className="mt-4 flex flex-col gap-4">
            {scenes.map((s, i) => {
              const latest = s.jobs[0];
              const done = s.jobs.find((j) => j.status === "SUCCEEDED" && j.resultAsset && !j.resultAsset.deletedAt);
              return (
                <li key={s.id} className="rounded-xl border border-border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">
                        {s.position}. {s.title}
                      </p>
                      <p className="text-xs text-muted">
                        {s.durationSec}s · {MODE_LABEL[s.imageMode] ?? s.imageMode}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 text-xs">
                      <form action={moveSceneAction}>
                        <input type="hidden" name="projectId" value={p.id} />
                        <input type="hidden" name="sceneId" value={s.id} />
                        <input type="hidden" name="dir" value="up" />
                        <button type="submit" disabled={i === 0} className="rounded px-2 py-1 hover:bg-surface-2 disabled:opacity-30" aria-label={`Move scene ${s.position} up`}>
                          ↑
                        </button>
                      </form>
                      <form action={moveSceneAction}>
                        <input type="hidden" name="projectId" value={p.id} />
                        <input type="hidden" name="sceneId" value={s.id} />
                        <input type="hidden" name="dir" value="down" />
                        <button type="submit" disabled={i === scenes.length - 1} className="rounded px-2 py-1 hover:bg-surface-2 disabled:opacity-30" aria-label={`Move scene ${s.position} down`}>
                          ↓
                        </button>
                      </form>
                      <form action={deleteSceneAction}>
                        <input type="hidden" name="projectId" value={p.id} />
                        <input type="hidden" name="sceneId" value={s.id} />
                        <button type="submit" className="rounded px-2 py-1 text-muted hover:text-danger" aria-label={`Delete scene ${s.position}`}>
                          Delete
                        </button>
                      </form>
                    </div>
                  </div>
                  <p className="mt-2 text-sm">{s.prompt}</p>
                  {s.narration && <p className="mt-1 text-sm italic text-muted">“{s.narration}”</p>}
                  {s.referenceAssetIds.length > 0 && (
                    <div className="mt-2 flex gap-2">
                      {s.referenceAssetIds.map((rid) =>
                        files.some((f) => f.id === rid) ? (
                          // eslint-disable-next-line @next/next/no-img-element -- private owner-only file route
                          <img key={rid} src={`/api/v1/assets/${rid}/file`} alt="Photo used in this scene" className="h-12 w-12 rounded-md border border-border object-cover" />
                        ) : null,
                      )}
                    </div>
                  )}
                  {latest && (latest.status === "QUEUED" || latest.status === "RUNNING") && (
                    <p className="mt-3 text-sm">{latest.status === "QUEUED" ? "⏳ Waiting to start" : `🎞️ Making this scene… ${latest.progress}%`}</p>
                  )}
                  {latest?.status === "FAILED" && <p className="mt-3 text-xs text-danger">❌ {latest.error}</p>}
                  {done?.resultAsset && (
                    <>
                      <video controls preload="metadata" className="mt-3 w-full rounded-lg border border-border bg-black" src={`/api/v1/assets/${done.resultAsset.id}/file`} />
                      <a href={`/api/v1/assets/${done.resultAsset.id}/file?download=1`} className="mt-2 inline-block text-sm font-medium text-brand underline">
                        ⬇ Download this scene{done.providerKey === PREVIEW_PROVIDER ? " (preview with voice and subtitles)" : ""}
                      </a>
                    </>
                  )}
                  <details className="mt-3">
                    <summary className="cursor-pointer text-sm font-medium text-brand">Change this scene</summary>
                    <div className="mt-3 flex flex-col gap-6">
                      <SceneEditor projectId={p.id} scene={s} photos={photoOptions} />
                      {preview.ok && <PhotoPreviewForm projectId={p.id} missing={0} hasVideos sceneId={s.id} />}
                      {avail.ok && (
                        <GenerateScenesForm
                          projectId={p.id}
                          models={avail.models}
                          durations={[s.durationSec]}
                          sceneId={s.id}
                          remainingToday={avail.remainingToday}
                          label={done ? "🔁 Make this scene again" : "🎬 Make this scene"}
                        />
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
          </ol>
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-medium text-brand">+ Add a scene</summary>
            <div className="mt-3">
              <SceneEditor projectId={p.id} photos={photoOptions} />
            </div>
          </details>
        </Card>
      )}

      {scenes.length > 0 && (
        <Card className="card-3d mt-6">
          <h2 className="font-semibold">3. Make the videos</h2>
          <p className="mt-1 mb-4 text-sm text-muted">
            Each scene is made as its own AI clip, so you can change or re-make any scene later. You&apos;ll see the cost before anything starts. Your balance:{" "}
            <strong className="text-text">{balance.toLocaleString()} credits</strong> ·{" "}
            <Link href="/dashboard/credits" className="text-brand underline">
              Credits
            </Link>
          </p>
          {avail.ok ? (
            missing.length > 0 ? (
              <GenerateScenesForm
                projectId={p.id}
                models={avail.models}
                durations={missing.map((s) => s.durationSec)}
                remainingToday={avail.remainingToday}
                label={readyClips.length ? `🎬 Make the remaining ${missing.length} scenes` : "🎬 Generate my movie"}
              />
            ) : (
              <p className="text-sm text-muted">Every scene has a video. Use “Change this scene” to re-make one.</p>
            )
          ) : preview.ok ? (
            <p className="text-sm text-muted">{avail.reason} Until then, make a free preview below.</p>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted">{avail.reason}</p>
              <Button type="button" disabled className="h-11 shrink-0 px-6 text-base">
                🎬 Generate my movie
              </Button>
            </div>
          )}
          {preview.ok && (
            <div className="mt-4 border-t border-border pt-4">
              <PhotoPreviewForm projectId={p.id} missing={missing.length} hasVideos={readyClips.length > 0} />
            </div>
          )}
          {readyClips.length > 0 && (
            <div className="mt-4 rounded-lg bg-surface-2 p-3 text-sm">
              <p className="font-medium">⬇ Download your movie</p>
              <p className="mt-1 text-muted">
                Each scene has its own download link above. For the whole movie as one video file, with the voice and subtitles included, open the{" "}
                <Link href={`/dashboard/projects/${p.id}/editor`} className="text-brand underline">
                  video editor
                </Link>{" "}
                and press “Export my movie (MP4)”.
              </p>
            </div>
          )}
          {poweredByRunway && <p className="mt-4 text-xs text-muted">Video generation powered by <a href="https://runwayml.com" className="underline" target="_blank" rel="noreferrer">Runway</a>.</p>}
        </Card>
      )}

      {scenes.length > 0 && (
        <Card className="mt-6">
          <h2 className="font-semibold">4. Voice-over & subtitles</h2>
          <p className="mt-1 mb-4 text-sm text-muted">
            A narrator reads each scene&apos;s narration line, and subtitles are made from it. Write or change narration with “Change this scene”.
            {voiced > 0 && ` ${voiced} of ${narrated.length} scenes have a voice-over.`}
          </p>
          {!voiceAvail.ok ? (
            <p className="text-sm text-muted">{voiceAvail.reason}</p>
          ) : narrated.length === 0 ? (
            <p className="text-sm text-muted">No scene has a narration line yet.</p>
          ) : voiceModels.length === 0 ? (
            <p className="text-sm text-muted">The voice list couldn&apos;t be loaded right now. Please try again in a minute.</p>
          ) : (
            <VoiceoverForm
              projectId={p.id}
              models={voiceModels}
              languages={VOICE_LANGUAGES}
              chars={needVoice.map((s) => s.narration!.trim().length)}
              scenes={needVoice.length}
              staff={isStaff}
              initialVoice={p.voiceId}
              initialLanguage={p.voiceLanguage}
            />
          )}
          {narrated.length > 0 && (
            <a href={`/api/v1/projects/${p.id}/subtitles?download=1`} className="mt-4 inline-block text-sm text-brand underline">
              ⬇ Download subtitles (.vtt)
            </a>
          )}
        </Card>
      )}

      {readyClips.length > 0 && (
        <Card className="mt-6">
          <h2 className="font-semibold">5. Watch your movie</h2>
          <p className="mt-1 mb-4 text-sm text-muted">
            Plays your finished scenes in order, with voice-over and subtitles where made. Joining them into one movie file comes with export (Phase 8).
          </p>
          <MoviePlayer clips={readyClips} />
          <Link href={`/dashboard/projects/${p.id}/editor`} className="mt-4 inline-block text-sm font-medium text-brand underline">
            ✂ Open in the video editor (trim, transitions, text, music)
          </Link>
        </Card>
      )}

      <details className="mt-6">
        <summary className="cursor-pointer text-sm font-medium">Or make one quick clip from the whole idea</summary>
        <Card className="mt-3">
          <p className="mb-4 text-sm text-muted">One short clip using your idea and photos, without planning scenes.</p>
          {avail.ok ? (
            <GeneratePanel projectId={p.id} models={avail.models} durationSec={p.targetDurationSec} remainingToday={avail.remainingToday} />
          ) : (
            <p className="text-sm text-muted">{avail.reason}</p>
          )}
        </Card>
      </details>

      {jobs.length > 0 && (
        <Card className="mt-6">
          <JobAutoRefresh active={jobs.some((j) => j.status === "QUEUED" || j.status === "RUNNING")} />
          <h2 className="font-semibold">Quick clips</h2>
          <ul className="mt-4 flex flex-col gap-4">
            {jobs.map((j) => (
              <li key={j.id} className="rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium">
                    {j.status === "QUEUED" && "⏳ Waiting to start"}
                    {j.status === "RUNNING" && `🎞️ Making your video… ${j.progress}%`}
                    {j.status === "SUCCEEDED" && "✅ Ready"}
                    {j.status === "FAILED" && "❌ Failed"}
                    {j.status === "CANCELLED" && "Cancelled"}
                  </span>
                  <span className="text-xs text-muted">
                    {j.durationSec}s · {j.aspectRatio} · {j.createdAt.toISOString().replace("T", " ").slice(0, 16)} UTC
                    {j.creditCost != null && ` · ${j.creditCost} credits`}
                  </span>
                </div>
                {(j.status === "QUEUED" || j.status === "RUNNING") && (
                  <div className="mt-3 flex items-center gap-3">
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={j.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progress">
                      <div className="h-full bg-brand transition-all" style={{ width: `${Math.max(3, j.progress)}%` }} />
                    </div>
                    <form action={cancelJobAction}>
                      <input type="hidden" name="jobId" value={j.id} />
                      <input type="hidden" name="projectId" value={p.id} />
                      <button type="submit" className="text-xs text-muted hover:text-danger">
                        Cancel
                      </button>
                    </form>
                  </div>
                )}
                {j.status === "FAILED" && j.error && <p className="mt-2 text-xs text-danger">{j.error}</p>}
                {j.status === "SUCCEEDED" && j.resultAsset && !j.resultAsset.deletedAt && (
                  <div className="mt-3 flex flex-col gap-2">
                    <video controls preload="metadata" className="w-full rounded-lg border border-border bg-black" src={`/api/v1/assets/${j.resultAsset.id}/file`} />
                    <a href={`/api/v1/assets/${j.resultAsset.id}/file?download=1`} className="self-start text-sm text-brand underline">
                      Download video
                    </a>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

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
