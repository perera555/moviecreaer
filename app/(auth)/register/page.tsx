import type { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "../forms";

export const metadata: Metadata = { title: "Create account" };

export default function RegisterPage() {
  return (
    <>
      <h1 className="text-xl font-semibold">Create your account</h1>
      <p className="mb-6 mt-1 text-sm text-muted">Start producing films, animations and ads with AI.</p>
      <RegisterForm />
      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link href="/login" className="text-brand">
          Sign in
        </Link>
      </p>
    </>
  );
}
