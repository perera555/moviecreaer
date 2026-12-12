import { adminActor } from "@/src/server/admin/guard";
import { getAdminMetrics } from "@/src/server/admin/metrics";
import { jsonError } from "@/src/server/http";

/**
 * GET /api/v1/admin/metrics: real platform counts. Values that depend on later phases are null.
 * Requires a PIN-unlocked admin session with `dashboard.view`.
 */
export async function GET() {
  const actor = await adminActor("dashboard.view");
  if (!actor) return jsonError(404, "Not found");
  return Response.json(await getAdminMetrics(), { headers: { "Cache-Control": "no-store" } });
}
