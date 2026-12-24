/**
 * The cards the operator is still short of, with what they cost.
 *
 * "Short of" is the 缺卡统计 tool's definition: a starred deck, and fewer
 * bought than the deck lists. Whose decks: the administrators', because the
 * notification goes to the operator's phone and a friend's shopping list does
 * not belong there.
 *
 * Takes a plain connection to the card database with the user database
 * attached as `user`: this runs in the refresh, outside the app.
 */
import type Database from "better-sqlite3";
import { SHOPS, type ShopId } from "../shops";
import type { WatchedCard } from "../price-watch";

export function listWatchedCards(
  db: Database.Database,
  opts: { adminEmails: string[]; today: string },
): WatchedCard[] {
  const cards = db
    .prepare(
      `SELECT DISTINCT c.id, c.code,
              COALESCE(NULLIF(t.name, ''), c.name) AS name
         FROM user.decks d
         JOIN user.users u ON u.id = d.user_id
         JOIN user.deck_cards dc ON dc.deck_id = d.id
         JOIN cards c ON c.id = dc.card_id
         LEFT JOIN card_translations t ON t.code = c.code AND t.lang = 'zh'
        WHERE d.pinned = 1
          AND COALESCE(dc.purchased, 0) < dc.quantity
          AND (u.is_admin = 1
               OR LOWER(u.email) IN (SELECT value FROM json_each(?)))
        ORDER BY c.code`,
    )
    .all(JSON.stringify(opts.adminEmails)) as {
    id: string;
    code: string;
    name: string;
  }[];

  // A shop that stopped listing the card leaves its last quote behind, still
  // marked in stock. One that no recent run has seen is not for sale.
  const now = db.prepare(
    `SELECT source, price_yen FROM external_prices
      WHERE card_id = ? AND variant_type = 'base' AND in_stock = 1
        AND fetched_at >= datetime('now', '-2 days')
      ORDER BY price_yen LIMIT 1`,
  );
  const before = db.prepare(
    `SELECT MIN(h.price_yen) AS price FROM price_history h
      WHERE h.card_id = ? AND h.variant_type = 'base' AND h.in_stock = 1
        AND h.day = (SELECT MAX(x.day) FROM price_history x
                      WHERE x.card_id = h.card_id AND x.source = h.source
                        AND x.variant_type = h.variant_type AND x.day < ?)`,
  );
  return cards.map((c) => {
    const q = now.get(c.id) as
      | { source: string; price_yen: number }
      | undefined;
    const prev = before.get(c.id, opts.today) as { price: number | null };
    return {
      ...c,
      price: q?.price_yen ?? null,
      shop: q ? (SHOPS[q.source as ShopId]?.label ?? q.source) : null,
      before: prev.price,
    };
  });
}
