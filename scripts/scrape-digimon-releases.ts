/**
 * Release dates, prices and packaging of the packs, announced ones included.
 *
 * Rows land in `set_releases` (see lib/scraper/releases for the source). The
 * page is the whole list every time, so the table is replaced: a pack that
 * was renamed or withdrawn does not stay behind.
 *
 *   npx tsx scripts/scrape-digimon-releases.ts [--dry-run]
 */

import Database from "better-sqlite3";
import path from "node:path";
import { reportProgress } from "../src/lib/refresh-progress";
import { fetchWithRetry } from "../src/lib/scraper/fetch-retry";
import {
  codeInCards,
  eventOf,
  keyOfPage,
  parseEventStart,
  parseReleases,
  type ScrapedRelease,
} from "../src/lib/scraper/releases";
import { parseSetCards } from "../src/lib/scraper/set-cards";

const DB_PATH = path.join(
  process.env.CDB_DATA_DIR ?? path.join(process.cwd(), "data.nosync"),
  "digimon.db",
);
const JA_URL = "https://digimoncard.com/products/";
const EN_URL = "https://world.digimoncard.com/products/";
const SEARCH_URL = "https://digimoncard.com/cards/?search=true&free=";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const DELAY_MS = 600;

const progress = (done: number, note: string) =>
  reportProgress({ script: "scrape-digimon-releases", done, total: 4, note }, true);

async function read(url: string): Promise<ScrapedRelease[]> {
  const res = await fetchWithRetry(url, { headers: { "user-agent": UA } });
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`);
  return parseReleases(await res.text(), url);
}

type Dated = ScrapedRelease & { code: string; release_date: string };

/** One more page, for one product: not worth the wait of a retry. */
async function page(url: string): Promise<string> {
  await new Promise((r) => setTimeout(r, DELAY_MS));
  const res = await fetch(url, {
    headers: { "user-agent": UA },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`);
  return res.text();
}

/** The number or date the product list leaves out, where another page has it. */
async function complete(r: ScrapedRelease): Promise<ScrapedRelease> {
  if (r.code === null) {
    const key = { ...r, code: keyOfPage(r.page_url) };
    if (!r.cards_url) return key;
    const cards = await page(r.cards_url);
    const code = codeInCards(cards, r.name);
    if (code) return { ...r, code };
    // One product's button leads to the cards of another.
    if (parseSetCards(cards, key).length > 0) return key;
    return { ...key, cards_url: SEARCH_URL + encodeURIComponent(r.name) };
  }
  if (r.release_date === null) {
    const event = eventOf(await page(r.page_url), r.page_url);
    if (event) return { ...r, release_date: parseEventStart(await page(event)) };
  }
  return r;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  progress(0, "抓取发售日");
  const listed = await read(JA_URL);

  const db = new Database(DB_PATH, { readonly: dryRun });
  const before = new Map(
    (
      db
        .prepare("SELECT code, name_en, release_date, page_url FROM set_releases")
        .all() as {
        code: string;
        name_en: string | null;
        release_date: string;
        page_url: string;
      }[]
    ).map((r) => [r.page_url, r]),
  );

  progress(1, "补查编号和首发日");
  const dated: Dated[] = [];
  for (const r of listed) {
    let full = r;
    try {
      full = await complete(r);
    } catch (e) {
      console.warn(`[releases] ${r.name} not completed:`, e);
    }
    const code = full.code ?? before.get(r.page_url)?.code;
    const release_date = full.release_date ?? before.get(r.page_url)?.release_date;
    if (!code || !release_date || dated.some((d) => d.code === code)) continue;
    dated.push({ ...full, code, release_date });
  }

  // Too few means the page changed shape; keep what is there.
  if (dated.length < 50) {
    console.error(
      `[releases] only ${dated.length} dated packs parsed — the product page must have changed. Refusing to write.`,
    );
    process.exit(1);
  }

  // English titles only. Without them a pack shows its Japanese one, so this
  // site being down is no reason to lose the dates.
  progress(2, "抓取英文名");
  const english = new Map<string, string>();
  try {
    for (const r of await read(EN_URL)) if (r.code) english.set(r.code, r.name);
  } catch (e) {
    console.warn("[releases] no English titles this time:", e);
  }

  console.log(
    `[releases] ${dated.length} dated packs, ${english.size} English titles, first: ${dated[0].code} ${dated[0].release_date}`,
  );
  if (dryRun) {
    for (const r of dated.slice(0, 6)) console.log(" ", r, english.get(r.code));
    db.close();
    return;
  }

  db.pragma("journal_mode = WAL");
  progress(3, `写入 ${dated.length} 个发售日`);
  db.transaction(() => {
    for (const k of before.values())
      if (k.name_en && !english.has(k.code)) english.set(k.code, k.name_en);
    db.exec("DELETE FROM set_releases");
    const insert = db.prepare(
      `INSERT INTO set_releases
         (code, name_ja, name_en, release_date, price, image_url, page_url, cards_url)
       VALUES (@code, @name, @name_en, @release_date, @price, @image_url, @page_url, @cards_url)`,
    );
    for (const r of dated)
      insert.run({ ...r, name_en: english.get(r.code) ?? null });
  }).immediate();
  console.log("[releases] done.");
  db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
