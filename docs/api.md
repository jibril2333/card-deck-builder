# The native API (`/api/v1`)

A second client — an iOS app, in its own repository — reads and writes the
same decks as the website. The contract lives HERE, as
`docs/api-v1.openapi.json`, and the client builds against a copy of it; two
repositories editing one contract is how the two halves stop agreeing.

The endpoints: `/meta`, `/session` (POST/GET/DELETE), `/accounts` (POST),
`/account`, `/account/password` (PUT), `/account/passkeys/{id}` (DELETE),
`/account/export`, `/account/import` (POST), `/cards`, `/cards/filters`,
`/cards/printings`, `/cards/new`, `/cards/details`, `/cards/{id}`, `/cards/{id}/prices` (GET/PATCH),
`/cards/{id}/collection` (GET/PUT), `/collection`, `/sets`, `/sets/releases`,
`/sets/upcoming`, `/decks`
(GET/POST), `/decks/import` (POST), `/decks/order` (PUT), `/decks/missing`,
`/decks/{id}` (GET/PATCH/DELETE), `/decks/{id}/cards/{card_id}` (PUT),
`/decks/{id}/export`, `/decks/{id}/stats`, `/decks/{id}/insights`,
`/decks/{id}/swaps` (GET/POST), `/decks/{id}/swaps/{swap_id}`
(PATCH/DELETE), `/pools` (GET/POST), `/pools/{id}` (GET/PATCH/DELETE),
`/pools/{id}/cards/{card_id}` (PUT), `/restrictions`, `/rules`, and for
administrators `/admin/refresh` (GET/POST), `/admin/schedule` (GET/PUT),
`/admin/changes`, `/admin/changes/{run_at}`, `/admin/ntfy` (GET/PUT),
`/admin/ntfy/app` (PUT), `/admin/ntfy/test` (POST), `/admin/backup` (GET/PUT). Everything except
`/meta`, the login and `/accounts` needs `Authorization: Bearer <token>`.

A phone keeps the version of the app it was given. Add fields and endpoints
freely; do not rename, remove or change the meaning of one that is out.

Four decisions carry the rest of it:

- **The token is a `user.sessions` row** — the same table the website's
  cookie points into, created by the same `createSession`. No app account
  table, no second password store; `DELETE /session` removes that one row, so
  signing out on the phone leaves the browser signed in. The cookie is
  deliberately NOT accepted: requiring a header the browser will not attach
  on its own removes CSRF from this surface outright.

- **`expected_revision` is a hash, not a counter** (`lib/deck-revision.ts`).
  Being derived from the rows is what lets it see the WEBSITE's writes — a
  counter only this API incremented would let the app overwrite a change made
  in the browser a minute earlier. Not to be confused with `decks.version`,
  which is a pack code (`BT-26`).

  What it covers is narrow on purpose: **a field belongs in it only if a
  concurrent change to that field could make the write wrong.** That is
  name / notes / locked, every card's quantity and held count, and the same
  card and lock state of every deck sharing a pool with this one. Everything
  else is out — including `pinned`, which was in the first version and meant
  that clicking a star in the browser made the phone refuse the card edit it
  had queued. A field no write depends on prevents no lost update; it only
  manufactures conflicts, and the client answers a conflict by throwing its
  state away and re-reading. Prices and translations are out for the loud
  version of the same argument: the nightly scrape touches thousands of rows.

  For the same reason a PATCH of only those fields (`pinned`, `cover`,
  `accent_colors`, `version`) needs no `expected_revision`.

- **One write path, shared with the website.** `lib/deck-write.ts` holds the
  four deck-card operations and their 共享卡池 consequences; `actions.ts`
  and the routes both call it. A second copy of "a ± moves the POOL's held
  count, then re-levels every member deck capped at its own quantity" is the
  one duplication this codebase cannot afford. The route wraps it in
  `lib/api/decks.ts`, which puts the version check and the change — and
  nothing else — inside ONE SQLite transaction. better-sqlite3 is
  synchronous, so that is a real critical section as long as nothing inside
  it awaits, and it is also why reading the deck back is left OUTSIDE it:
  that read is fifty priced rows, and holding a write lock plus the event
  loop for it on every ± tap bought a promise the client cannot use.

- **Clamps are reported, not silent.** The repo caps a quantity against the
  banlist and writes the capped number; the website's optimistic number just
  snaps back, which a phone cannot show. Every write answers with the whole
  deck plus `adjustments` — `COPY_LIMIT` / `BANNED_PAIR` / `HELD_CAPPED`,
  each with `requested`, `actual` and a sentence to display.

`POST /decks` takes the new deck's UUID from the client (`client_request_id`)
and returns 201 once, then 200 with the same deck for every retry; `POST
/pools` does the same. A phone
that loses the response cannot otherwise tell "created" from "not created",
and both blind recoveries are wrong.

`/admin/…` answers 403 to everyone `isAdminUser` does not name. The ntfy token
and the R2 secret go in and never come out: a GET says whether one is saved and
shows its ends, and a PUT without one keeps it.

A count on the shelf (`/cards/{id}/collection`) and a pool's held count can be
set outright, so that a retry changes nothing, and neither needs a revision.
The shelf counts Japanese printings, as the website's does:
its pictures are the Japanese ones whatever `art_lang` says.

A client without a connection records ± and sends them later. A held count and
a shelf count can therefore be moved by a delta under a `client_request_id`
and without a revision: the delta means the same on whatever the count has
become, and `user.applied_changes` remembers the id, so a delta sent again
after a lost response is not counted twice. `/cards/details` gives such a
client the cards of its decks fifty at a time.

`tests/e2e/api-v1.spec.ts` drives all of this over HTTP, including a test
that every response's keys match the published schema exactly — a contract
document that drifts from the server is worse than none.
`tests/e2e/api-v1-manage.spec.ts` covers appearance, import and deletion,
`tests/e2e/api-v1-cards.spec.ts` the filters, new cards and prices,
`tests/e2e/api-v1-collection.spec.ts` the shelf, pools and missing cards,
`tests/e2e/api-v1-reference.spec.ts` the banlist and deck stats.
`tests/e2e/api-v1-pool.spec.ts` makes a pool in the browser and edits it over
HTTP, which is the actual arrangement and also proves the two surfaces share
one implementation.

**Cloudflare stands in front of this.** The tunnel's bot protection answers
non-browser requests with a 1010 challenge page, which reaches the client as
HTML where JSON was expected. `/api/v1/*` needs a WAF skip rule in the
Cloudflare dashboard before a phone on mobile data can reach it; nothing in
this repository can do that.
