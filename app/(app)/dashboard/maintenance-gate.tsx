import { Alert, Card } from "@/src/components/ui";
import { requireUser } from "@/src/server/auth/current";
import { hasPermission } from "@/src/server/rbac/permissions";
import { getSettings } from "@/src/server/settings/service";

/**
 * Maintenance mode (Admin → Settings): customers see the maintenance message instead of the dashboard.
 * Staff keep full access and see a reminder banner.
 */
export async function MaintenanceGate({ children }: { children: React.ReactNode }) {
  const settings = await getSettings();
  if (!settings.maintenanceMode) return <>{children}</>;
  const user = await requireUser();
  if (await hasPermission(user.id, "admin.access")) {
    return (
      <>
        <div className="mb-6">
          <Alert tone="warning">Maintenance mode is ON. Customers currently see the maintenance message.</Alert>
        </div>
        {children}
      </>
    );
  }
  return (
    <div className="mx-auto max-w-xl py-16">
      <Card className="text-center">
        <h1 className="text-xl font-semibold">We&apos;ll be right back</h1>
        <p className="mt-3 text-sm text-muted">{settings.maintenanceMessage}</p>
        <p className="mt-3 text-xs text-muted">Your projects and files are safe.</p>
      </Card>
    </div>
  );
}
