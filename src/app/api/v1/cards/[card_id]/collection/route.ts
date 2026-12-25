/**
 * `/api/v1/cards/{card_id}/collection` — copies of a card the caller owns.
 *
 * PUT sets the count of one printing outright, so a retry changes nothing, or
 * moves it by `delta` under a `client_request_id`, which a retry does not
 * count twice. The second is for what a phone counted without a connection:
 * the count may have changed on the website by the time it is sent.
 */

import { requireCaller } from "@/lib/api/auth";
import { cardShelf } from "@/lib/api/collection";
import { clientRequestId } from "@/lib/api/decks";
import { ApiError, notFound } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { applyOnce } from "@/lib/db/applied-changes";
import { backupBeforeWrite } from "@/lib/db/connection";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

const MAX_COPIES = 999;

const isWhole = (n: unknown): n is number => Number.isInteger(n);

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
  const body = await readJson(req);
  const { quantity, delta } = body;
  if ((quantity === undefined) === (delta === undefined)) {
    throw new ApiError(
      "INVALID_INPUT",
      "每次只能提交 quantity 或 delta 中的一个。",
    );
  }
  const requestId = delta === undefined ? null : clientRequestId(body);
  if (requestId === null) {
    if (!isWhole(quantity) || quantity < 0 || quantity > MAX_COPIES) {
      throw new ApiError(
        "INVALID_INPUT",
        `quantity 必须是 0 到 ${MAX_COPIES} 之间的整数。`,
      );
    }
  } else if (!isWhole(delta) || delta === 0 || Math.abs(delta) > MAX_COPIES) {
    throw new ApiError(
      "INVALID_INPUT",
      `delta 必须是 -${MAX_COPIES} 到 ${MAX_COPIES} 之间的非零整数。`,
    );
  }
  const printing = cardShelf(card, user.id).printings.find(
    (p) => p.variant === body.variant,
  );
  if (!printing) throw new ApiError("INVALID_INPUT", "variant 不存在。");

  backupBeforeWrite("digimon");
  if (requestId === null) {
    digimon.setCardCollectionQuantity(
      user.id,
      card.id,
      printing.variant,
      quantity as number,
    );
  } else {
    applyOnce(user.id, requestId, () =>
      digimon.adjustCardCollection(
        user.id,
        card.id,
        printing.variant,
        delta as number,
      ),
    );
  }
  return json(cardShelf(card, user.id));
});
