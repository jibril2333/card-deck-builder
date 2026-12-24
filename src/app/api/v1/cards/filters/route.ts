/** `GET /api/v1/cards/filters` — the values the card search can filter by. */

import { requireCaller } from "@/lib/api/auth";
import { filterVocabulary } from "@/lib/api/card-filters";
import { api, json } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await requireCaller(req);
  return json(filterVocabulary(langPair(new URL(req.url)).lang));
});
