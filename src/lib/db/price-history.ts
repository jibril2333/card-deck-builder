/**
 * What the shops have charged, day by day, and the one way a scraped quote is
 * written.
 *
 * `external_prices` holds one row per (shop, card, printing) and overwrites it
 * every night. `price_history` keeps the same quote with the day it took
 * effect, and only when it differs from the one before: a night moves about 70
 * of 9,500 quotes, so a year is some 25,000 rows rather than 3.5 million. A
 * price therefore holds from its row's day until the next row's.
 *
 * Unlike everything else in the card database this cannot be scraped again —
 * the shops publish today's price and nothing else.
 *
 * Shared by the migration and both price scrapers, which can run before the
 * app has ever opened the database.
 */
import type Database from "better-sqlite3";

const DDL = `
  CREATE TABLE IF NOT EXISTS price_history (
    source       TEXT NOT NULL,
    card_id      TEXT NOT NULL,
    variant_type TEXT NOT NULL,
    day          TEXT NOT NULL,        -- local "2026-12-23"
    price_yen    INTEGER NOT NULL,
    in_stock     INTEGER NOT NULL,
    PRIMARY KEY (card_id, source, variant_type, day)
  ) WITHOUT ROWID;
`;

/** The local calendar day, as "2026-12-23". */
export function localDay(at: Date = new Date()): string {
  return at.toLocaleDateString("sv");
}

/** SQLite's CURRENT_TIMESTAMP is UTC and does not say so. */
export function dayOfTimestamp(sqlite: string): string {
  return localDay(new Date(`${sqlite.replace(" ", "T")}Z`));
}

/**
 * Create the table and, for a database that already has prices, start each
 * history from the quote on file, dated the day it was read.
 */
export function ensurePriceHistory(db: Database.Database): void {
  const exists = db
    .prepare(
      `SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'price_history'`,
    )
    .get();
  if (exists) return;
  db.exec(DDL);
  const insert = db.prepare(
    `INSERT OR IGNORE INTO price_history
       (source, card_id, variant_type, day, price_yen, in_stock)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  const rows = db
    .prepare(
      `SELECT source, card_id, variant_type, price_yen, in_stock, fetched_at
         FROM external_prices`,
    )
    .all() as {
    source: string;
    card_id: string;
    variant_type: string;
    price_yen: number;
    in_stock: number;
    fetched_at: string;
  }[];
  for (const r of rows) {
    insert.run(
      r.source,
      r.card_id,
      r.variant_type,
      dayOfTimestamp(r.fetched_at),
      r.price_yen,
      r.in_stock,
    );
  }
}

export type ScrapedQuote = {
  cardId: string;
  variant: "base" | "parallel";
  price: number;
  inStock: boolean;
  /** The shop's own product id, where the shop has one. */
  itemCode?: string | null;
};

/**
 * A function that records one shop's quote: the current price, and a history
 * row when the price or the stock changed.
 */
export function quoteWriter(
  db: Database.Database,
  source: string,
): (q: ScrapedQuote, day?: string) => void {
  // Migration 41, for a database the app has not opened yet. ALTER is not
  // idempotent — ask first.
  const cols = db.prepare("PRAGMA table_info(external_prices)").all() as {
    name: string;
  }[];
  if (!cols.some((c) => c.name === "item_code")) {
    db.exec("ALTER TABLE external_prices ADD COLUMN item_code TEXT");
  }
  db.transaction(() => ensurePriceHistory(db)).immediate();

  const current = db.prepare(
    `INSERT INTO external_prices
       (source, card_id, variant_type, price_yen, in_stock, item_code, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(source, card_id, variant_type) DO UPDATE SET
       price_yen = excluded.price_yen,
       in_stock = excluded.in_stock,
       item_code = excluded.item_code,
       fetched_at = excluded.fetched_at`,
  );
  const last = db.prepare(
    `SELECT price_yen, in_stock FROM price_history
      WHERE card_id = ? AND source = ? AND variant_type = ?
      ORDER BY day DESC LIMIT 1`,
  );
  // A second run on the same day replaces that day's row.
  const record = db.prepare(
    `INSERT INTO price_history
       (source, card_id, variant_type, day, price_yen, in_stock)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(card_id, source, variant_type, day) DO UPDATE SET
       price_yen = excluded.price_yen,
       in_stock = excluded.in_stock`,
  );

  const tx = db.transaction((q: ScrapedQuote, day: string) => {
    const stock = q.inStock ? 1 : 0;
    current.run(source, q.cardId, q.variant, q.price, stock, q.itemCode ?? null);
    const prev = last.get(q.cardId, source, q.variant) as
      | { price_yen: number; in_stock: number }
      | undefined;
    if (!prev || prev.price_yen !== q.price || prev.in_stock !== stock) {
      record.run(source, q.cardId, q.variant, day, q.price, stock);
    }
  });
  return (q, day = localDay()) => tx.immediate(q, day);
}
