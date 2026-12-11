import { getSession } from "@/src/server/auth/current";
import { isSameOrigin, jsonError, metaFromRequest } from "@/src/server/http";
import { rateLimit } from "@/src/server/rate-limit";
import { listAssets, storeUpload, UploadError, uploadMetaSchema, ASSET_KINDS, type AssetKindKey } from "@/src/server/assets/service";

/**
 * POST /api/v1/assets: upload one file.
 * The request body is the raw file bytes (streamed, never fully buffered). Metadata goes in the
 * query string: kind, filename, rightsConfirmed=1 and, for PERSON, subjectName + likenessConsent=1.
 * This path is excluded from proxy.ts so the proxy's 10 MB body buffering can't truncate uploads.
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError(403, "Cross-origin request blocked");
  const session = await getSession();
  if (!session) return jsonError(401, "Sign in to upload files");
  if (!request.body) return jsonError(400, "No file received");

  const { allowed } = await rateLimit(`upload:${session.user.id}`, 60, 3600);
  if (!allowed) return jsonError(429, "Upload limit reached. Try again later.");

  const q = new URL(request.url).searchParams;
  const parsed = uploadMetaSchema.safeParse({
    kind: q.get("kind"),
    filename: q.get("filename"),
    rightsConfirmed: q.get("rightsConfirmed") === "1",
    subjectName: q.get("subjectName") ?? undefined,
    likenessConsent: q.get("likenessConsent") === "1",
    projectId: q.get("projectId") || undefined,
  });
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const i of parsed.error.issues) fields[String(i.path[0] ?? "form")] ??= i.message;
    return jsonError(400, Object.values(fields)[0] ?? "Invalid upload", fields);
  }

  const len = request.headers.get("content-length");
  try {
    const asset = await storeUpload(session.user.id, parsed.data, request.body, len ? Number(len) : null, metaFromRequest(request));
    return Response.json(
      { id: asset.id, kind: asset.kind, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes, originalName: asset.originalName },
      { status: 201, headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    if (e instanceof UploadError) return jsonError(e.status, e.message);
    console.error("Upload failed", e);
    return jsonError(500, "Upload failed. Please try again.");
  }
}

/** GET /api/v1/assets?kind=LOGO: the signed-in customer's own assets. */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return jsonError(401, "Not signed in");
  const q = new URL(request.url).searchParams;
  const kind = q.get("kind");
  const assets = await listAssets(
    session.user.id,
    kind && (ASSET_KINDS as readonly string[]).includes(kind) ? (kind as AssetKindKey) : undefined,
    q.get("projectId") || undefined,
  );
  return Response.json(
    assets.map((a) => ({ id: a.id, kind: a.kind, originalName: a.originalName, mimeType: a.mimeType, sizeBytes: a.sizeBytes, createdAt: a.createdAt })),
    { headers: { "Cache-Control": "no-store" } },
  );
}
