import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Skeleton } from "@/src/components/ui";
import { LoginForm } from "../forms";

export const metadata: Metadata = { title: "Sign in" };

async function LoginWithNext({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { next } = await searchParams;
  return <LoginForm next={typeof next === "string" ? next : "/dashboard"} />;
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
    </>
  );
}
