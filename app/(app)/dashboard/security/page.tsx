import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/src/components/ui";
import { requireUser } from "@/src/server/auth/current";
import { ChangePasswordCard, SessionsCard, TwoFactorCard } from "./security-forms";

export const metadata: Metadata = { title: "Security" };

async function TwoFactor() {
  const user = await requireUser();
  return <TwoFactorCard enabled={user.totpEnabled} />;
}

export default function SecurityPage() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Account security</h1>
      <Suspense fallback={<Skeleton className="h-40" />}>
        <TwoFactor />
      </Suspense>
      <ChangePasswordCard />
      <SessionsCard />
    </div>
  );
}
