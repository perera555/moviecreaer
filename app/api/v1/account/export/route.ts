import { getSession } from "@/src/server/auth/current";
import { jsonError, metaFromRequest } from "@/src/server/http";
import { rateLimit } from "@/src/server/rate-limit";
import { exportAccountData } from "@/src/server/account/service";

/** GET /api/v1/account/export: downloads the signed-in customer's personal data as JSON. */
export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return jsonError(401, "Not signed in");
  const { allowed } = await rateLimit(`export:${session.user.id}`, 5, 3600);
  if (!allowed) return jsonError(429, "Export limit reached. Try again later.");

  const data = await exportAccountData(session.user.id, metaFromRequest(request));
  const date = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="cineforge-account-export-${date}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
