import type { Metadata } from "next";
import Link from "next/link";
import { Alert, Card } from "@/src/components/ui";
import { requireAdmin } from "@/src/server/admin/guard";
import { getSettings } from "@/src/server/settings/service";
import { listDocuments } from "@/src/server/legal/service";
import { ActionForm } from "../action-form";
import { createLegalDraftsAction } from "./legal-actions";

export const metadata: Metadata = { title: "Legal Centre" };

const TONE: Record<string, string> = {
  DRAFT: "bg-surface-2 text-muted",
  IN_REVIEW: "bg-warning-bg text-warning",
  APPROVED: "bg-brand/10 text-brand",
  PUBLISHED: "bg-success-bg text-success",
  ARCHIVED: "bg-surface-2 text-muted",
};

export default async function LegalPage() {
  const ctx = await requireAdmin("legal.view");
  const canManage = ctx.perms.has("legal.manage");
  const [docs, settings] = await Promise.all([listDocuments(), getSettings()]);
  const locked = !settings.legalCompanyConfirmed || /to be confirmed/i.test(settings.legalCompanyName);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Legal Centre</h1>
        <p className="mt-1 text-sm text-muted">Terms, privacy and policies. Customers only ever see published versions.</p>
      </div>
      {locked && (
        <Alert tone="warning">
          Publishing is locked: the legal company name is not confirmed (Settings). Documents stay as drafts, and every draft must be reviewed by a qualified
          lawyer in your markets before it is published.
        </Alert>
      )}
      {canManage && (
        <ActionForm action={createLegalDraftsAction} submit="Create missing starting drafts" variant="secondary" inline>
          <span className="text-sm text-muted">Adds any of the 8 starting drafts that don&apos;t exist yet. Never overwrites your edits.</span>
        </ActionForm>
      )}
      <Card>
        {docs.length === 0 ? (
          <p className="text-sm text-muted">No documents yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="py-2">Document</th>
                <th>Latest version</th>
                <th>Published</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => {
                const latest = d.versions[0];
                const pub = d.versions.find((v) => v.status === "PUBLISHED");
                return (
                  <tr key={d.id} className="border-t border-border">
                    <td className="py-2">
                      <Link href={`/admin/legal/${d.slug}`} className="font-medium text-brand underline">
                        {d.title}
                      </Link>
                    </td>
                    <td>
                      {latest && (
                        <span className={`rounded-full px-2 py-0.5 text-xs ${TONE[latest.status] ?? ""}`}>
                          {latest.version} · {latest.status.replace("_", " ").toLowerCase()}
                        </span>
                      )}
                    </td>
                    <td className="text-xs text-muted">{pub ? `${pub.version} (from ${pub.effectiveDate?.toISOString().slice(0, 10) ?? "?"})` : "Not published"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
