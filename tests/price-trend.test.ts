import { describe, expect, it } from "vitest";
import {
  buildTrend,
  dayNumber,
  priceTicks,
  quoteOn,
  segments,
} from "@/lib/price-trend";

const row = (source: string, day: string, price_yen: number, in_stock = true) => ({
  source,
  day,
  price_yen,
  in_stock,
});

describe("buildTrend", () => {
  it("has nothing to draw on the first day", () => {
    const rows = [row("pao", "2026-12-23", 180)];
    expect(buildTrend(rows, () => "2026-12-23")).toBeNull();
    expect(buildTrend([], () => undefined)).toBeNull();
  });

  it("carries an unchanged price to the last day the shop was read", () => {
    const t = buildTrend([row("pao", "2026-12-23", 180)], () => "2026-12-26")!;
    expect(t.to - t.from).toBe(3);
    expect(quoteOn(t.series[0], t.to)?.price).toBe(180);
  });

  it("ends a line where its shop stopped listing the card", () => {
    const t = buildTrend(
      [row("cardrush", "2026-12-01", 300), row("pao", "2026-12-01", 180)],
      (s) => (s === "pao" ? "2026-12-05" : "2026-12-20"),
    )!;
    const pao = t.series.find((s) => s.source === "pao")!;
    expect(quoteOn(pao, dayNumber("2026-12-05"))?.price).toBe(180);
    expect(quoteOn(pao, dayNumber("2026-12-06"))).toBeUndefined();
  });

  it("shows a year at most, starting from the price then in force", () => {
    const t = buildTrend(
      [row("pao", "2024-01-01", 500), row("pao", "2026-12-01", 200)],
      () => "2026-12-23",
    )!;
    expect(t.to - t.from).toBe(365);
    const segs = segments(t.series[0], t.from);
    expect(segs[0]).toMatchObject({ from: t.from, price: 500 });
    expect(segs).toHaveLength(2);
  });
});

describe("quoteOn", () => {
  const t = buildTrend(
    [
      row("pao", "2026-12-01", 250),
      row("pao", "2026-12-10", 250, false),
      row("pao", "2026-12-15", 180),
    ],
    () => "2026-12-23",
  )!;
  const at = (d: string) => quoteOn(t.series[0], dayNumber(d));

  it("answers with the last change up to that day", () => {
    expect(at("2026-11-30")).toBeUndefined();
    expect(at("2026-12-09")).toMatchObject({ price: 250, inStock: true });
    expect(at("2026-12-14")).toMatchObject({ price: 250, inStock: false });
    expect(at("2026-12-15")).toMatchObject({ price: 180, inStock: true });
  });
});

describe("priceTicks", () => {
  it("covers every price with round numbers", () => {
    for (const prices of [[180, 420], [40], [3800, 12800], [1, 2], [0]]) {
      const t = priceTicks(prices);
      expect(t[0]).toBeLessThanOrEqual(Math.min(...prices));
      expect(t[t.length - 1]).toBeGreaterThanOrEqual(Math.max(...prices));
      expect(t[0]).toBeGreaterThanOrEqual(0);
      expect(t.length).toBeGreaterThanOrEqual(2);
      expect(t.length).toBeLessThanOrEqual(6);
    }
  });

  it("keeps a small move small", () => {
    // ¥10 on a ¥500 card must not fill the height of the plot.
    const t = priceTicks([490, 500]);
    expect(t[t.length - 1] - t[0]).toBeGreaterThanOrEqual(100);
  });
});
