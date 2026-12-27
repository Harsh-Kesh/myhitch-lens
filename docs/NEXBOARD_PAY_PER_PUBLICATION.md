# NexBoard: pay per publication and advertising

For the NexBoard team. Lens now sells publishing per article and one-time advertisements (MYHitch Lens Revised
Pricing and Digital Magazine Developer Specification v1.0). Several new things need a MYHitch decision before they go
live. NexBoard is MYHitch's admin, so those decisions belong in NexBoard. Today they can only be made in Lens's own
staff pages.

This page lists:

- what is new;
- what NexBoard has to approve or manage;
- the Lens API that exists for it today;
- the API Lens proposes to add.

The proposed endpoints are **not built yet**: agree the contracts with the Lens team first, then both sides build.

Live on Lens dev (https://dev.myhitchlens.com.au) since 26 December 2026. Not on production yet.

## Summary

| # | What | Needs from MYHitch | Where it is done today | Lens API for NexBoard |
|---|---|---|---|---|
| 1 | Articles in a paid package (Creator, Professional) | Editorial approval **before** the author pays | Lens `/editorial` (editor accounts) | To add: [approval queue and decision](#1-article-approval-before-payment) |
| 2 | Advertisement bookings | Approve, request changes or reject; approval holds the space | Lens `/editorial/ads` | To add: [ad list and decision](#2-advertisement-bookings) |
| 3 | Paid ads that lost their space ("unallocated") | Move to another issue, or refund | Nowhere (logged only) | To add: [reallocate](#3-unallocated-ads) (refund later) |
| 4 | Published paid articles in NexBoard's existing review | Know the author paid before taking one down | NexBoard review queue (exists) | To add: [package fields](#4-existing-review-queue-new-fields) |
| 5 | Article and ad payments in revenue | Count them | Not in `transactions_v1` | To add: [transaction rows](#5-revenue-transactions_v1) |
| 6 | Article fees and ad rate card | Change prices | Fixed in Lens code | Later: [price control](#6-prices) |
| 7 | Audit of ad decisions | See who decided what | Recorded, but not filterable | Small Lens fix: [audit filter](#7-audit) |
| 8 | Portal setting for Lens one-time charges | Set once per environment | Portal database | [Portal ceiling](#8-portal-setting) |

## What is new in Lens

### Publishing packages

The author picks a package when submitting an article. They pay only after MYHitch approves it. Nothing renews.

| Package | Price | Magazine pages it may go on | Pages per article | Per month |
|---|---|---|---|---|
| Free | AU$0 | 121–124 | up to 2 | 2 |
| Creator | AU$9.99 per article, one-time | 57–120 | up to 2 | 10 |
| Professional | AU$19.99 per article, one-time | 9–120 | up to 3 | unlimited |
| Business plan | AU$49.99/month subscription (5 users, AU$5 per extra user) | 9–120 | up to 4 | unlimited, no per-article fee |

Existing subscribers to the old Creator/Professional plans keep what they paid for. Their package is "included in
your plan" and has nothing to pay.

### Article life cycle (paid package)

```
draft → in_review → (MYHitch approves) → approved, awaiting payment → (author pays) → published (or scheduled)
                  ↘ changes_requested (author edits, resubmits)   ↘ rejected (nothing is charged)
```

- On approval, a Free, Business or included package is published straight away, as before.
- A Creator or Professional article becomes `approved` with `publishFeeCents > 0`. The author is notified: "Pay AU$X
  in Submit Article to publish it."
- Paying publishes it. If an editor picked a later date, it is scheduled for that date instead.
- The fee is locked when the article is submitted. One payment per article. If the article is sent back and approved
  again, it is not charged again.

### Advertisement life cycle

The advertiser chooses a format and an issue (the next 3 months), uploads artwork, and gives a destination link
(https only).

```
submitted → (MYHitch approves) → approved: space held 7 days → (advertiser pays) → booked
          ↘ changes_requested   ↘ rejected                   ↘ hold ran out, unpaid: "hold expired" (still payable if space is left)
                                                              ↘ paid after the hold, issue full: unallocated
advertiser may withdraw any time before paying (withdrawn)
```

Rate card (one-time, per issue) and how many fit in one issue:

| Format | Price | Per issue | | Format | Price | Per issue |
|---|---|---|---|---|---|---|
| Quarter page | AU$14.99 | 8 | | Inside back cover | AU$79.99 | 1 |
| Half page | AU$24.99 | 4 | | Back cover | AU$149.99 | 1 |
| Full page | AU$39.99 | 2 | | Front cover feature | AU$199.99 | 1 |
| Double page | AU$69.99 | 1 | | Sponsored article, 2 pages | AU$49.99 | 3 |
| Inside front cover | AU$99.99 | 1 | | Sponsored article, 3 pages | AU$69.99 | 2 |
| Homepage feature (7 days) | AU$29.99 | 4 | | Sponsored article, 4 pages (**Business plan only**) | AU$89.99 | 1 |

**No overbooking.** An approval counts against the issue's space (approved and still held, or booked). Lens refuses an
approval when the issue is full. Two approvals at the same moment cannot both take the last place (a database lock per
issue and format).

### How payments work

- Lens has no Stripe key. Payments go through the **Business Portal**, the same Stripe platform that bills the
  Lens plans.
- The Portal API used is its "platform fees" (`/api/payments/platform-intents`). The money lands in MYHitch's Portal
  Stripe balance.
- Each payment carries `metadata.purpose` (`lens_article` or `lens_ad`), `metadata.lensOrderId` and `metadata.sku`
  (`article:creator`, `article:professional`, `ad:<format>`).
- So the Portal ledger (`/api/payments/ledger/*`, admin token) can already report them, by `app = "lens"` and `kind`.
- Lens keeps one `PublicationOrder` per article or ad, with status `awaiting`, `paid`, `canceled` or `refunded`.
- **Refunds are not built yet** (see [open questions](#open-questions)).

## 1. Article approval before payment

**Today:** Lens editors approve, request changes or reject in Lens `/editorial`. NexBoard only sees articles after they
are published (`GET /api/nexboard/articles/review-queue`, `POST /api/nexboard/articles/{id}/review`).

**Proposed:** NexBoard reviews submissions before publication too, with the same rules as the Lens editorial screen.

`GET /api/nexboard/articles/approvals?status=in_review` (contract `lens_article_approvals_v1`), oldest first:

```json
{
  "contract": "lens_article_approvals_v1",
  "platform": "lens",
  "data": [
    {
      "id": "cm…",
      "title": "…",
      "summary": "…",
      "contentType": "Blog",
      "status": "in_review",
      "submittedAt": "2026-12-26T08:25:40.977Z",
      "author": { "id": "cm…", "displayName": "…", "suspended": false },
      "package": { "tier": "creator", "feeCents": 999, "magazinePages": { "from": 57, "to": 120 }, "maxPages": 2 },
      "originality": { "state": "completed", "plagiarismPercent": 3.1, "aiPercent": 12, "passed": true },
      "url": "https://dev.myhitchlens.com.au/editorial?article=cm…"
    }
  ],
  "meta": { "count": 1 }
}
```

`POST /api/nexboard/articles/{id}/approval`:

```json
{ "decision": "approve" | "request_changes" | "reject", "reasons": ["…"], "publishAt": "2027-01-05T00:00:00Z" }
```

- `reasons`: at most 10, each at most 300 characters. `request_changes` and `reject` need at least one; the author
  sees them.
- `publishAt` (optional, approve only) schedules publication for a later date.
- `approve` on a paid package → `approved`, awaiting payment, author notified. On any other package → published (or
  scheduled).
- 409 when the article is no longer `in_review` (someone already decided). Safe to repeat.

**NexBoard to build:**
- An "Articles to approve" queue showing the package, the fee and the originality result.
- A decision form.
- An "Awaiting payment" filter (approved, fee not paid yet).

## 2. Advertisement bookings

**Today:** Lens `/editorial/ads` (editor and admin accounts).

**Proposed:**

`GET /api/nexboard/ads?status=submitted` (contract `lens_ad_bookings_v1`). `status` is one of `submitted`,
`changes_requested`, `approved`, `booked`, `unallocated`, `rejected`, `withdrawn`; leave it out for all of them.

```json
{
  "contract": "lens_ad_bookings_v1",
  "platform": "lens",
  "data": [
    {
      "id": "cm…",
      "format": "quarter_page",
      "formatLabel": "Quarter page",
      "issueMonth": "2027-01",
      "brand": "…",
      "headline": "…",
      "destinationUrl": "https://…",
      "creativeUrl": "https://…",
      "notes": "…",
      "priceCents": 1499,
      "status": "submitted",
      "holdUntil": null,
      "holdExpired": false,
      "submittedAt": "2026-12-26T10:00:00Z",
      "reviewNote": null,
      "advertiser": { "id": "cm…", "displayName": "…", "plan": "business" },
      "spaceLeft": 7,
      "order": { "status": "awaiting", "amountCents": 1499, "paidAt": null }
    }
  ],
  "meta": { "count": 1 }
}
```

`POST /api/nexboard/ads/{id}/review`:

```json
{ "decision": "approve" | "request_changes" | "reject", "reasons": ["…"] }
```

- Same reason rules as articles.
- `approve` holds the space for 7 days (`holdUntil`) and tells the advertiser to pay. If the issue is full it is
  refused with **409** and a message saying so: ask the advertiser to choose another issue.
- 409 when the booking is no longer `submitted`. Safe to repeat.

**NexBoard to build:**
- An "Ads to review" queue: open the artwork and the link, see the space left in that issue, then decide.
- Views of approved (awaiting payment, with hold expiry), booked (per issue, for magazine layout), and hold-expired
  bookings.

**What reviewers check:**
- The artwork and link are suitable and safe.
- The link opens the advertiser's own site.
- Sponsored formats will be labelled as sponsored.
- `sponsored_4` is only for Business customers (Lens already refuses it for others).

## 3. Unallocated ads

An ad paid after its 7-day hold, when the issue had filled up, becomes `unallocated`. The advertiser has paid but has
no space. Today Lens only writes a server log line.

**Proposed:** `POST /api/nexboard/ads/{id}/reallocate` with `{ "issueMonth": "2027-02" }`. It moves the booking to
another bookable issue and makes it `booked` there, if that issue has space (409 otherwise). A refund endpoint follows
once the refund policy is agreed.

**NexBoard to build:** an "Unallocated ads" list with these actions: move to another issue, or refund (when it exists).

## 4. Existing review queue: new fields

NexBoard already reviews published articles and can take one down (`rejected` sends it back to the author as
`changes_requested`). For a paid article, the author has already paid by then.

**Proposed:** add to each item of `GET /api/nexboard/articles/review-queue` (additive, nothing removed):

```json
"package": { "tier": "creator", "feeCents": 999, "paid": true, "paidAt": "2026-12-26T08:25:31Z" }
```

`tier` is `free`, `creator`, `professional` or `business`. It is `null` for articles from before this change.

**NexBoard to build:** show a "Paid AU$9.99" badge, and a warning before rejecting a paid article.

Already true today:
- When the author fixes and resubmits a taken-down paid article and it is approved again, they are not charged again.

## 5. Revenue: transactions_v1

`GET /api/nexboard/transactions` lists every movement of money on Lens. It does **not** include article or ad
payments yet.

**Proposed:** one `sale` row per paid `PublicationOrder`, in the existing row shape:
- `soldVia: "stripe"`;
- `grossCents`: the amount;
- `objectType: "article"` or `"ad_booking"`, with `objectId`;
- `itemId`: the SKU (`article:creator`, `ad:full_page`, …);
- `id: "order:<orderId>"`.

Refunds become `refund` rows once refunds exist.

**NexBoard to build:** revenue by item (article packages, each ad format), next to subscriptions.

## 6. Prices

The article fees (AU$9.99, AU$19.99) and the ad rate card are fixed in Lens code today (`src/lib/publishPackages.ts`,
`src/lib/adCatalog.ts`). `GET /api/nexboard/plans` lists Lens subscription plans only.

**Proposed (phase 2):** add these one-time items to `plans_v1` and make them changeable through the existing
`POST /api/nexboard/plans/changes`, with the same rules as other price changes:
- a new price applies to new submissions and bookings only;
- a price already shown or locked is never changed.

## 7. Audit

Lens already records `ad.approve`, `ad.request_changes`, `ad.reject` and `article.approve_awaiting_payment` in the
staff audit log (`GET /api/nexboard/audit`). Decisions made through the new endpoints will be recorded as NexBoard's,
as they are today for business pages.

**Lens fix:** `targetType=ad_booking` is not accepted by the audit filter yet. Lens will add it.

## 8. Portal setting

The Portal refuses a Lens one-time charge above `payment_apps.platform_charge_max_cents` for `id = 'lens'`. The
default is 0, which refuses every charge with `fee_too_high`.

- **Dev Portal:** set to 25000 (AU$250) on 27 December 2026.
- **Production Portal:** still 0. Before launch:
  `update payment_apps set platform_charge_max_cents = 25000 where id = 'lens';` (the largest Lens price is AU$199.99).

## Switching Lens's own staff screens off

Lens's `/editorial` article approval and `/editorial/ads` stay available until NexBoard's screens are live. Lens can
then put them behind a switch, as it did for Business magazine pages (`meta.gate`). With the switch on, only NexBoard
decides.

## Open questions

1. **Refunds.** When NexBoard takes down a paid article for good, or an ad cannot be placed: full refund, partial
   refund, or credit? Who triggers it (NexBoard button, or support in the Portal)?
2. **Hold length.** 7 days for approved ads (spec section 3). Keep it, or let NexBoard set it?
3. **Who reviews ads:** the same reviewers as articles, or a separate advertising role in NexBoard?
4. **Deadlines.** Should approval of an article or ad for a given issue close at a set day before the issue goes to
   layout?

## Environments

- Lens dev: https://dev.myhitchlens.com.au (NexBoard API key: the dev `NEXBOARD_API_KEY`, header `x-api-key`).
- Every new contract follows the existing NexBoard data API conventions:
  - the `{ contract, platform, data, meta }` envelope;
  - `400` with `problems` for a bad request;
  - `409` for a decision that is too late;
  - decisions are safe to repeat.
