import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert, Badge, Card, Skeleton } from "@/src/components/ui";
import { requireAdmin } from "@/src/server/admin/guard";
import { listProviders } from "@/src/server/admin/providers";
import { ActionForm } from "../action-form";
import { addPresetProviderAction, createProviderAction } from "../admin-actions";
import { PRESETS } from "@/src/server/admin/provider-presets";
import { ProviderFields } from "./provider-fields";

export const metadata: Metadata = { title: "AI providers" };

async function Providers() {
  const ctx = await requireAdmin("providers.view");
  const providers = await listProviders();
  const missingPresets = Object.entries(PRESETS).filter(([, pr]) => !providers.some((p) => p.key === pr.provider.key));
  return (
    <>
      <Alert tone="info">
        A provider can be used for real generation only when it is <strong>approved</strong> (commercial use confirmed, terms
        recorded, details verified), <strong>Active</strong> (its adapter passed a real test call) and has an approved, enabled
        model. API keys are encrypted and can never be viewed again, only replaced.
      </Alert>
      {ctx.perms.has("providers.manage") && missingPresets.length > 0 && (
        <Card className="mt-6">
          <h2 className="font-semibold">Quick setup: your chosen providers</h2>
          <p className="mt-1 text-sm text-muted">
            Adds the provider with details from its official documentation. Then: paste the API key → <strong>Test connection</strong> → re-check the terms →{" "}
            <strong>Approve</strong> → approve the models.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {missingPresets.map(([key, preset]) => (
              <ActionForm key={key} action={addPresetProviderAction} submit={`+ Add ${preset.provider.name}`} inline>
                <input type="hidden" name="preset" value={key} />
              </ActionForm>
            ))}
          </div>
        </Card>
      )}
      <div className="mt-6 overflow-x-auto rounded-2xl border border-border">
        <table className="w-full min-w-160 text-left text-sm">
          <thead className="bg-surface-2 text-muted">
            <tr>
              <th className="px-4 py-2 font-medium">Provider</th>
              <th className="px-4 py-2 font-medium">Type</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Commercial use</th>
              <th className="px-4 py-2 font-medium">Approved</th>
              <th className="px-4 py-2 font-medium">Key</th>
              <th className="px-4 py-2 font-medium">Models</th>
            </tr>
          </thead>
          <tbody>
            {providers.map((p) => (
              <tr key={p.id} className="border-t border-border hover:bg-surface-2">
                <td className="px-4 py-2">
                  <Link href={`/admin/providers/${p.id}`} className="font-medium hover:text-brand">
                    {p.name}
                  </Link>
                </td>
                <td className="px-4 py-2 text-xs">{p.kind}</td>
                <td className="px-4 py-2">
                  <Badge>{p.status.replace("_", " ").toLowerCase()}</Badge>
                </td>
                <td className="px-4 py-2 text-xs">{p.commercialUse.toLowerCase()}</td>
                <td className="px-4 py-2">{p.approved ? "✅" : "—"}</td>
                <td className="px-4 py-2 font-mono text-xs">{p.apiKeyLast4 ? `••••${p.apiKeyLast4}` : "none"}</td>
                <td className="px-4 py-2 tabular-nums">{p._count.models}</td>
              </tr>
            ))}
            {providers.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-muted">
                  No providers registered yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {ctx.perms.has("providers.manage") && (
        <Card className="mt-8">
          <h2 className="mb-4 font-semibold">Add a provider</h2>
          <ActionForm action={createProviderAction} submit="Add provider">
            <ProviderFields
              v={{ key: "", name: "", kind: "VIDEO", website: null, docsUrl: null, termsUrl: null, status: "NOT_INTEGRATED", commercialUse: "UNKNOWN", dataRetention: null, pricingNotes: null, regions: null, notes: null }}
            />
          </ActionForm>
        </Card>
      )}
    </>
  );
}

export default function ProvidersPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-2xl font-semibold tracking-tight">AI providers</h1>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <Providers />
        </Suspense>
      </div>
    </div>
  );
}
