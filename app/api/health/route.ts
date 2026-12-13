import { connection } from "next/server";
import { db } from "@/src/server/db";

/**
 * GET /api/health: liveness + database check for Docker / uptime monitors (Phase 14).
 * Returns only "ok" or "unavailable": no versions, hostnames or error details are exposed.
 */
export async function GET() {
  await connection(); // always evaluated per request, never prerendered
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
