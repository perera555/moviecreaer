import { getSession } from "@/src/server/auth/current";
import { jsonError } from "@/src/server/http";
import { movieSubtitles } from "@/src/server/ai/voiceover";

/** GET /api/v1/projects/{id}/subtitles: the movie's WebVTT subtitles (owner only). ?download=1 saves a file. */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/projects/[id]/subtitles">) {
  const session = await getSession();
  if (!session) return jsonError(401, "Not signed in");
  const { id } = await ctx.params;
  const vtt = await movieSubtitles(session.user.id, id);
  if (vtt == null) return jsonError(404, "Not found");
  const download = new URL(request.url).searchParams.get("download") === "1";
  return new Response(vtt, {
    headers: {
      "Content-Type": "text/vtt; charset=utf-8",
      "Cache-Control": "private, no-store",
      ...(download ? { "Content-Disposition": `attachment; filename="subtitles-${id}.vtt"` } : {}),
    },
  });
}
