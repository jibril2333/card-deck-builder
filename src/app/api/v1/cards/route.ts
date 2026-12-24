/** `GET /api/v1/cards` — the card search, paged. */

import { requireCaller } from "@/lib/api/auth";
import { cardFilters } from "@/lib/api/card-filters";
import { CardLocalizer } from "@/lib/api/dto";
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
    limit: pageSize,
    offset,
  });

  const localizer = new CardLocalizer(
    rows.map((r) => r.code),
    langs,
  );
  return json({
    items: rows.map((r) => localizer.summary(r)),
    page,
    page_size: pageSize,
    total,
    has_more: offset + pageSize < total,
  });
});
