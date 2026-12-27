/**
 * Push a refresh result to ntfy.
 *
 *   npx tsx scripts/notify-refresh.ts <ok|partial|failed> '<summary json>' \
 *     ['<failures json>']
 *
 * Called by the refresh daemon at the very end of a run. It NEVER fails the
 * refresh: a scraped, validated, swapped-in database is not worth throwing
 * away because a notification didn't send, so every error path here logs and
 * exits 0.
 *
 * Configuration comes from `data.nosync/ntfy.json`, written by the admin page
 * (server / topic / token / link). Environment variables override it, which is how
 * the tests point it at a stand-in server:
 *
 *   CDB_NTFY_URL=https://ntfy.example.com/dcg   # topic may be on the URL
 *   CDB_NTFY_TOKEN=tk_…
 *
 * Nothing configured = the feature is off and this is a no-op. Deliberately
 * quiet: a machine that was never given a token shouldn't log an error every
 * Monday at 04:30.
 */

import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { adminEmails } from "../src/lib/auth/admin-emails";
import { localDay } from "../src/lib/db/price-history";
import { readRefreshDetails } from "../src/lib/db/refresh-details";
import { listWatchedCards } from "../src/lib/db/watched-cards";
import { GAMES } from "../src/lib/games";
import { readJsonFile } from "../src/lib/json-file";
import { findPriceDrops, parsePriceReferences } from "../src/lib/price-watch";
import {
  adminLink,
  buildPriceDropNotification,
  buildRefreshNotification,
  sendNtfy,
  type Notification,
  type RefreshDetails,
  type RefreshSummary,
} from "../src/lib/refresh-notify";
import type { RefreshFailure, RefreshOutcome } from "../src/lib/refresh-result";
import {
  buildHealthNotification,
  healthReport,
} from "../src/lib/scrape-health";
import {
  EMPTY_NTFY,
  ntfyReady,
  parseNtfyConfig,
  type NtfyConfig,
} from "../src/lib/ntfy-config";

const ROOT = process.env.CDB_PROJECT_DIR ?? path.resolve(__dirname, "..");
const DATA_DIR = process.env.CDB_DATA_DIR ?? path.join(ROOT, "data.nosync");

/**
 * The admin page's settings, unless the environment says otherwise.
 *
 * The env override exists for tests and for a one-off `CDB_NTFY_URL=… npx tsx
 * scripts/notify-refresh.ts …` by hand; the file is what the scheduled run
 * actually uses.
 */
function loadConfig(): NtfyConfig {
  if (process.env.CDB_NTFY_URL && process.env.CDB_NTFY_TOKEN) {
    return parseNtfyConfig({
      enabled: true,
      url: process.env.CDB_NTFY_URL,
      topic: process.env.CDB_NTFY_TOPIC ?? "",
      token: process.env.CDB_NTFY_TOKEN,
    });
  }
  const raw = readJsonFile(path.join(DATA_DIR, "ntfy.json"));
  return raw === undefined ? EMPTY_NTFY : parseNtfyConfig(raw);
}

async function send(note: Notification): Promise<boolean> {
  const cfg = loadConfig();
  if (!ntfyReady(cfg)) {
    console.error("[ntfy] not configured — skipping (管理页 → 更新通知)");
    return false;
  }
  const r = await sendNtfy(cfg, note);
  console.error(r.ok ? `[ntfy] sent: ${note.title}` : `[ntfy] ${r.error}`);
  return r.ok;
}

/**
 * Tell the phone when a source's yield changed level — died, dropped, or came
 * back. Silent on every ordinary run; see lib/scrape-health.
 */
async function sendHealth(adminUrl: string): Promise<void> {
  const note = buildHealthNotification(healthReport(), { adminUrl });
  if (note) await send(note);
}

/**
 * Tell the phone when a card a starred deck is short of got cheaper.
 *
 * Compares against `price-watch.json`, so it needs no telling whether this run
 * included the prices: when they did not move, there is nothing to say. The
 * file is written only once the push is out — a server that was down tonight
 * gets the same drops tomorrow.
 */
async function sendPriceDrops(siteUrl: string): Promise<void> {
  const cfg = loadConfig();
  if (!ntfyReady(cfg) || !cfg.priceDrops) return;

  const db = new Database(GAMES.digimon.dbPath, {
    readonly: true,
    fileMustExist: true,
  });
  let cards;
  try {
    db.prepare("ATTACH DATABASE ? AS user").run(GAMES.digimon.userDbPath);
    cards = listWatchedCards(db, {
      adminEmails: adminEmails(),
      today: localDay(),
    });
  } finally {
    db.close();
  }

  const file = path.join(DATA_DIR, "price-watch.json");
  const { drops, next } = findPriceDrops(
    cards,
    parsePriceReferences(readJsonFile(file)),
    cfg.priceDropMin,
  );
  const note = buildPriceDropNotification(drops, { siteUrl });
  if (note && !(await send(note))) return;
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

/** The changed cards by name; without them the message still has the counts. */
function loadDetails(summary: RefreshSummary): RefreshDetails | undefined {
  if (!summary.runAt || !summary.total) return undefined;
  try {
    const db = new Database(GAMES.digimon.dbPath, {
      readonly: true,
      fileMustExist: true,
    });
    try {
      return readRefreshDetails(db, summary.runAt);
    } finally {
      db.close();
    }
  } catch (e) {
    console.error(`[ntfy] details: ${(e as Error).message}`);
    return undefined;
  }
}

/** One of the daemon's JSON arguments; unreadable is logged and empty. */
function parseArg<T>(name: string, raw: string | undefined, empty: T): T {
  if (!raw) return empty;
  try {
    return JSON.parse(raw) as T;
  } catch {
    console.error(`[ntfy] unreadable ${name} JSON — treated as empty`);
    return empty;
  }
}

async function main() {
  const siteUrl = loadConfig().siteUrl ?? "";
  const [kind, summaryArg, failuresArg] = process.argv.slice(2);

  // Source health goes out whatever the outcome, and before the run's own
  // result: a script that failed outright is the loud case, and the quiet one
  // — a source that still exits 0 while returning nothing — is exactly what
  // would otherwise be buried under it.
  await sendHealth(adminLink(siteUrl));

  // Whatever the outcome too: prices written while some other source failed
  // are still tonight's prices. Its own catch, so that a database it cannot
  // read does not cost the message about the run itself.
  await sendPriceDrops(siteUrl).catch((e) =>
    console.error(`[ntfy] price drops: ${(e as Error).message}`),
  );

  if (kind !== "ok" && kind !== "partial" && kind !== "failed") {
    console.error(
      "usage: notify-refresh.ts <ok|partial|failed> '<summary json>' ['<failures json>']",
    );
    return;
  }
  const outcome: RefreshOutcome = kind;

  const summary = parseArg<RefreshSummary>("summary", summaryArg, {});
  const note = buildRefreshNotification(summary, {
    outcome,
    failures: parseArg<RefreshFailure[]>("failures", failuresArg, []),
    details: loadDetails(summary),
    siteUrl,
  });
  if (!note) {
    console.error("[ntfy] nothing changed — not sending");
    return;
  }
  await send(note);
}

// Never let a notification failure surface as a refresh failure.
main().catch((e) => {
  console.error(`[ntfy] ${e instanceof Error ? e.message : String(e)}`);
  process.exit(0);
});
