import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Logo, Skeleton } from "@/src/components/ui";
import { Markdown } from "@/src/components/markdown";
import { publishedDocument } from "@/src/server/legal/service";

export const metadata: Metadata = { title: "Legal" };

async function Doc({ params }: { params: PageProps<"/legal/[slug]">["params"] }) {
  const { slug } = await params;
  const doc = await publishedDocument(slug);
  // Drafts are never shown: an unpublished document is simply not found.
  if (!doc?.version) notFound();
  return (
    <>
      <p className="mt-6 text-xs text-muted">
        Version {doc.version.version}
        {doc.version.effectiveDate ? ` · in force from ${doc.version.effectiveDate.toISOString().slice(0, 10)}` : ""}
      </p>
      <Markdown source={doc.version.body} />
    </>
  );
}

export default function LegalDocPage({ params }: PageProps<"/legal/[slug]">) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <Logo />
      <Link href="/legal" className="mt-8 block text-sm text-muted hover:text-text">
        ← All legal documents
      </Link>
      <Suspense fallback={<Skeleton className="mt-6 h-96" />}>
        <Doc params={params} />
      </Suspense>
    </div>
  );
}
