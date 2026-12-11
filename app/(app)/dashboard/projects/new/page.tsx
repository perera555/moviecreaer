import type { Metadata } from "next";
import { Suspense } from "react";
import { Card, Skeleton } from "@/src/components/ui";
import { STUDIOS, STUDIO_STYLES, type StudioKey } from "@/src/server/projects/styles";
import { ProjectForm } from "../project-form";

export const metadata: Metadata = { title: "New project" };

async function Form({ searchParams }: { searchParams: PageProps<"/dashboard/projects/new">["searchParams"] }) {
  const { studio: q } = await searchParams;
  const studio: StudioKey = typeof q === "string" && (STUDIOS as readonly string[]).includes(q) ? (q as StudioKey) : "LIVE_ACTION";
  return (
    <ProjectForm
      mode="create"
      initial={{
        title: "",
        description: "",
        studio,
        visualStyle: STUDIO_STYLES[studio][0]!,
        mixedStyleRequested: false,
        genre: "",
        aspectRatio: "16:9",
        targetDurationSec: 60,
      }}
    />
  );
}

export default function NewProjectPage({ searchParams }: PageProps<"/dashboard/projects/new">) {
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight">New project</h1>
      <p className="mt-1 text-sm text-muted">
        Pick a studio and a visual style. Nothing is generated and no credits are used at this step.
      </p>
      <Card className="mt-6">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <Form searchParams={searchParams} />
        </Suspense>
      </Card>
    </div>
  );
}
