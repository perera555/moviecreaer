/**
 * Single source of truth for permissions and system roles.
 * The seed script syncs this into the Permission / Role / RolePermission tables.
 * Permission checks always happen on the server against the database.
 */

export const PERMISSIONS = {
  "admin.access": "Open the Super Admin Panel",
  "dashboard.view": "View admin dashboard metrics",

  "customers.view": "View customer accounts",
  "customers.edit": "Edit permitted customer information",
  "customers.suspend": "Suspend and reactivate customer accounts",
  "customers.projects.view": "View customer projects (audited)",

  "roles.manage": "Assign staff roles and edit role permissions",

  "providers.view": "View AI providers and models",
  "providers.manage": "Add, configure, approve and disable AI providers",

  "finance.view": "View payments, invoices and revenue",
  "finance.plans.manage": "Manage plans, prices and credit rules",
  "finance.refund": "Process authorised refunds and credit restorations",

  "licences.view": "View licences",
  "licences.manage": "Issue, renew and revoke licences",

  "legal.view": "View legal documents and acceptance records",
  "legal.manage": "Edit, approve and publish legal document versions",

  "moderation.view": "View the moderation queue and copyright complaints",
  "moderation.act": "Take moderation and takedown actions",

  "support.view": "View support tickets",
  "support.respond": "Respond to and resolve support tickets",

  "audit.view": "View audit logs",
  "settings.manage": "Manage system settings, email configuration and maintenance mode",
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as PermissionKey[];

export const ROLE_KEYS = ["SUPER_ADMIN", "ADMIN", "FINANCE_MANAGER", "SUPPORT_MANAGER", "MODERATOR", "CUSTOMER"] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const ROLES: Record<RoleKey, { name: string; description: string; isStaff: boolean; permissions: PermissionKey[] }> = {
  SUPER_ADMIN: {
    name: "Super Admin",
    description: "Full platform control, including role management and system settings.",
    isStaff: true,
    permissions: ALL_PERMISSIONS,
  },
  ADMIN: {
    name: "Admin",
    description: "Day-to-day administration. Cannot manage roles, refunds or system settings.",
    isStaff: true,
    permissions: ALL_PERMISSIONS.filter((p) => !["roles.manage", "settings.manage", "finance.refund"].includes(p)),
  },
  FINANCE_MANAGER: {
    name: "Finance Manager",
    description: "Payments, invoices, refunds, plans and licences.",
    isStaff: true,
    permissions: [
      "admin.access", "dashboard.view", "customers.view",
      "finance.view", "finance.plans.manage", "finance.refund",
      "licences.view", "licences.manage", "audit.view",
    ],
  },
  SUPPORT_MANAGER: {
    name: "Support Manager",
    description: "Customer support and account assistance.",
    isStaff: true,
    permissions: ["admin.access", "dashboard.view", "customers.view", "customers.edit", "support.view", "support.respond", "licences.view"],
  },
  MODERATOR: {
    name: "Moderator",
    description: "Content moderation and copyright complaints.",
    isStaff: true,
    permissions: ["admin.access", "moderation.view", "moderation.act", "customers.view", "legal.view"],
  },
  CUSTOMER: {
    name: "Customer",
    description: "Default role for registered customers. No admin permissions.",
    isStaff: false,
    permissions: [],
  },
};
