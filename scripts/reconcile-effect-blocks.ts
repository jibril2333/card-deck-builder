/**
 * Remove the text blocks the official sites say a card does not have.
 *
 * Last script of the text stage. By now this run's EN and JP scrapes have
 * written every block either site printed and recorded what each one printed
 * (`official_blocks`). What is left is the one thing an upsert never does —
 * take a value away. The three rules, and the evidence each one requires, are
 * in `src/lib/official-blocks.ts`.
 *
 *   npx tsx scripts/reconcile-effect-blocks.ts             # apply
 *   npx tsx scripts/reconcile-effect-blocks.ts --dry-run   # list, change nothing
 */

import Database from "better-sqlite3";
import path from "node:path";
import {
  OFFICIAL_BLOCKS_DDL,
  SLOTS,
  planClears,
  type CardBlocks,
  type Slot,
  type Source,
} from "../src/lib/official-blocks";
import { reportProgress } from "../src/lib/refresh-progress";

const DB_PATH = path.join(
  process.env.CDB_DATA_DIR ?? path.join(process.cwd(), "data.nosync"),
  "digimon.db",
);

/**
 * A verdict older than this is from an earlier run, or from a set this run's
 * scrape skipped (fetch failed, sanity gate refused) — either way it is not
 * evidence about the card as the site shows it today.
 */
const FRESH_MS = 12 * 60 * 60 * 1000;

/**
 * More than this in one run is not a backlog. It is a parser that stopped
 * seeing a block — the site's markup changed and every card now "prints
 * nothing" there — and acting on it would strip real text from thousands of
 * cards. The first run on production clears 132.
 */
const MAX_CLEARS = 200;

function main() {
  const dryRun = process.argv.includes("--dry-run");
  const script = "reconcile-effect-blocks";
  reportProgress({ script, done: 0, total: 1, note: "核对效果栏" }, true);

  const db = new Database(DB_PATH, { timeout: 5_000 });
  db.exec(OFFICIAL_BLOCKS_DDL);

  const since = new Date(Date.now() - FRESH_MS).toISOString();
  const printed: Record<Source, Map<string, Set<Slot>>> = {
    en: new Map(),
    ja: new Map(),
  };
  const verdicts = db
    .prepare("SELECT source, code, printed FROM official_blocks WHERE seen_at >= ?")
    .all(since) as { source: string; code: string; printed: string }[];
  for (const v of verdicts) {
    if (v.source !== "en" && v.source !== "ja") continue;
    printed[v.source].set(
      v.code,
      new Set(v.printed.split(",").filter(Boolean) as Slot[]),
    );
  }

  const cards = db
    .prepare(`SELECT code, ${SLOTS.join(", ")} FROM cards`)
    .all() as CardBlocks[];
  const plan = planClears(cards, printed);

  const byRule = new Map<string, number>();
  for (const c of plan) byRule.set(c.rule, (byRule.get(c.rule) ?? 0) + 1);
  console.log(
    `[reconcile] verdicts: en ${printed.en.size}, ja ${printed.ja.size} · ` +
      `${plan.length} block(s) to clear` +
      (plan.length ? ` (${[...byRule].map(([r, n]) => `${r} ${n}`).join(", ")})` : ""),
  );
  for (const c of plan) {
    console.log(
      `  ${c.code} ${c.slot} [${c.rule}] ${JSON.stringify(c.value.slice(0, 60))}`,
    );
  }

  if (plan.length > MAX_CLEARS) {
    console.error(
      `[reconcile] REFUSING: ${plan.length} blocks exceeds the cap of ${MAX_CLEARS}. ` +
        `That many at once means a parser stopped seeing a block, not that the ` +
        `cards changed. Nothing was cleared.`,
    );
  } else if (!dryRun && plan.length > 0) {
    const update = Object.fromEntries(
      SLOTS.map((s) => [
        s,
        // The value guard means a block some other writer changed in the
        // meantime is left for the next run to judge.
        db.prepare(`UPDATE cards SET ${s} = NULL WHERE code = ? AND ${s} = ?`),
      ]),
    ) as Record<Slot, Database.Statement>;
    let cleared = 0;
    db.transaction(() => {
      for (const c of plan) cleared += update[c.slot].run(c.code, c.value).changes;
    }).immediate();
    console.log(`[reconcile] cleared ${cleared}`);
  } else if (dryRun) {
    console.log("[reconcile] dry-run — nothing written");
  }

  db.close();
  reportProgress({ script, done: 1, total: 1 }, true);
}

main();
