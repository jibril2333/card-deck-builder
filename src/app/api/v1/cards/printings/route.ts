/**
 * `GET /api/v1/cards/printings` — the card search with every printing on its
 * own, paged: the website's 异画各版本单独显示.
 *
 * Takes the filters of `GET /cards`. `owned` is about the printing here, and
 * about the card there.
 */

import { requireCaller } from "@/lib/api/auth";
import { cardFilters } from "@/lib/api/card-filters";
import { CardLocalizer } from "@/lib/api/dto";
import { foundCards } from "@/lib/api/found-card";
import { api, json } from "@/lib/api/handler";
import { langPair, paging } from "@/lib/api/params";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const { user } = await requireCaller(req);
  const url = new URL(req.url);
  const langs = langPair(url);
  const { page, pageSize, offset } = paging(url);

  const { rows, total } = digimon.searchCards({
    ...cardFilters(url, user.id),
    show_alt_arts: true,
    art_lang: langs.artLang,
    limit: pageSize,
    offset,
  });
  const localizer = new CardLocalizer(
    rows.map((r) => r.code),
    langs,
  );
  const found = foundCards(rows);
  return json({
    items: rows.map((r) => {
      const card = localizer.summary(r);
      return {
        card,
        variant: r.variant,
        image_url: r.variant ? r.display_image : card.image_url,
        ...found(r),
      };
    }),
    page,
    page_size: pageSize,
    total,
    has_more: offset + pageSize < total,
  });
});
