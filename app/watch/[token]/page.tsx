import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/src/components/ui";
import { openShare } from "@/src/server/social/share";
import { MoviePlayer } from "@/src/components/movie-player";

// Private links: never indexed or followed by search engines.
export const metadata: Metadata = { title: "Shared movie", robots: { index: false, follow: false } };

async function Watch({ params }: { params: PageProps<"/watch/[token]">["params"] }) {
  const { token } = await params;
  const share = await openShare(token);
  if (!share || share.clips.length === 0) notFound();
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">{share.title}</h1>
      <p className="mt-1 mb-4 text-sm text-muted">AI-generated with CINEFORGE AI. This private link was shared by its creator.</p>
      <MoviePlayer clips={share.clips} fileBase={`/api/v1/share/${encodeURIComponent(token)}/`} fileSuffix="" />
    </>
  );
}

export default function WatchPage({ params }: PageProps<"/watch/[token]">) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Watch params={params} />
      </Suspense>
    </main>
  );
}
