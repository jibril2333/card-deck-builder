/**
 * `GET /api/v1/decks/missing` — what each of the caller's 主力卡组 still needs.
 *
 * Per deck and not added up: which decks to shop for is picked by the reader.
 * Only the starred ones, as on the website.
 */

import { requireCaller } from "@/lib/api/auth";
import { CardLocalizer } from "@/lib/api/dto";
import { api, json } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const { user } = await requireCaller(req);
  const langs = langPair(new URL(req.url));
  const decks = digimon
    .listDecksWithCover(user.id)
    .filter((d) => d.user_id === user.id && d.pinned === 1)
    .map((d) => ({
      id: d.id,
      cards: digimon.getDeckCards(d.id).filter((c) => c.purchased < c.quantity),
    }));
  const localizer = new CardLocalizer(
    [...new Set(decks.flatMap((d) => d.cards.map((c) => c.code)))],
    langs,
  );
  return json({
    items: decks.map((d) => ({
      deck_id: d.id,
      cards: d.cards.map((c) => ({
        card: localizer.summary(c),
        missing: c.quantity - c.purchased,
        price_yen: c.price,
      })),
    })),
  });
});
