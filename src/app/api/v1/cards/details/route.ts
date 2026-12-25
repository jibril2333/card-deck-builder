/**
 * `GET /api/v1/cards/details?id=…&id=…` — several cards at once, each with
 * what `/cards/{id}`, its `/prices` and its `/collection` answer.
 *
 * For a client that keeps the cards of its decks for when there is no
 * connection: a few hundred of them, and three requests for each otherwise.
 * An id without a card is left out.
 */

import { requireCaller } from "@/lib/api/auth";
import { cardPrices } from "@/lib/api/card-prices";
import { cardShelf } from "@/lib/api/collection";
import { cardDetail } from "@/lib/api/dto";
import { ApiError } from "@/lib/api/errors";
import { api, json } from "@/lib/api/handler";
import { langPair, listParam } from "@/lib/api/params";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

const MOST = 50;

export const GET = api(async (req) => {
  const { user } = await requireCaller(req);
  const url = new URL(req.url);
  const langs = langPair(url);
  const ids = [...new Set(listParam(url, "id"))];
  if (ids.length === 0 || ids.length > MOST) {
    throw new ApiError("INVALID_INPUT", `id 必须有 1 到 ${MOST} 个。`);
  }
  const cards = digimon.getCardsByIds(ids);
  return json({
    items: ids.flatMap((id) => {
      const card = cards.get(id);
      return card
        ? [
            {
              detail: cardDetail(card, langs),
              prices: cardPrices(card, user.id),
              collection: cardShelf(card, user.id),
            },
          ]
        : [];
    }),
  });
});
