# NexBoard: Lens Academic updates to build

For the NexBoard team. Lens has changed how institutions request Lens Academic and how owners and staff join. This
page lists what NexBoard needs to show or change, the API fields that are new, and the behaviour that changed behind
the existing endpoints. Every API change is additive: existing fields, contract names and the decision endpoint stay
the same, so nothing in NexBoard breaks before these updates ship.

Live on Lens dev (https://dev.myhitchlens.com.au) since 14 December 2026.

## To do in NexBoard

1. **Requests list and request review:** show a "ROR record" link from `institution.rorUrl`.
2. **Institution list and institution detail:** show the same link from `rorUrl`.
3. **Reviewer checklist on a request:** add the checks under [Reviewing a request](#reviewing-a-request).
4. **Health flag `owner_not_accepted`:** update its help text (see [Owner and staff](#owner-and-staff)).
5. **Copy:** wherever NexBoard says staff join "by email domain", say they join by the owner's invitation.

## 1. ROR: the institution comes from the Research Organization Registry

The request form (`/academic/request`) no longer takes a free-typed institution name. The requester searches
[ROR](https://ror.org), the open registry of research organisations, and must choose an entry from the list. Lens
then checks that ROR id again on the server, requires it to be **active and in Australia**, and saves ROR's exact
name for the institution.

Other rules that came with it:

- **Australia only.** The country is locked to Australia. A visitor who chooses another country sees a "not
  available yet" note, and the server refuses any other country. New requests always have `country: "Australia"`.
- **One open request per institution.** A second request is refused while one is pending or approved for the same
  ROR id *or* the same email domain (before, only the domain was checked).
- **Older requests** were made before this change and have `rorId: null`.

### New fields

`GET /api/nexboard/academic/requests` (contract `academic_requests_v1`), on each item's `institution`:

| Field    | Type             | Example                         |
| -------- | ---------------- | ------------------------------- |
| `rorId`  | string or `null` | `"01ej9dk98"`                   |
| `rorUrl` | string or `null` | `"https://ror.org/01ej9dk98"`   |

```json
{
  "contract": "academic_requests_v1",
  "platform": "lens",
  "data": [
    {
      "id": "cm…",
      "status": "pending",
      "institution": {
        "name": "The University of Melbourne",
        "type": "university",
        "rorId": "01ej9dk98",
        "rorUrl": "https://ror.org/01ej9dk98",
        "website": "https://www.unimelb.edu.au",
        "emailDomain": "unimelb.edu.au",
        "country": "Australia",
        "department": null,
        "academicStaff": null,
        "students": null
      },
      "contact": { "name": "…", "role": "…", "email": "…", "phone": null }
    }
  ]
}
```

`GET /api/nexboard/academic/institutions` (contract `lens_academic_institutions_v1`) and
`GET /api/nexboard/academic/institutions/{id}` (contract `lens_academic_institution_v1`) have the same two fields
at the top level of each institution, next to `requestId`. The values come from the request that created the
institution, so they are `null` for institutions created from older requests.

### Showing the link

- Label it "ROR record" (or show the id as the link text) and open it in a new tab with
  `rel="noopener noreferrer"`.
- When `rorUrl` is `null`, show "Not linked to ROR (older request)" rather than hiding the row, so reviewers can
  tell old requests from broken data.
- Lens builds `rorUrl` itself from a checked id, and it is always `https://ror.org/<id>`. Still render it as plain
  text in an `href`, never as HTML.

### Reviewing a request

Add these to the reviewer's checklist, next to the existing request details:

1. Open the ROR record. The name, city and website should be the institution the requester says it is.
2. Compare the request's `emailDomain` with the domains and website in the ROR record. A domain that doesn't belong
   to the institution is a reason to ask before approving. ROR lists no domain for some institutions; then check
   the website.
3. The contact email must be on `emailDomain`; Lens already enforces this on the form.

## 2. Owner and staff

What happens after NexBoard approves a request has changed. The decision endpoint
(`POST /api/nexboard/academic/requests/{id}/decision`) and its body are the same.

**The owner needs a MYHitch business profile.** The request's contact email becomes the institution's Owner, and an
owner must have a MYHitch business profile (the institution's business details in the MYHitch portal). On approval:

- **The contact already has a Lens account with a business profile:** Lens makes them the Owner straight away. The
  institution goes to `active` and its pilot plan starts at once. The contact gets an in-app notification (and its
  email). No invitation email is sent.
- **Otherwise:** the institution stays `pending_owner` and the contact gets the Owner invitation email. Its link
  opens the MYHitch business sign-up (account plus business profile). After that, they accept the invitation in the
  Institution Console, and the institution becomes `active`.
- If someone without a business profile tries to accept the Owner invitation, Lens tells them to set one up first.
  If Lens can't reach the portal to check, it asks them to try again a little later.

**Staff join only by the owner's invitation.** Staff no longer join automatically because their email is on the
institution's domain. The owner invites them. On first sign-in they only choose a password (no business details),
and they sit under the owner's institution.

- A migration on 2026-12-20 soft-removed staff who had joined by domain (`removedAt` set). Member counts in
  NexBoard dropped for some institutions; this is expected.
- Students are unchanged: they still join with an email on a verified student domain.
- Before the owner verifies a domain, only the account that sent the request can read Lens Academic, not everyone on
  the domain.

**What this means in NexBoard:**

- The `owner_not_accepted` health flag (an institution `pending_owner` for more than 7 days) now often means the
  contact hasn't created their business profile yet. Suggested help text: "The owner hasn't accepted yet. They need
  a MYHitch business profile first; follow up with the contact."
- Setting an institution to `active` while it has no owner still leaves it `pending_owner`, as before.

## Testing on Lens dev

- Base URL: `https://dev.myhitchlens.com.au`
- Auth: the usual `x-api-key` header with NexBoard's Lens key (`NEXBOARD_API_KEY` on Lens; ask the Lens team, never
  paste it in tickets or chat).

```bash
curl -s -H "x-api-key: $LENS_NEXBOARD_KEY" "https://dev.myhitchlens.com.au/api/nexboard/academic/requests?status=pending"
curl -s -H "x-api-key: $LENS_NEXBOARD_KEY" "https://dev.myhitchlens.com.au/api/nexboard/academic/institutions"
```

To make a request with a ROR link, send one from https://dev.myhitchlens.com.au/academic/request: type part of an
Australian university's name (for example "mona" or "univ of melb") and choose it from the list.

## Nothing to change

- Auth, the response envelope (`contract`, `platform`, `asOf`, `data`, `meta`) and every existing field.
- The decision endpoint and its `{ "decision": "approved" | "rejected", "note"?: string }` body. Note that its answer is
  not the standard envelope: it is `{ "ok": true, "data": <the request, as in academic/requests> }` (409 when the request
  moved on since `previous`).
- Rejections, and revoking an earlier approval.
