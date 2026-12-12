import { adminActor } from "@/src/server/admin/guard";
import { searchAudit } from "@/src/server/admin/audit-log";
import { jsonError } from "@/src/server/http";

/**
 * GET /api/v1/admin/audit-logs?action=&actor=&from=YYYY-MM-DD&to=YYYY-MM-DD&page=1
 * Requires a PIN-unlocked admin session with `audit.view`. Read-only.
 */
export async function GET(request: Request) {
  const actor = await adminActor("audit.view");
  if (!actor) return jsonError(404, "Not found");
  const q = new URL(request.url).searchParams;
  const res = await searchAudit({
    action: q.get("action") ?? undefined,
    actor: q.get("actor") ?? undefined,
    from: q.get("from") ?? undefined,
    to: q.get("to") ?? undefined,
    page: Number(q.get("page")) || 1,
  });
  return Response.json(
    {
      total: res.total,
      page: res.page,
      pages: res.pages,
      entries: res.rows.map((r) => ({
        id: r.id,
        action: r.action,
        actor: r.actor?.email ?? null,
        targetType: r.targetType,
        targetId: r.targetId,
        ipAddress: r.ipAddress,
        metadata: r.metadata,
        createdAt: r.createdAt,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
