import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, Skeleton } from "@/src/components/ui";
import { STUDIOS, type StudioKey } from "@/src/server/projects/styles";
import { requireUser } from "@/src/server/auth/current";
import { listCharacters } from "@/src/server/studios/characters";
import { CreateWizard } from "./create-wizard";

export const metadata: Metadata = { title: "Create" };

async function Wizard({ searchParams }: { searchParams: PageProps<"/dashboard/projects/new">["searchParams"] }) {
  const { studio: q } = await searchParams;
  const studio: StudioKey = typeof q === "string" && (STUDIOS as readonly string[]).includes(q) ? (q as StudioKey) : "LIVE_ACTION";
  const user = await requireUser();
  const characters = (await listCharacters(user.id)).map((c) => ({ id: c.id, name: c.name, photos: c.assetIds.length }));
  return <CreateWizard initialStudio={studio} characters={characters} />;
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
