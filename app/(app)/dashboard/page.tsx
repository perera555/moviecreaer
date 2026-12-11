import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert, Card, Skeleton } from "@/src/components/ui";
import { requireUser } from "@/src/server/auth/current";

export const metadata: Metadata = { title: "Dashboard" };

const studios = [
  { name: "Live-Action Movie Studio", accent: "var(--live)", desc: "Photorealistic AI movies and scenes." },
  { name: "Cartoon & Animation Studio", accent: "var(--anim)", desc: "2D, 3D, anime-inspired and motion graphics." },
  { name: "Advertisement Studio", accent: "var(--ads)", desc: "Brand, product and business advertisements." },
];

async function Welcome() {
  const user = await requireUser();
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome, {user.name}</h1>
      {!user.totpEnabled && (
        <div className="mt-4">
          <Alert tone="warning">
            Protect your account with two-factor authentication.{" "}
            <Link href="/dashboard/security" className="underline">
              Set it up
            </Link>
          </Alert>
        </div>
      )}
    </>
  );
}

export default function DashboardPage() {
  return (
    <div className="mx-auto max-w-5xl">
      <Suspense fallback={<Skeleton className="h-8 w-64" />}>
        <Welcome />
      </Suspense>

      <h2 className="mt-10 text-lg font-semibold">Studios</h2>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        {studios.map((s) => (
          <Card key={s.name} style={{ borderTop: `3px solid ${s.accent}` }}>
            <h3 className="font-semibold">{s.name}</h3>
            <p className="mt-1 text-sm text-muted">{s.desc}</p>
            <p className="mt-4 text-xs text-muted">Opens in Phase 5. Not available yet.</p>
          </Card>
        ))}
      </div>
    </div>
  );
}
