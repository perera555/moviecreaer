import type { Metadata } from "next";
import { Suspense } from "react";
import { Alert, Card, Field, Skeleton } from "@/src/components/ui";
import { requireAdmin } from "@/src/server/admin/guard";
import { CURRENCIES, getSettings } from "@/src/server/settings/service";
import { ActionForm } from "../action-form";
import { updateSettingsAction } from "../admin-actions";

export const metadata: Metadata = { title: "Settings" };

async function SettingsForm() {
  await requireAdmin("settings.manage");
  const s = await getSettings();
  return (
    <ActionForm action={updateSettingsAction} submit="Save settings">
      <Card>
        <h2 className="mb-4 font-semibold">Business</h2>
        {!s.legalCompanyConfirmed && (
          <div className="mb-4">
            <Alert tone="warning">
              The legal company name is not confirmed. Legal documents stay as drafts and live payments stay off until the
              registered company details and jurisdiction are confirmed and legally reviewed.
            </Alert>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Platform name" name="platformName" defaultValue={s.platformName} required maxLength={60} />
          <Field label="Support email" name="supportEmail" type="email" defaultValue={s.supportEmail ?? ""} hint="Leave empty until a real mailbox exists." />
          <div className="sm:col-span-2">
            <Field
              label="Legal company name"
              name="legalCompanyName"
              defaultValue={s.legalCompanyName}
              required
              maxLength={160}
              hint="Enter exactly as registered. Don't use a domain name as the company name."
            />
          </div>
          <label className="flex items-start gap-2 text-sm sm:col-span-2">
            <input type="checkbox" name="legalCompanyConfirmed" defaultChecked={s.legalCompanyConfirmed} className="mt-1" />
            <span className="text-muted">The company is registered and this name is confirmed against the registration documents.</span>
          </label>
        </div>
      </Card>

      <Card>
        <h2 className="mb-4 font-semibold">Currencies</h2>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Supported currencies</legend>
          <div className="flex flex-wrap gap-4">
            {CURRENCIES.map((c) => (
              <label key={c} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" name="supportedCurrencies" value={c} defaultChecked={s.supportedCurrencies.includes(c)} />
                {c}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="mt-4 flex max-w-xs flex-col gap-1.5">
          <label htmlFor="defaultCurrency" className="text-sm font-medium">
            Default currency
          </label>
          <select id="defaultCurrency" name="defaultCurrency" defaultValue={s.defaultCurrency} className="h-10 rounded-lg border border-border bg-surface px-3 text-sm">
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <p className="mt-3 text-xs text-muted">Prices, taxes and credit rules are configured with Payments (Phase 9).</p>
      </Card>

      <Card>
        <h2 className="mb-4 font-semibold">AI generation</h2>
        <p className="mb-4 text-xs text-muted">
          Every generation is paid to the AI provider. Until payments and credits are live (Phase 9), keep customer
          generation off or limited. Staff can always run test generations.
        </p>
        <div className="flex flex-col gap-4">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="customerGenerationEnabled" defaultChecked={s.customerGenerationEnabled} className="mt-1" />
            <span>Allow customers to generate videos</span>
          </label>
          <div className="max-w-xs">
            <Field
              label="Generations per customer per day"
              name="dailyGenerationLimit"
              type="number"
              min={0}
              max={1000}
              defaultValue={s.dailyGenerationLimit}
              hint="0 = none. Applies to customers, not staff."
            />
          </div>
        </div>
      </Card>

      <Card>
        <h2 className="mb-1 font-semibold">Credits & payments</h2>
        <p className="mb-4 text-sm text-muted">Customers pay credits for every AI action, after seeing the cost. Failed or cancelled actions are refunded automatically.</p>
        <div className="flex flex-col gap-4">
          <div className="max-w-xs">
            <Field
              label="Welcome credits for new customers"
              name="signupBonusCredits"
              type="number"
              min={0}
              max={100000}
              defaultValue={s.signupBonusCredits}
              hint="Given once, after the customer verifies their email. 0 = none."
            />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="paymentsLive" defaultChecked={s.paymentsLive} className="mt-1" />
            <span>
              Take live payments
              <span className="block text-xs text-muted">
                Can only be switched on when a verified payment gateway is connected in live mode and the legal company name is confirmed.
              </span>
            </span>
          </label>
        </div>
      </Card>

      <Card>
        <h2 className="mb-4 font-semibold">Access</h2>
        <div className="flex flex-col gap-3">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="allowRegistrations" defaultChecked={s.allowRegistrations} className="mt-1" />
            <span>Allow new customer registrations</span>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="maintenanceMode" defaultChecked={s.maintenanceMode} className="mt-1" />
            <span>
              Maintenance mode <span className="text-muted">(customers see the message below; staff can still sign in and use the admin panel)</span>
            </span>
          </label>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="maintenanceMessage" className="text-sm font-medium">
              Maintenance message
            </label>
            <textarea id="maintenanceMessage" name="maintenanceMessage" rows={2} maxLength={500} defaultValue={s.maintenanceMessage} className="rounded-lg border border-border bg-surface px-3 py-2 text-sm" />
          </div>
        </div>
      </Card>
    </ActionForm>
  );
}

export default function SettingsPage() {
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <SettingsForm />
        </Suspense>
      </div>
    </div>
  );
}
