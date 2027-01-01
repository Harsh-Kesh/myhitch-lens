# Company magazines: what NexBoard receives

A Lens Business company makes its own monthly magazine (Lens: `/company/magazine`). Issues come to NexBoard through the
calls it already makes. **Nothing has to change in NexBoard for this to work.**

The Business magazine all companies shared (up to 4 pages each) has been removed from Lens. Entries with
`kind: "shared_magazine"` no longer come, and a decision on one answers 404.

## Same list, same decision

`GET /api/nexboard/business-pages` returns the issues companies sent, and `POST /api/nexboard/business-pages/{id}/review`
decides them.

| Field | Value |
| --- | --- |
| `kind` | always `own_magazine` |
| `issue.label` | `own magazine “Name”, January 2027` |
| `issue.released` | always false (an issue can be changed and checked again) |
| `pages` | 1 or more, no fixed limit |
| `pages[].number` | real page number; the cover is page 1 |

The cover is read together with the page after it, so it has no entry of its own and doesn't need 25 words.

Words inside page-sized pictures (a design uploaded as a PDF or pictures) are read by Lens and included in `text` and
`words`. Lens refuses sexual, violent or hateful pictures before they are sent.

The signed preview link (`/business-preview/{id}?exp&sig`) shows the whole issue, cover included.

## After the decision

- Approved: the company publishes the issue itself, from the first day of its month.
- Rejected: it goes back to the company with the reasons.
- Changed after approval: it goes back to draft and has to be approved again. Readers keep seeing the last approved
  version until the company publishes the new one.
- Lens editors can take a published issue off the site (`/magazine/business/companies`).

## Worth considering in NexBoard

- `pages_filled` needs 25 words on every page. A full-page photo inside a magazine is sent back by that rule.
- Consider a person's look at the preview before approving: the rules
  only read text.
