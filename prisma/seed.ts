/**
 * Idempotent seed:
 *  1. Syncs permissions and system roles from src/server/rbac/catalog.ts.
 *  2. Creates the first Super Admin from SEED_SUPERADMIN_EMAIL / SEED_SUPERADMIN_PASSWORD, if set.
 *     No default credentials exist; nothing is created when these variables are absent.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { PERMISSIONS, ROLES, ROLE_KEYS } from "../src/server/rbac/catalog";
import { hashPassword, passwordSchema } from "../src/server/auth/password";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function syncRbac() {
  for (const [key, description] of Object.entries(PERMISSIONS)) {
    await db.permission.upsert({ where: { key }, create: { key, description }, update: { description } });
  }
  const perms = new Map((await db.permission.findMany()).map((p) => [p.key, p.id]));

  for (const key of ROLE_KEYS) {
    const def = ROLES[key];
    const role = await db.role.upsert({
      where: { key },
      create: { key, name: def.name, description: def.description, isStaff: def.isStaff, isSystem: true },
      update: { name: def.name, description: def.description, isStaff: def.isStaff },
    });
    // System role permissions are owned by the catalog: replace them on every seed.
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
    await db.rolePermission.createMany({
      data: def.permissions.map((p) => ({ roleId: role.id, permissionId: perms.get(p)! })),
    });
  }
  console.log(`Synced ${perms.size} permissions and ${ROLE_KEYS.length} roles.`);
}

async function seedSuperAdmin() {
  const email = process.env.SEED_SUPERADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_SUPERADMIN_PASSWORD;
  if (!email || !password) {
    console.log("SEED_SUPERADMIN_EMAIL / SEED_SUPERADMIN_PASSWORD not set; skipping Super Admin creation.");
    return;
  }
  const pw = passwordSchema.safeParse(password);
  if (!pw.success) throw new Error(`SEED_SUPERADMIN_PASSWORD: ${pw.error.issues[0]?.message}`);

  const role = await db.role.findUniqueOrThrow({ where: { key: "SUPER_ADMIN" } });
  const existing = await db.user.findUnique({ where: { email } });
  const user =
    existing ??
    (await db.user.create({
      data: {
        email,
        name: "Super Admin",
        passwordHash: await hashPassword(password),
        emailVerifiedAt: new Date(),
        profile: { create: {} },
      },
    }));
  await db.userRole.upsert({
    where: { userId_roleId: { userId: user.id, roleId: role.id } },
    create: { userId: user.id, roleId: role.id, grantedBy: "seed" },
    update: {},
  });
  await db.auditLog.create({
    data: { action: "rbac.role.granted", targetType: "User", targetId: user.id, metadata: { role: "SUPER_ADMIN", by: "seed" } },
  });
  console.log(`Super Admin ready: ${email}${existing ? " (existing user)" : ""}. Enable 2FA after first sign-in.`);
}

/**
 * Optional verified demo customer for local development (SEED_DEMO_CUSTOMER_EMAIL / _PASSWORD).
 * Refused when NODE_ENV=production.
 */
async function seedDemoCustomer() {
  const email = process.env.SEED_DEMO_CUSTOMER_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_DEMO_CUSTOMER_PASSWORD;
  if (!email || !password) return;
  if (process.env.NODE_ENV === "production") {
    console.log("Skipping demo customer: not created in production.");
    return;
  }
  const pw = passwordSchema.safeParse(password);
  if (!pw.success) throw new Error(`SEED_DEMO_CUSTOMER_PASSWORD: ${pw.error.issues[0]?.message}`);
  const role = await db.role.findUniqueOrThrow({ where: { key: "CUSTOMER" } });
  const existing = await db.user.findUnique({ where: { email } });
  if (!existing) {
    await db.user.create({
      data: {
        email,
        name: "Demo Customer",
        passwordHash: await hashPassword(password),
        emailVerifiedAt: new Date(),
        profile: { create: {} },
        roles: { create: { roleId: role.id, grantedBy: "seed" } },
        consents: { create: [{ type: "TERMS_OF_SERVICE", granted: true }, { type: "PRIVACY_POLICY", granted: true }] },
      },
    });
  }
  console.log(`Demo customer ready: ${email}${existing ? " (existing user)" : ""}.`);
}

syncRbac()
  .then(seedSuperAdmin)
  .then(seedDemoCustomer)
  .finally(() => db.$disconnect())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
