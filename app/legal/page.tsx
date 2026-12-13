import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Logo, Skeleton } from "@/src/components/ui";
import { publishedIndex } from "@/src/server/legal/service";

export const metadata: Metadata = { title: "Legal" };

async function List() {
  const docs = await publishedIndex();
  const live = docs.filter((d) => d.published);
  if (live.length === 0) {
    return (
      <p className="mt-6 text-sm text-muted">
        Our terms, privacy policy and other legal documents are being prepared and reviewed. They will appear here once they are published.
      </p>
    );
  }
  return (
    <ul className="mt-6 flex flex-col gap-2">
      {live.map((d) => (
        <li key={d.slug}>
          <Link href={`/legal/${d.slug}`} className="text-brand underline">
            {d.title}
          </Link>{" "}
          <span className="text-xs text-muted">version {d.published!.version}</span>
        </li>
      ))}
    </ul>
  );
}

export default function LegalIndexPage() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10">
      <Logo />
      <h1 className="mt-8 text-2xl font-semibold tracking-tight">Legal</h1>
      <Suspense fallback={<Skeleton className="mt-6 h-32" />}>
        <List />
      </Suspense>
    </div>
  );
}
