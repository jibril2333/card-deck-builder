/** `/api/v1/pools` — the caller's 共享卡池, and making one. */

import { requireCaller } from "@/lib/api/auth";
import { clientRequestId, createOnce } from "@/lib/api/decks";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import {
  memberDecks,
  poolDetail,
  poolName,
  poolSummaries,
} from "@/lib/api/pools";
import { backupBeforeWrite } from "@/lib/db/connection";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const { user } = await requireCaller(req);
  return json({ items: poolSummaries(user.id) });
});

export const POST = api(async (req) => {
  const { user } = await requireCaller(req);
  const body = await readJson(req);
  const id = clientRequestId(body);
  const name = poolName(body.name);
  const decks = memberDecks(user.id, body.deck_ids ?? []);

  backupBeforeWrite("digimon");
  const created = createOnce(
    id,
    user.id,
    () => {
      digimon.createGroup(user.id, name, id);
      if (decks.length) digimon.setGroupDecks(user.id, id, decks);
    },
    digimon.groupOwner,
  );
  return json(poolDetail(user.id, id, langPair(new URL(req.url))), {
    status: created ? 201 : 200,
  });
});
