import type { Metadata } from "next";
import { Suspense } from "react";
import { Alert, Card, Skeleton } from "@/src/components/ui";
import { requireUser } from "@/src/server/auth/current";
import { formatMoney, getBalance, listLedger, listPacks } from "@/src/server/billing/credits";
import { activePaymentGateway, listOrders } from "@/src/server/billing/payments";
import { getSettings } from "@/src/server/settings/service";
import { BuyButton } from "./buy-button";

export const metadata: Metadata = { title: "Credits & billing" };

const REASON: Record<string, string> = {
  PURCHASE: "Bought",
  GRANT: "Gift",
  ADJUSTMENT: "Adjustment",
  GENERATION: "Used",
  REFUND: "Refund",
};

async function Credits({ searchParams }: { searchParams: PageProps<"/dashboard/credits">["searchParams"] }) {
  const user = await requireUser();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const [balance, ledger, packs, settings, gateway, orders] = await Promise.all([
    getBalance(user.id),
    listLedger(user.id, page),
    listPacks(true),
    getSettings(),
    activePaymentGateway(),
    listOrders(user.id, 10),
  ]);
  const currency = settings.supportedCurrencies.includes(sp.currency as never) ? String(sp.currency) : settings.defaultCurrency;
  const canPay = Boolean(gateway) && (settings.paymentsLive || gateway?.testMode);

  return (
    <>
      {typeof sp.paid === "string" && (
        <Alert tone="success">Thank you! Your credits are added as soon as the payment is confirmed (usually within a minute).</Alert>
      )}
      {typeof sp.cancelled === "string" && <Alert tone="info">Payment cancelled. Nothing was charged.</Alert>}

      <Card className="card-3d">
        <p className="text-sm text-muted">Your balance</p>
        <p className="mt-1 text-4xl font-semibold tabular-nums">
          {balance.toLocaleString()} <span className="text-lg font-normal text-muted">credits</span>
        </p>
        <p className="mt-2 text-sm text-muted">
          Credits pay for AI planning and video scenes. You always see the cost and confirm before anything is charged. If a video fails or you cancel it, the
          credits come back automatically.
        </p>
      </Card>

      <Card className="mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Buy credits</h2>
          <form className="flex items-center gap-2 text-sm">
            <label htmlFor="cur" className="text-muted">
              Currency
            </label>
            <select id="cur" name="currency" defaultValue={currency} className="h-9 rounded-lg border border-border bg-surface px-2">
              {settings.supportedCurrencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <button type="submit" className="text-brand underline">
              Show
            </button>
          </form>
        </div>
        {!canPay && (
          <div className="mt-4">
            <Alert tone="info">Online payments aren&apos;t open yet. They open once the business payment account is verified. Prices below are for information.</Alert>
          </div>
        )}
        {gateway?.testMode && <p className="mt-3 text-xs text-warning">Test mode: payments use the gateway&apos;s sandbox. No real money is taken.</p>}
        {packs.length === 0 ? (
          <p className="mt-4 text-sm text-muted">No credit packs are on sale yet.</p>
        ) : (
          <ul className="mt-4 grid gap-3 sm:grid-cols-3">
            {packs.map((p) => {
              const minor = (p.prices as Record<string, number>)[currency];
              return (
                <li key={p.id} className="flex flex-col gap-2 rounded-xl border border-border p-4">
                  <p className="font-medium">{p.name}</p>
                  <p className="text-2xl font-semibold tabular-nums">{p.credits.toLocaleString()} credits</p>
                  <p className="text-sm text-muted">{typeof minor === "number" ? formatMoney(currency, minor) : `No ${currency} price`}</p>
                  <BuyButton packId={p.id} currency={currency} disabled={!canPay || typeof minor !== "number"} />
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card className="mt-6">
        <h2 className="font-semibold">History</h2>
        {ledger.rows.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No credit activity yet.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-120 text-left text-sm">
              <thead className="text-muted">
                <tr>
                  <th className="py-2 font-medium">Date (UTC)</th>
                  <th className="py-2 font-medium">What</th>
                  <th className="py-2 text-right font-medium">Credits</th>
                  <th className="py-2 text-right font-medium">Balance</th>
                </tr>
              </thead>
              <tbody>
                {ledger.rows.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="py-2 text-xs text-muted">{r.createdAt.toISOString().replace("T", " ").slice(0, 16)}</td>
                    <td className="py-2">
                      <span className="font-medium">{REASON[r.reason]}</span>
                      {r.note && <span className="text-muted"> · {r.note}</span>}
                    </td>
                    <td className={`py-2 text-right tabular-nums ${r.delta > 0 ? "text-success" : ""}`}>{r.delta > 0 ? `+${r.delta}` : r.delta}</td>
                    <td className="py-2 text-right tabular-nums text-muted">{r.balanceAfter}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {ledger.pages > 1 && (
              <p className="mt-3 flex gap-3 text-sm">
                {page > 1 && <a href={`?page=${page - 1}`} className="text-brand underline">← Newer</a>}
                {page < ledger.pages && <a href={`?page=${page + 1}`} className="text-brand underline">Older →</a>}
              </p>
            )}
          </div>
        )}
      </Card>

      {orders.length > 0 && (
        <Card className="mt-6">
          <h2 className="font-semibold">Payments</h2>
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {orders.map((o) => (
              <li key={o.id} className="flex flex-wrap justify-between gap-2 border-t border-border pt-2">
                <span>
                  {o.credits} credits · {formatMoney(o.currency, o.amountMinor)} {o.testMode && <span className="text-xs text-warning">(test)</span>}
                </span>
                <span className="text-muted">
                  {o.status.toLowerCase()} · {o.createdAt.toISOString().slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

export default function CreditsPage({ searchParams }: PageProps<"/dashboard/credits">) {
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Credits & billing</h1>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Credits searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
