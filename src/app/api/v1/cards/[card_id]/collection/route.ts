/**
 * `/api/v1/cards/{card_id}/collection` — copies of a card the caller owns.
 *
 * PUT sets the count of one printing outright, so a retry changes nothing.
 */

import { requireCaller } from "@/lib/api/auth";
import { cardShelf } from "@/lib/api/collection";
import { ApiError, notFound } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { backupBeforeWrite } from "@/lib/db/connection";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

const MAX_COPIES = 999;

function cardOf(id: string) {
  const card = digimon.getCardById(id);
  if (!card) throw notFound((m) => m.api.noCard);
  return card;
}

export const GET = api<{ card_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  return json(cardShelf(cardOf(params.card_id), user.id));
});

export const PUT = api<{ card_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  const card = cardOf(params.card_id);
  const { variant, quantity } = await readJson(req);
  if (
    typeof quantity !== "number" ||
    !Number.isInteger(quantity) ||
    quantity < 0 ||
    quantity > MAX_COPIES
  ) {
    throw new ApiError(
      "INVALID_INPUT",
      `quantity 必须是 0 到 ${MAX_COPIES} 之间的整数。`,
    );
  }
  const printing = cardShelf(card, user.id).printings.find(
    (p) => p.variant === variant,
  );
  if (!printing) throw new ApiError("INVALID_INPUT", "variant 不存在。");

  backupBeforeWrite("digimon");
  digimon.setCardCollectionQuantity(
    user.id,
    card.id,
    printing.variant,
    quantity,
  );
  return json(cardShelf(card, user.id));
});
