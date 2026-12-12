import { adminActor } from "@/src/server/admin/guard";
import { listUsers } from "@/src/server/admin/customers";
import { jsonError } from "@/src/server/http";

/**
 * GET /api/v1/admin/customers?q=&status=ACTIVE|SUSPENDED&staff=true|false&page=1
 * Requires a PIN-unlocked admin session with `customers.view`. Read-only.
 */
export async function GET(request: Request) {
  const actor = await adminActor("customers.view");
  if (!actor) return jsonError(404, "Not found");
  const q = new URL(request.url).searchParams;
  const status = q.get("status");
  const staff = q.get("staff");
  const res = await listUsers({
    q: q.get("q") ?? undefined,
    page: Number(q.get("page")) || 1,
    status: status === "ACTIVE" || status === "SUSPENDED" ? status : undefined,
    staff: staff === "true" ? true : staff === "false" ? false : undefined,
  });
  return Response.json(
    {
      total: res.total,
      page: res.page,
      pages: res.pages,
      customers: res.users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        status: u.status,
        emailVerified: !!u.emailVerifiedAt,
        twoFactor: !!u.totpEnabledAt,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
        roles: u.roles.map((r) => r.role.key),
        projects: u._count.projects,
        files: u._count.assets,
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
