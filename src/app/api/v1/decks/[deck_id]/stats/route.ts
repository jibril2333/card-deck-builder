/** `GET /api/v1/decks/{deck_id}/stats` — the deck page's 卡组分布. */

import { requireCaller } from "@/lib/api/auth";
import { notFound } from "@/lib/api/errors";
import { api, json } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import * as digimon from "@/lib/db/digimon";
import { deckStats } from "@/lib/deck-stats";
import { MESSAGES } from "@/lib/i18n/messages";

export const dynamic = "force-dynamic";

export const GET = api<{ deck_id: string }>(async (req, { params }) => {
  await requireCaller(req);
  const { lang } = langPair(new URL(req.url));
  if (!digimon.getDeck(params.deck_id)) throw notFound((m) => m.api.noDeck);
  const panels = deckStats(
    digimon.getDeckCards(params.deck_id),
    MESSAGES[lang],
  );
  return json({
    panels: panels
      .filter((p) => p.bars.length > 0)
      .map((p) => ({
        title: p.title,
        bars: p.bars.map((b) => ({
          label: b.label,
          value: b.value,
          color: b.color ?? null,
        })),
      })),
  });
});
