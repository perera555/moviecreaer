# Payments & credits (Phase 9)

## How credits work

- Customers pay **credits** for AI actions: planning a movie and making each scene.
  - Before anything is charged, they see the exact cost and their balance, and they tick a box to approve.
- Credits are taken **when the action is queued**. If the video **fails** or the customer **cancels** it, the credits are **refunded automatically** (exactly once).
- **Staff** test generations are not charged.
- A model with **no price set** can't be used by customers.
- Every change is a row in the **credit ledger** (bought, gift, correction, used, refund).
  - Customers see their history on **Credits & billing**.
  - Staff see all activity in **Admin → Payments & credits**.
- Database guards:
  - A balance can never go below zero.
  - Ledger rows can never be edited. The one exception: the "given by" staff link is cleared if that staff account is deleted.

## What admins can do now

| Task | Where | Permission |
|---|---|---|
| Create, edit or delete **credit packs**, priced per currency (LKR, AUD, NZD, GBP, USD, EUR) | Admin → Payments & credits | `finance.plans.manage` |
| **Gift** credits to a customer, with a reason the customer sees | Admin → Customers → customer | `finance.plans.manage` |
| **Remove** credits (negative correction) | same | `finance.refund` |
| Set **welcome credits** (given once, after email verification) | Admin → Settings → Credits & payments | `settings.manage` |
| Set each AI model's **credit price** | Admin → AI providers → model | `providers.manage` |

Every change is recorded in the audit log.

## Online payments: OFF until verified

**No payment gateway is connected, and live payments cannot be switched on.** The app refuses the "Take live payments" setting unless:

1. a payment gateway adapter is installed and in **live** mode (not sandbox/test), and
2. the **legal company name is confirmed** in Settings.

Until then, customers see the packs and prices with "Online payments aren't open yet". Admins can gift credits for testing and early customers.

### Built-in safety for when a gateway is added

- **Hosted checkout only.** Card details never touch CINEFORGE servers.
- Credits are added **only from the gateway's signature-verified webhook**, never from the "thank you" return page.
- Each order is credited **once**. A payment whose amount or currency doesn't match the order is marked FAILED and adds nothing.
- Return URLs always use the configured `APP_URL`.

### Choosing a gateway (owner decision, needed before Phase 9 can take money)

Which gateway you can use depends on **where the business is registered** (still to be confirmed) and its bank account. Check each provider's own site for:
- country availability for your business;
- supported currencies (LKR, AUD, NZD, GBP, USD);
- fees;
- payout times.

Options to evaluate:

- **Stripe**: if the business is registered in a country Stripe supports (e.g. AU, NZ, UK, US). It handles multi-currency cards and its test mode is built in.
- **A Sri Lankan gateway** (e.g. PayHere): if the business is registered in Sri Lanka. Check its multi-currency support for overseas customers.
- **PayPal**: an additional option for international customers.

Once you choose:
1. Create the business account and get **test (sandbox)** keys.
2. A developer writes the gateway adapter (`src/server/billing/payments.ts` → `PaymentGateway`) and its webhook route, and tests them in sandbox.
3. After a full sandbox purchase works, and the legal company name and terms are confirmed, switch the keys to live and tick **Take live payments**.

### Not yet included

- Subscriptions / monthly plans
- Invoices and receipts with tax (VAT/GST): need the confirmed business details and tax registration
- Refunds to card (money back): currently only credit corrections

These are added once the business details and gateway are confirmed. Prices shown to customers are **examples set by the admin**. Nothing is pre-filled or invented.
