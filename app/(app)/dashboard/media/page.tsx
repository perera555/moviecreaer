import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, Skeleton, cx } from "@/src/components/ui";
import { formatBytes } from "@/src/components/project-badges";
import { requireUser } from "@/src/server/auth/current";
import { ASSET_KINDS, listAssets, storageUsage, type AssetKindKey } from "@/src/server/assets/service";
import { UploadForm } from "./upload-form";
import { deleteAssetAction } from "./actions";

export const metadata: Metadata = { title: "Media library" };

const KIND_LABEL: Record<AssetKindKey, string> = {
  IMAGE: "Images",
  LOGO: "Logos",
  PRODUCT: "Products",
  PERSON: "People",
  VIDEO: "Videos",
  AUDIO: "Audio",
};

async function Library({ searchParams }: { searchParams: PageProps<"/dashboard/media">["searchParams"] }) {
  const user = await requireUser();
  const { kind: q } = await searchParams;
  const kind = typeof q === "string" && (ASSET_KINDS as readonly string[]).includes(q) ? (q as AssetKindKey) : undefined;
  const [assets, usage] = await Promise.all([listAssets(user.id, kind), storageUsage(user.id)]);

  return (
    <>
      <p className="mt-1 text-sm text-muted">
        {usage.count} file{usage.count === 1 ? "" : "s"} · {formatBytes(usage.bytes)} used
      </p>
      <nav aria-label="Filter by type" className="mt-6 flex flex-wrap gap-2">
        {[undefined, ...ASSET_KINDS].map((k) => (
          <Link
            key={k ?? "all"}
            href={k ? `/dashboard/media?kind=${k}` : "/dashboard/media"}
            aria-current={kind === k ? "page" : undefined}
            className={cx("rounded-full border px-3 py-1.5 text-sm", kind === k ? "border-brand text-brand" : "border-border text-muted hover:text-text")}
          >
            {k ? KIND_LABEL[k] : "All"}
          </Link>
        ))}
      </nav>

      {assets.length === 0 ? (
        <Card className="mt-6 text-center text-muted">No files here yet.</Card>
      ) : (
        <ul className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
          {assets.map((a) => {
            const src = `/api/v1/assets/${a.id}/file`;
            return (
              <li key={a.id} className="card-3d flex flex-col overflow-hidden rounded-2xl border border-border bg-surface">
                <div className="flex aspect-video items-center justify-center bg-surface-2">
                  {a.mimeType.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked file route
                    <img src={src} alt={a.originalName} className="h-full w-full object-contain" loading="lazy" />
                  ) : a.mimeType.startsWith("video/") ? (
                    <video src={src} controls preload="metadata" className="h-full w-full" />
                  ) : (
                    <audio src={src} controls preload="none" className="w-11/12" />
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-1 p-3">
                  <p className="truncate text-sm font-medium" title={a.originalName}>
                    {a.originalName}
                  </p>
                  <p className="text-xs text-muted">
                    {KIND_LABEL[a.kind]} · {formatBytes(a.sizeBytes)}
                  </p>
                  {a.containsRealPerson && <p className="text-xs text-warning">Person: {a.subjectName} · consent recorded</p>}
                  <div className="mt-auto flex items-center justify-between pt-2">
                    <a href={`${src}?download=1`} className="text-xs text-brand">
                      Download
                    </a>
                    <form action={deleteAssetAction}>
                      <input type="hidden" name="id" value={a.id} />
                      <button type="submit" className="text-xs text-muted hover:text-danger" aria-label={`Delete ${a.originalName}`}>
                        Delete
                      </button>
                    </form>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export default function MediaPage({ searchParams }: PageProps<"/dashboard/media">) {
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-2xl font-semibold tracking-tight">Media library</h1>
      <Card className="mt-6">
        <h2 className="mb-4 font-semibold">Upload</h2>
        <UploadForm />
      </Card>
      <Suspense fallback={<Skeleton className="mt-6 h-64" />}>
        <Library searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
