import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Card, Skeleton } from "@/src/components/ui";
import { requireUser } from "@/src/server/auth/current";
import { getProfile } from "@/src/server/account/service";
import { ProfileForm } from "./profile-form";
import { DeleteAccountForm } from "./delete-account";

export const metadata: Metadata = { title: "Account settings" };

async function Profile() {
  const user = await requireUser();
  const p = await getProfile(user.id);
  return (
    <ProfileForm
      timezones={Intl.supportedValuesOf("timeZone")}
      initial={{
        name: p.name,
        email: p.email,
        companyName: p.profile?.companyName ?? "",
        country: p.profile?.country ?? "",
        timezone: p.profile?.timezone ?? "",
        locale: p.profile?.locale ?? "en",
      }}
    />
  );
}

export default function SettingsPage() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Account settings</h1>
      <Card>
        <h2 className="mb-4 font-semibold">Profile</h2>
        <Suspense fallback={<Skeleton className="h-64" />}>
          <Profile />
        </Suspense>
      </Card>
      <Card>
        <h2 className="font-semibold">Security</h2>
        <p className="mt-1 text-sm text-muted">Password, two-factor authentication and sessions.</p>
        <Link href="/dashboard/security" className="mt-3 inline-block text-sm text-brand">
          Open security settings →
        </Link>
      </Card>
      <Card>
        <h2 className="font-semibold">Your data</h2>
        <p className="mt-1 text-sm text-muted">
          Download a copy of your account data (profile, projects, file list, consents, sessions and activity) as JSON.
          Uploaded files can be downloaded from the media library.
        </p>
        <a href="/api/v1/account/export" className="mt-3 inline-block text-sm text-brand" download>
          Download my data
        </a>
      </Card>
      <Card>
        <h2 className="mb-2 font-semibold text-danger">Delete my account</h2>
        <DeleteAccountForm />
      </Card>
    </div>
  );
}
