import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, Skeleton } from "@/src/components/ui";
import { STUDIOS, type StudioKey } from "@/src/server/projects/styles";
import { CreateWizard } from "./create-wizard";

export const metadata: Metadata = { title: "Create" };

async function Wizard({ searchParams }: { searchParams: PageProps<"/dashboard/projects/new">["searchParams"] }) {
  const { studio: q } = await searchParams;
  const studio: StudioKey = typeof q === "string" && (STUDIOS as readonly string[]).includes(q) ? (q as StudioKey) : "LIVE_ACTION";
  return <CreateWizard initialStudio={studio} />;
}

export default function NewProjectPage({ searchParams }: PageProps<"/dashboard/projects/new">) {
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight">Create something new</h1>
      <p className="mt-1 text-sm text-muted">Choose what you are making, describe your idea, and add your photos or logo. That&apos;s it.</p>
      <Card className="mt-6">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <Wizard searchParams={searchParams} />
        </Suspense>
      </Card>
    </div>
  );
}
