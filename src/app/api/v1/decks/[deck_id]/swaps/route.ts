/** `/api/v1/decks/{deck_id}/swaps` — 调整备忘. See `lib/api/swaps`. */

import { requireCaller } from "@/lib/api/auth";
import { ApiError, notFound } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import { deckSwaps, requireOwnDeck } from "@/lib/api/swaps";
import { backupBeforeWrite } from "@/lib/db/connection";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

export const GET = api<{ deck_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  requireOwnDeck(params.deck_id, user.id, { toEdit: false });
  return json(deckSwaps(params.deck_id, langPair(new URL(req.url))));
});

/** A card already in the list under the same `kind` gets one copy more. */
export const POST = api<{ deck_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  requireOwnDeck(params.deck_id, user.id, { toEdit: true });
  const { card_id: cardId, kind } = await readJson(req);
  if (kind !== "add" && kind !== "remove") {
    throw new ApiError("INVALID_INPUT", "kind 只能是 add 或 remove。");
  }
  if (typeof cardId !== "string" || !digimon.getCardById(cardId)) {
    throw notFound((m) => m.api.noCard);
  }
  backupBeforeWrite("digimon");
  digimon.addDeckAdjustment(user.id, params.deck_id, cardId, kind);
  return json(deckSwaps(params.deck_id, langPair(new URL(req.url))));
});
