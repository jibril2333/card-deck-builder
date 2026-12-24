/** `/api/v1/decks/{deck_id}/swaps/{swap_id}` — one card of 调整备忘. */

import { requireCaller } from "@/lib/api/auth";
import { ApiError, notFound } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import { deckSwaps, requireOwnDeck } from "@/lib/api/swaps";
import { backupBeforeWrite } from "@/lib/db/connection";
import { MAX_ADJUSTMENT_QTY } from "@/lib/db/deck-repo/context";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

type Params = { deck_id: string; swap_id: string };

export const PATCH = api<Params>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  const { deck_id: deckId, swap_id: id } = params;
  requireOwnDeck(deckId, user.id, { toEdit: true });
  if (!digimon.listDeckAdjustments(deckId).some((s) => s.id === id)) {
    throw notFound((m) => m.api.noNote);
  }

  const { quantity, note } = await readJson(req);
  if (quantity === undefined && note === undefined) {
    throw new ApiError("INVALID_INPUT", "没有要修改的字段。");
  }
  if (
    quantity !== undefined &&
    !(
      Number.isInteger(quantity) &&
      (quantity as number) >= 1 &&
      (quantity as number) <= MAX_ADJUSTMENT_QTY
    )
  ) {
    throw new ApiError(
      "INVALID_INPUT",
      `quantity 必须是 1 到 ${MAX_ADJUSTMENT_QTY} 的整数。`,
    );
  }
  if (note !== undefined && (typeof note !== "string" || note.length > 500)) {
    throw new ApiError("INVALID_INPUT", (m) => m.api.reasonTooLong);
  }

  backupBeforeWrite("digimon");
  if (quantity !== undefined) {
    digimon.setDeckAdjustmentQuantity(user.id, id, quantity as number);
  }
  if (note !== undefined) digimon.setDeckAdjustmentNote(user.id, id, note);
  return json(deckSwaps(deckId, langPair(new URL(req.url))));
});

/** Removing one that is already gone answers the same. */
export const DELETE = api<Params>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  requireOwnDeck(params.deck_id, user.id, { toEdit: true });
  backupBeforeWrite("digimon");
  digimon.removeDeckAdjustment(user.id, params.swap_id);
  return json(deckSwaps(params.deck_id, langPair(new URL(req.url))));
});
