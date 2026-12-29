/**
 * The cards of each pack, into `set_cards` (see lib/scraper/set-cards).
 *
 * A pack does not change once it is out, so only the packs without a list and
 * the ones around their release are read. The first run reads all of them,
 * about 80 pages; after that it is one to four.
 *
 * A pack is on the card list under its category, and what Premium Bandai sells
 * where the product list links to. An announced one is not on it yet: its cards
 * are the ones whose product titles name it.
 *
 *   npx tsx scripts/scrape-digimon-set-cards.ts [--dry-run]
 */

import Database from "better-sqlite3";
import path from "node:path";
import { splitSetNames } from "../src/lib/card-sets";
import { normalizeSetKey, setKeyOfTitle } from "../src/lib/deck-version";
import { reportProgress } from "../src/lib/refresh-progress";
import { fetchWithRetry } from "../src/lib/scraper/fetch-retry";
import { parseSetCards } from "../src/lib/scraper/set-cards";

const DB_PATH = path.join(
  process.env.CDB_DATA_DIR ?? path.join(process.cwd(), "data.nosync"),
  "digimon.db",
);
const LIST_URL = "https://digimoncard.com/cards/?search=true&category=";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const DELAY_MS = 600;

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");

  const due = db
    .prepare(
      `SELECT code, name, url FROM (
         SELECT s.code, s.name_ja AS name, @list || s.category AS url, r.release_date, s.release_order
           FROM card_sets s LEFT JOIN set_releases r ON r.code = s.code
          WHERE s.category <> ''
         UNION ALL
         SELECT code, name_ja, cards_url, release_date, 0 FROM set_releases
          WHERE cards_url IS NOT NULL
            AND code NOT IN (SELECT code FROM card_sets WHERE category <> '')
       ) p
        WHERE release_date > date('now', '-60 days')
           OR NOT EXISTS (SELECT 1 FROM set_cards c WHERE c.set_code = p.code)
        ORDER BY release_order DESC`,
    )
    .all({ list: LIST_URL }) as { code: string; name: string; url: string }[];

  const remove = db.prepare("DELETE FROM set_cards WHERE set_code = ?");
  const insert = db.prepare(
    "INSERT INTO set_cards (set_code, card_code) VALUES (?, ?)",
  );
  const replace = db.transaction((code: string, cards: string[]) => {
    remove.run(code);
    for (const card of cards) insert.run(code, card);
  });
  const known = db.prepare("SELECT 1 FROM cards WHERE code = ?");
  const write = (code: string, cards: string[]) => {
    console.log(`[set-cards] ${code}: ${cards.length} cards`);
    const unknown = cards.filter((card) => !known.get(card));
    if (unknown.length > 0) {
      console.warn(`[set-cards] ${code} not in the library: ${unknown.join(" ")}`);
    }
    if (!dryRun) replace.immediate(code, cards);
  };

  let failed = 0;
  for (const [i, { code, name, url }] of due.entries()) {
    reportProgress(
      { script: "scrape-digimon-set-cards", done: i, total: due.length, note: code },
      true,
    );
    if (i > 0) await new Promise((r) => setTimeout(r, DELAY_MS));
    try {
      const res = await fetchWithRetry(url, {
        headers: { "user-agent": UA },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const cards = parseSetCards(await res.text(), { code, name });
      if (cards.length === 0) throw new Error("no cards on the page");
      write(code, cards);
    } catch (e) {
      // What is stored stays, and a pack without a list is due again next time.
      failed++;
      console.warn(`[set-cards] ${code} not read:`, e);
    }
  }

  const announced = db
    .prepare(
      `SELECT code FROM set_releases
        WHERE cards_url IS NULL AND code NOT IN (SELECT code FROM card_sets)`,
    )
    .all() as { code: string }[];
  const titled = db
    .prepare("SELECT code, set_names FROM cards WHERE set_names <> ''")
    .all() as { code: string; set_names: string }[];
  for (const { code } of announced) {
    const key = normalizeSetKey(code);
    // A title names a pack by its number: one without has no cards yet.
    const named = (title: string) => key !== null && setKeyOfTitle(title) === key;
    write(
      code,
      titled
        .filter((c) => splitSetNames(c.set_names).some(named))
        .map((c) => c.code),
    );
  }
  db.close();

  if (failed > 0 && failed === due.length) {
    console.error(`[set-cards] none of ${failed} packs could be read.`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
