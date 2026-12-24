/**
 * The caller's shelf for `/api/v1`: copies owned, counted per printing.
 *
 * The cards on it are Japanese printings, so the pictures are the Japanese
 * ones whatever `art_lang` says, as on the website. Only names follow `lang`.
 */

import * as digimon from "@/lib/db/digimon";

export const SHELF_ART = "ja";

/** One card's printings and how many of each the caller has. */
export function cardShelf(
  card: { id: string; code: string; image_url: string | null },
  meId: string,
) {
  const { total, byVariant } = digimon.getCardOwnership(meId, card.id);
  const held = new Map(byVariant.map((v) => [v.variant, v.quantity]));
  const images = digimon
    .getCardImages(card.code, SHELF_ART)
    .filter((i) => i.lang === SHELF_ART);
  const art = new Map<string, string | null>(
    images.map((i) => [i.variant, i.image_url]),
  );
  // As the shelf lists it: a card without Japanese pictures is one printing.
  if (art.size === 0) art.set("", card.image_url);
  for (const variant of held.keys()) {
    if (!art.has(variant)) art.set(variant, card.image_url);
  }
  return {
    total,
    printings: [...art].map(([variant, image_url]) => ({
      variant,
      image_url,
      quantity: held.get(variant) ?? 0,
    })),
  };
}

export function shelfSummary(quantities: Map<string, number>) {
  let copies = 0;
  for (const n of quantities.values()) copies += n;
  return { kinds: quantities.size, copies };
}
