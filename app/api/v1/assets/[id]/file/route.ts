import { getSession } from "@/src/server/auth/current";
import { jsonError } from "@/src/server/http";
import { getAsset } from "@/src/server/assets/service";
import { storage } from "@/src/server/assets/storage";

/**
 * GET /api/v1/assets/:id/file: streams the owner's file. Only the owner can read it; anyone else
 * gets 404. Files are served with nosniff and a sandboxing CSP so an uploaded file can never run
 * as a page on our origin. `?download=1` forces a download.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return jsonError(401, "Not signed in");
  const { id } = await params;
  const asset = await getAsset(session.user.id, id);
  if (!asset) return jsonError(404, "Not found");

  const { stream, size } = await storage().read(asset.storageKey);
  const download = new URL(request.url).searchParams.get("download") === "1";
  const filename = encodeURIComponent(asset.originalName);
  return new Response(stream, {
    headers: {
      "Content-Type": asset.mimeType,
      "Content-Length": String(size),
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${filename}`,
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
