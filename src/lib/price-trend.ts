/**
 * The arithmetic behind the price chart on a card's page: which lines there
 * are, where they run, and what a card cost on a given day.
 *
 * A history row is a CHANGE (see lib/db/price-history), so a price holds until
 * the next row, and the last one until the last day the shop was read.
 */

/** Days since the epoch — the chart's x axis. */
export function dayNumber(day: string): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
}

export type TrendPoint = { day: number; price: number; inStock: boolean };

export type TrendSeries = {
  source: string;
  points: TrendPoint[];
  /** The last day this quote was seen; the line ends here. */
  until: number;
};

export type Trend = { from: number; to: number; series: TrendSeries[] };

/** A year fits the width of a phone; more of it is a line nobody can read. */
const MAX_DAYS = 365;

/** Null until there are two days to draw a line between. */
export function buildTrend(
  rows: { source: string; day: string; price_yen: number; in_stock: boolean }[],
  seen: (source: string) => string | undefined,
): Trend | null {
  const bySource = new Map<string, TrendPoint[]>();
  for (const r of rows) {
    const list = bySource.get(r.source) ?? [];
    list.push({ day: dayNumber(r.day), price: r.price_yen, inStock: r.in_stock });
    bySource.set(r.source, list);
  }
  const series = [...bySource]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([source, points]) => {
      const last = seen(source);
      return {
        source,
        points,
        until: Math.max(last ? dayNumber(last) : 0, points[points.length - 1].day),
      };
    });
  if (series.length === 0) return null;
  const to = Math.max(...series.map((s) => s.until));
  const from = Math.max(
    to - MAX_DAYS,
    Math.min(...series.map((s) => s.points[0].day)),
  );
  const shown = series.filter((s) => s.until >= from);
  return to > from ? { from, to, series: shown } : null;
}

/** What it cost on that day; undefined before the first row and after the last. */
export function quoteOn(s: TrendSeries, day: number): TrendPoint | undefined {
  if (day > s.until) return undefined;
  return s.points.findLast((p) => p.day <= day);
}

/** The stretches at one price, cut to the days on show. */
export function segments(
  s: TrendSeries,
  from: number,
): { from: number; to: number; price: number; inStock: boolean }[] {
  return s.points
    .map((p, i) => ({
      from: Math.max(p.day, from),
      to: s.points[i + 1]?.day ?? s.until,
      price: p.price,
      inStock: p.inStock,
    }))
    .filter((g) => g.to >= g.from);
}

/**
 * Round tick values around the prices on show, lowest first.
 *
 * The axis does not start at zero, so the range is kept to at least a fifth of
 * the price: without that a ¥10 move on a ¥500 card fills the whole height.
 */
export function priceTicks(prices: number[]): number[] {
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const pad = Math.max(0, max * 0.2 - (max - min)) / 2;
  const lo = Math.max(0, min - pad);
  const hi = max + pad;
  const raw = Math.max(1, (hi - lo) / 3);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((k) => k >= raw)!;
  const ticks: number[] = [];
  for (let t = Math.floor(lo / step) * step; ; t += step) {
    ticks.push(t);
    if (t >= hi && ticks.length > 1) return ticks;
  }
}
