import type { Metadata } from "next";
import { Suspense } from "react";
import { Alert, ButtonLink, Skeleton } from "@/src/components/ui";
import { verifyEmail } from "@/src/server/auth/service";
import { requestMeta } from "@/src/server/auth/current";

export const metadata: Metadata = { title: "Verify email" };

async function Result({ searchParams }: { searchParams: PageProps<"/verify-email">["searchParams"] }) {
  const { token } = await searchParams;
  // Verification is idempotent and single-use: the token is consumed on the first successful visit.
  const ok = typeof token === "string" && token.length > 0 && (await verifyEmail(token, await requestMeta()));
  return ok ? (
    <div className="flex flex-col gap-4">
      <Alert tone="success">Your email address is verified. You can now sign in.</Alert>
      <ButtonLink href="/login">Sign in</ButtonLink>
    </div>
  ) : (
    <div className="flex flex-col gap-4">
      <Alert tone="error">This verification link is invalid, has expired or was already used.</Alert>
      <ButtonLink href="/login" variant="secondary">
        Sign in to request a new link
      </ButtonLink>
    </div>
  );
}

export default function VerifyEmailPage({ searchParams }: PageProps<"/verify-email">) {
  return (
    <>
      <h1 className="mb-6 text-xl font-semibold">Email verification</h1>
      <Suspense fallback={<Skeleton className="h-24" />}>
        <Result searchParams={searchParams} />
      </Suspense>
    </>
  );
}
