/**
 * `GET /api/v1/collection` — every printing with how many the caller owns.
 *
 * Takes the filters of `GET /cards`. Lists all cards and not only the owned
 * ones, so that a card can be counted from here; `owned=yes` narrows it.
 */

import { requireCaller } from "@/lib/api/auth";
import { cardFilters } from "@/lib/api/card-filters";
import { SHELF_ART, shelfSummary } from "@/lib/api/collection";
import { CardLocalizer } from "@/lib/api/dto";
import { api, json } from "@/lib/api/handler";
import { langPair, paging } from "@/lib/api/params";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const { user } = await requireCaller(req);
  const url = new URL(req.url);
  const langs = { lang: langPair(url).lang, artLang: SHELF_ART } as const;
  const { page, pageSize, offset } = paging(url);

  const { rows, total } = digimon.searchCards({
    ...cardFilters(url, user.id),
    show_alt_arts: true,
    art_lang: SHELF_ART,
    limit: pageSize,
    offset,
  });
  const quantities = digimon.getCollectionMap(user.id);
  const localizer = new CardLocalizer(
    rows.map((r) => r.code),
    langs,
  );
  return json({
    items: rows.map((r) => ({
      card: localizer.summary(r),
      variant: r.variant,
      image_url: r.display_image,
      quantity: quantities.get(`${r.id}|${r.variant}`) ?? 0,
    })),
    summary: shelfSummary(quantities),
    page,
    page_size: pageSize,
    total,
    has_more: offset + pageSize < total,
  });
});
