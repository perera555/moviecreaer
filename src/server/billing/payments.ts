import { db } from "../db";
import { writeAudit, type RequestMeta } from "../audit";
import { getSettings } from "../settings/service";
import { applyCredit } from "./credits";

/**
 * Payment gateway slot (Phase 9). NO gateway is installed: the owner's business account and gateway
 * must be verified first (see PAYMENTS.md). Until then customers see packs and prices but can't pay,
 * and admins can grant credits manually. Nothing is charged and no card data ever touches CINEFORGE:
 * a gateway adapter must use the provider's hosted checkout and signed webhooks.
 */

export interface PaymentGateway {
  readonly key: string; // e.g. "stripe", "payhere"
  readonly name: string;
  /** true while using the provider's sandbox/test keys. Live payments require false. */
  readonly testMode: boolean;
  /** Creates a hosted checkout for an order and returns where to send the customer. */
  createCheckout(order: { id: string; amountMinor: number; currency: string; description: string; customerEmail: string }, urls: { success: string; cancel: string }): Promise<{ redirectUrl: string; gatewayRef: string }>;
}

const GATEWAYS: PaymentGateway[] = [];

export function registerPaymentGateway(g: PaymentGateway) {
  const i = GATEWAYS.findIndex((x) => x.key === g.key);
  if (i >= 0) GATEWAYS.splice(i, 1);
  GATEWAYS.push(g);
}

export function unregisterPaymentGateway(key: string) {
  const i = GATEWAYS.findIndex((x) => x.key === key);
  if (i >= 0) GATEWAYS.splice(i, 1);
}

export async function activePaymentGateway(): Promise<PaymentGateway | null> {
  return GATEWAYS[0] ?? null;
}

export type PurchaseResult = { ok: true; redirectUrl: string } | { ok: false; error: string };

/** Starts buying a pack. Refuses unless payments are switched on and a gateway is connected. */
export async function startPurchase(userId: string, packId: string, currency: string, baseUrl: string, meta: RequestMeta): Promise<PurchaseResult> {
  const settings = await getSettings();
  const gateway = await activePaymentGateway();
  if (!gateway) return { ok: false, error: "Online payments aren't open yet. They will open once the business payment account is verified." };
  if (!settings.paymentsLive && !gateway.testMode) return { ok: false, error: "Online payments aren't open yet." };
  if (!settings.supportedCurrencies.includes(currency as never)) return { ok: false, error: "That currency isn't supported." };

  const [pack, user] = await Promise.all([
    db.creditPack.findFirst({ where: { id: packId, active: true } }),
    db.user.findUnique({ where: { id: userId }, select: { email: true, status: true } }),
  ]);
  if (!pack || !user || user.status !== "ACTIVE") return { ok: false, error: "That credit pack isn't available." };
  const amountMinor = (pack.prices as Record<string, number>)[currency];
  if (typeof amountMinor !== "number") return { ok: false, error: `This pack has no ${currency} price yet.` };

  const order = await db.creditOrder.create({
    data: { userId, packId: pack.id, credits: pack.credits, currency, amountMinor, gateway: gateway.key, testMode: gateway.testMode },
  });
  const checkout = await gateway.createCheckout(
    { id: order.id, amountMinor, currency, description: `${pack.name} — ${pack.credits} credits`, customerEmail: user.email },
    { success: `${baseUrl}/dashboard/credits?paid=${order.id}`, cancel: `${baseUrl}/dashboard/credits?cancelled=${order.id}` },
  );
  await db.creditOrder.update({ where: { id: order.id }, data: { gatewayRef: checkout.gatewayRef } });
  await writeAudit({ ...meta, actorId: userId, action: "credits.order.created", targetType: "CreditOrder", targetId: order.id, metadata: { gateway: gateway.key, testMode: gateway.testMode, amountMinor, currency } });
  return { ok: true, redirectUrl: checkout.redirectUrl };
}

/**
 * Marks an order paid and adds its credits, exactly once. Called ONLY from a gateway's verified
 * (signature-checked) webhook handler, never from the browser's return URL.
 */
export async function completeOrder(gatewayKey: string, gatewayRef: string, paid: { amountMinor: number; currency: string }) {
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "CreditOrder" WHERE "gatewayRef" = ${gatewayRef} AND gateway = ${gatewayKey} FOR UPDATE`;
    if (!rows[0]) return { ok: false as const, error: "Unknown order" };
    const order = await tx.creditOrder.findUniqueOrThrow({ where: { id: rows[0].id } });
    if (order.status === "PAID") return { ok: true as const, already: true };
    if (order.status !== "PENDING") return { ok: false as const, error: `Order is ${order.status}` };
    if (order.amountMinor !== paid.amountMinor || order.currency !== paid.currency) {
      await tx.creditOrder.update({ where: { id: order.id }, data: { status: "FAILED" } });
      return { ok: false as const, error: "Paid amount doesn't match the order" };
    }
    await tx.creditOrder.update({ where: { id: order.id }, data: { status: "PAID", paidAt: new Date() } });
    await applyCredit(tx, { userId: order.userId, delta: order.credits, reason: "PURCHASE", orderId: order.id, note: `Bought ${order.credits} credits${order.testMode ? " (TEST payment)" : ""}` });
    return { ok: true as const, already: false };
  });
}

export function listOrders(userId?: string, take = 50) {
  return db.creditOrder.findMany({ where: userId ? { userId } : {}, orderBy: { createdAt: "desc" }, take, include: { user: { select: { email: true } } } });
}
