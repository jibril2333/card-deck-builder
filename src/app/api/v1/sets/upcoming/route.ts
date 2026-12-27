/**
 * `GET /api/v1/sets/upcoming` — the packs not out yet, soonest first.
 *
 * `/sets/releases` has these and the rest. This one stays for the app versions
 * that list a pack's cards by `set_names`, the values `GET /cards` takes as
 * `set`.
 */

import { requireCaller } from "@/lib/api/auth";
import { api, json } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import { releaseDto } from "@/lib/api/dto";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await requireCaller(req);
  const { lang } = langPair(new URL(req.url));
  return json({
    items: digimon
      .listReleases()
      .filter((r) => r.upcoming)
      .map((r) => ({
        ...releaseDto(r, lang),
        set_names: digimon.titlesOfSet(r.code),
      })),
  });
});
