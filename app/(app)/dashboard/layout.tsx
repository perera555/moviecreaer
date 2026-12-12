import Link from "next/link";
import { Suspense } from "react";
import { Logo, Skeleton } from "@/src/components/ui";
import { ThemeToggle } from "@/src/components/theme-toggle";
import { requireUser } from "@/src/server/auth/current";
import { hasPermission } from "@/src/server/rbac/permissions";
import { logoutAction } from "@/app/(auth)/actions";
import { MaintenanceGate } from "./maintenance-gate";

// Phase numbers follow the re-ordered roadmap in ARCHITECTURE.md §8.
const nav: { href: string; label: string; phase?: number }[] = [
  { href: "/dashboard/projects/new", label: "+ Create" },
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/projects", label: "My projects" },
  { href: "/dashboard/projects?studio=LIVE_ACTION", label: "My movies" },
  { href: "/dashboard/projects?studio=ANIMATION", label: "My animations" },
  { href: "/dashboard/projects?studio=ADVERTISING", label: "My advertisements" },
  { href: "/dashboard/media", label: "Media library" },
  { href: "/dashboard/characters", label: "Characters" },
  { href: "#", label: "Voice & music", phase: 7 },
  { href: "/dashboard/credits", label: "Credits & billing" },
  { href: "#", label: "Video editor", phase: 10 },
  { href: "#", label: "Social media", phase: 11 },
  { href: "#", label: "Licences & legal", phase: 12 },
  { href: "/dashboard/settings", label: "Account settings" },
  { href: "/dashboard/security", label: "Security" },
];

async function UserMenu() {
  const user = await requireUser();
  const isStaff = await hasPermission(user.id, "admin.access");
  return (
    <div className="flex items-center gap-3">
      {isStaff && (
        <Link href="/admin" className="text-sm text-muted hover:text-text">
          Admin panel
        </Link>
      )}
      <span className="hidden text-sm text-muted sm:inline">{user.email}</span>
      <form action={logoutAction}>
        <button type="submit" className="h-9 rounded-lg border border-border px-3 text-sm hover:bg-surface-2">
          Sign out
        </button>
      </form>
    </div>
  );
}

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-border bg-surface px-4 py-3 sm:px-6">
        <Logo />
        <div className="flex items-center gap-3">
          <ThemeToggle />
          <Suspense fallback={<Skeleton className="h-9 w-40" />}>
            <UserMenu />
          </Suspense>
        </div>
      </header>
      <div className="flex flex-1 flex-col md:flex-row">
        <nav aria-label="Dashboard" className="border-b border-border p-3 md:w-60 md:border-b-0 md:border-r">
          <ul className="flex gap-1 overflow-x-auto md:flex-col">
            {nav.map((item) => (
              <li key={item.label} className="shrink-0">
                {item.phase ? (
                  <span
                    className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm text-muted/70"
                    title={`Planned for Phase ${item.phase}`}
                  >
                    {item.label}
                    <span className="text-[10px] uppercase tracking-wide">Phase {item.phase}</span>
                  </span>
                ) : (
                  <Link href={item.href} className="block rounded-lg px-3 py-2 text-sm hover:bg-surface-2">
                    {item.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </nav>
        <main className="min-w-0 flex-1 p-4 sm:p-8">
          <Suspense fallback={<Skeleton className="h-96" />}>
            <MaintenanceGate>{children}</MaintenanceGate>
          </Suspense>
        </main>
      </div>
    </div>
  );
}
