import { describe, expect, it } from "vitest";
import {
  findPriceDrops,
  parsePriceReferences,
  type WatchedCard,
} from "@/lib/price-watch";

const card = (price: number | null, before: number | null = null): WatchedCard => ({
  id: "BT1-084",
  code: "BT1-084",
  name: "奥米加兽",
  price,
  shop: price === null ? null : "PAO",
  before,
});

/** One card through a run of nights; the prices it was reported at. */
function nights(prices: (number | null)[], start: Record<string, number> = {}) {
  let refs = start;
  const reported: [number, number][] = [];
  for (const p of prices) {
    const { drops, next } = findPriceDrops([card(p)], refs, 50);
    for (const d of drops) reported.push([d.from, d.to]);
    refs = next;
  }
  return reported;
}

describe("findPriceDrops", () => {
  it("says nothing the first time it sees a card", () => {
    expect(nights([500])).toEqual([]);
  });

  it("reports a drop once, and then counts from the new price", () => {
    expect(nights([500, 400, 400, 400])).toEqual([[500, 400]]);
    expect(nights([500, 400, 300])).toEqual([
      [500, 400],
      [400, 300],
    ]);
  });

  it("adds up a slow slide that no single night would show", () => {
    expect(nights([1000, 960, 930, 890])).toEqual([[1000, 890]]);
  });

  it("needs both a tenth and ¥50", () => {
    expect(nights([80, 40])).toEqual([]);
    expect(nights([4000, 3900])).toEqual([]);
    expect(nights([500, 450])).toEqual([[500, 450]]);
  });

  it("takes the amount it is given, and still needs the tenth", () => {
    const at = (min: number, from: number, to: number) =>
      findPriceDrops([card(to)], { "BT1-084": from }, min).drops.length;
    expect(at(20, 80, 40)).toBe(1);
    expect(at(20, 50, 31)).toBe(0);
    expect(at(1, 4000, 3900)).toBe(0);
  });

  it("follows the price up", () => {
    expect(nights([500, 800, 600])).toEqual([[800, 600]]);
  });

  it("does not take a sell-out for a price", () => {
    expect(nights([500, null, null, 500])).toEqual([]);
    expect(nights([500, null, 400])).toEqual([[500, 400]]);
  });

  it("measures a card added today against yesterday's price", () => {
    const { drops } = findPriceDrops([card(400, 500)], {}, 50);
    expect(drops).toMatchObject([{ from: 500, to: 400, shop: "PAO" }]);
  });

  it("forgets a card that is no longer missing", () => {
    expect(findPriceDrops([], { "BT1-084": 500 }, 50).next).toEqual({});
  });

  it("puts the biggest saving first", () => {
    const { drops } = findPriceDrops(
      [
        { ...card(400), id: "a", code: "a" },
        { ...card(1000), id: "b", code: "b" },
      ],
      { a: 500, b: 3000 },
      50,
    );
    expect(drops.map((d) => d.code)).toEqual(["b", "a"]);
  });
});

describe("parsePriceReferences", () => {
  it("keeps the numbers and drops the rest", () => {
    expect(parsePriceReferences({ a: 100, b: "x", c: -1 })).toEqual({ a: 100 });
    expect(parsePriceReferences(undefined)).toEqual({});
    expect(parsePriceReferences(null)).toEqual({});
  });
});
