/**
 * `/api/v1/cards/{card_id}/prices` — what a card costs.
 *
 * GET reads the shops' quotes and how they moved. PATCH sets the caller's own
 * expected price, or clears it with null; a deck's missing cards are then
 * priced by it instead of by the shops.
 */

import { requireCaller } from "@/lib/api/auth";
import { cardPrices } from "@/lib/api/card-prices";
import { ApiError, notFound } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { backupBeforeWrite } from "@/lib/db/connection";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

function cardOf(id: string) {
  const card = digimon.getCardById(id);
  if (!card) throw notFound((m) => m.api.noCard);
  return card;
}

export const GET = api<{ card_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  return json(cardPrices(cardOf(params.card_id), user.id));
});

export const PATCH = api<{ card_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  const card = cardOf(params.card_id);
  const price = (await readJson(req)).expected_price_yen;
  if (
    price !== null &&
    !(typeof price === "number" && price >= 0 && price <= 99_999_999)
  ) {
    throw new ApiError(
      "INVALID_INPUT",
      "expected_price_yen 必须是不小于 0 的数字或 null。",
    );
  }
  backupBeforeWrite("digimon");
  digimon.setCardPrice(user.id, card.id, price);
  return json(cardPrices(card, user.id));
});
