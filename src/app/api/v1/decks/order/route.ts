/** `/api/v1/decks/order` — the order the caller's own decks are listed in. */

import { requireCaller } from "@/lib/api/auth";
import { deckSummaries } from "@/lib/api/dto";
import { ApiError } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import { backupBeforeWrite } from "@/lib/db/connection";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

/** Ids that are not the caller's decks are passed over. */
export const PUT = api(async (req) => {
  const { user } = await requireCaller(req);
  const { deck_ids: ids } = await readJson(req);
  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    !ids.every((id) => typeof id === "string")
  ) {
    throw new ApiError("INVALID_INPUT", "deck_ids 必须是卡组 id 的数组。");
  }
  backupBeforeWrite("digimon");
  digimon.reorderDecks(user.id, ids);
  return json({ items: deckSummaries(user.id, langPair(new URL(req.url)).lang) });
});
