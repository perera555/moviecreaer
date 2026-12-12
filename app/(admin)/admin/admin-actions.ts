"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requestMeta } from "@/src/server/auth/current";
import { adminActor } from "@/src/server/admin/guard";
import { adminEditUser, grantRole, reactivateUser, revokeRole, suspendUser } from "@/src/server/admin/customers";
import {
  createProvider,
  deleteModel,
  deleteProvider,
  setProviderApiKey,
  setProviderApproval,
  testProviderConnection,
  updateProvider,
  upsertModel,
} from "@/src/server/admin/providers";
import { updateSettings } from "@/src/server/settings/service";
import { addPresetProvider } from "@/src/server/admin/provider-presets";
import type { PermissionKey } from "@/src/server/rbac/catalog";

/**
 * Admin Server Actions. Each one re-checks: signed in, `admin.access`, PIN-unlocked session and the
 * specific permission. Server Actions are POST-only and origin-checked by Next.js.
 */
export type AdminFormState = { ok?: boolean; message?: string; errors?: Record<string, string> };

const DENIED: AdminFormState = { message: "Your admin session has expired or you don't have permission. Reload the page." };

const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v : "";
};
const on = (fd: FormData, k: string) => fd.get(k) === "on";
const all = (fd: FormData, k: string) => fd.getAll(k).filter((v): v is string => typeof v === "string");

async function actor(p: PermissionKey) {
  return adminActor(p);
}

// ───────────── Customers ─────────────

export async function editCustomerAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("customers.edit");
  if (!a) return DENIED;
  const id = str(fd, "id");
  const res = await adminEditUser(a.id, id, { name: str(fd, "name"), companyName: str(fd, "companyName"), country: str(fd, "country") }, await requestMeta());
  if (!res.ok) return { message: res.error };
  revalidatePath(`/admin/customers/${id}`);
  return { ok: true, message: "Saved." };
}

export async function suspendCustomerAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("customers.suspend");
  if (!a) return DENIED;
  const id = str(fd, "id");
  const res = await suspendUser(a.id, id, str(fd, "reason"), await requestMeta());
  if (!res.ok) return { message: res.error };
  revalidatePath(`/admin/customers/${id}`);
  return { ok: true, message: "Account suspended and signed out everywhere." };
}

export async function reactivateCustomerAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("customers.suspend");
  if (!a) return DENIED;
  const id = str(fd, "id");
  const res = await reactivateUser(a.id, id, await requestMeta());
  if (!res.ok) return { message: res.error };
  revalidatePath(`/admin/customers/${id}`);
  return { ok: true, message: "Account reactivated." };
}

export async function roleAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("roles.manage");
  if (!a) return DENIED;
  const userId = str(fd, "userId");
  const role = str(fd, "role");
  const meta = await requestMeta();
  const res = str(fd, "op") === "grant" ? await grantRole(a.id, userId, role, meta) : await revokeRole(a.id, userId, role, meta);
  if (!res.ok) return { message: res.error };
  revalidatePath(`/admin/customers/${userId}`);
  revalidatePath("/admin/roles");
  return { ok: true, message: "Roles updated." };
}

// ───────────── AI providers ─────────────

function providerInput(fd: FormData) {
  return {
    key: str(fd, "key"),
    name: str(fd, "name"),
    kind: str(fd, "kind"),
    website: str(fd, "website"),
    docsUrl: str(fd, "docsUrl"),
    termsUrl: str(fd, "termsUrl"),
    status: str(fd, "status"),
    commercialUse: str(fd, "commercialUse"),
    dataRetention: str(fd, "dataRetention"),
    pricingNotes: str(fd, "pricingNotes"),
    regions: str(fd, "regions"),
    notes: str(fd, "notes"),
    verified: on(fd, "verified"),
  };
}

export async function createProviderAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("providers.manage");
  if (!a) return DENIED;
  const res = await createProvider(a.id, providerInput(fd), await requestMeta());
  if (!res.ok) return { errors: res.errors, message: "Please fix the highlighted fields." };
  revalidatePath("/admin/providers");
  redirect(`/admin/providers/${res.id}`);
}

export async function updateProviderAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("providers.manage");
  if (!a) return DENIED;
  const id = str(fd, "id");
  const res = await updateProvider(a.id, id, providerInput(fd), await requestMeta());
  if (!res.ok) return { errors: res.errors, message: res.errors.form ?? "Please fix the highlighted fields." };
  revalidatePath(`/admin/providers/${id}`);
  return { ok: true, message: "Saved." };
}

export async function providerApprovalAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("providers.manage");
  if (!a) return DENIED;
  const id = str(fd, "id");
  const approve = str(fd, "approve") === "1";
  const res = await setProviderApproval(a.id, id, approve, await requestMeta());
  if (!res.ok) return { message: res.error };
  revalidatePath(`/admin/providers/${id}`);
  return { ok: true, message: approve ? "Provider approved for commercial use." : "Approval withdrawn." };
}

export async function providerKeyAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("providers.manage");
  if (!a) return DENIED;
  const id = str(fd, "id");
  const clear = str(fd, "clear") === "1";
  const key = clear ? "" : str(fd, "apiKey");
  if (!clear && !key.trim()) return { message: "Paste the API key first." };
  const res = await setProviderApiKey(a.id, id, key, await requestMeta());
  if (!res.ok) return { message: res.error };
  revalidatePath(`/admin/providers/${id}`);
  return { ok: true, message: clear ? "API key removed." : "API key saved (encrypted). It can't be viewed again, only replaced." };
}

export async function providerTestAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("providers.manage");
  if (!a) return DENIED;
  const res = await testProviderConnection(a.id, str(fd, "id"), await requestMeta());
  revalidatePath("/admin/providers", "layout");
  return { ok: res.ok, message: res.message };
}

/** Adds a pre-filled record for a chosen provider (Runway / Claude). Not approved, not active. */
export async function addPresetProviderAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("providers.manage");
  if (!a) return DENIED;
  const res = await addPresetProvider(a.id, str(fd, "preset"), await requestMeta());
  if (!res.ok) return { message: res.error };
  revalidatePath("/admin/providers");
  redirect(`/admin/providers/${res.id}`);
}

export async function deleteProviderAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("providers.manage");
  if (!a) return DENIED;
  const res = await deleteProvider(a.id, str(fd, "id"), await requestMeta());
  if (!res.ok) return { message: res.error };
  revalidatePath("/admin/providers");
  redirect("/admin/providers");
}

export async function upsertModelAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("providers.manage");
  if (!a) return DENIED;
  const providerId = str(fd, "providerId");
  const modelId = str(fd, "modelId") || null;
  const res = await upsertModel(
    a.id,
    providerId,
    modelId,
    {
      key: str(fd, "key"),
      name: str(fd, "name"),
      capabilities: all(fd, "capabilities"),
      styles: all(fd, "styles"),
      maxDurationSec: str(fd, "maxDurationSec") || null,
      resolutions: all(fd, "resolutions"),
      aspectRatios: all(fd, "aspectRatios"),
      creditCost: str(fd, "creditCost") || null,
      costUnit: str(fd, "costUnit"),
      enabled: on(fd, "enabled"),
      approved: on(fd, "approved"),
    },
    await requestMeta(),
  );
  if (!res.ok) return { errors: res.errors, message: Object.values(res.errors)[0] ?? "Please fix the highlighted fields." };
  revalidatePath(`/admin/providers/${providerId}`);
  return { ok: true, message: modelId ? "Model saved." : "Model added." };
}

export async function deleteModelAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("providers.manage");
  if (!a) return DENIED;
  const providerId = str(fd, "providerId");
  const res = await deleteModel(a.id, providerId, str(fd, "modelId"), await requestMeta());
  if (!res.ok) return { message: res.error };
  revalidatePath(`/admin/providers/${providerId}`);
  return { ok: true, message: "Model removed." };
}

// ───────────── Settings ─────────────

export async function updateSettingsAction(_s: AdminFormState, fd: FormData): Promise<AdminFormState> {
  const a = await actor("settings.manage");
  if (!a) return DENIED;
  const res = await updateSettings(
    a.id,
    {
      platformName: str(fd, "platformName"),
      legalCompanyName: str(fd, "legalCompanyName"),
      legalCompanyConfirmed: on(fd, "legalCompanyConfirmed"),
      supportEmail: str(fd, "supportEmail"),
      defaultCurrency: str(fd, "defaultCurrency"),
      supportedCurrencies: all(fd, "supportedCurrencies"),
      allowRegistrations: on(fd, "allowRegistrations"),
      maintenanceMode: on(fd, "maintenanceMode"),
      maintenanceMessage: str(fd, "maintenanceMessage"),
      customerGenerationEnabled: on(fd, "customerGenerationEnabled"),
      dailyGenerationLimit: str(fd, "dailyGenerationLimit"),
    },
    await requestMeta(),
  );
  if (!res.ok) return { errors: res.errors, message: Object.values(res.errors)[0] ?? "Please fix the highlighted fields." };
  revalidatePath("/admin/settings");
  return { ok: true, message: "Settings saved." };
}
