/**
 * `PUT /api/v1/pools/{pool_id}/cards/{card_id}` — how many copies of a card
 * the pool owns. Capped at `need`, and applied to every unlocked deck in it.
 */

import { requireCaller } from "@/lib/api/auth";
import { ApiError, notFound } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import { poolDetail, requirePool } from "@/lib/api/pools";
import { backupBeforeWrite } from "@/lib/db/connection";
import * as digimon from "@/lib/db/digimon";
import * as deckWrite from "@/lib/deck-write";

export const dynamic = "force-dynamic";

export const PUT = api<{ pool_id: string; card_id: string }>(
  async (req, { params }) => {
    const { user } = await requireCaller(req);
    const { id } = requirePool(user.id, params.pool_id);
    const { owned } = await readJson(req);
    if (!Number.isInteger(owned) || (owned as number) < 0) {
      throw new ApiError("INVALID_INPUT", "owned 必须是不小于 0 的整数。");
    }
    const members = digimon.groupMemberDeckIds(id);
    if (digimon.maxNeedForCard(members, params.card_id) === 0) {
      throw notFound((m) => m.api.notInPool);
    }
    backupBeforeWrite("digimon");
    deckWrite.setPoolCardOwned(id, params.card_id, owned as number);
    return json(poolDetail(user.id, id, langPair(new URL(req.url))));
  },
);
