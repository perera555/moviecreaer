import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Button, Skeleton } from "@/src/components/ui";
import { getCurrentUser } from "@/src/server/auth/current";
import { hasPermission } from "@/src/server/rbac/permissions";
import { switchToAdminAction } from "../actions";

export const metadata: Metadata = { title: "Admin login", robots: { index: false, follow: false } };

/**
 * Target of the "Admin login" buttons. Signed out or staff: straight to the admin sign-in / panel.
 * Signed in as a customer: offer to sign out and sign in with an admin account (the admin panel
 * itself stays a 404 for customer accounts).
 */
async function AdminLogin() {
  const user = await getCurrentUser();
  if (!user || (await hasPermission(user.id, "admin.access"))) redirect("/admin");
  return (
    <>
      <h1 className="text-xl font-semibold">Admin login</h1>
      <p className="mt-2 text-sm text-muted">
        You&apos;re signed in as <strong className="text-text">{user.email}</strong>, which is a customer account. The admin panel needs an admin account.
      </p>
      <form action={switchToAdminAction} className="mt-6">
        <Button type="submit" className="w-full">
          Sign out and sign in as admin
        </Button>
      </form>
    </>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense fallback={<Skeleton className="h-40" />}>
      <AdminLogin />
    </Suspense>
  );
}
