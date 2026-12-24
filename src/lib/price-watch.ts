/**
 * Which of the cards you still have to buy got cheaper.
 *
 * Each watched card is held against a REFERENCE price rather than against
 * yesterday's. Compared night to night, a card can lose five percent a week
 * for two months and never be worth mentioning; the reference is the highest
 * price since the last time this card was reported, so a slow slide adds up
 * and is reported once, and then counts from there.
 */

export type WatchedCard = {
  id: string;
  code: string;
  name: string;
  /** The cheapest in-stock quote; null when no shop has it. */
  price: number | null;
  shop: string | null;
  /** The same quote as of yesterday, for a card with no reference yet. */
  before: number | null;
};

/** Card id → reference price, kept in `price-watch.json`. */
export type PriceReferences = Record<string, number>;

export type PriceDrop = {
  code: string;
  name: string;
  shop: string;
  from: number;
  to: number;
};

/** Has to hold as well as the amount set on the settings page: ¥50 off a
 *  ¥4,000 card is the price wobbling, not a drop. */
const MIN_FRACTION = 0.1;

export function findPriceDrops(
  cards: WatchedCard[],
  refs: PriceReferences,
  minYen: number,
): { drops: PriceDrop[]; next: PriceReferences } {
  const drops: PriceDrop[] = [];
  // Built from the watched cards alone, so one that has been bought, or whose
  // deck lost its star, drops out by itself.
  const next: PriceReferences = {};
  for (const c of cards) {
    const ref = refs[c.id] ?? c.before ?? c.price;
    if (ref === null) continue;
    if (c.price === null || c.shop === null) {
      // Sold out everywhere is not a price. Keep what it was measured against.
      next[c.id] = ref;
      continue;
    }
    const off = ref - c.price;
    if (off >= minYen && off >= ref * MIN_FRACTION) {
      drops.push({ code: c.code, name: c.name, shop: c.shop, from: ref, to: c.price });
      next[c.id] = c.price;
    } else {
      next[c.id] = Math.max(ref, c.price);
    }
  }
  drops.sort((a, b) => b.from - b.to - (a.from - a.to));
  return { drops, next };
}

/** Whatever is in the file, as references; anything unreadable is left out. */
export function parsePriceReferences(raw: unknown): PriceReferences {
  if (typeof raw !== "object" || raw === null) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(
      (e): e is [string, number] => typeof e[1] === "number" && e[1] > 0,
    ),
  );
}
