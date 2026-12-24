/**
 * A 共享卡池 as a list to read: what is short of each card, what the pool
 * comes to, and the order — the most shared first, then the biggest need.
 */

type PoolCard = {
  code: string;
  perDeck: Record<string, number>;
  need: number;
  separate: number;
  owned: number;
};

export function poolRows<T extends PoolCard>(
  cards: T[],
): (T & { deckCount: number; missing: number })[] {
  return cards
    .map((c) => ({
      ...c,
      deckCount: Object.keys(c.perDeck).length,
      missing: Math.max(0, c.need - c.owned),
    }))
    .sort(
      (a, b) =>
        b.deckCount - a.deckCount ||
        b.need - a.need ||
        a.code.localeCompare(b.code),
    );
}

export function poolTotals(
  rows: { need: number; separate: number; missing: number }[],
) {
  const sum = (key: "need" | "separate" | "missing") =>
    rows.reduce((n, r) => n + r[key], 0);
  const need = sum("need");
  const separate = sum("separate");
  return { need, separate, saved: separate - need, missing: sum("missing") };
}
