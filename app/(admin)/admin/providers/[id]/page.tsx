import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Alert, Badge, Card, Field, Skeleton } from "@/src/components/ui";
import { PasswordField } from "@/src/components/password-field";
import { requireAdmin } from "@/src/server/admin/guard";
import { CAPABILITIES, RESOLUTIONS, getProvider } from "@/src/server/admin/providers";
import { ASPECT_RATIOS, STYLE_LABELS, VISUAL_STYLES } from "@/src/server/projects/styles";
import { ActionForm } from "../../action-form";
import {
  deleteModelAction,
  deleteProviderAction,
  providerApprovalAction,
  providerKeyAction,
  providerTestAction,
  updateProviderAction,
  upsertModelAction,
} from "../../admin-actions";
import { ProviderFields } from "../provider-fields";

export const metadata: Metadata = { title: "AI provider" };

type Model = {
  id: string;
  key: string;
  name: string;
  capabilities: string[];
  styles: string[];
  maxDurationSec: number | null;
  resolutions: string[];
  aspectRatios: string[];
  creditCost: number | null;
  costUnit: string | null;
  enabled: boolean;
  approved: boolean;
};

function Checks({ label, name, options, checked }: { label: string; name: string; options: readonly string[]; checked: string[] }) {
  return (
    <fieldset className="sm:col-span-2">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {options.map((o) => (
          <label key={o} className="flex items-center gap-1.5 text-xs">
            <input type="checkbox" name={name} value={o} defaultChecked={checked.includes(o)} />
            {name === "styles" ? STYLE_LABELS[o as keyof typeof STYLE_LABELS] : o.replaceAll("_", " ").toLowerCase()}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ModelFields({ m, providerId }: { m: Model | null; providerId: string }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="providerId" value={providerId} />
      {m && <input type="hidden" name="modelId" value={m.id} />}
      <Field label="Model name" name="name" defaultValue={m?.name ?? ""} required maxLength={120} />
      <Field label="Model id (as in the provider's API)" name="key" defaultValue={m?.key ?? ""} required maxLength={80} />
      <Checks label="Capabilities" name="capabilities" options={CAPABILITIES} checked={m?.capabilities ?? []} />
      <Checks label="Visual styles it handles well" name="styles" options={VISUAL_STYLES} checked={m?.styles ?? []} />
      <Checks label="Resolutions" name="resolutions" options={RESOLUTIONS} checked={m?.resolutions ?? []} />
      <Checks label="Aspect ratios" name="aspectRatios" options={ASPECT_RATIOS} checked={m?.aspectRatios ?? []} />
      <Field label="Max clip length (seconds)" name="maxDurationSec" type="number" min={1} max={3600} defaultValue={m?.maxDurationSec ?? ""} />
      <Field label="Credits charged to customers" name="creditCost" type="number" min={0} defaultValue={m?.creditCost ?? ""} />
      <Field label="Per" name="costUnit" defaultValue={m?.costUnit ?? ""} maxLength={30} hint="e.g. second, clip, image" />
      <div className="flex flex-col gap-2 self-end text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="enabled" defaultChecked={m?.enabled ?? false} /> Enabled
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="approved" defaultChecked={m?.approved ?? false} /> Approved for customers
        </label>
      </div>
    </div>
  );
}

async function Detail({ params }: { params: PageProps<"/admin/providers/[id]">["params"] }) {
  const ctx = await requireAdmin("providers.view");
  const { id } = await params;
  const p = await getProvider(id);
  if (!p) notFound();
  const manage = ctx.perms.has("providers.manage");

  return (
    <>
      <Link href="/admin/providers" className="text-sm text-muted hover:text-text">
        ← AI providers
      </Link>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{p.name}</h1>
        <Badge>{p.kind}</Badge>
        <Badge>{p.status.replace("_", " ").toLowerCase()}</Badge>
        {p.approved ? <Badge className="border-success/40 text-success">approved</Badge> : <Badge>not approved</Badge>}
      </div>
      <p className="mt-1 text-sm text-muted">
        Last verified: {p.lastVerifiedAt ? p.lastVerifiedAt.toISOString().slice(0, 10) : "never"} · API key:{" "}
        <span className="font-mono">{p.apiKeyLast4 ? `••••${p.apiKeyLast4}` : "none"}</span>
      </p>

      {manage && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <Card>
            <h2 className="font-semibold">API key</h2>
            <p className="mt-1 text-xs text-muted">Stored encrypted (AES-256-GCM). It is never shown again, sent to browsers or written to logs.</p>
            <div className="mt-4 flex flex-col gap-4">
              <ActionForm action={providerKeyAction} submit={p.apiKeyLast4 ? "Replace key" : "Save key"}>
                <input type="hidden" name="id" value={p.id} />
                <PasswordField label="API key" name="apiKey" autoComplete="off" required />
              </ActionForm>
              {p.apiKeyLast4 && (
                <ActionForm action={providerKeyAction} submit="Remove key" variant="secondary" confirm="Remove this API key?" inline>
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="clear" value="1" />
                </ActionForm>
              )}
            </div>
          </Card>

          <Card>
            <h2 className="font-semibold">Approval & connection</h2>
            <p className="mt-1 text-xs text-muted">
              Approval needs: commercial use = Allowed, a terms URL, and a verification date. Withdrawing commercial permission removes approval automatically.
            </p>
            <div className="mt-4 flex flex-col gap-4">
              <ActionForm
                action={providerApprovalAction}
                submit={p.approved ? "Withdraw approval" : "Approve for commercial use"}
                variant={p.approved ? "secondary" : "primary"}
                confirm={p.approved ? "Withdraw approval? Its models stop being offered." : "Approve this provider for commercial use?"}
              >
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="approve" value={p.approved ? "0" : "1"} />
              </ActionForm>
              <ActionForm action={providerTestAction} submit="Test connection" variant="secondary">
                <input type="hidden" name="id" value={p.id} />
              </ActionForm>
            </div>
          </Card>
        </div>
      )}

      <Card className="mt-6">
        <h2 className="mb-4 font-semibold">Details</h2>
        {manage ? (
          <ActionForm action={updateProviderAction} submit="Save details">
            <input type="hidden" name="id" value={p.id} />
            <ProviderFields v={p} />
          </ActionForm>
        ) : (
          <Alert tone="info">You can view but not change providers.</Alert>
        )}
      </Card>

      <h2 className="mt-10 text-lg font-semibold">Models</h2>
      <div className="mt-4 flex flex-col gap-4">
        {p.models.map((m) => (
          <details key={m.id} className="rounded-2xl border border-border bg-surface p-4">
            <summary className="flex cursor-pointer flex-wrap items-center gap-2">
              <span className="font-medium">{m.name}</span>
              <span className="font-mono text-xs text-muted">{m.key}</span>
              {m.enabled ? <Badge>enabled</Badge> : <Badge>disabled</Badge>}
              {m.approved && <Badge className="border-success/40 text-success">approved</Badge>}
            </summary>
            {manage && (
              <div className="mt-4 flex flex-col gap-4">
                <ActionForm action={upsertModelAction} submit="Save model">
                  <ModelFields m={m} providerId={p.id} />
                </ActionForm>
                <ActionForm action={deleteModelAction} submit="Delete model" variant="danger" confirm={`Delete model ${m.name}?`} inline>
                  <input type="hidden" name="providerId" value={p.id} />
                  <input type="hidden" name="modelId" value={m.id} />
                </ActionForm>
              </div>
            )}
          </details>
        ))}
        {p.models.length === 0 && <p className="text-sm text-muted">No models yet.</p>}
      </div>

      {manage && (
        <>
          <Card className="mt-6">
            <h2 className="mb-4 font-semibold">Add a model</h2>
            <ActionForm action={upsertModelAction} submit="Add model">
              <ModelFields m={null} providerId={p.id} />
            </ActionForm>
          </Card>
          <Card className="mt-6 border-danger/30">
            <h2 className="mb-2 font-semibold text-danger">Delete provider</h2>
            <p className="mb-4 text-sm text-muted">Removes the provider, its models and its stored key. Active providers must be disabled first.</p>
            <ActionForm action={deleteProviderAction} submit="Delete provider" variant="danger" confirm={`Delete ${p.name} permanently?`}>
              <input type="hidden" name="id" value={p.id} />
            </ActionForm>
          </Card>
        </>
      )}
    </>
  );
}

export default function ProviderPage({ params }: PageProps<"/admin/providers/[id]">) {
  return (
    <div className="mx-auto max-w-5xl">
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Detail params={params} />
      </Suspense>
    </div>
  );
}
