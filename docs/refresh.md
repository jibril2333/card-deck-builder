# Refreshing card data

The refresh runs inside the container and writes the live database. Go through
the daemon; do not run a scraper by hand against a live database.

```
# on the NAS
sudo docker exec card-deck-builder node /app/scripts-dist/refresh-daemon.js --once
sudo docker exec card-deck-builder node /app/scripts-dist/refresh-daemon.js --once cards text art
# from a checkout (dev database)
npx tsx scripts/refresh-daemon.ts --once cards
```

## Stages

`src/lib/refresh-stages.ts` is the list, in run order: `cards` (new cards) ·
`sets` (the pack list, release dates, then what each pack holds) · `text` (en, zh, ja, then the reconcile step) · `art` (en and ja alt
arts) · `keywords` · `rulings` · `prices` (both shops at once, with the kana
readings; about an hour) · `restrictions`.

Only `prices` runs its scripts in parallel. They talk to different shops, so
each shop sees the same request rate. The text scripts depend on each other's
order, and `tests/refresh-stages.test.ts` pins that.

## What starts a run

1. **The schedule** in 设置 → 自动更新, which has its own time zone. The daemon
   ticks every minute and compares the latest due time with the last one it
   ran, so a new database starts filling at once.
2. **立即更新** in 设置. The app only writes `refresh-request`; the daemon takes
   it on its next tick.
3. **`--once`**, as above.

The daemon runs only with `CDB_REFRESH_IN_CONTAINER=1`. It needs a filesystem
with real locks; see [deploy.md](deploy.md#sqlite-and-file-locks).

## Safety

There is no staging copy, so writes land as they happen. In its place:

- Each scraper refuses to write a set that comes back empty or malformed
  (`sanityOk`).
- `.refresh-before.db` is a full snapshot taken before every run. It is the
  changelog's "before" side and the restore point.
- The requests a whole stage depends on go through `fetchWithRetry`
  (`src/lib/scraper/fetch-retry.ts`): three attempts, 10s then 60s apart, for a
  network error, a 5xx or a 429. The per-set scrapers skip a failed set and
  carry on.

A script that fails does not stop the ones after it. Each reads its own source
and upserts, so none needs the one before it to have succeeded; the reconcile
step is the only one that removes anything, and it acts only on what the
official sites printed in this run. The changelog is written whatever failed,
because the next run's snapshot already contains what the others wrote.

A run ends as `ok`, `partial` (some scripts failed) or `failed` (all of them
did). The status file lists each failure with its stage, script and reason. The
reason is the last message on the script's stderr
(`src/lib/refresh-result.ts`), so a script that gives up prints the error
itself, not only its message: for a failed request the cause is the useful half.

A set with no cards is usually one the site has not published yet. The metadata
scraper reports those prefixes separately; a changed page shows up as the run
total going to zero.

## Interruptions

A push to `main` replaces the container, including in the middle of a run.
`refresh-resume.json` holds the stages not finished. The daemon reads it at
startup and carries on (`trigger: "resume"`), starting the interrupted stage
again from its beginning. The file also carries the start time and the failures
so far, and the snapshot is kept, so the changelog and the notification cover
the whole run. The panel shows 已暂停,重启后继续 while a status says
"running", no lock is held and that file exists.

There is no SIGTERM handler: the daemon is not PID 1, and an interruption is
detected from the file afterwards.

Every price run asks for every card. Skipping recently priced cards leaves
stale prices, and leaves a newly added column empty for the rows it skips.

## Files in the data directory

| file | written by | holds |
|---|---|---|
| `refresh-status.json` | the daemon | the stage that is running, or the last result and what failed in it |
| `refresh-progress-<script>.json` | each script | how far through its list it is |
| `refresh.log` | the daemon | the log |
| `refresh-schedule.json` | the app | the schedule |
| `scrape-health.json` | each scraper | how much each source returned |
| `price-watch.json` | `notify-refresh.ts` | reference prices for the drop alert |

Each has one writer. Every script calls `reportProgress()` over the list it
walks and has a name in `admin.scriptLabel` in the dictionary; `tests/refresh-stages.test.ts` fails
without either. `readProgress()` ignores anything older than five minutes.

An e2e that plants one of these files reads the server's data directory from
`tests/e2e/.datadir`; a spec's own `CDB_DATA_DIR` points somewhere else.

## A source that returns less without failing

`src/lib/scrape-health.ts` covers a page that still answers 200 but no longer
parses. Each scrape records what it got (`recordSourceRun(source, n)`) and is
judged against the best of its last five runs:

- **dead** — nothing, when it used to return something
- **warn** — under 70% of that
- **ok** — everything else, including a first run

The best of five, because against the previous run alone a source could decay a
few percent a day and never trip. What a source reports is a stock (how many
cards have text), not a flow (how many changed). A run narrowed by `--only`,
`--limit`, `--missing`, `--codes` or `--dry-run` records nothing
(`isPartialRun()`).

## Notifications (ntfy)

`scripts/notify-refresh.ts` pushes at the end of a run. The message is built in
`src/lib/refresh-notify.ts`.

- **The data changed.** New cards and ban list moves are named, up to eight
  lines; the rest is counted. A run that changed nothing sends nothing.
- **A source failed.** One line per source with its reason, in the same message
  as what the others changed. It is sent even when nothing changed. The highest
  priority is for a run in which every source failed.
- **A source changed level**, including its recovery.
- **A missing card got cheaper.** See [prices.md](prices.md#price-drops).

Every title is `DCG Deck · <what happened>` behind the site's emoji
(`SITE_SHORT_NAME` and `SITE_NTFY_TAG` in `src/lib/site.ts`), which `sendNtfy`
adds, so that pushes from several projects can be told apart on one screen. The
only other emoji is ⚠️, for something broken. A title names one thing — a ban
list change before a failure, a failure before new cards — and a tap opens the
page for it.

With the iOS app on the phone a tap opens the app instead. ntfy opens one
address and tries no other when that fails, so the choice is made when the push
is sent: whenever the app comes to the front it tells
`PUT /api/v1/admin/ntfy/app` until when its signature is valid (seven days with
a free developer account), and until then `click` is the app's own link,
`dcgdeck://` with the path of the page. The page itself is then behind the
打开网页 button, for a phone the app was removed from.

Everything is set in 设置 → 更新通知 and stored in `ntfy.json` (0600): server,
topic, token, 通知跳转网址 and the drop alert. The scripts that send have no
request to take an address from, so the panel offers the one it is open at;
without one a notification has no link. `CDB_NTFY_URL` + `CDB_NTFY_TOKEN`
override the file, which is how the tests use a stand-in server.

The token is write-only over HTTP: `GET /api/admin/ntfy` returns whether one is
set and a few characters of it, and saving a blank field keeps it. A failed
push never fails a refresh.

A server with `auth-default-access: deny-all` needs a write-only user for the
topic, created once where ntfy runs:

```
docker exec -e NTFY_PASSWORD="$(openssl rand -base64 24)" ntfy \
  ntfy user add --role=user card-deck-builder
docker exec ntfy ntfy access card-deck-builder <topic> write
docker exec ntfy ntfy token add --expires=never --label="cdb refresh" card-deck-builder
```

## Who may start one

Administrators only: a refresh is an hour of scraping that rewrites the live
card database. Admin comes from `CDB_ADMIN_EMAILS` (checked first, survives the
account row being restored from a backup) or `users.is_admin`. With neither,
nobody is an administrator and the panels are not shown.

An empty account table gets an `admin@localhost` account with a random password
printed once to the container log (`db/bootstrap-admin.ts`).
`CDB_ADMIN_PASSWORD` sets the password, `CDB_BOOTSTRAP_ADMIN=off` turns the
account off. There is no fixed default password, because the image is public.
