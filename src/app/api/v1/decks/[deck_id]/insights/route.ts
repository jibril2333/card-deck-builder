/**
 * `/api/v1/decks/{deck_id}/insights` — what a deck's cards do for each other:
 * which ones a card can fetch, and which pairs make a ジョグレス.
 *
 * Apart from the deck itself because it is worked out from every card's text,
 * and the deck is sent back on every ±.
 */

import { requireCaller } from "@/lib/api/auth";
import { notFound } from "@/lib/api/errors";
import { api, json } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import * as digimon from "@/lib/db/digimon";
import { exportDigimoncardIoUrl } from "@/lib/deck-formats";
import { deckJogress } from "@/lib/deck-jogress";
import { computeDeckSearchTargets } from "@/lib/deck-search";
import { buildSetOrder, copiesNewerThan } from "@/lib/deck-version";
import { MESSAGES } from "@/lib/i18n/messages";

export const dynamic = "force-dynamic";

export const GET = api<{ deck_id: string }>(async (req, { params }) => {
  await requireCaller(req);
  const deck = digimon.getDeck(params.deck_id);
  if (!deck) throw notFound((m) => m.api.noDeck);
  const cards = digimon.getDeckCards(deck.id);
  const m = MESSAGES[langPair(new URL(req.url)).lang].tile;

  return json({
    searches: [...computeDeckSearchTargets(cards, m.or)].map(
      ([card_id, groups]) => ({
        card_id,
        groups: groups.map((g) => ({
          label: g.label || m.searchable,
          card_ids: g.targets.map((t) => t.id),
        })),
      }),
    ),
    jogress: [...deckJogress(cards, m.words)].map(([card_id, options]) => ({
      card_id,
      options: options.map(({ label, cost, pairs, parsed }) => ({
        label,
        cost,
        pairs,
        parsed,
      })),
    })),
    newer_count: copiesNewerThan(
      deck.version ?? null,
      cards,
      buildSetOrder(digimon.listCardSets()),
    ),
    share_url: exportDigimoncardIoUrl(cards),
  });
});
