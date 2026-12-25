/**
 * `GET /api/v1/cards/new` — the cards added lately, latest day first, paged.
 *
 * `days` counts every day and not only those on this page, so a day that
 * runs over the edge of a page still shows its whole number.
 */

import { requireCaller } from "@/lib/api/auth";
import { CardLocalizer } from "@/lib/api/dto";
import { foundCards } from "@/lib/api/found-card";
import { api, json } from "@/lib/api/handler";
import { langPair, paging } from "@/lib/api/params";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await requireCaller(req);
  const url = new URL(req.url);
  const langs = langPair(url);
  const { page, pageSize, offset } = paging(url);

  const days = digimon.newCardDays();
  const total = days.reduce((n, d) => n + d.total, 0);
  const rows = digimon.listNewCards({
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
    items: rows.map((r) => ({
      added_on: r.added_on,
      card: localizer.summary(r),
      ...found(r),
    })),
    days,
    page,
    page_size: pageSize,
    total,
    has_more: offset + pageSize < total,
  });
});
