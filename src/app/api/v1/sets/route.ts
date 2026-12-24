/**
 * `GET /api/v1/sets` — every pack, newest first: the values a deck's
 * `version` can take.
 */

import { requireCaller } from "@/lib/api/auth";
import { api, json } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import * as digimon from "@/lib/db/digimon";
import { packName } from "@/lib/deck-version";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await requireCaller(req);
  const { lang } = langPair(new URL(req.url));
  return json({
    items: digimon.listCardSets().map((s) => ({
      code: s.code,
      // There are no Chinese titles, so a Chinese reader gets the English
      // one, as on the website.
      name: lang === "ja" ? s.name_ja : packName(s) || s.name_ja,
    })),
  });
});
