import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Card, Logo, Skeleton } from "@/src/components/ui";
import { db } from "@/src/server/db";

export const metadata: Metadata = { title: "Dev mail inbox", robots: { index: false, follow: false } };

/**
 * DEVELOPMENT ONLY: shows emails captured by the dev outbox (verification and reset links) so
 * they can be clicked without a real email provider. Returns 404 in production or when a real
 * email provider is configured.
 */
function enabled() {
  return process.env.NODE_ENV !== "production" && (process.env.EMAIL_PROVIDER ?? "dev-outbox") === "dev-outbox";
}

function linkify(text: string) {
  return text.split(/(https?:\/\/\S+)/g).map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a key={i} href={part.replace(/^https?:\/\/[^/]+/, "")} className="break-all text-brand underline">
        {part}
      </a>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

async function Inbox() {
  await connection(); // always read fresh at request time
  if (!enabled()) notFound();
  const mails = await db.emailOutbox.findMany({ orderBy: { createdAt: "desc" }, take: 30 });
  if (mails.length === 0) return <Card className="text-muted">No emails yet. Register or request a password reset, then refresh.</Card>;
  return (
    <ul className="flex flex-col gap-4">
      {mails.map((m) => (
        <li key={m.id}>
          <Card>
            <p className="text-xs text-muted">
              {m.createdAt.toISOString().replace("T", " ").slice(0, 19)} UTC · to <strong className="text-text">{m.to}</strong>
            </p>
            <h2 className="mt-1 font-semibold">{m.subject}</h2>
            <p className="mt-3 whitespace-pre-wrap text-sm">{linkify(m.text)}</p>
          </Card>
        </li>
      ))}
    </ul>
  );
}

export default function DevMailPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 p-4 sm:p-8">
      <Logo />
      <h1 className="mt-6 text-2xl font-semibold tracking-tight">Development mail inbox</h1>
      <p className="mt-1 text-sm text-warning">
        Development only. Emails are not really sent; they are captured here. This page does not exist in production.
      </p>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-64" />}>
          <Inbox />
        </Suspense>
      </div>
    </main>
  );
}
