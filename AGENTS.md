<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Location & environment

The repo lives at **`~/card-deck-builder`**. It was moved here (COPIED, then the
original trashed via Finder) out of iCloud-synced `~/Desktop`, where iCloud had
trashed live SQLite folders, evicted file contents to 0-byte "dataless" stubs
(silently breaking `next build`), and choked disk I/O (a full build took ~7 min
wall / ~24 s CPU). Outside iCloud those problems are gone — the same build is
now ~17 s.

- `data.nosync/` (SQLite DBs + backups) and `.next.nosync/` (build output): the
  `.nosync` suffix is now vestigial (nothing evicts these anymore) but kept —
  renaming would be churn for no gain, and next.config.ts's distDir + trace
  excludes reference them.
- `node_modules` must stay a REAL directory (never a symlink): a symlinked
  node_modules breaks Next's `serverExternalPackages` match for better-sqlite3,
  webpack bundles it, and the native `better_sqlite3.node` fails to load at
  runtime. If deps break (CLIs exit 0 silently / TransformError / "package
  could not be found"), repair = `npm ci`.
- `~/Desktop` is macOS-privacy-protected AND was iCloud-managed, so a shell
  gets EPERM trying to `mv`/`rm` items out of it — that's why the move was a
  copy and the stale `~/Desktop/Workspace/card-deck-builder` had to go via
  Finder.

## Where it runs

- **3000** = dev (`npm run dev`) on this Mac — start manually when developing.
  It reads `data.nosync/`, which is a working copy: the real data lives on the
  NAS. Nothing here serves anyone but you.
- **Production is the NAS**, in Docker, behind a Cloudflare tunnel,
  reachable on the tailnet as `<NAS>:3001`. `docker-compose.nas.yml` is the
  only compose file.
- **The public address is not written down in this repository** — not in code,
  comments, docs, commit messages or pull requests. The repository and the
  image are public. Use `example.com` in an example. Code that needs
  the real one takes it from the request or from a setting.

The Mac used to run production too — a container on 3001, a self-hosted GitHub
Actions runner, and two launchd agents driving the refresh. All of it is gone;
`deploy.yml`, `docker-compose.yml`, `refresh-cards.sh`, `refresh-tick.ts` and
`refresh-on-request.sh` went with it. **Don't reintroduce a host-side pipeline**
— everything the deployment needs now lives inside the image, which is what
lets someone else run this at all.

**After a meaningful code change (feature / stage / bug-fix — not every Edit),
just push to `main`.** `.github/workflows/image.yml` builds both architectures,
publishes to ghcr, and asks watchtower on the NAS to take the new image; it
then waits until `/api/health` reports the SHA it just built, so a green run
means that build is actually serving.

- Watch it with `gh run watch`, or check `curl -s <NAS>:3001/api/health`.
- The runner is GitHub-hosted. **Never** add a self-hosted runner or a
  `pull_request` trigger to a public repo — that hands arbitrary code execution
  to anyone opening a PR.
- **The Homepage card** comes from labels in the Dockerfile: group, name, icon.
  The NAS adds `homepage.href` and nothing else, because a label on the
  container overrides the image's and would freeze it.
- Watchtower recreates the container from its EXISTING configuration plus the
  new image. Mounts, `user:`, environment: none of those change until someone
  runs `docker compose up -d` on the NAS.

## Where the code lives

Four layers, and the boundaries are load-bearing — a change that crosses one is
usually a change in the wrong place.

**`src/lib/db/`** — SQL and nothing else. `digimon.ts` is the game's own
queries (cards, translations, keywords, prices, refresh runs) plus the deck
repo it re-exports. The deck repo itself is `deck-shared.ts` (60 lines of
assembly) over `deck-repo/{locks,restrictions,meta,cards,pricing,adjustments,
pools}.ts`; the wiring comment at the top of `deck-shared.ts` is the whole
dependency graph. `card-search.ts` turns filters into SQL and touches no
database — it is the one part of the search that can be tested without one.

**One game.** Union Arena was removed in Aug 2026 and the code no longer
pretends otherwise: no repo generics, no per-game options object, no
`lib(game)` indirection. Each factory in `deck-repo/` takes the connection and
nothing else, and what used to be configuration (sort order, restriction
source, code identity, default accent) sits in the module that reads it. The
`[game]` URL segment stays — shared card and deck links must keep working, and
`isGameId` 404s everything else — but it is a route constant, not a dimension
the code varies over. A second game would be a rewrite of this layer, and that
is the honest price.

**`src/app/[game]/actions.ts`** — every mutation. Form-backed actions declare
their fields through `formAction` in `action-kit.ts`, which does session,
game id, validation and the daily backup; the body is left with the repo call
and the cache bump. Four actions stay hand-written and say why.

**Pages** load, components render. `decks/[id]/load.ts` is the deck page's
whole data half — eight queries and the arithmetic over them — returning one
view model; `page.tsx` destructures it and lays out. When a page grows a
second screenful of `const`s before its JSX, that is the shape it wants.

**Tests** are the safety net for all of the above: `tests/*.test.ts` for the
pure pieces (query building, field parsing, diffing, keyword derivation),
`tests/e2e/*.spec.ts` for behaviour. The rule during a refactor: **a change
that needs an e2e edited is not a refactor**. Unit tests may change — they test
implementations. e2e must not — it tests what the app does.

## Refreshing card data

**Go through the daemon — don't run scrapers by hand against a live DB.** It
takes a full snapshot first (`.refresh-before.db`, the changelog's "before"
side and a restore point), runs the stages in order, and writes progress where
the settings page can read it.

```
# on the NAS
docker exec card-deck-builder node /app/scripts-dist/refresh-daemon.js --once
docker exec card-deck-builder node /app/scripts-dist/refresh-daemon.js --once cards text art
# from a checkout (dev database)
npx tsx scripts/refresh-daemon.ts --once cards
```

Stages: `cards` (discover/import new cards) · `text` (zh+ja) · `art` (en+ja alt
arts) · `rulings` · `prices` · `restrictions`.

`scripts/sync-cards.ts` is what makes new sets appear on their own: it diffs
digimoncard.io's entire catalogue (one response, no cap or pagination) against
`cards`. The query that selects everything is `n=-` — every card id contains a
hyphen. It used to be an empty `n=`, until the API began answering that with
422 on 2026-09-11 and five nightly refreshes died at their first stage. The
sanity floor counts distinct modern codes, not rows, for the same reason: the
response stopped repeating each card per printing at the same time, and a row
floor written against ~9.7k rows sat 85 above the new count. `MODERN_CODE` in
`src/lib/scraper/digimoncardio.ts` keeps out the 1999-era Bandai games the same
API serves (`BO-`, `DD-`, `DV-`, `MD-`, `MO-`, `DM-`, bare `ST-`).

It **never deletes**. Our TOKEN cards (BT22-TOKEN, TOKEN01, …) don't exist
upstream at all, and a transient short response from the API must not be able
to empty the DB.

It **does re-read the cards no official source covers** — no `ja` row in
`card_translations`, i.e. digimoncard.com has never returned them; 77 of 4370
today, mostly BT26 and a few LM. This used to be insert-only in the stronger
sense that an existing row was never touched again, which froze every field at
whatever the first import saw: upstream could correct a card and we would never
find out. That is how LM-033 sat filed as a Digimon for four months (see the
EN-site note below).

Undoing that is only safe for cards nothing else can speak for. This feed is a
wiki-derived mirror and is measurably WORSE than the official sites on the
fields they both carry — measured against the live DB, letting it overwrite
everything would rewrite **4287** image URLs to its own scans, lowercase
**1586** rarities, and mangle 97 names (`Gaiamon ACE` → `Gaiamon`). So the
official scrapers keep the cards they own, and this one only fills the gap
where they are silent.

The requests a whole stage stands on — the digimoncard.io catalogue, the card-set
list, each page of the Chinese feed — go through `fetchWithRetry`
(`src/lib/scraper/fetch-retry.ts`): three attempts, 10s then 60s apart, for a
network error, a 5xx or a 429, and none for any other status. A 504 and a TCP
timeout on the Chinese feed's first page (2026-12-17, 2026-12-08) each cost a
day of every later stage before it existed. The per-set scrapers catch a
failed set and carry on, so they do without.

Runs happen three ways, all of them inside the container:
1. **On a schedule** — `scripts/refresh-daemon.ts` ticks every minute and fires
   when the settings page's schedule says so. That schedule is arithmetic in
   LOCAL time, so the container needs `TZ` (compose sets it).
2. **The button** — 设置 → "立即更新". The app only writes
   `data.nosync/refresh-request`; the daemon picks it up on its next tick.
   **The container deliberately has no Docker socket** — it is internet-facing
   through the tunnel, so app-level RCE would otherwise mean host compromise.
   Don't "simplify" this by mounting the socket.
3. **By hand** — `docker exec <container> node /app/scripts-dist/refresh-daemon.js --once cards sets`.

Admin comes from either of two places, and plain "logged in" is not one of
them — accounts go to friends, and a refresh is an hour of scraping that
rewrites the live card database:

- `CDB_ADMIN_EMAILS`, an explicit allowlist in the NAS's `.env`. It survives
  the account row being rebuilt from a backup, which is why it is checked
  first.
- `users.is_admin` on the account row. This is how the first-run bootstrap
  grants it — an empty account table gets an `admin@localhost` account whose
  password is random and printed once to the container log (see
  `db/bootstrap-admin.ts`). Without it a fresh deployment had no way in at
  all: registration needs an invite code, invite codes need a shell on the
  host, and the allowlist needs a variable a new operator has no reason to
  know about.

Still fails closed: neither one set means nobody is an admin, so the panels
disappear rather than opening to everyone. The bootstrap deliberately does NOT
ship a fixed `admin/admin` — the image is published and these deployments sit
on public URLs. `CDB_ADMIN_PASSWORD` sets it explicitly when that is wanted,
`CDB_BOOTSTRAP_ADMIN=off` disables the account entirely.

Progress/results land in `data.nosync/refresh-status.json` (read by the admin
UI) and `data.nosync/refresh.log`.

### The refresh writes the live database

`scripts/refresh-daemon.ts` runs beside the server and the scrapers write the
live file — no staging copy, no swap, no Docker socket. That is what makes the
image self-contained: pull it, mount an empty directory, and the entrypoint
creates the database while the daemon fills it.

What that gives up is "throw the whole scrape away if it turned out bad", since
writes land as they happen. Standing in for it: each scraper already refuses
per set (`sanityOk` blocks a write when a set comes back empty or malformed —
six days of BT26 entries in refresh.log are it working), and a full snapshot is
taken before every run as `.refresh-before.db`, which is both the changelog's
"before" side and a restore point.

The precondition is a filesystem whose locks are real — a Linux host with a
local disk. See the warning below for what happens on a macOS bind mount.

### The keyword table updates itself; only the write-up is by hand

游戏知识 used to print a hand-written list, so a new set's keywords were
missing until someone noticed. Now the rows come from `card_keywords` (scraped
from the official search dropdown by the 关键词 stage), and the ja / zh
spellings from `keyword_names`.

Nothing joins the three official lists — the EN page says "Detach", the JA page
says 分離《特徴「セブンコード」》 — so `lib/keyword-derive.ts` pairs them by
reading the cards: the term that appears on the same cards, scored by F1 so a
keyword printed on six cards is not matched to ≪ブロッカー≫ just because that is
everywhere. Below 0.34 it returns nothing: a blank is a gap, a confident wrong
translation is a lie, and this runs unattended. Measured against the 45
hand-checked pairs in `lib/keywords.ts`: 40 exact, 5 blank, 0 wrong
(`tests/keyword-derive.test.ts` fails on any wrong one).

What is still hand-written is the Chinese explanation in `lib/keywords.ts`. A
keyword with none renders as a row with its three spellings and no paragraph —
which is why no test demands one.

### Refresh progress

`refresh-status.json` (written by the daemon) says which stage is running;
`refresh-progress.json` (written by whichever script is walking a list) says
how far into it. Two files, one writer each — the daemon and its child process
would otherwise be writing the same file.

Every stage reports: each script calls `reportProgress()` over whatever it
actually walks — set prefixes for the EN/JP text scrapes, pages for the CN
feed, cards for the art probe and the two price scrapes, phases for the ones
that are a single request plus a write (卡表, 卡包, 禁限). `tests/
refresh-stages.test.ts` fails if a script in a stage has no `reportProgress`
call and if it has no entry in `SCRIPT_LABELS`, which is what the panel shows
after the stage name — 中/日文 is four scripts and the count restarts at each.

Reports are forced (unthrottled) in the loops where one iteration is one
network round trip; the throttle is for the two loops that run thousands of
times.

`lib/refresh-progress.ts` is both ends: `reportProgress()` for the scripts
(throttled to 1/s, `force` for the first and last call), `readProgress()` for
the admin route, which ignores anything older than five minutes — a killed
scrape leaves its last count behind, and a number that stopped moving is worse
than no number. The panel combines the two into one bar: stage k of n, with the
current stage's own share filled in.

An e2e that needs to plant either file reads the server's data directory from
`tests/e2e/.datadir` (written by global-setup). A spec's own `CDB_DATA_DIR`
points somewhere else — playwright.config.ts is evaluated once per process and
each evaluation makes its own fixture directory.

### The cart script

Purchase mode offers a snippet that fills PAO's cart with what the deck still
needs. Three facts shape it:

- A cart lives in a session on **the shop's** domain. The server can't reach
  it, and neither can a page on this site — `/api/cart/` is same-origin. So the
  reader runs the snippet on PAO themselves, in their own browser.
- What the cart API takes is the shop's product id, which is why the PAO scrape
  stores `external_prices.item_code` (migration 41) beside the price. Cards
  with no id, or out of stock, are simply left out.
- The list is built from **PAO's own quote** (`getShopQuotes(ids, "pao")`), not
  from the deck's `market_price`. Those are different questions: the tile shows
  what a card is worth (cheapest across shops), the cart needs what this shop
  charges. Deriving one from the other quietly dropped every card Cardrush
  happened to price lower — 2 of 21 on a real deck, with no way to tell.
- It adds and nothing else. `tests/cart-script.test.ts` pulls every fetch URL
  and every `action` out of the generated text and asserts they are exactly
  `/api/cart/` and `add` — checkout stays a thing a person does.

`lib/cart-script.ts` builds the text; `buildCartScriptAction` assembles the
list; `CartScriptButton` copies it. Quantities are the shortfall (wanted −
bought) and the price is the same band the price scrape uses.

The list is built **on the click**, not while the deck page renders, and it
asks the shop right then: one search per missing card, staggered, ~0.2s each
(4 cards measured at 737ms). A product id names one listing and listings sell
out, so a stored id can be hours stale or — before `item_code` existed —
absent; looking them up at press time is what makes the cart actually fill. A
card the shop cannot answer for falls back to the stored quote.

`CDB_SHOP_FETCH=off` disables the live lookup; playwright.config.ts sets it, so
the suite neither depends on pao-onlineshop.com being up nor hammers it.

### 卡组对比 lives in the deck's URL

Comparing two decks used to be an A/B panel on the decks list, which meant the
list page loaded **every** deck's full card list on every visit just in case
someone opened it. It is now a picker in the deck's own toolbar
(`deck-compare-picker.tsx`) writing `?compare=<deckId>`, and the page renders
the diff on the server (`deck-diff.tsx`, no `"use client"`).

Consequences worth keeping:

- The deck you are on is always the left side, so the columns say 本卡组独有 /
  对比卡组独有 instead of A / B, and there is no swap button to need.
- The comparison survives a reload and can be pasted to someone.
- `compareKeep` carries `mode` (and purchase's `missing=0`) through both the
  picker links and the × — comparing is a thing you do *inside* a mode, not a
  page of its own.
- The list page now loads card lists only for starred decks of your own,
  which is all 缺卡统计 ever needed.

Identity is the exact `code`, so `BT1-009_p1` and `BT1-009` land in opposite
columns. That is deliberate — the diff answers "are these the same physical
list", and `tests/deck-diff.test.ts` pins it.

### A deck card's price: typed, or the cheaper shop

`getDeckCards` returns three columns, and the difference between them is the
point:

- `manual_price` — what a person typed (the deck owner's row, or the legacy
  global one).
- `market_price` / `market_source` — the cheapest base-printing quote across
  **both** shops, in-stock preferred.
- `price` — the first of those, and what every total counts.

The tile binds the input's *value* to `manual_price` and its *placeholder* to
`market_price`: an empty box showing a grey 180 says "this is the number in
force", where the old behaviour — the market price as the value — looked like
something someone had chosen. Blur only saves when the text actually changed,
so tabbing through a deck still writes nothing.

### Two price sources

`external_prices` is keyed by `(source, card_id, variant_type)`, and two shops
are scraped into it:

- **cardrush** — `scrape-cardrush-prices.ts`, per-illustrator listings plus the
  kana readings (see below).
- **pao** — `scrape-pao-prices.ts`, pao-onlineshop.com. One quote per printing,
  no illustrator split.

PAO's site-wide search is fuzzy — `BT15-076` also returns `DZ-BT15/076` from
another game — so the scrape searches **inside the Digimon category**
(`/view/search?search_keyword=<code>&search_category=DC`), which is the shop's
own refine form. `parsePaoSearchPage` still drops anything whose name does not
contain the code, as a backstop. A discounted item carries both `通常価格` and
`特価価格`; the sale price is the one taken. Condition and printing are read off
the product name:
`（傷あり）` damaged, `【プレイ用】` played, unmarked mint, `（パラレル）` alt
art. The headline price is the best condition available, not the cheapest
listing: a 傷あり copy at ¥140 is not the price of a card you would sleeve up.

Both write through `quoteWriter` (`src/lib/db/price-history.ts`), which updates
the current price and adds a `price_history` row when the price or the stock
differs from the last one. A row therefore means "from this day on", and an
unchanged price adds nothing: about 70 of 9,500 quotes move in a night. The
days are local ones. The card page draws the last year of it
(`lib/price-trend.ts`, `components/price-trend.tsx`) once there are two days to
draw a line between.

`price_history` is the one table in the card database that cannot be scraped
again: the shops publish today's price only. It is covered by the nightly
`.refresh-before.db` on the same disk and not by the off-site backup, so carry
it over when rebuilding `digimon.db`.

Both run in the 价格与读音 stage **at the same time** (`parallel: true` on that
stage), which is why it now says ~1 hour rather than ~2: they talk to different
shops, so each keeps its own 0.7s-per-card rate and neither shop sees more
traffic than before — the only thing that halves is the wall clock. Two things
had to hold first: both scripts set `busy_timeout` (they write the same table,
one row each per card), and progress is one file per script (`refresh-progress-
<script>.json`), since a shared file would have two writers.

Only this stage is parallel, and `tests/refresh-stages.test.ts` pins that: 中/
日文 is three scripts in a deliberate order, and scripts sharing one source
would just double that source's request rate.

Every card, every run: There used to be a 72-hour freshness
skip — it made a run cheap and the data quietly stale, and worse, it treated a
row as finished because it existed: when `item_code` was added, 3,651 PAO rows
kept their prices, gained no product id, and were skipped forever. An
interrupted run is handled by the daemon resuming it (see above), not by
guessing which cards were already done.

### The kana readings ride along with the price scrape

Japanese card names print furigana over their kanji, and **no official source
carries it** — the JP card list has no reading field, digimoncard.io is English
only, and the CN API is Chinese. So 「やがみたいち」 could not find 八神太一 at
all.

The readings come from Cardrush, which puts a katakana spelling in each
product's `model_number` for its own search — the same pages
`scrape-cardrush-prices.ts` already downloads, so this costs no extra request.
`parseCardrushNameKana()` strips the shop's noise (`〔状態A-〕`, `(パラレル)`)
and takes the spelling most listings agree on, because hand-entered data has
typos: BT10-090 is listed as both ツルギゼンジロウ and ツルギゼンシロウ.

It lands in `card_translations.name_kana` (ja rows only, and only where a row
already exists — this pass is about prices, not about inventing names). The
search then matches it alongside `name`, together with the hiragana/katakana
conversion in `lib/kana`. A fresh database has the column but no values until
a price pass has run.

### A redeploy pauses a refresh; it does not fail it

A refresh runs inside this container, and watchtower replaces the container the
moment a new image lands — mid-run, several times on a busy day. What happens
now:

- `refresh()` writes `refresh-resume.json` (the stages not yet reached) as each
  stage starts, and deletes it when the run reaches its own end — success or a
  failed script alike.
- The daemon reads that file at startup, before its first tick, and finishes
  what is left (`trigger: "resume"`). Scrapes are upserts and the price ones
  skip anything fetched in the last 72h, so re-entering a half-done stage is
  cheap.
- The admin route reads the same file: a status still saying "running" with no
  lock is a crash *unless* a resume file is there, in which case it reports
  **已暂停,重启后继续**.

There is deliberately no SIGTERM handler. The scrapes run through `spawnSync`,
which blocks the daemon's event loop for the length of the scrape, and the
daemon is not PID 1 anyway — the entrypoint backgrounds it and execs the
server. An interruption is detected after the fact, by the file, not by being
told.

### Prices are resumable; a redeploy will interrupt a refresh

`scrape-cardrush-prices.ts` skips cards priced within `--max-age` hours
(default 72; `--force` re-checks everything). This is not a speed tweak — a
full pass is ~4400 requests at 700ms, over an hour, and **anything that
restarts the process inside that window used to throw the whole hour away**.

That is a routine event on the container deployment: every push rebuilds the
image, watchtower recreates the container, and whatever refresh was running
dies with it. Three consecutive price runs on the NAS died this way on
2026-08-20 — the log shows each one starting and then simply stopping, with no
`FAILED` line, because nothing was left alive to write one.

With the window, an interrupted run costs the tail rather than the whole pass,
and a daily run costs almost nothing. Cards cardrush has no listing for (~115)
are re-checked every run, since "we looked and found nothing" isn't recorded —
that's about two minutes, and worth it to pick them up when they do appear.

### A source that stops yielding, without failing

A scraper that cannot reach the site fails loudly and the daemon says so. The
case `src/lib/scrape-health.ts` exists for is the quiet one: the page still
returns 200, the script still exits 0, and the selector it was written against
now matches nothing — the run "succeeds" with 12 rows instead of 4,400.

Each scrape records what it got (`recordSourceRun(source, n)`) into
`data.nosync/scrape-health.json`, and is judged against its own recent best:

- **dead** — nothing at all, when it used to return something
- **warn** — under 70% of that baseline
- **ok** — everything else, including a first run with no history

Two decisions worth keeping:

- The baseline is the BEST of the last five runs, not the previous one. Judged
  against the previous run, a source can decay a few percent a day forever and
  never trip, and one bad run moves the goalposts for the next.
- What a source reports must be a **stock, not a flow**. The CN/JP scrapes
  report coverage (how many cards have text), not upserts — upserts count what
  changed, and a quiet week would read as a dead source. Prices report cards
  priced; rulings, Q&A rows; the banlist, its row count.

`notify-refresh.ts` pushes on a CHANGE of level — including the recovery — so a
source that is dead for a week says so once, the same way the refresh
notification stays quiet on a week with no changes. The admin panel lists the
sources that are not `ok` and nothing when they all are.

A run narrowed by `--only`, `--limit`, `--missing`, `--codes` or `--dry-run`
records nothing: `--only=BT1-084` legitimately returns one card, and judging
that against yesterday's 4,391 would fire a priority-5 "this source is dead" at
whoever was debugging one card by hand. `isPartialRun()` decides, in
`scrape-health.ts` rather than at each call site, so a scraper added later gets
it without knowing to ask.

An empty result for ONE set is not a failure, it is a set the site has not
published yet: EX-13 was announced with eight cards revealed elsewhere months
before Bandai listed any of them, and until this was fixed the English scrape
printed `SANITY FAILED — no cards parsed` every night — the same line a real
breakage prints. The metadata scraper now reports those prefixes separately,
and the case the gate exists for (the markup changed and nothing parses
anywhere) shows up as the run total going to zero.

### Push notifications (ntfy)

The refresh pushes to ntfy at the end of a run (`scripts/notify-refresh.ts`).
Three cases:

- **The data changed.** A banlist move raises the priority and leads the title,
  because it's the only change that can make a deck you already built illegal.
  A run that changed nothing sends nothing — that's most weeks, and a weekly
  "no news" push is how a channel gets muted.
- **The run failed.** Max priority. This is the case where silence is the
  actual problem: the data just quietly stops being current. The message
  names the stage and says the stages after it did not run; it does not
  promise a rollback, because there is none — what earlier stages wrote stays.
- **A missing card got cheaper.** Missing as in 缺卡统计: a starred deck with
  fewer bought than listed, for administrators' decks only, since the push goes
  to the operator's phone. The price is the cheapest in-stock base printing
  seen in the last two days. It is compared with a reference kept in
  `price-watch.json` — the highest price since the card was last reported, not
  yesterday's — so a slow slide adds up, and a drop is reported once. It has to
  be both 10% (`lib/price-watch.ts`) and the amount set in 设置 → 更新通知
  (`priceDropMin`, ¥20 unless changed), where this case also has its own switch.

What "changed" means is the changelog's summary: the daemon captures the last
line of `diff-refresh.ts`'s stdout and passes it on, with the card totals from
the snapshot and the live file. From 2026-08-20, when the refresh moved into
the container, until 2026-12-18 it passed `{}` instead — every successful run
read as "nothing changed", and the only pushes that ever arrived were
failures. `tests/refresh-daemon-notify.test.ts` runs the daemon against stub
scripts and checks the arguments the notifier receives.

**Configured in the app** — 管理页 → 更新通知 (server / topic / token / link). The page
writes `data.nosync/ntfy.json` (mode 0600, holds a credential) and the HOST
script reads it: the same app-writes-a-file, host-reads-it arrangement the
schedule uses, because this container is internet-facing and doesn't get to run
things on the machine. `CDB_NTFY_URL` + `CDB_NTFY_TOKEN` in the environment
override the file, which is how the tests point it at a stand-in server.

Nothing configured = the feature is off, silently. Notification failures can
never fail a refresh: by the time one is sent the scrape has already been
written, and reporting that as a failure over a missed push would be absurd.
See `scripts/notify-refresh.ts`; the message is built (and tested) in
`src/lib/refresh-notify.ts`, the settings shape in `src/lib/ntfy-config.ts`.

The token is write-only across the HTTP boundary: `GET /api/admin/ntfy` returns
whether one is set and a few characters of it, never the value, and saving with
the field blank keeps the stored one.

An ntfy server with `auth-default-access: deny-all` (the usual setup) needs a
write-only user for the topic. One-time, on whichever machine runs ntfy — it
involves a password and a token, so it isn't something an agent should be doing
for you:

```
docker exec -e NTFY_PASSWORD="$(openssl rand -base64 24)" ntfy \
  ntfy user add --role=user card-deck-builder
docker exec ntfy ntfy access card-deck-builder dcg write
docker exec ntfy ntfy token add --expires=never --label="cdb refresh" card-deck-builder
```

Note the ntfy container running on THIS Mac (`127.0.0.1:8093`) is not
necessarily the one the phone is subscribed to — that server was moved to
another machine. Point the settings at the real one.

What a tap opens is a setting too (`siteUrl`, 通知跳转网址). The scripts that
send have no request to take an address from, so the panel offers the one it is
open at and saving stores it. Without it a notification has no link.

### Running it on a LAN, and the container's clock

Three things the published image needs told, and each one fails silently if it
isn't:

- **`CDB_INSECURE_COOKIES=1`** — only when the app is reached over plain http
  (`http://nas:3001`). The image sets `NODE_ENV=production`, so the session
  cookie carries `Secure`, and a browser DISCARDS a Secure cookie that arrives
  over http: login succeeds, the site says you're signed out, nothing logs
  anything. HTTPS in front (tunnel, reverse proxy) needs no flag and is the
  better answer; this one is for a trusted LAN with no HTTPS to be had.
- **`TZ`** — the refresh schedule is arithmetic in local time, and a container
  is on UTC unless told otherwise, so "04:30" in the settings page fires at
  13:30 JST. Both compose files set it (`CDB_TZ`, default Asia/Tokyo) and the
  panel prints the zone it is scheduling in.
- **`init: true`** — the entrypoint runs two daemons beside the server, which
  is PID 1 and does not reap orphans. It also restarts them in a loop now: an
  uncaught exception in either used to be invisible, because the health check
  only knows about `/api/health` and would keep reporting a healthy site whose
  backup had been stopped for weeks.

### Backups (Litestream)

The user database — decks, collection, prices, accounts — is replicated
continuously by **Litestream**, started by `docker/entrypoint.sh` and supervised
by `scripts/backup-daemon.ts`. Two replicas:

**Litestream 0.5 allows exactly ONE replica per database** — configure two and
it refuses to start with "multiple replicas on a single database are no longer
supported", which is a dead backup, not a warning. So:

- **The replica is R2** when 设置 → 备份 has a bucket and a key pair, and a
  local directory otherwise. Off-site wins, because same-machine is what the
  snapshots below already cover.
- **The local directory** (`/app/backups`, mapped by compose to
  `CDB_BACKUP_DIR`) is picked by the daemon every tick (`pickReplicaDir`): the
  mount if it is writable, otherwise `<data>/backups/litestream` with the fix
  in the status line. It has to work for someone who just pulled the image, so
  compose defaults it to a NAMED VOLUME — a fresh one takes the image
  directory's mode (1777) and is writable whatever uid `user:` runs as.
- **Hourly `VACUUM INTO` snapshots**, kept every hour for two days then one a
  day for a month (~30 MB), in `<replica dir>/snapshots`. These are the copies
  that need no credentials, no network and no Litestream to restore — `cp` is
  enough — and they are what stands behind the off-site replica when the
  off-site replica is the broken thing.

Timings live in `src/lib/backup-config.ts`. Sync depends on where the replica
is (1s local, 10s R2 — that caps R2 at ~26k PUTs/month against a free tier of a
million).
**Snapshot interval and retention are global in Litestream 0.5**, not per
replica, so both share one policy: 12h snapshots, 30 days kept.

Two things the daemon does that a config file can't:

- **Says whether it is working.** `backup-status.json` (what the panel shows)
  carries the newest LTX timestamp from the local replica and the last ERROR
  Litestream logged — an unreachable R2 keeps the process alive and the local
  copy fresh, so nothing else would notice.
- **Restores.** Once a week it restores the newest copy to a temp file, runs
  `integrity_check` and counts decks. A backup nobody has restored is a rumour.
  Failures (and a crash-looping Litestream) go to ntfy at priority 4.

`node scripts-dist/backup-daemon.js --verify` runs that drill on demand.

The user database is in **WAL** mode because of this (`connection.ts` sets it on
the ATTACHed file; the bare `journal_mode = WAL` only covers the card DB).
Litestream replicates by streaming the WAL — in rollback mode there is nothing
to stream.

**Litestream is a second writer of the user database**, not a reader: it keeps
`_litestream_seq` / `_litestream_lock` in that file and writes them on every
sync (every 10s against R2). So every write transaction in `src/lib/db` is run
as `tx.immediate(…)` — BEGIN IMMEDIATE — rather than better-sqlite3's default
`tx(…)`, which is BEGIN DEFERRED. A deferred transaction that reads first and
then writes asks for the write lock mid-transaction, and if Litestream holds it
at that moment SQLite fails at once: it never runs the busy handler for a
connection already inside a read, so the 5s timeout does not apply. That was
an intermittent "database is locked" error page adding a card to a deck
(2026-09-24). `tests/deck-write-contention.test.ts` holds the lock from another
process to prove the wait, and fails if a `.transaction(` in `src/lib/db` is
not run through `.immediate(`.

### ⚠️ A migration that touches `user.*` must be idempotent

`PRAGMA user_version` lives on the **cards** database, but several migrations
alter the **attached user** database (`user.decks`, `user.deck_cards`, …).
`scripts/migrate.ts` runs inside a refresh against the WORK COPY: a copy of the
cards DB *and* a copy of the user DB. So such a migration applies its ALTER to
a file that is then thrown away, while its version stamp rides into production
on the cards DB that gets swapped in. The live user DB never gets the change,
and the version gate skips it forever.

That happened with migration 35 (`decks.version`) — the app then threw
"no such column: version" against a database whose schema version said it was
current. 36 re-issues it. When you hit this: **add a new migration id** with a
`hasColumn` guard rather than editing the old one, since already-correct
databases must no-op.

### ⚠️ Two processes must not write one SQLite file across a Docker bind mount

SQLite coordinates multi-process access with POSIX advisory (`fcntl`) locks,
and **those locks do NOT propagate across a macOS↔VM bind mount**. A host
process (a scraper, `sqlite3`, a migration) writing a WAL-mode database that a
container also has open gives the two connections inconsistent WAL/shm views,
and the container starts throwing `SQLITE_CORRUPT: database disk image is
malformed` — while `PRAGMA integrity_check` on the file still says `ok`.
(Happened 2026-07-24 while back-filling promo cards; recovered by stopping the
container + `wal_checkpoint`, no data lost — but don't rely on that.)

This is why the deployment is a Linux host with a local disk, where locking
works as designed and the daemon writes the live file directly. It still
matters here: if you ever run a container against `data.nosync/` on this Mac,
stop it before touching those files from the shell, and
`PRAGMA wal_checkpoint(TRUNCATE);` afterwards.

On the NAS the equivalent rule is simpler — **don't reach into the dataset from
the TrueNAS shell while the container is up.** Use the app, or stop the
container first.

## Card data: the shape is NOT uniform

Two things about this data broke repeatedly until they were written down, and
both look like carelessness but are structural.

**1. Card types have different field sets.** Surveyed against the official JP
site across 520 cards:

| type | prints |
|---|---|
| Digimon | colour, cost, DP, digivolve cost (some a 2nd), form, attribute, traits |
| Digi-Egg | colour, form, traits — no cost, no DP (attribute only on Appmon) |
| Tamer | colour, cost — no form, no attribute, no DP, no level |
| Option | colour, cost — same, traits on about half |
| Dual | the Digimon set, plus the Option half; its cost cell reads "D", not a number |

`src/lib/cards/digimon-fields.ts` states this as `CARD_TYPE_FIELDS`, and the
card page renders from it. It drives ORDER and GROUPING only — never
suppression. Digi-Eggs have no cost, yet BT22-007 really costs 20 and EX2-007
really has 15000 DP; `visibleFields` appends any off-model field that holds a
value so real data can't be hidden, and `scripts/audit-cards.ts` reports it.

**2. Some fields are language-specific and some aren't.** Effect text, form,
attribute and traits differ per language; levels, costs, DP and the canonical
colour run do not. `FIELD_SOURCE` says which is which, once, and
`buildCardView` is derived from it. Don't hand-write `translation.x ?? card.y`
chains — that is exactly how BT9-104 came to show its Japanese trait next to
its English attribute.

Layout must key off `canonical_type`, never the displayed `card_type` (which
may be デジモン or 数码宝贝).

### The sources disagree, and each is wrong differently

- **digimoncard.com (JP)** — the most reliable, and the authority on WHICH
  FIELDS a card has AND on WHAT TYPE a card is. `scripts/scrape-digimon-jp.ts`
  clears fields this site doesn't print for a card it returned, and rewrites
  `cards.card_type` from its verdict via `canonicalJpType` (a closed
  vocabulary of five words — an unlisted one warns and changes nothing, since
  a wrong guess overwrites a correct type and is not recoverable). It runs LAST
  of the text stages, so it gets the final word over the EN site. Cards it
  doesn't carry are untouched.
- **world.digimoncard.com (EN)** — authoritative for English wording, but not
  complete and not always right: it omits EX10-012's security effect entirely,
  prints a digivolve cost on Tamers that have none, labels the same trait
  "Attribute" where JP calls it a Type, and **gets the card TYPE wrong** — it
  calls all twelve of LM-027…038 (the Scramble and Memory Boost! cards)
  "Digimon" when they are Options. Do NOT treat its silence as fact — I tried
  making it authoritative for all text blocks and it deleted four cards' real
  English text. Its parallel printings are the least reliable part of it: they
  carry blocks the card does not have, sometimes another card's text entirely
  (BT11-012's P1 is BT12-012), so `mergePrintings` takes this site's effect
  blocks from the base printing only — the JP site's parallels, which fill
  real gaps, are still used. It also labels a Lv.2 Digi-Egg's inherited effect
  [Effect], and invents a main effect for P-059…061; both are corrected in
  `mergePrintings` too.
- **digimoncard.io** — a wiki-derived mirror, the only source for sets neither
  official site has published. It has ONE unlabelled "second effect block",
  which is a security effect or an inherited effect; `toCardRow` files it by
  whether it opens with `[Security]`. It used to file it by card type, which
  put 34 Tamers' and 4 Options' inherited effects in the security slot. It
  also leaks wiki markup and its own block labels into card text, and puts a
  Dual card's Option-side cost in `play_cost`.
- **dtcgweb-api.digimoncard.cn** — Chinese text. Has no field for
  digivolve/DigiXros conditions, Dual halves, Link blocks or the Overflow rule,
  and inlines all of them into the effect bodies;
  `src/lib/scraper/digimon-cn.ts` splits them back out.

`COALESCE(NULLIF(excluded.x, ''), x)` in the upserts exists so a source that
CAN'T see a block never erases what another found. The flip side is that no
upsert ever removes a block: when the bad value comes from the mirror and the
official block is legitimately empty, the guard keeps the bad value. Several
rounds of bugs were exactly this, and on 2026-12-18 the audit found 132 such
blocks.

Removing them is a separate step, `scripts/reconcile-effect-blocks.ts`, the
last script of the text stage. The EN and JP scrapers record which blocks each
site printed for every card it returned (`official_blocks`), and the step
clears a block on three kinds of evidence (`src/lib/official-blocks.ts`):

- **placeholder** — the value has no words in it: a dash (`-`, `ー`), the EN
  site's way of printing an empty block, or a bare number.
- **unprinted** — both sites returned the card in this run and neither printed
  the block.
- **copy** — the JP site left the block empty and printed another block with
  the same text (a Tamer's `[Security]` line also stored as its inherited
  effect).

Every rule needs evidence from the current run. A verdict older than 12 hours
does not count, and a card a site did not return gives that site no vote. The
EN site alone is never enough (it omits EX10-012's security effect), and
neither is the JP site alone (it omits the Overflow rule printed on EX6-011 and
EX6-028). More than 200 clears in one run is refused as a parser fault rather
than a backlog. The cleared values show up in the changelog and the push like
any other edit.

A value the reconcile step clears must not come back the next night, or the
step turns into a nightly loop that hides the source of the error. That is how
it ran from 2026-12-19 to 12-22: the EN scrape wrote 36 blocks back — 27 from
its parallel printings, 9 from mislabelled Digi-Eggs — and the step cleared
them again, every night, with nothing in the changelog to show it. A repeat of the same count in the
`[reconcile]` line of the container log is the sign — fix it where the value
is parsed.

### Checking the data

```
npx tsx scripts/audit-cards.ts              # every set, both official sites
npx tsx scripts/audit-cards.ts --only=BT25
```

Read-only. Three-way (us / EN / JA), because two-way can't tell a bug from a
decision. Run it after a refresh — it is the only thing that can answer "is
anything else wrong?" with a number instead of a guess.

## The site speaks three languages

**One switch, not two.** The EN / 中 / 日 control in the sidebar used to change
only the card text and art; it now changes every word on the page as well. A
reader who picks 日 gets Japanese buttons over Japanese cards. The price,
accepted deliberately, is that English card names come with an English
interface — there is no way to ask for one and not the other, and offering two
switches for something a person thinks of as "what language is this site in"
buys a combination almost nobody wants at the cost of a setting everybody has
to read twice.

**The choice is a cookie, not a URL prefix.** Next's own guide recommends
`/[locale]/…`, and it is the wrong shape here: every card and deck link is
something people paste to each other, and a prefix either forks each of those
into three URLs or drags the sender's language along to the reader. The cookie
is `cardLang` — the name predates the widening and is **kept on purpose**,
since renaming it would silently reset every existing reader's choice.

With no cookie, `Accept-Language` decides (q-weights honoured, matched on the
primary subtag, so `zh-TW` and `zh-Hans-CN` are both the one Chinese
dictionary), and a header naming none of the three falls back to Chinese. The
switch always beats the header. All of that is `src/lib/i18n/locale.ts`, which
is pure — no `next/headers` — so the rules are tested without a request in
`tests/i18n-locale.test.ts`.

Two locale tables, and they are not the same table. `HTML_LANG` feeds
`<html lang>`, which is not decoration: Chinese and Japanese share code points
for most kanji and the browser picks the glyph shapes from that attribute, so a
Japanese page declared `zh` renders 直 and 骨 in their Chinese forms.
`INTL_LOCALE` feeds `Intl` — `zh-CN` rather than `zh-Hans`, because that is
what these dates were formatted with before the site had a second language and
a Chinese reader should see exactly the dates they always saw.

### Adding a string

Copy lives in `src/lib/i18n/sections/*.ts`, one section per area (nav, card,
deck, pool, admin, …), written three languages side by side:

```ts
export const nav = section({
  zh: { settings: "设置", cards: (n: number) => `${n} 张` },
  ja: { settings: "設定", cards: (n) => `${n} 枚` },
  en: { settings: "Settings", cards: (n) => `${n} card${n === 1 ? "" : "s"}` },
});
```

`section()` is typed with `NoInfer`, so `zh` defines the shape and a key
missing from `ja` or `en` — or one added to only one of them — is a compile
error. There is no runtime fallback to Chinese and deliberately no need for
one. A value that interpolates is a **function**, which is also why the
dictionary cannot cross the RSC boundary as a prop: functions do not
serialise, so `I18nProvider` takes the locale name and imports all three
dictionaries itself.

- Server components, server actions, route handlers: `await getMessages()`
  (`getLocale` is `cache()`d per request).
- Client components: `const { m, locale } = useI18n()`.

A placeholder must not contain "card number", "カード番号" or any other name
for a payment-card field. Safari's AutoFill classifies a field by its
placeholder, and on an iPhone a field it takes for a credit-card number gets
the password keyboard, which has no Chinese, Japanese or Korean input. The
card search was in that state in Japanese and English from 2026-09-21 to
2026-12-22. `tests/i18n-placeholder-autofill.test.ts` checks every placeholder.

A `useEffect` that reads `m` lists it in the dependency array; the provider
memoises the dictionary per language, so it re-runs on a language switch and
not otherwise.

### What is deliberately NOT translated

- **Anything written by the daemon** — `refresh.log`, the container's stdout,
  the ntfy push, `describeSchedule`'s summary in the state file. None of them
  is produced inside a request, so there is no reader whose language to take;
  they are the operator's, and the operator is one person.
- **Card data values.** Colours, card types and rarities in the filters are the
  cards' own strings, not interface copy.
- **`src/lib/keywords.ts`** is trilingual DATA: each keyword carries
  `explain: { zh, ja, en }`. It is in the guard test's allowlist for that
  reason, not as an exemption.

`tests/i18n-no-hardcoded-text.test.ts` walks `src/**`, strips comments, and
fails on any CJK outside a per-file allowlist where each entry states why —
data, a pattern matched against card text, or output with no reader. The way
this decays is not a bad translation; it is one more button next week with its
label typed straight into the JSX, which renders fine for whoever wrote it and
is invisible to everyone else. A third test fails on an allowlist entry whose
file no longer has any CJK, so the list cannot quietly turn into a blanket.

The e2e suite runs in Chinese (`playwright.config.ts` sets the browser's
language); `tests/e2e/i18n.spec.ts` is where the other two are exercised.

## 界面文案

源语言是中文 —— 先写中文,再译日文和英文。写法按产品文案,不按说话:

- 数量为 0 就写 `0 张`,不要换成「还没有」。同一个字段在任何取值下保持同一种措辞和
  格式 —— 在低值处换说法,读起来像换了一个字段,而不是同一个字段的另一个值。
- 空状态统一「暂无…」(暂无卡组 / 暂无 Passkey / 暂无记录),不写「还没有…吧」。
- 完成态只陈述事实(「已全部备齐」),不用感叹号、不用 🎉 之类的庆祝语。
- 术语一处定下就全站一致(备齐、已收集、暂无),不要同义词轮换。
- 表情符号只当图标用(📦 已收集、🔍 检索),不当情绪用。
- 能用控件本身表达的就不写说明文字:用 placeholder、禁用态、勾选态说话,
  实现细节和设计意图写进注释和 commit message,不写在页面上。

改文案时注意 e2e 里可能断言的是那句话本身,一并改。

### Manual Docker operations on the NAS (rarely needed — CI does this)

Run these in the TrueNAS shell, from the directory holding
`docker-compose.nas.yml` and its `.env`:

- Take a new image now: `docker compose -f docker-compose.nas.yml pull && docker compose -f docker-compose.nas.yml up -d`
- Apply a compose CHANGE (mounts, `user:`, `TZ`, `init`): the same command.
  Watchtower alone will not — it reuses the running container's configuration.
- Logs: `docker compose -f docker-compose.nas.yml logs -f` (the entrypoint, both
  daemons and Litestream all log to stdout). **Stdout does not survive a
  deploy** — watchtower replaces the container and its log with it.
- An error page someone saw: its 详情 shows a digest. Every server error is
  also kept, with its cause, in the data directory (`src/instrumentation.ts` →
  `lib/server-errors.ts`, last 200), so this works however many deploys later:
  `docker exec card-deck-builder grep <digest> /app/data.nosync/server-errors.log`.
  What the browser reported is beside it in `client-errors.log`.
- One-off refresh: `docker exec card-deck-builder node /app/scripts-dist/refresh-daemon.js --once cards sets`
- Verify a restore: `docker exec card-deck-builder node /app/scripts-dist/backup-daemon.js --verify`
