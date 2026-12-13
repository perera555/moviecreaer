import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert, Skeleton } from "@/src/components/ui";
import { LoginForm } from "../forms";

export const metadata: Metadata = { title: "Sign in" };

async function LoginWithNext({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { next, deleted } = await searchParams;
  return (
    <>
      {deleted === "1" && (
        <div className="mb-4">
          <Alert tone="success">Your account and files have been deleted. Thank you for using CINEFORGE AI.</Alert>
        </div>
      )}
      <LoginForm next={typeof next === "string" ? next : "/dashboard"} />
    </>
  );
}

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <h1 className="text-xl font-semibold">Sign in</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Welcome back to CINEFORGE AI.</p>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <LoginWithNext searchParams={searchParams} />
      </Suspense>
      <p className="mt-6 text-center text-sm text-muted">
        New here?{" "}
        <Link href="/register" className="text-brand">
          Create an account
        </Link>
      </p>
      <p className="mt-3 text-center text-sm">
        <Link href="/admin-login" className="inline-block rounded-lg border border-border px-3 py-1.5 text-muted hover:border-brand hover:text-text">
          🛡 Admin login
        </Link>
      </p>
    </>
  );
}
