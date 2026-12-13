import { jsonError } from "@/src/server/http";
import { sharedAsset } from "@/src/server/social/share";
import { storage } from "@/src/server/assets/storage";
import { rateLimit } from "@/src/server/rate-limit";
import { sha256 } from "@/src/server/crypto";

/**
 * GET /api/v1/share/:token/:assetId: streams one finished scene video or voice-over of a shared
 * project. No sign-in; the link token is the permission. Anything else is a 404.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/v1/share/[token]/[assetId]">) {
  const { token, assetId } = await params;
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const { allowed } = await rateLimit(`share-file:${sha256(ip)}`, 600, 600);
  if (!allowed) return jsonError(429, "Too many requests");
  const asset = await sharedAsset(token, assetId);
  if (!asset) return jsonError(404, "Not found");
  const { stream, size } = await storage().read(asset.storageKey);
  return new Response(stream, {
    headers: {
      "Content-Type": asset.mimeType,
      "Content-Length": String(size),
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}
