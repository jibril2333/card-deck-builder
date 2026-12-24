/**
 * What a card costs, for `/api/v1`: the reader's own figure, the shops'
 * quotes, and how those moved. The numbers of the website's card page.
 */

import * as digimon from "@/lib/db/digimon";
import { buildTrend, segments } from "@/lib/price-trend";
import { SHOPS, type ShopId } from "@/lib/shops";

const KINDS = ["base", "parallel"] as const;

const isoDay = (day: number) =>
  new Date(day * 86_400_000).toISOString().slice(0, 10);

export function cardPrices(card: { id: string; code: string }, meId: string) {
  // Cardrush splits a card by illustrator, PAO does not.
  const pao = digimon.getExternalPrices([card.id], "pao");
  const quotes = [
    ...digimon.getExternalListings(card.id).map((l) => ({
      shop: "cardrush" as ShopId,
      kind: l.variant_type,
      // What the scraper writes for a listing without a credit.
      illustrator: l.illustrator === "(unknown)" ? null : l.illustrator,
      price_yen: l.price_yen,
      in_stock: l.in_stock,
    })),
    ...KINDS.flatMap((kind) => {
      const quote = pao.get(`${card.id}|${kind}`);
      return quote
        ? [
            {
              shop: "pao" as ShopId,
              kind,
              illustrator: null,
              price_yen: quote.price_yen,
              in_stock: quote.in_stock,
            },
          ]
        : [];
    }),
  ];

  const history = digimon.getPriceHistory(card.id);
  const trends = KINDS.flatMap((kind) => {
    const trend = buildTrend(
      history.points.filter((p) => p.variant_type === kind),
      (source) => history.seen.get(`${source}|${kind}`),
    );
    if (!trend) return [];
    return [
      {
        kind,
        from: isoDay(trend.from),
        to: isoDay(trend.to),
        lines: trend.series.map((s) => ({
          shop: s.source,
          segments: segments(s, trend.from).map((g) => ({
            from: isoDay(g.from),
            to: isoDay(g.to),
            price_yen: g.price,
            in_stock: g.inStock,
          })),
        })),
      },
    ];
  });

  return {
    expected_price_yen: digimon.getCardPrice(meId, card.id),
    shops: (Object.keys(SHOPS) as ShopId[]).map((id) => ({
      id,
      name: SHOPS[id].label,
      color: SHOPS[id].color,
      url: SHOPS[id].search(card.code),
    })),
    quotes,
    trends,
  };
}
