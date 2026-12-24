/**
 * `/api/v1/pools/{pool_id}` — one 共享卡池: its decks, and every card they
 * need with how many to own.
 *
 * PATCH takes `name`, `deck_ids` (the whole membership, not a change to it)
 * or both. DELETE removes the pool and leaves its decks as they are.
 */

import { requireCaller } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import { api, json, noContent, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import {
  memberDecks,
  poolDetail,
  poolName,
  requirePool,
} from "@/lib/api/pools";
import { backupBeforeWrite } from "@/lib/db/connection";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

export const GET = api<{ pool_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  return json(poolDetail(user.id, params.pool_id, langPair(new URL(req.url))));
});

export const PATCH = api<{ pool_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  const { id } = requirePool(user.id, params.pool_id);
  const body = await readJson(req);
  if (body.name === undefined && body.deck_ids === undefined) {
    throw new ApiError("INVALID_INPUT", "没有可修改的内容。");
  }
  const name = body.name === undefined ? null : poolName(body.name);
  const decks =
    body.deck_ids === undefined ? null : memberDecks(user.id, body.deck_ids);

  backupBeforeWrite("digimon");
  if (name !== null) digimon.renameGroup(user.id, id, name);
  if (decks !== null) digimon.setGroupDecks(user.id, id, decks);
  return json(poolDetail(user.id, id, langPair(new URL(req.url))));
});

export const DELETE = api<{ pool_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  const { id } = requirePool(user.id, params.pool_id);
  backupBeforeWrite("digimon");
  digimon.deleteGroup(user.id, id);
  return noContent();
});
