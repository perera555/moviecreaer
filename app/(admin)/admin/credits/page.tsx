import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Alert, Card, Skeleton } from "@/src/components/ui";
import { requireAdmin } from "@/src/server/admin/guard";
import { db } from "@/src/server/db";
import { formatMoney, fromMinor, listPacks } from "@/src/server/billing/credits";
import { activePaymentGateway, listOrders } from "@/src/server/billing/payments";
import { getSettings } from "@/src/server/settings/service";
import { ActionForm } from "../action-form";
import { deletePackAction, savePackAction } from "../admin-actions";

export const metadata: Metadata = { title: "Payments & credits" };

const input = "h-10 rounded-lg border border-border bg-surface px-3 text-sm";

function PackFields({ id, v, currencies }: { id: string; v?: { name: string; credits: number; prices: Record<string, number>; active: boolean; sortOrder: number }; currencies: string[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-4">
      <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2" htmlFor={`pn-${id}`}>
        Pack name
        <input id={`pn-${id}`} name="name" defaultValue={v?.name} required maxLength={80} className={input} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={`pc-${id}`}>
        Credits
        <input id={`pc-${id}`} name="credits" type="number" min={1} defaultValue={v?.credits} required className={input} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium" htmlFor={`po-${id}`}>
        Order
        <input id={`po-${id}`} name="sortOrder" type="number" min={0} defaultValue={v?.sortOrder ?? 0} className={input} />
      </label>
      {currencies.map((c) => (
        <label key={c} className="flex flex-col gap-1 text-sm font-medium" htmlFor={`pp-${id}-${c}`}>
          Price ({c})
          <input
            id={`pp-${id}-${c}`}
            name={`price_${c}`}
            type="number"
            step="0.01"
            min={0}
            defaultValue={v?.prices[c] !== undefined ? fromMinor(c, v.prices[c]) : ""}
            placeholder="not sold"
            className={input}
          />
        </label>
      ))}
      <label className="flex items-center gap-2 text-sm sm:col-span-4">
        <input type="checkbox" name="active" defaultChecked={v?.active ?? true} /> On sale
      </label>
    </div>
  );
}

async function CreditsAdmin() {
  const ctx = await requireAdmin("finance.view");
  const canManage = ctx.perms.has("finance.plans.manage");
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [settings, gateway, packs, orders, circulating, spent, refunded, recent] = await Promise.all([
    getSettings(),
    activePaymentGateway(),
    listPacks(),
    listOrders(undefined, 20),
    db.user.aggregate({ _sum: { creditBalance: true } }),
    db.creditLedger.aggregate({ where: { reason: "GENERATION", createdAt: { gte: since } }, _sum: { delta: true } }),
    db.creditLedger.aggregate({ where: { reason: "REFUND", createdAt: { gte: since } }, _sum: { delta: true } }),
    db.creditLedger.findMany({ orderBy: { createdAt: "desc" }, take: 25, include: { user: { select: { email: true, id: true } }, actor: { select: { email: true } } } }),
  ]);

  return (
    <>
      <Alert tone={settings.paymentsLive ? "success" : "info"}>
        {gateway
          ? `Payment gateway: ${gateway.name} (${gateway.testMode ? "TEST mode" : "live mode"}). Live payments are ${settings.paymentsLive ? "ON" : "OFF"}.`
          : "No payment gateway is connected, so customers can't pay online yet. Live payments stay OFF until the business account and gateway are verified (see PAYMENTS.md). You can gift credits to customers from their page in Customers."}
      </Alert>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="text-sm text-muted">Credits held by customers</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{(circulating._sum.creditBalance ?? 0).toLocaleString()}</p>
        </Card>
        <Card>
          <p className="text-sm text-muted">Credits spent (30 days)</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{Math.abs(spent._sum.delta ?? 0).toLocaleString()}</p>
        </Card>
        <Card>
          <p className="text-sm text-muted">Credits refunded (30 days)</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{(refunded._sum.delta ?? 0).toLocaleString()}</p>
        </Card>
      </div>

      <Card className="mt-8">
        <h2 className="font-semibold">Credit packs</h2>
        <p className="mt-1 text-sm text-muted">What customers can buy, priced per currency. Leave a currency empty to not sell the pack in it.</p>
        <div className="mt-4 flex flex-col gap-4">
          {packs.length === 0 && <p className="text-sm text-muted">No packs yet.</p>}
          {packs.map((p) => {
            const prices = p.prices as Record<string, number>;
            return canManage ? (
              <details key={p.id} className="rounded-xl border border-border p-4">
                <summary className="cursor-pointer text-sm">
                  <span className="font-medium">{p.name}</span> · {p.credits.toLocaleString()} credits ·{" "}
                  {Object.entries(prices).map(([c, m]) => formatMoney(c, m)).join(" / ")} {!p.active && "· not on sale"}
                </summary>
                <div className="mt-4 flex flex-col gap-3">
                  <ActionForm action={savePackAction} submit="Save pack">
                    <input type="hidden" name="packId" value={p.id} />
                    <PackFields id={p.id} v={{ name: p.name, credits: p.credits, prices, active: p.active, sortOrder: p.sortOrder }} currencies={settings.supportedCurrencies} />
                  </ActionForm>
                  <ActionForm action={deletePackAction} submit="Delete pack" variant="danger" confirm={`Delete “${p.name}”? Past orders keep their record.`}>
                    <input type="hidden" name="packId" value={p.id} />
                  </ActionForm>
                </div>
              </details>
            ) : (
              <p key={p.id} className="text-sm">
                {p.name} · {p.credits} credits · {Object.entries(prices).map(([c, m]) => formatMoney(c, m)).join(" / ")}
              </p>
            );
          })}
        </div>
        {canManage && (
          <details className="mt-6">
            <summary className="cursor-pointer text-sm font-medium text-brand">+ Add a credit pack</summary>
            <div className="mt-4">
              <ActionForm action={savePackAction} submit="Add pack">
                <PackFields id="new" currencies={settings.supportedCurrencies} />
              </ActionForm>
            </div>
          </details>
        )}
      </Card>

      <Card className="mt-8">
        <h2 className="font-semibold">Recent credit activity</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-160 text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="py-2 font-medium">When (UTC)</th>
                <th className="py-2 font-medium">Customer</th>
                <th className="py-2 font-medium">Type</th>
                <th className="py-2 font-medium">Note</th>
                <th className="py-2 text-right font-medium">Credits</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="py-2 text-xs text-muted">{r.createdAt.toISOString().replace("T", " ").slice(0, 16)}</td>
                  <td className="py-2">
                    <Link href={`/admin/customers/${r.user.id}`} className="hover:text-brand">
                      {r.user.email}
                    </Link>
                  </td>
                  <td className="py-2 text-xs">{r.reason.toLowerCase()}</td>
                  <td className="py-2 text-xs text-muted">
                    {r.note}
                    {r.actor && ` (by ${r.actor.email})`}
                  </td>
                  <td className="py-2 text-right tabular-nums">{r.delta > 0 ? `+${r.delta}` : r.delta}</td>
                </tr>
              ))}
              {recent.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-muted">
                    No credit activity yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="mt-8">
        <h2 className="font-semibold">Orders</h2>
        {orders.length === 0 ? (
          <p className="mt-3 text-sm text-muted">No orders yet (online payments aren&apos;t connected).</p>
        ) : (
          <ul className="mt-3 flex flex-col gap-2 text-sm">
            {orders.map((o) => (
              <li key={o.id} className="flex flex-wrap justify-between gap-2 border-t border-border pt-2">
                <span>
                  {o.user.email} · {o.credits} credits · {formatMoney(o.currency, o.amountMinor)} {o.testMode && "(test)"}
                </span>
                <span className="text-muted">
                  {o.gateway} · {o.status.toLowerCase()} · {o.createdAt.toISOString().slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

export default function CreditsAdminPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-2xl font-semibold tracking-tight">Payments & credits</h1>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-96" />}>
          <CreditsAdmin />
        </Suspense>
      </div>
    </div>
  );
}
