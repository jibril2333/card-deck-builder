/**
 * `GET /api/v1/sets/upcoming` — the packs not out yet, soonest first.
 *
 * `set_names` are the values `GET /cards` takes as `set` to list the pack's
 * cards that are already known.
 */

import { requireCaller } from "@/lib/api/auth";
import { api, json } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import * as digimon from "@/lib/db/digimon";
import { upcomingName } from "@/lib/deck-version";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await requireCaller(req);
  const { lang } = langPair(new URL(req.url));
  return json({
    items: digimon.listUpcomingSets().map((s) => ({
      code: s.code,
      name: upcomingName(s, lang),
      release_date: s.release_date,
      price_yen: s.price,
      image_url: s.image_url,
      page_url: s.page_url,
      card_count: s.card_count,
      set_names: s.set_names,
    })),
  });
});
