import { Alert, Card } from "@/src/components/ui";
import { exportAvailability, listExports } from "@/src/server/render/service";
import { ExportAutoRefresh, ExportButton } from "./export-panel";

const STATUS: Record<string, string> = { QUEUED: "Waiting to start", RUNNING: "Exporting…", SUCCEEDED: "Ready", FAILED: "Failed", CANCELLED: "Cancelled" };

/** Export card under the editor: start an export and download finished movie files. */
export async function ExportSection({ userId, projectId, ready }: { userId: string; projectId: string; ready: number }) {
  const [avail, exports] = await Promise.all([exportAvailability(), listExports(userId, projectId)]);
  const active = exports.some((e) => e.status === "QUEUED" || e.status === "RUNNING");
  return (
    <Card className="mt-6">
      <h2 className="font-semibold">Export one movie file</h2>
      <p className="mt-1 mb-4 text-sm text-muted">
        Joins your finished scenes with the <strong>saved</strong> edits (trims, transitions, text, voice-over, music) into one MP4 with
        subtitles. Save your changes first. Exports run on our server and are free for now.
      </p>
      {!avail.ok ? (
        <Alert tone="warning">{avail.error}</Alert>
      ) : (
        <ExportButton projectId={projectId} disabled={ready === 0 || active} />
      )}
      <ExportAutoRefresh active={active} />
      {exports.length > 0 && (
        <ul className="mt-4 flex flex-col gap-2 text-sm">
          {exports.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-2">
              <span>
                {e.createdAt.toLocaleString("en-GB")} · {STATUS[e.status] ?? e.status}
                {e.durationSec ? ` · ${e.durationSec}s` : ""}
                {e.error ? <span className="text-danger"> — {e.error}</span> : null}
                {e.notes ? <span className="text-muted"> — {e.notes}</span> : null}
              </span>
              {e.status === "SUCCEEDED" && e.resultAsset && !e.resultAsset.deletedAt && (
                <a href={`/api/v1/assets/${e.resultAsset.id}/file?download=1`} className="font-medium text-brand underline">
                  ⬇ Download ({Math.max(1, Math.round(e.resultAsset.sizeBytes / 1048576))} MB)
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
