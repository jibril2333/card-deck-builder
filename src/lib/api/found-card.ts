/**
 * What a card list says of each card besides the card itself: what it costs
 * and how many printings it has.
 */

import * as digimon from "@/lib/db/digimon";

type Row = Pick<digimon.DigimonSearchRow, "id" | "variant" | "variant_count">;

export type FoundCard = {
  /** Cardrush's price for the printing listed. */
  market: { price_yen: number; in_stock: boolean } | null;
  variant_count: number;
};

export function foundCards(rows: Row[]): (row: Row) => FoundCard {
  const prices = digimon.getExternalPrices(rows.map((r) => r.id));
  return (r) => {
    const price = prices.get(
      `${r.id}|${r.variant === "" ? "base" : "parallel"}`,
    );
    return {
      market: price
        ? { price_yen: price.price_yen, in_stock: price.in_stock }
        : null,
      variant_count: r.variant_count,
    };
  };
}
