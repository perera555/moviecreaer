import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@/src/components/ui";
import { requireAdmin } from "@/src/server/admin/guard";
import { getDocument } from "@/src/server/legal/service";
import { ActionForm } from "../../action-form";
import { legalStatusAction, saveLegalDraftAction } from "../legal-actions";

export const metadata: Metadata = { title: "Legal document" };

const ACTIONS: Record<string, { to: string; label: string; variant?: "secondary" | "danger" }[]> = {
  DRAFT: [{ to: "IN_REVIEW", label: "Send for lawyer review" }],
  IN_REVIEW: [
    { to: "APPROVED", label: "Mark as approved by the lawyer" },
    { to: "DRAFT", label: "Back to draft", variant: "secondary" },
  ],
  APPROVED: [{ to: "DRAFT", label: "Back to draft", variant: "secondary" }],
  PUBLISHED: [{ to: "ARCHIVED", label: "Withdraw (archive)", variant: "danger" }],
  ARCHIVED: [],
};

export default async function LegalDocPage({ params }: PageProps<"/admin/legal/[slug]">) {
  const ctx = await requireAdmin("legal.view");
  const canManage = ctx.perms.has("legal.manage");
  const { slug } = await params;
  const doc = await getDocument(slug);
  if (!doc) notFound();
  const latest = doc.versions[0];
  const editable = latest?.status === "DRAFT";

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/admin/legal" className="text-sm text-muted hover:text-text">
          ← Legal Centre
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{doc.title}</h1>
      </div>

      {latest && (
        <Card>
          <h2 className="mb-1 font-semibold">
            Version {latest.version} · {latest.status.replace("_", " ").toLowerCase()}
          </h2>
          <p className="mb-4 text-xs text-muted">
            {editable ? "This draft can be edited." : "This version is locked. Saving creates a new draft version."} Markdown is supported.
          </p>
          {canManage ? (
            <ActionForm action={saveLegalDraftAction} submit={editable ? "Save draft" : "Save as new draft version"}>
              <input type="hidden" name="slug" value={doc.slug} />
              <textarea
                name="body"
                aria-label="Document text"
                defaultValue={latest.body}
                rows={24}
                className="w-full rounded-lg border border-border bg-surface p-3 font-mono text-xs leading-relaxed"
              />
              <input name="changeSummary" aria-label="What changed" placeholder="What changed (optional)" maxLength={500} className="h-10 rounded-lg border border-border bg-surface px-3 text-sm" />
            </ActionForm>
          ) : (
            <pre className="whitespace-pre-wrap rounded-lg bg-surface-2 p-3 text-xs">{latest.body}</pre>
          )}

          {canManage && (
            <div className="mt-6 flex flex-wrap gap-3 border-t border-border pt-4">
              {ACTIONS[latest.status]?.map((a) => (
                <ActionForm key={a.to} action={legalStatusAction} submit={a.label} variant={a.variant} inline>
                  <input type="hidden" name="slug" value={doc.slug} />
                  <input type="hidden" name="versionId" value={latest.id} />
                  <input type="hidden" name="to" value={a.to} />
                </ActionForm>
              ))}
              {latest.status === "APPROVED" && (
                <ActionForm action={legalStatusAction} submit="Publish to customers" confirm="Publish this version to customers? It becomes the version in force." className="w-full rounded-lg border border-warning/40 p-3">
                  <input type="hidden" name="slug" value={doc.slug} />
                  <input type="hidden" name="versionId" value={latest.id} />
                  <input type="hidden" name="to" value="PUBLISHED" />
                  <label className="flex items-center gap-2 text-sm">
                    Effective date
                    <input type="date" name="effectiveDate" className="h-9 rounded-lg border border-border bg-surface px-2" />
                  </label>
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" name="lawyerReviewed" className="mt-1" />A qualified lawyer has reviewed this exact text for the markets we sell in, and the legal
                    company details in it are correct.
                  </label>
                </ActionForm>
              )}
            </div>
          )}
        </Card>
      )}

      <Card>
        <h2 className="mb-3 font-semibold">Version history</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {doc.versions.map((v) => (
            <li key={v.id} className="flex flex-wrap gap-2">
              <span className="font-mono">{v.version}</span>
              <span className="text-muted">{v.status.replace("_", " ").toLowerCase()}</span>
              <span className="text-xs text-muted">
                {v.createdAt.toISOString().slice(0, 10)}
                {v.effectiveDate ? ` · effective ${v.effectiveDate.toISOString().slice(0, 10)}` : ""}
                {v.changeSummary ? ` · ${v.changeSummary}` : ""}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
