import type { CardLite } from "@/components/card-thumb";
import { foundCards } from "@/lib/api/found-card";
import type { CardLang } from "@/lib/card-lang";
import * as digimon from "@/lib/db/digimon";

/** Card rows as the grid's tiles: name and art in `lang`, price, restriction. */
export function cardTiles(
  game: string,
  rows: digimon.DigimonSearchRow[],
  lang: CardLang,
): CardLite[] {
  const encD = (s: string) => s.split("/").map(encodeURIComponent).join("/");
  const found = foundCards(rows);
  const restrictionMap = digimon.getRestrictionMap(rows.map((c) => c.id));
  const tMap = digimon.getDisplayTranslations(
    rows.map((c) => c.code),
    lang,
  );
  return rows.map((c) => {
    const baseHref = `/${game}/card/${encD(c.code)}`;
    const href = c.variant
      ? `${baseHref}?v=${encodeURIComponent(c.variant)}`
      : baseHref;
    const { market, variant_count } = found(c);
    const t = tMap.get(c.code);
    return {
      ...c,
      name: t?.name ?? c.name,
      // Alt-art tiles are pinned to their specific printing's art; only the
      // base tile swaps to the localized card image.
      image_url: c.variant
        ? c.display_image
        : (t?.image_url ?? c.display_image),
      variant_count,
      href,
      market_price: market?.price_yen ?? null,
      market_in_stock: market?.in_stock ?? false,
      restriction: restrictionMap.get(c.id) ?? null,
    };
  });
}
