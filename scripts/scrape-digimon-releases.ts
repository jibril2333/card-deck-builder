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
import { parseReleases, type ScrapedRelease } from "../src/lib/scraper/releases";

const DB_PATH = path.join(
  process.env.CDB_DATA_DIR ?? path.join(process.cwd(), "data.nosync"),
  "digimon.db",
);
const JA_URL = "https://digimoncard.com/products/";
const EN_URL = "https://world.digimoncard.com/products/";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const progress = (done: number, note: string) =>
  reportProgress({ script: "scrape-digimon-releases", done, total: 3, note }, true);

async function read(url: string): Promise<ScrapedRelease[]> {
  const res = await fetchWithRetry(url, { headers: { "user-agent": UA } });
  if (!res.ok) throw new Error(`GET ${url} failed: ${res.status}`);
  return parseReleases(await res.text(), url);
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  progress(0, "抓取发售日");
  const dated = (await read(JA_URL)).filter((r) => r.release_date);

  // Too few means the page changed shape; keep what is there.
  if (dated.length < 50) {
    console.error(
      `[releases] only ${dated.length} dated packs parsed — the product page must have changed. Refusing to write.`,
    );
    process.exit(1);
  }

  // English titles only. Without them a pack shows its Japanese one, so this
  // site being down is no reason to lose the dates.
  progress(1, "抓取英文名");
  const english = new Map<string, string>();
  try {
    for (const r of await read(EN_URL)) english.set(r.code, r.name);
  } catch (e) {
    console.warn("[releases] no English titles this time:", e);
  }

  console.log(
    `[releases] ${dated.length} dated packs, ${english.size} English titles, first: ${dated[0].code} ${dated[0].release_date}`,
  );
  if (dryRun) {
    for (const r of dated.slice(0, 6)) console.log(" ", r, english.get(r.code));
    return;
  }

  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  progress(2, `写入 ${dated.length} 个发售日`);
  db.transaction(() => {
    const known = db
      .prepare("SELECT code, name_en FROM set_releases WHERE name_en IS NOT NULL")
      .all() as { code: string; name_en: string }[];
    for (const k of known)
      if (!english.has(k.code)) english.set(k.code, k.name_en);
    db.exec("DELETE FROM set_releases");
    const insert = db.prepare(
      `INSERT INTO set_releases
         (code, name_ja, name_en, release_date, price, image_url, page_url)
       VALUES (@code, @name, @name_en, @release_date, @price, @image_url, @page_url)`,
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
