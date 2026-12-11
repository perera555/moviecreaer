import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Skeleton } from "@/src/components/ui";
import { TwoFactorForm } from "../forms";

export const metadata: Metadata = { title: "Two-factor verification" };

async function Form({ searchParams }: { searchParams: PageProps<"/two-factor">["searchParams"] }) {
  const { next } = await searchParams;
  return <TwoFactorForm next={typeof next === "string" ? next : "/dashboard"} />;
}

export default function TwoFactorPage({ searchParams }: PageProps<"/two-factor">) {
  return (
    <>
      <h1 className="text-xl font-semibold">Two-factor verification</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Your account is protected with two-factor authentication.</p>
      <Suspense fallback={<Skeleton className="h-40" />}>
        <Form searchParams={searchParams} />
      </Suspense>
      <p className="mt-6 text-center text-sm text-muted">
        <Link href="/login">Back to sign in</Link>
      </p>
    </>
  );
}
