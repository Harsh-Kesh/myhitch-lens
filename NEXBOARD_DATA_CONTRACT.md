# NexBoard data contract (Lens)

What MYHitch Lens gives to MYHitch NexBoard. NexBoard reads Lens only through these endpoints; it never connects to Lens's database. The rules follow the platform standard `platform-data-api.md` (myhitch-platform-docs, `standards/`). The code is in `src/app/api/nexboard/`, `src/lib/nexboardApi.ts` (checks, envelope, logging) and `src/lib/nexboardLens.ts` (queries).

## Common rules

- Base path `/api/nexboard/`. The data endpoints (`ping`, `dashboard`, `magazine/*`, `plans`, `audit`, `counts`, `business-accounts`, the `GET academic/*` lists) are `GET` and read-only. The `POST` endpoints change Lens: `plans/changes`, `business-accounts/{accountId}/terms`, `categories`, the article review endpoints, `academic/requests/{id}/decision`, `academic/institutions/{id}` and its `invoices`, and the Exchange Hub review.
- Header `x-api-key` must equal the environment variable `NEXBOARD_API_KEY` (compared in constant time). Missing or wrong key: `401 {"error":"Unauthorized"}`. Variable not set on Lens: `501 {"error":"..."}`. The key is checked before anything else, including parameter checks.
- Wrong keys are limited: after 20 wrong keys from one address in 15 minutes, every call from that address gets `429 {"error":"..."}` with a `Retry-After` header (seconds) until the 15 minutes are up, and Lens logs it once. A right key clears the count.
- Success body: `{ "contract": "<name>_v1", "asOf": "<ISO time>", "data": ..., "meta"?: {...}, "range"?: {...} }`. `range` is present when the call takes dates and echoes them.
- Error body: `{ "error": "<short sentence>" }` with `400` (bad parameters), `401`, `429`, `501`, or `500` (a fault: a generic sentence, the real error is only in Lens's server log; never a half answer).
- Every response carries `cache-control: no-store`.
- Calendar days are `YYYY-MM-DD` in Australia/Sydney. Timestamps are ISO 8601 UTC (`...Z`). Lens stores times as UTC without a zone.
- Money is AUD in dollars (decimal numbers, not cents). Lens's ledger has a currency column; its rows are summed as stored, with no conversion.
- No personal data in the data endpoints above: no emails, passwords, tax or payment details, bios, or text a reader wrote. Writer display names and country are public profile fields and are returned. The exception is Lens Academic administration: `GET academic/requests` returns the request contact's name, email and phone, and the `academic/institutions` endpoints return `owners[].email`, because NexBoard's reviewers contact these people.
- Logging: one JSON line per call on Lens's server log: `{"nexboard_call":"lens","at","endpoint","outcome","status","ms","ip"}`. `outcome` is `ok`, `refused` (401, 429, 501) or `error` (400, 500). The DOI route's `501` ("Crossref not set up") is logged as `refused` too. `ip` is the first `x-forwarded-for` address. No keys, bodies or parameters are logged. A failed log write never fails the call.
- Versioning: the `contract` value names the exact shape. Adding a field is not breaking; renaming or removing one is, and ships as `_v2`.
- The article review endpoints (`articles/review-queue`, `POST articles/:id/review`, `POST articles/:id/originality-check`) are older and not part of these contracts. They use the same key. `articles/review-queue` answers `{ data, meta: { count, capped, nextCursor } }`: newest published first, at most 1000 rows (or `limit`, 1 to 1000); when `capped` is true, call again with `cursor` set to `nextCursor` for the next page. Each row also has `format`, `template`, `templateVersion` and `language`.

Date parameters must be real days (`2026-02-30` is refused), `to >= from`, and each range at most 4000 days counting both ends (raised from 400 for NexBoard's "All time", NexBoard plan 13zr). `counts` is the exception: at most 400 days apart (its own section).

## `GET ping`

Health check, after the key check. Contract `ping_v1`.

```json
{ "contract": "ping_v1", "platform": "lens", "asOf": "2026-11-26T01:02:03.000Z", "data": { "ok": true } }
```

## `GET dashboard`

Everything on NexBoard's Lens dashboard pages. Contract `lens_dashboard_v1`.

Parameters (all required): `from`, `to` (the period shown, both days included), `prevFrom`, `prevTo` (the period before it, used for comparison). The two ranges may be any length up to 4000 days; NexBoard sends two ranges of equal length.

Response: `range: { from, to, prevFrom, prevTo }` and `data` with exactly these keys.

| Key | Type | Meaning |
|---|---|---|
| `days` | array of day rows | One row per Sydney day from `prevFrom` to `to`, oldest first, so `prevDays + days` rows. Days with no activity are present with zeros. |
| `readers` | `{ cur: int, prev: int }` | Distinct signed-in readers who viewed an article in `from..to` (`cur`) and in `prevFrom..prevTo` (`prev`). A reader counts once over the whole range, so it is not the sum of the day rows. |
| `articles` | array of article rows | Every article, whatever its status. |
| `writers` | array of writer rows | Every user who has written at least one article. |
| `subscriptions` | array of subscription rows | Every paid subscription (plan not `free`, with a billing interval). |
| `reviews` | array of review rows | The newest originality check of each article that has one. |
| `deals` | array of deal rows | Every Exchange Hub opportunity. |
| `people` | object | Whole-platform counts (see below). |
| `attention` | object | Open items for the Lens team (see below). |
| `categories` | array of string | Lens's category names, A to Z. |

Day row: `day` (string, `YYYY-MM-DD` Sydney), `views` (int, article views), `readers` (int, distinct signed-in users who viewed that day), `likes`, `comments`, `bookmarks`, `shares` (events of kind `share`), `follows`, `signups` (new users), `published` (articles published, by `publishedAt`, status `published` only), all int; `fees` (number, AUD, the platform's cut recorded on ledger entries that day), `authorEarnings` (number, AUD, ledger `net` that day). Ledger entries of type `payout`, `fee`, `boost` and `refund` are left out of `fees` and `authorEarnings`.

Article row: `id`, `slug`, `title`, `format` (`magazine` or `standalone`), `template` (string or null), `templateVersion` (int or null; null with a template means version 1), `language` (code), `category` (name), `contentType` (`Blog`, `News`, `Report` or `Research Paper`), `status` (`draft`, `in_review`, `changes_requested`, `approved`, `scheduled`, `pending_exchange`, `published`, `rejected`, `archived`), `authorId` (strings); `premium` (bool), `featured` (bool, an editor's lead pick for the magazine); `views`, `likes`, `shares` (int, all-time counters); `createdAt` (ISO), `submittedAt` (ISO or null), `publishedAt` (ISO or null); `win: { cur: int, prev: int }` (views of this article in `from..to` and in `prevFrom..prevTo`).

Writer row: `id`, `name` (display name), `country` (string or null: as the writer chose it in Lens, a short list or `Other`), `tier` (`bronze`, `silver`, `gold`; `bronze` when the writer has no rank), `verified` (bool), `joined` (ISO).

Subscription row: `plan` (`creator`, `professional`, `business`), `interval` (`month`, `year`), `status` (`active`, `past_due`, `canceled`, `incomplete`), `cancelling` (bool, set to end at the period end), `extraSeats` (int, company seats beyond the plan).

Review row: `articleId`, `state` (`pending`, `completed`, `error`), `passed` (bool or null, overall), `plagiarismPassed` (bool or null), `aiPassed` (bool or null), `createdAt` (ISO).

Deal row: `id`, `articleId`, `type` (`sponsorship`, `advertising`, `bidding`, `partnership`, `collaboration`, `other`), `status` (`open`, `in_negotiation`, `agreement_pending`, `awaiting_approval`, `approved`, `published`, `rejected`, `cancelled`), `expected` (number or null, AUD, the writer's expected value), `agreed` (number or null, AUD), `brand` (string or null, the agreed brand name), `createdAt` (ISO).

`people`: `total` (all users), `readers` (users with role `reader`), `authors` (distinct users with at least one article), `companies` (organisations), all int.

`attention`: `openAppeals` (disputes `open` or `under_review`, or with a pending appeal), `openFlags` (moderation flags not resolved), `suspended` (suspended users), all int.

Limits: `articles`, `writers`, `deals`, `reviews`, `subscriptions` are whole small collections, not paged and not capped. If Lens grows to where this is heavy, a `_v2` with paging replaces it.

## `GET magazine/articles`

The articles a magazine issue can hold. Contract `lens_magazine_articles_v1`.

Parameters: `from`, `to` (required, days included, in UTC as Lens counts its months); `also` (optional, comma-separated article ids, at most 100, default none).

Returns every article with status `published` and `publishedAt` on a day in `from..to`, plus every article named in `also` whatever its status or date (ids that do not exist are ignored). Standalone articles (format `standalone`, the Independent Article Exchange) are never returned, not even when named in `also`: they don't go in the magazine. NexBoard decides eligibility; this endpoint does not filter by lane. `range: { from, to }`.

`data` is an array of rows, ordered by `publishedAt` oldest first (null last), then `id`:

| Field | Type | Meaning |
|---|---|---|
| `id`, `slug`, `title` | string | |
| `summary` | string or null | |
| `content` | string or null | The article body as Lens stores it (a JSON document string). |
| `category` | string | Category name. |
| `author` | string | Writer's display name. |
| `plan` | string or null | The writer's Lens plan (`creator`, `professional`, `business`) when their subscription is `active` or `trialing`; null otherwise (treat as free). |
| `status` | string | Article status. |
| `lane` | string | `public`, `panel` or `hybrid`. |
| `publishedAt` | ISO or null | |
| `featured` | int or null | Editor pick slot (1 to 3), null when not featured. |
| `exBrand`, `exValue`, `exAt` | string / number / ISO, each or null | The published Exchange Hub deal with a brand for this article (highest agreed value if several): brand name, agreed value in AUD, resolved time. |
| `bpCreative`, `bpAt` | object / ISO, each or null | The live branding placement (newest `liveFrom`, not past `liveUntil`): its creative object (for example `{ "brandName": "...", "amount": 250 }`) and when it went live. |

`meta: { total: int, capped: boolean }`. At most 500 rows are returned. `total` is the full number that match; `capped` is true when `total` is above 500, and the rows are the first 500 in the order above (an `also` article late in that order can be cut). Split the dates to get the rest.

## `GET magazine/bodies`

The full text of chosen articles. Contract `lens_magazine_bodies_v1`.

Parameter: `ids` (required, comma-separated article ids, 1 to 100 after removing blanks and repeats; each id at most 100 characters), else `400`.

`data`: array of `{ id: string, content: string | null }`, ordered by `id`. Unknown ids are left out. No `meta` and no `range`.

## `GET plans` (contract `plans_v1`)

NexBoard's Commercial section reads Lens's plans here (NexBoard plans 13zz14, 13zz18 and 13zz40). The answer follows the
standard's "Plans, prices and fees" and keeps the older fields NexBoard's first Lens reader uses, so both readers work.
The whole catalogue, no pages (hard cap 500 items). The body also has `platform: "lens"`. `meta: { total, stripeChecked }`.

`data`:

| Field | Meaning |
|---|---|
| `platform`, `platformName` | `lens`, `MYHitch Lens`. |
| `catalogueVersion` | A hash of every item as Lens holds it. Changes whenever an item changes (a NexBoard change, or a price changed in Lens's code). Stripe's live readings and promotion codes are left out of it: Lens does not hold them. |
| `changedAt` | When NexBoard's last change was applied, or null. |
| `items[]` | Every plan, add-on and commission (below). |
| `promoCodes[]` | Lens's active Stripe promotion codes (checkout allows them): `code`, `description` (the coupon's name), `appliesTo[]` (item ids; every paid Lens plan when the coupon is not limited to products), `percentOffBp`, `amountOffCents`, `validFrom`, `validUntil`, `maxRedemptions`, `active`. Empty when Lens can't read Stripe (no key, or plans billed through the Portal). |
| `switchable` | Item id to the fields `POST plans/changes` can change: the Lens Academic plans take `name`, `description`, `features`, `basis`, `amountCents`, `interval`, `status` and `limits.members`, `limits.departments`, `limits.submissionsPerMonth`, `limits.scansPerMonth`, `limits.months`, `limits.analyticsExport`, `limits.profilePage`, `limits.support`. Every other item: none. |
| `version` | Older: how many changes NexBoard has applied. |
| `fees[]` | Older: `{ id, name, amountCents, interval, currency, changeable }` for the extra seat. |

Each item has the standard's fields: `id`, `kind`, `name`, `description`, `country` (`AU`), `currency` (`AUD`),
`basis`, `interval`, `amountCents`, `rateBp`, `unit`, `minCents`, `maxCents` (null), `tax` (`gst_included`: Lens adds no
tax at checkout), `trialDays` (0), `features[]`, `limits`, `effectiveFrom`, `status` (`active` or `legacy`), `termsUrl`
(null), `soldVia[]`, `storeProductIds[]` (empty), `stripe`. And the older ones: `group`, `charge`, `gstIncluded` (null),
`retired`, `stripePriceId`, `changeable`.

| Items | Ids | Notes |
|---|---|---|
| Lens Academic plans | `academic:pilot`, `academic:department`, `academic:institution`, `academic:consortium` | `group` `lens_academic`, `changeable: true`. From `AcademicPlanSetting`. `basis` `free`, `period` or `quote`; `limits` `{ members, departments, submissionsPerMonth, scansPerMonth, months, analyticsExport, profilePage, support }`; `features` are the limits as `Label: value` lines; `months` (older); `effectiveFrom` the row's last change; `stripe` null (invoiced, no Stripe Price). |
| Lens plans | `lens:free`, `lens:creator`, `lens:professional`, `lens:business` (monthly), `lens:creator_year`, `lens:professional_year`, `lens:business_year` | `group` `lens`, `changeable: false` with `notChangeableBecause`. Prices from `src/lib/plans.ts`; `features` the plan's highlights; `limits` `{ monthlySubmissions, exchangeListings, maxPagesPerArticle, includedSeats }`; the monthly item keeps the older `yearlyCents`. `stripe` is `{ priceId, productId, amountCents, active, matches }` read live by lookup key (`lens_<plan>_<interval>`), null when Lens can't read Stripe. |
| Extra seat | `lens:extra_seat`, `lens:extra_seat_year` | `kind` `add_on`, `unit` `user`, Stripe lookup keys `lens_business_extra_seat_month` / `_year`. |
| Exchange Hub commission | `lens:sponsorship_commission` | `kind` `commission`, `basis` `percent`, `rateBp` from `PLATFORM_FEES.sponsorship` (2000), `unit` `sponsorship`. |

Ids keep the `academic:` and `lens:` prefixes NexBoard already stores (the standard asks for lower case, digits and `_`
only); changing them would break NexBoard's saved references.

## `POST plans/changes` (contract `plan_change_v1`; older body: `plans_change_v1`)

NexBoard sends a change once its Finance, Legal and Director review approved it. Two bodies are taken.

**The standard's** (NexBoard plan 13zz40):

```json
{ "changeId": "chg_123", "itemId": "academic:department", "action": "update",
  "changes": { "basis": "period", "amountCents": 450000, "interval": "year" },
  "effectiveFrom": "2027-01-01T00:00:00Z", "existingCustomers": "keep" }
```

- `action` `update` (default), `add` or `retire`; `changes` uses `plans_v1` field names, `limits.<name>` for a limit.
- `effectiveFrom` later than now: the change waits (`status: "scheduled"`) and is applied the first time Lens reads its
  academic plans after that time (within 30 seconds of any page or call that uses them). Left out: applied now.
- `existingCustomers` `keep` (default) or `move_at_renewal`: `affectedCustomers` is then the number of institutions on
  the plan, and `manualSteps` says to tell them (institutions are invoiced, so nothing moves by itself).
- Answer `data`: `changeId`, `itemId`, `action`, `effectiveFrom`, `existingCustomers`, `status` (`applied`,
  `scheduled` or `refused`), `appliedAt`, `catalogueVersion`, `refusal` (`{ code, reason }` or null),
  `affectedCustomers`, `manualSteps[]`.
- A refusal is a `200` with `status: "refused"`: `unknown_item`; `needs_development` for every `lens:` item (prices
  are Stripe Prices chosen by lookup key in Lens's code) and for `add`; `not_switchable` / `unknown_field` /
  `invalid_value` for an academic plan. Refusals are not stored: sending one again gives the same answer.
- The same `changeId` again returns the same answer and changes nothing; with different details it is a `400`. `400`
  also for a body that is not a change.

**NexBoard's older Lens body** (plan 13zz18), told apart by `kind` (and no `action`/`changes`), is answered exactly as
before:

```json
{ "changeId": "chg_123", "itemId": "academic:department", "kind": "price",
  "proposed": { "basis": "period", "amountCents": 450000, "interval": "year" } }
```

- `kind`: `price`, `rename`, `describe`, `features` or `retire`. `add` and `lens:` items are refused with a `400`
  `{ error, problems }`. The same `changeId` twice applies once (`repeated: true`). `"check": true` only checks.
- Answer: contract `plans_change_v1`, `data: { version, repeated }`.

## `GET plans/changes/{changeId}` (contract `plan_change_v1`)

What happened to one change, with the same `data` as above (a scheduled change that has come due is applied first).
Changes sent with the older body are answered in the same shape. `404` when Lens does not know the change (refusals are
not kept).

`POST academic/institutions/{id}/invoices` now takes no `amountCents` when the institution's plan has a price: the plan's
price and currency are used.

## Legal documents (NexBoard plan 13zz16; standard "Legal documents and legal matters")

### `POST legal/documents` (contract `legal_document_v1`)

Body as the standard says: `sendId`, `documentId` (UUID), `type`, `group`, `platform`, `version`, `title`, `country`,
`language`, `effectiveFrom`, `body` (Markdown), `sha256`, `summaryOfChanges`, `acceptance`, `noticeDays`, `approvedAt`.
Kept in `LegalDocumentVersion`, every version for good, never changed. `data`: `sendId`, `documentId`, `version`,
`status`, `pageUrl`, `refusal`.

- `status`: `live` (the highest version that has started), `scheduled` (a later one, live from its `effectiveFrom`),
  `stored` (an older version, or a document Lens does not show), or `refused`.
- Lens shows documents for platform `lens` and the group's (`group: true` or platform `group`), country `AU`, language
  `en`. Any other is stored and listed, never shown. No `platform` and no `group`: taken as `lens`.
- Where each is shown (`pageUrl`, from `AUTH_URL`): `terms_of_use` at `/terms`, `privacy_policy` at `/privacy`, every
  other type at `/legal/<type>`. Lens's own version of a type is shown before the group's. Each page shows the version
  and effective date and renders the Markdown with raw HTML, images and non-web links switched off. Until a type is
  live, `/terms` and `/privacy` link to `NEXT_PUBLIC_TERMS_URL` / `NEXT_PUBLIC_PRIVACY_URL`.
- `creator_agreement` is also what an author accepts when submitting an article (it replaces the typed draft in
  `src/lib/authorTerms.ts` while live).
- Refusals (`200`, `status: "refused"`): `hash_mismatch`, `version_exists` (same `documentId` and `version`, different
  `sha256`), `invalid_body`, `unknown_country`, `unknown_language`. `400` for a body that is not a document, or a
  `sendId` used before for another document. The same `sendId` again changes nothing.

Not built: the notice to existing users `noticeDays` before a change (Lens has no notice sender for this yet).

### `GET legal/documents` (contract `legal_documents_v1`)

`data.documents[]`: `documentId`, `platform`, `type`, `title`, `country`, `language`, `versions[]` (`{ version, sha256,
effectiveFrom, receivedAt }`), `liveVersion`, `liveSha256`, `scheduledVersion`, `pageUrl`. `data.handTyped[]` (`{ path,
title }`): `/terms` and `/privacy` (until NexBoard's version is live they link to MYHitch's main site) and `/submit` (the
typed Author Content Terms, until a `creator_agreement` is live). `meta.total`. Hard cap 500 documents.

### `GET legal/acceptances` (contract `legal_acceptances_v1`)

`data.items[]`: `documentId`, `version`, `accountsInScope`, `accepted`, `pending`, `lastAcceptedAt`, for every version
shown on Lens that has started and needs accepting (`acceptance` not `none`). `pending` is counted for the live version
only: accounts created since it started (`new_users`) or every account (`everyone_at_next_sign_in`) that has not accepted
it; for a document accepted on submission, only accounts with an article. Counts only, never who.

Where acceptances are recorded (`LegalAcceptance`: account id, `documentId`, `version`, `sha256`, time, `place`; never
deleted, no email):

- `submission`: the author's acceptance on the submit screen, of the live `creator_agreement`, or of the typed draft
  (kept as `documentId` `typed:author_terms:<version>`, `version` 0, and not reported to NexBoard). Also still kept with
  the article (`aiScores.legalAcceptance`).
- `checkout`: going on to payment for a Lens plan (pricing page, author dashboard) accepts every live document that needs
  accepting other than those accepted on submission; the line under the buttons says so.
- Not asked at `sign_in` or `sign_up`: signing in to Lens goes through the MYHitch portal, which Lens does not control.
  An `everyone_at_next_sign_in` document is asked again at the next checkout.

## Legal matters

### `GET legal/matters` (contract `legal_matters_v1`)

Query `status` (`open` default, or `all`: also those closed in the last 90 days), `since`, `limit` (1 to 500, default
100), `offset`. `data.items[]` and `meta: { total, limit, offset }`. Read from what Lens already keeps:

| `matterId` | `kind` | From | Open while | `actions` (open only) |
|---|---|---|---|---|
| `copyright:<ticket id>` | `copyright_claim` | A copyright report on an article (`DisputeTicket`, reason `copyright`) | the ticket is `open` or `under_review` | `remove_content` (the takedown an editor would make: article unpublished, author struck, notified), `reject` (dismissed) |
| `counter:<ticket id>` | `counter_notice` | The author's appeal against that takedown | the appeal is `pending` | `restore_content` (article put back, strike removed), `reject` (takedown stands) |
| `comment:<comment id>` | `complaint` | Readers' reports on a comment (`ModerationFlag`) | a report is unresolved | `remove_content` (comment deleted), `reject` (reports dismissed) |

Each item: `matterId`, `kind`, `status` (`open` or `closed`), `openedAt`, `updatedAt` (the last of: opened, the last
report, an editor's decision in the staff audit log, a NexBoard decision), `dueAt` and `dueReason` (null), `risk`
(`medium`; comment reports `low`), `summary` (a fixed sentence, no personal details), `subject` (`{ type: "article", id }`,
or `{ type: "other", id: <comment id> }`), `actions`, `decisionId`. Editorial appeals (plagiarism flag, category,
editorial call) are not legal matters and stay with Lens's editors.

### `GET legal/matters/{matterId}` (contract `legal_matter_v1`)

The list item plus `parties[]` (`{ role, name, accountId }`: the claimant and the author, or the comment's writer),
`statements[]` (`{ at, role, text }`: the claim, the author's counter-notice, the comment and what each report said; who
reported a comment is not passed on), `evidence[]` (empty: Lens keeps no files for these), `history[]` (`{ at, step }`,
from the staff audit log), `amountCents` and `currency` (null). The one endpoint with personal details. `404` when
unknown.

### `POST legal/matters/{matterId}/decision` (contract `legal_decision_v1`)

Body `decisionId`, `action`, `amountCents`, `reasons`, `messageToParties`, `decidedAt`. Kept in `LegalMatterDecision`.
`data`: `decisionId`, `matterId`, `action`, `status` (`carried_out` or `refused`), `carriedOutAt`, `matterStatus`,
`refusal` (`action_not_allowed`, `matter_closed`), `manualSteps` (empty). A carried out decision closes the matter.
`messageToParties` goes to the people involved as a Lens notification (and its email). Every decision, refused or not,
is written to the staff audit log as "MYHitch Legal decision (NexBoard)" with the action and reasons, so Lens's editors
and admins see it on Trust & Safety > Staff activity. The same `decisionId` again returns the same answer; sent for
another matter or action it is a `400`. `404` when the matter is unknown.

## Revenue (standard "Revenue: transactions and subscriptions")

All AUD cents. `data` is the array of rows (as NexBoard's ledger reader expects) and `meta: { total, limit, offset,
since }`. `limit` 1 to 500 (default 100), `offset`, `since` an ISO time (rows with `recordedAt` at or after it).

### `GET transactions` (contract `transactions_v1`)

Every field of the standard: `id`, `kind`, `originalId`, `occurredAt`, `recordedAt`, `country` (`AU`), `currency`,
`soldVia` (`stripe`), `grossCents`, `feeCents`, `taxCents`, `thirdPartyCents`, `processingCents`, `processingPaidBy`,
`itemId`, `amountCents`, `rateBp`, `subscriptionId`, `objectType`, `objectId`. Oldest first by `recordedAt`, then `id`.
`grossCents = feeCents + taxCents + thirdPartyCents` on every row.

| `id` | What | Money |
|---|---|---|
| `ledger:<id>` | An Exchange Hub sponsorship or an ownership sale (`RevenueLedger` `sponsorship` / `report_sale`) | `feeCents` MYHitch's commission (`feeApplied`), `thirdPartyCents` the author's share, `rateBp` the commission rate; `itemId` `lens:sponsorship_commission` for a sponsorship. `objectType` `article`. |
| `invoice:<id>` | A paid Lens Academic invoice (`InstitutionInvoice`, `status` `paid`) | All of it is `feeCents`; `itemId` `academic:<plan>` (the institution's plan now: an invoice does not record its plan). `objectType` `institution`. |
| `subscription-payment:<id>` | A paid Lens plan invoice (`SubscriptionPayment`, written by the billing webhook on `invoice.paid`) | `taxCents` Stripe's tax on the invoice (0 unless Stripe Tax is on), the rest `feeCents`; `itemId` the plan, `subscriptionId` and `objectId` Lens's subscription id. The id is a hash, never Stripe's invoice id. |

Known gaps: Lens records no payment company charges (`processingCents` 0, `processingPaidBy` `myhitch`), no tax outside
Stripe's invoice tax, and no refunds or chargebacks (none are recorded anywhere in Lens today), so every row is a `sale`.
Plans billed through the MYHitch Business Portal (`SUBSCRIPTIONS_VIA_PORTAL=true`) are paid to the Portal's Stripe
account and send Lens no paid invoice, so they have no `subscription-payment` rows.

### `GET subscriptions` (contract `subscriptions_v1`)

Every Lens plan subscription that was ever paid (`Subscription`, one row per account, updated in place), ordered by
`id`: `id`, `accountId` (Lens's user id), `itemId` (`lens:<plan>` or `lens:<plan>_year`), `status` (`active`,
`past_due`, `cancelling` when it ends at `currentPeriodEnd`, `ended`), `amountCents` (the catalogue price with Business
extra seats; promotions are not recorded), `currency`, `interval`, `startedAt` (its last `started` event, else the row's
last change), `currentPeriodEnd`, `endedAt`, `country` (`AU`), `soldVia` (`stripe`). An ended subscription's row has
gone back to Free, so its plan is read from its history. A row that never got past checkout is left out. The same
account subscribing again keeps the same `id` (a new `started` event).

### `GET subscriptions/events` (contract `subscription_events_v1`)

`id`, `subscriptionId`, `event`, `itemId`, `previousItemId`, `amountCents` (the plan's catalogue price), `currency`,
`occurredAt`, `recordedAt`, oldest first by `recordedAt`. Written only by the database trigger `Subscription_history` on
`Subscription` (migration `20261226000000_nexboard_standard`):

- `started`: the row becomes paid (plan not `free`, status `active` or `past_due`); `ended`: a paid row becomes
  canceled, incomplete or Free (the event carries the plan it ended on);
- `upgraded` / `downgraded`: the plan changes (a higher plan, or the same plan moved to yearly, is an upgrade);
- `renewed`: `currentPeriodEnd` moves later on an active row with the same plan and interval;
- `payment_failed` / `payment_recovered`: `active` to `past_due` and back;
- `cancel_requested`: `cancelAtPeriodEnd` turns on.

The migration adds a `started` event for every subscription paid when it runs, dated by the row's last change (Lens kept
no start date).

## `GET counts` (contract `counts_v1`; standard "Accounts and sign-ups", NexBoard plan 13zz41)

Accounts opened per Sydney day, for NexBoard's sales targets. Counts only, never an account id, name or email.

`?from&to` (`YYYY-MM-DD`, both included, at most 400 days apart; both or neither). Without them, the 30 days ending
today in Sydney. A bad date, only one of the two, or a longer range is a `400`. `range` echoes the days used.

```json
{ "contract": "counts_v1", "platform": "lens", "asOf": "2026-12-16T01:02:03.000Z",
  "data": [{ "day": "2026-12-01", "country": "AU", "measure": "end_users", "n": 3 }],
  "meta": { "measures": ["end_users", "business_accounts"] }, "range": { "from": "2026-11-17", "to": "2026-12-16" } }
```

`data` is one row per `day`, `measure` and `country` whose `n` is above zero, ordered by `day`, `measure`, `country`
(null last). `day` is the Sydney day of the row's `createdAt`.

| `measure` | Counts | `country` |
|---|---|---|
| `end_users` | Every person's Lens account (`User`), except Lens staff (role `editor` or `admin`) and test and staff emails (below). Lens has no reader mode: every new account is an author, so readers and writers are one kind of personal account. A company's login and its members are people too and count here. | The profile's country (`Profile.country`, a name from the profile form) as ISO code: `AU`, `NZ`, `GB`, `US`, `CA`, `SG`; null when `Other`. It is the person's current choice, not where they signed up. With no profile country: `AU` when the profile has an ABN, or when the person's Lens Academic request gave a phone starting `+61`. Otherwise null: never from an IP address, never a default. |
| `business_accounts` | Companies (`Organization`, made when a MYHitch Business Portal business joins Lens) and Lens Academic institutions (`Institution`, made when NexBoard approves an access request, whatever their status since). | Institution: its country (`AU`). Company: `AU` when it has an ABN, else null. |

Deleted accounts still count on the day they were opened (Lens keeps the scrubbed row; its scrubbed email is not
checked). Test and staff accounts are left out by their lower-cased email (`TEST_OR_STAFF_EMAIL` in
`src/lib/nexboardLens.ts`): a domain of `example.com`, `example.net`, `example.org`, `test.com`, `mailinator.com`,
`yopmail.com` or `myhitch.com.au` (MYHitch staff); a domain ending in `.test`, `.example`, `.invalid` or `.localhost`;
or `+test` in the part before `@`. Lens has no test flag on accounts. `verified_users` and `app_downloads` are the hub's measures; Lens does not report them.

## Business accounts and their own terms (standard "Business accounts and their own terms", NexBoard plan 13zz66)

A business on Lens is a **company** (`Organization`, made when a MYHitch Business Portal business joins Lens) or a
**Lens Academic institution** (`Institution`). Test and staff accounts are left out by their owner's email (the
`counts_v1` rule above) and owners who are Lens staff. Code: `src/lib/businessTerms.ts` (loading and billing) and
`src/lib/businessTermsRules.ts` (the rules, tested in `businessTermsRules.test.ts`).

`accountId`: a company is named by its **owner's Lens user id**, because the owner's account holds and pays the
company's Lens plan, and that is the id `subscriptions_v1.accountId` uses. A company with no owner yet is named by its
`Organization` id (it pays nothing). An institution is named by its `Institution` id (it is invoiced by Lens; the
same id is `objectId` on its `transactions_v1` invoice rows).

### `GET business-accounts` (contract `business_accounts_v1`)

`?limit&offset` as in the common rules, ordered by `accountId`; `meta.total` is the full count and
`meta.termsSupported` is `{ "fee": true, "subscription": true }`.

| Field | On Lens |
|---|---|
| `accountId` | As above. |
| `portalUserId` | The owner's MYHitch sign-in id (`PlatformIdentity.myhitchId`, the Auth0 `sub` Lens bills through the Portal with), or null when the owner never signed in through MYHitch. |
| `emailHash` | SHA-256 hex of the owner's email, lower-cased and trimmed (for an institution, its first owner's). Null for a deleted owner. |
| `name` | The company's or institution's name. `legalName` is always null: Lens keeps one name. |
| `abn` | A company's ABN as 11 digits, or null. Institutions: null. |
| `country` | Company: `AU` with an ABN, else null. Institution: its country as an ISO code (`AU`, `NZ`, `GB`, `US`, `CA`, `SG`), else null. |
| `status` | Company: `active`; `pending` with no owner; `suspended` when the owner is suspended; `closed` when the owner deleted their account. Institution: `pending` (waiting for its owner), `active`, `suspended`, `closed` (revoked). |
| `subscriptions[]` | Company: the owner's Lens plan when not ended, as in `subscriptions_v1` (`listAmountCents` its price with Business extra seats; `amountCents` after the company's terms; `renewsAt` its `currentPeriodEnd`). Institution on a paid academic plan: one entry with `subscriptionId: null` (it is invoiced, not a `subscriptions_v1` subscription), `itemId` `academic:<plan>`, `listAmountCents` the plan's price (or the price it keeps until a moved price applies), `renewsAt` its `planEndsAt`. |
| `fees[]` | Company: `lens:sponsorship_commission` (percent, the catalogue's 20% as `listRateBp: 2000`; `rateBp` its own rate when its terms set one). Institution: none (Lens takes no fee on its sales). |
| `terms` | The terms in effect now, or null. |

### `POST business-accounts/{accountId}/terms` (contract `account_terms_v1`)

Body and answer as in the standard. Stored in `BusinessTerms` (migration `20261228000000_business_terms`), refusals
too, so the same `termsId` always gets the same answer; the same `termsId` with different details is a `400`, as is a
body without a `termsId`. Every other wrong value is a `200` refusal:

- `unknown_account`: no such business (or a test or staff account).
- `invalid_value`: a fee that is not `{ rateBp: 0..10000 }`, `{ amountCents }` or `{ reset: true }`; a
  `subscriptionAdjustBp` that is not a whole number from -10000 to 10000; a time that is not ISO; an `effectiveUntil`
  not after `effectiveFrom` and now; neither a fee nor a `subscriptionAdjustBp`.
- `not_supported`: a per-unit fee (`amountCents`: Lens's only fee is a percentage); any fee for an institution; terms
  the Business Portal refused (when plans are billed through it).

Each stored row holds the business's full terms from its `effectiveFrom`: a part left out is carried over from the
terms in effect then. The newest row that has started is in effect until its `effectiveUntil`, after which the
business is back on the catalogue. `status` is `scheduled` until the terms start and billing has them, then `applied`
(`appliedAt`). The jobs worker (`scheduledPublishing.ts`, every minute) applies terms that start or end later.

How Lens applies them:

- **Fee.** When an editor approves an Exchange Hub sponsorship, the fee is the company's own `rateBp` if its terms are
  in effect, else 20%. The article's company is its `orgId`, or for older company articles its author's company.
  `RevenueLedger.feeApplied` keeps the fee taken, so `transactions_v1.rateBp` shows it, and the ledger's `meta` names
  the `termsId`. Past sales are unchanged.
- **Company plan, Lens's own Stripe.** A discount is a Stripe coupon (`percent_off`, `duration: forever`, id
  `lens-terms-<hash>`) on the owner's subscription, keeping any other discount; an increase is a Stripe Price on the
  plan's product at list x (1 + adjustBp/10000), rounded to the cent, swapped in with `proration_behavior: none`. Either
  way the next renewal is the first one charged. At `effectiveUntil`, or terms that set 0, the coupon is removed or the
  list Price swapped back. A plan bought while terms are in effect gets them within a minute. Business extra seats
  keep their list price under an increase (a discount coupon covers them).
- **Company plan, through the Portal** (`SUBSCRIPTIONS_VIA_PORTAL=true`): Lens calls the Portal's
  `POST /api/billing/subscriptions/adjust` with `{ termsId, auth0UserId, planKey: null, adjustBp, effectiveFrom,
  effectiveUntil }` once the owner has a live plan; the Portal applies its own schedule. Retried every minute until the
  Portal answers.
- **Institution.** An invoice NexBoard raises at the plan's price (`POST academic/institutions/{id}/invoices` without
  `amountCents`) is the price after the institution's terms in effect then.
- **`notice: true`**: the company's owner, or the institution's owners and admins, are emailed the new terms through
  the email outbox, and `noticeSentAt` is recorded. Without email set up the notice is logged, recorded, and
  `manualSteps` asks a person to tell the business.

### `GET business-accounts/{accountId}/terms/{termsId}` (contract `account_terms_v1`)

The same `data` as the `POST` answered, with its current `status`. `404` when Lens does not know the terms for this
account.

## Lens Business magazine pages (NexBoard plan 13zz71)

With `NEXBOARD_BUSINESS_GATE=on`, the pages a Lens Business company sends for the monthly Business magazine wait as
`submitted` until NexBoard decides. Lens's editors no longer approve them; they still release the issue on
/magazine/business. One entry is one company's pages (up to 4) in one issue.

### `GET business-pages` (contract `lens_business_pages_v1`)

`?status=submitted|changes_requested|approved` narrows the list; without it every page a company has sent is listed
(never drafts). Newest first, at most 500. `meta.gate` says whether the switch is on. Each entry:

- `id`, `status`, `fingerprint` (SHA-256 of the stored design), `submittedAt`, `reviewedAt`, `updatedAt`, `reviewNote`
- `company`: `id`, `name`, `onBusiness` (the company's owner still holds Lens Business)
- `issue`: `month` ("YYYY-MM"), `label`, `released`
- `pages[]`: `number`, `blocks`, `words`, `text` (the words readers see, at most 6,000 characters), `images`, `links`
  (web addresses on the page), `sampleTextLeft` (fields still holding a template's sample words)

### `POST business-pages/{id}/review`

Body `{ "status": "approved" | "rejected", "reasons": ["..."], "fingerprint": "..." }`: at most 10 reasons of at most
300 characters; a rejection needs at least one. Rejected pages go back to the company as "changes requested" with the
reasons, and the company's owner and editors are told in Lens. Answers `{ ok, id, status, notified }`; repeating the
decision the pages already have answers 200 with `notified: false`. 404 when there is no such page. 409 when the issue
is released, the company took the pages back to edit, the design changed since `fingerprint`, or (approving) the
company is no longer on Lens Business.

### Read-only view: `/business-preview/{id}?exp={unix seconds}&sig={hex}`

`sig` is HMAC-SHA256 of `business-page:{id}:{exp}` with `NEXBOARD_API_KEY`; the link works until `exp`, at most a day
ahead. It shows the pages as readers will see them, and is never indexed.

## Articles before publication, and advertisements (NexBoard plan 13zz74)

With `NEXBOARD_PUBLISHING_GATE=on`, submitted articles and advertisement bookings are decided only by NexBoard; Lens's
`/editorial` and `/editorial/ads` show them but no longer decide. The rules are the same on both sides
(`src/lib/editorialDecisions.ts`). `meta.gate` in both lists says whether the switch is on. Lists hold at most 200
entries; `meta.total` counts them all.

### `GET articles/approvals` (contract `lens_article_approvals_v1`)

`?status=in_review` (the default) or `awaiting_payment` (approved, its author has not paid yet). Oldest first. A
company's own articles are not listed: the company reviews those. Each entry: `id`, `title`, `summary`, `contentType`,
`status`, `destination`, `submittedAt`, `publishAt`, `author` (`id`, `displayName`, `suspended`), `package` (`tier`,
`feeCents`, `magazinePages`, `maxPages`; null for articles from before packages), `originality` (`state`,
`plagiarismPercent`, `aiPercent`, `passed`; null before the scan), `url`, and `checks`: the same fields as an entry of
`articles/review-queue`.

### `POST articles/{id}/approval`

Body `{ "decision": "approve" | "request_changes" | "reject", "reasons": ["..."], "publishAt": "..." }`: at most 10
reasons of at most 300 characters; anything but an approval needs one. Answers `{ ok, id, status, awaitingPayment,
notified }`. An article in a paid package becomes `approved` and waits for its author to pay; any other is `published`,
or `scheduled` for `publishAt`. Repeating the decision it already has answers 200 with `notified: false`. 404: no such
article. 409: no longer waiting, or destined for the Exchange Hub (approving).

### Read-only view: `/article-preview/{id}?exp={unix seconds}&sig={hex}`

`sig` is HMAC-SHA256 of `article:{id}:{exp}` with `NEXBOARD_API_KEY`; the link works until `exp`, at most a day ahead.

### `GET ads` (contract `lens_ad_bookings_v1`)

`?status=submitted|changes_requested|approved|booked|unallocated|rejected|withdrawn`; without it, the newest 200 of all.
Oldest first. Each entry: `id`, `format`, `formatLabel`, `issueMonth`, `issueLabel`, `brand`, `headline`,
`destinationUrl`, `creativeUrl`, `notes`, `priceCents`, `status`, `holdUntil`, `holdExpired`, `submittedAt`,
`reviewedAt`, `reviewNote`, `advertiser` (`id`, `displayName`, `plan`), `spaceLeft` (in its issue), `order` (`status`,
`amountCents`, `paidAt`; null before payment starts). `meta.issues[]` lists the issues open for booking with the space
left per format.

### `POST ads/{id}/review` and `POST ads/{id}/reallocate`

`review` takes `{ "decision", "reasons" }` as above. Approving holds the space for 7 days; 409 when the issue is full or
the booking no longer waits. `reallocate` takes `{ "issueMonth": "YYYY-MM" }` and moves a paid booking without a space
(`unallocated`) to that issue; 409 when it is full. Both are safe to repeat.

### Elsewhere

- `articles/review-queue` entries carry `package` (`tier`, `feeCents`, `paid`, `paidAt`), null for older articles.
- `transactions_v1` has one `sale` per paid order: `id` `order:{id}`, `itemId` the SKU (`article:creator`,
  `ad:full_page`), `objectType` `article` or `ad_booking`.
- `plans_v1` lists the article fees and advertisements as `one_time` items under the same ids. `plans/changes` accepts
  `amountCents` from 100 to 25000 (the business login refuses more). A price already locked on a submission or booking
  stays.
- The audit list accepts `targetType=ad_booking` and `business_magazine_page`.
