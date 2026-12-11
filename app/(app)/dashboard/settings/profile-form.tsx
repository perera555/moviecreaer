"use client";

import { useActionState } from "react";
import { Alert, Button, Field } from "@/src/components/ui";
import { updateProfileAction, type ProfileState } from "./actions";

export type ProfileValues = { name: string; email: string; companyName: string; country: string; timezone: string; locale: string };

export function ProfileForm({ initial, timezones }: { initial: ProfileValues; timezones: string[] }) {
  const [state, action, pending] = useActionState(updateProfileAction, {} as ProfileState);
  const e = state.errors ?? {};
  return (
    <form action={action} className="flex flex-col gap-4">
      {state.message && <Alert tone={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <Field label="Full name" name="name" required maxLength={100} defaultValue={initial.name} error={e.name} />
      <Field label="Email" name="email" type="email" defaultValue={initial.email} disabled hint="Contact support to change your sign-in email." />
      <Field label="Company (optional)" name="companyName" maxLength={120} defaultValue={initial.companyName} error={e.companyName} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Country code" name="country" maxLength={2} placeholder="LK" defaultValue={initial.country} error={e.country} hint="2 letters, e.g. LK, AU, NZ, GB, US" />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="f-timezone" className="text-sm font-medium">
            Time zone
          </label>
          <input id="f-timezone" name="timezone" list="tz-list" defaultValue={initial.timezone} placeholder="Asia/Colombo" className="h-10 rounded-lg border border-border bg-surface px-3 text-sm" />
          <datalist id="tz-list">
            {timezones.map((tz) => (
              <option key={tz} value={tz} />
            ))}
          </datalist>
          {e.timezone && <p className="text-xs text-danger">{e.timezone}</p>}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="f-locale" className="text-sm font-medium">
            Language
          </label>
          <select id="f-locale" name="locale" defaultValue={initial.locale} className="h-10 rounded-lg border border-border bg-surface px-3 text-sm">
            <option value="en">English</option>
            <option value="si">සිංහල (Sinhala)</option>
            <option value="ta">தமிழ் (Tamil)</option>
            <option value="hi">हिन्दी (Hindi)</option>
          </select>
        </div>
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </form>
  );
}
