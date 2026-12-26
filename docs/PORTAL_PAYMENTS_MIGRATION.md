# Lens plan billing through the Portal Payments API

Lens no longer needs its own Stripe account to bill plans. The MYHitch Business **Portal** owns the one Stripe platform
(and one Stripe customer per user, shared with every MYHitch site); Lens is a row in the Portal's `payment_apps`
(`id = lens`) and holds only three variables. Same design as MYHitch Pass. Contract: the Portal repo's
`docs/PAYMENTS-API.md`.

Lens has one of the three kinds of money: **recurring plans** (Creator, Professional, Business, monthly or yearly, plus
Business "extra user" seats). It has no sales to readers (donations moved to Impact) and no platform fees.

## What Lens holds

| Variable | What |
|---|---|
| `SUBSCRIPTIONS_VIA_PORTAL` | `true` = bill plans through the Portal. **Rollback = unset it.** |
| `PORTAL_PAYMENTS_TOKEN` | `mhp_...`, this site's bearer token |
| `PORTAL_PAYMENTS_CALLBACK_SECRET` | `mhc_...`, verifies the Portal's signed callbacks |
| `NEXT_PUBLIC_PORTAL_URL` | the Portal's origin (already set for sign-in); `PORTAL_PAYMENTS_URL` overrides it |

No Stripe secret key, webhook secret, price id or publishable key. The MYHitch app gets the publishable key from the
Portal's answer to `/api/hub/billing/subscribe` and `/change`.

## How it works

- A plan is a **`plan_key`** = `<plan>_<interval>`: `creator_month`, `creator_year`, `professional_*`, `business_*`.
  The Portal's `billing_plans` table maps it to Stripe prices (`base`, and `seat` for Business). A price is never sent
  from the browser or from Lens.
- Lens keeps its own `Subscription` row (what the user owns) and entitlements. It updates the row from the Portal's
  answer to a call, or from the signed callback. The user is identified by their Auth0 id (`PlatformIdentity.myhitchId`);
  a user who never signed in through MYHitch cannot buy a plan ("Please sign in with your MYHitch account").
- Code: `src/lib/portalPayments.ts` (client, fails closed, callback signature), `src/lib/portalBilling.ts` (every
  billing operation and the callback handler), the switch lives at the top of each function in `src/lib/billing.ts` and
  `src/lib/inAppBilling.ts`. Callback: `POST /api/portal/payments/callback`.

| Flow | Portal call |
|---|---|
| Buy on the web | `billing/checkout-sessions` (+ `/verify` on the page the buyer returns to) |
| Manage billing (card, invoices, cancel) | `billing/portal-sessions` |
| Cancel / resume at period end | `billing/subscriptions/update` |
| Extra company users | `billing/subscriptions/update` (`set_quantity`, item `seat`) |
| Buy in the MYHitch app (PaymentSheet) | `billing/subscriptions/payment-sheet` |
| Upgrade / downgrade / switch interval in the app | `billing/subscriptions/change-plan` |
| Card on file | `billing/subscriptions/status` |

## One-time payments (publishing an article, an advertisement)

Since pay per publication, Lens also takes one-time payments to MYHitch: an approved article in a paid package
(Creator, Professional) and an approved ad. They go through the Portal's **platform fees** (`platform-intents`), on the
same Stripe platform and with the same token as the plans: still no Stripe key in Lens.

- On whenever plans are billed through the Portal (`SUBSCRIPTIONS_VIA_PORTAL=true` and the token set).
  `ORDERS_VIA_PORTAL=false` turns only this off. Code: `src/lib/publicationOrders.ts` (Portal section).
- "Pay" opens Lens's own page `/pay/<order>`, which asks the Portal for a PaymentIntent
  (`metadata.purpose` = `lens_article` or `lens_ad`, `lensOrderId`) and shows Stripe's Payment Element with the
  publishable key the Portal returns. The amount comes from the order (locked when it was made), never the browser.
- Paid is decided by asking the Portal (`platform-intents/status`) on the return page, never by the URL. The Portal
  sends no callback for these, so Submit Article and Advertise also check the user's open orders when they load.
- One payment at a time per order (its id is kept in `PublicationOrder.stripeSessionId`): a new one is created only
  after the previous one is known unpaid and has been cancelled, so two tabs can't both be charged.
- **The Portal refuses every one until Lens's ceiling is raised** (default 0, answers `fee_too_high`). Run in the
  Portal's Supabase (largest Lens price is A$199.99): `update payment_apps set platform_charge_max_cents = 25000 where id = 'lens';`

## The callback

Headers `X-Portal-Timestamp` and `X-Portal-Signature` (`sha256=` + HMAC-SHA256 of `"<timestamp>.<raw body>"` with the
callback secret). The route verifies the signature (timing-safe) on the **raw** body before parsing, refuses a timestamp
more than 5 minutes off (400), and:

- `subscription.updated`, `invoice.payment_failed`: re-reads the subscription from the Portal (`subscriptions/status`)
  and writes **that**, so late or out-of-order events are harmless and delivering one twice changes nothing.
- `subscription.deleted`: drops the plan to Free, but only when it is the subscription our row is tied to.
- A change that is still waiting for the customer's bank is not applied (the Portal reports `quantities.base` missing
  until it really is on the new plan).
- 2xx only when done; **503** on a transient failure (database, Portal) so the Portal and Stripe retry. Never 502/504:
  the proxy in front of the apps replaces those with its own page.

## Failing closed

If the Portal is unreachable, or the token/URL is unset, billing answers 503 "temporarily unavailable". There is no
fallback to another Stripe account. (The same fix removed the old 502 answers in the checkout and hub billing paths.)

The "switch plan without paying" test tool (`ALLOW_FREE_PLAN_SWITCH=true`) used to refuse a live Stripe key. Lens can no
longer see the Stripe mode, so through the Portal it only works when the Portal's host is a development one
(localhost, or a `dev` / `staging` / `test` / `sandbox` label). Never set the flag in production.

## Setting up (development)

1. Portal repo: `node scripts/register-payment-app.mjs --id lens --name "MYHitch Lens" --callback-url https://<lens-host>/api/portal/payments/callback --max-fee-bps 0`
   (prints the token, the callback secret and the SQL; run the SQL in the Portal's Supabase; never paste them anywhere).
2. Portal Stripe: a product and recurring prices for each plan (+ the seat), then `billing_plans` rows
   (`app_id = 'lens'`, `plan_key`, `items = [{"key":"base","price_id":...},{"key":"seat","price_id":...}]`).
3. Lens: set the three variables, then `SUBSCRIPTIONS_VIA_PORTAL=true`.
4. The Portal must be deployed with `billing/subscriptions/change-plan` and `/payment-sheet` (additive routes) before
   the app's change-plan and buy-in-app flows can work. Web checkout, cancel/resume, seats and Manage billing only need
   the routes the Portal already has.

## Rollout and rollback

Rollout: Portal first (migrations, then code), then Lens with the flag off, then flag on. Rollback: unset
`SUBSCRIPTIONS_VIA_PORTAL`. Subscriptions created through the Portal have no Lens-side Stripe customer, so they cannot
be managed by the old path; rollback is for "the new path is broken", not for long-term use.

## Retiring the old way (last)

Once the flag is on everywhere and no one uses Lens's own Stripe account:

1. Find anyone still on the old account (must be moved or left to finish their period):
   `select "userId", plan, status, "stripeCustomerId", "stripeSubscriptionId" from "Subscription" where "stripeSubscriptionId" is not null and "stripeCustomerId" is not null;`
   (Portal-billed rows have a subscription id but no customer id.)
2. Remove from Lens: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_BILLING_WEBHOOK_SECRET`,
   `STRIPE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`, `PORTAL_STRIPE_SECRET_KEY`; the webhook route
   `/api/stripe/billing-webhook`; `scripts/setupStripePlans.ts`; the `stripe` package; the legacy branches in
   `billing.ts` / `inAppBilling.ts`; `getBillingStripe` / `getPortalStripe` in `stripe.ts` (keep `appBaseUrl`).
3. Stripe (Lens's own account): delete the billing webhook endpoint, revoke the keys.
