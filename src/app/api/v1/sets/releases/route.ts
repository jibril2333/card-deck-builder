/**
 * `GET /api/v1/sets/releases` — every pack with its release date: the ones not
 * out yet, soonest first, then the ones that are, newest first.
 *
 * `code` is what `GET /cards` takes as `pack` to list the pack's cards.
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
      .map((r) => ({ ...releaseDto(r, lang), upcoming: r.upcoming })),
  });
});
