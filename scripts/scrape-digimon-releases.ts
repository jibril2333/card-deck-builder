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

/** The number the product list leaves out, or what stands in for it. */
async function numbered(r: ScrapedRelease): Promise<ScrapedRelease> {
  const key = { ...r, code: keyOfPage(r.page_url) };
  if (!r.cards_url) return key;
  const cards = await page(r.cards_url);
  const code = codeInCards(cards, r.name);
  if (code) return { ...r, code };
  if (parseSetCards(cards, key).length > 0) return key;
  // A button can lead to another product's cards, or to none. A name that ends
  // in brackets has there what tells it from its like: （ラストティラノモン）.
  const search = r.name.match(/（[^（）]+）$/)?.[0] ?? r.name;
  return { ...key, cards_url: SEARCH_URL + encodeURIComponent(search) };
}

/** The date the product list leaves out, where the product was at an event. */
async function dateOf(r: ScrapedRelease): Promise<string | null> {
  const event = eventOf(await page(r.page_url), r.page_url);
  return event ? parseEventStart(await page(event)) : null;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  progress(0, "抓取发售日");
  const listed = await read(JA_URL);

  const db = new Database(DB_PATH, { readonly: dryRun });
  const before = new Map(
    (
      db
        .prepare(
          "SELECT code, name_en, release_date, page_url, cards_url FROM set_releases",
        )
        .all() as {
        code: string;
        name_en: string | null;
        release_date: string;
        page_url: string;
        cards_url: string | null;
      }[]
    ).map((r) => [r.page_url, r]),
  );

  progress(1, "补查编号和首发日");
  const dated: Dated[] = [];
  for (const r of listed) {
    const known = before.get(r.page_url);
    let full = r;
    try {
      // Looked up once: the cards of a product stay where they were found.
      if (r.code === null)
        full = known?.cards_url
          ? { ...r, code: known.code, cards_url: known.cards_url }
          : await numbered(r);
      if (r.release_date === null)
        full = { ...full, release_date: await dateOf(r) };
    } catch (e) {
      console.warn(`[releases] ${r.name} not completed:`, e);
    }
    const code = full.code ?? known?.code;
    const release_date = full.release_date ?? known?.release_date;
    if (!code || !release_date) {
      console.warn(`[releases] ${r.name} left out: no ${code ? "date" : "code"}`);
      continue;
    }
    if (dated.some((d) => d.code === code)) continue;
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
         (code, premium, name_ja, name_en, release_date, price, image_url, page_url, cards_url)
       VALUES (@code, @premium, @name, @name_en, @release_date, @price, @image_url, @page_url, @cards_url)`,
    );
    for (const r of dated)
      insert.run({
        ...r,
        premium: r.premium ? 1 : 0,
        name_en: english.get(r.code) ?? null,
      });
  }).immediate();
  console.log("[releases] done.");
  db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
