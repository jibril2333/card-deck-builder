import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import {
  dayOfTimestamp,
  ensurePriceHistory,
  quoteWriter,
} from "@/lib/db/price-history";

/** The table as migration 10 left it: no `item_code`, no history. */
let db: Database.Database;
beforeEach(() => {
  db = new Database(":memory:");
  db.exec(`CREATE TABLE external_prices (
    source TEXT NOT NULL, card_id TEXT NOT NULL, variant_type TEXT NOT NULL,
    price_yen INTEGER NOT NULL, in_stock INTEGER NOT NULL DEFAULT 1,
    fetched_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (source, card_id, variant_type))`);
});
afterEach(() => db.close());

const history = () =>
  db
    .prepare(
      "SELECT source, day, price_yen AS price, in_stock AS stock FROM price_history ORDER BY day, source",
    )
    .all();

describe("quoteWriter", () => {
  const q = (price: number, inStock = true) => ({
    cardId: "BT1-084",
    variant: "base" as const,
    price,
    inStock,
  });

  it("adds a history row only when the price or the stock changes", () => {
    const write = quoteWriter(db, "pao");
    write(q(200), "2026-12-01");
    write(q(200), "2026-12-02");
    write(q(180), "2026-12-03");
    write(q(180, false), "2026-12-04");
    write(q(180, false), "2026-12-05");
    expect(history()).toEqual([
      { source: "pao", day: "2026-12-01", price: 200, stock: 1 },
      { source: "pao", day: "2026-12-03", price: 180, stock: 1 },
      { source: "pao", day: "2026-12-04", price: 180, stock: 0 },
    ]);
    expect(
      db.prepare("SELECT price_yen, in_stock FROM external_prices").get(),
    ).toEqual({ price_yen: 180, in_stock: 0 });
  });

  it("replaces the day's row when a second run finds another price", () => {
    const write = quoteWriter(db, "pao");
    write(q(200), "2026-12-01");
    write(q(190), "2026-12-01");
    expect(history()).toEqual([
      { source: "pao", day: "2026-12-01", price: 190, stock: 1 },
    ]);
  });

  it("keeps the shops apart, and the product id where there is one", () => {
    quoteWriter(db, "cardrush")(q(300), "2026-12-01");
    quoteWriter(db, "pao")({ ...q(200), itemCode: "000078801" }, "2026-12-01");
    expect(history()).toHaveLength(2);
    expect(
      db.prepare("SELECT source, item_code FROM external_prices ORDER BY 1").all(),
    ).toEqual([
      { source: "cardrush", item_code: null },
      { source: "pao", item_code: "000078801" },
    ]);
  });
});

describe("ensurePriceHistory", () => {
  it("starts from the prices on file, dated the day they were read", () => {
    db.exec(`INSERT INTO external_prices VALUES
      ('pao', 'BT1-084', 'base', 200, 1, '2026-12-15 03:00:00')`);
    ensurePriceHistory(db);
    ensurePriceHistory(db);
    expect(history()).toEqual([
      {
        source: "pao",
        day: dayOfTimestamp("2026-12-15 03:00:00"),
        price: 200,
        stock: 1,
      },
    ]);
  });
});
