/**
 * 调整备忘 — the cards the owner is thinking of adding or taking out.
 *
 * A list beside the deck: nothing here touches its counts, prices or
 * revision. Only the owner may read it, as on the website.
 */

import * as digimon from "@/lib/db/digimon";
import { DeckLockedError } from "@/lib/db/deck-shared";
import { CardLocalizer, type CardSummary, type LangPair } from "./dto";
import { forbidden, notFound } from "./errors";

export type Swap = {
  id: string;
  kind: "add" | "remove";
  card: CardSummary;
  quantity: number;
  note: string;
};

/** The caller's own deck, open to edits if this is one. */
export function requireOwnDeck(
  deckId: string,
  meId: string,
  { toEdit }: { toEdit: boolean },
): void {
  const deck = digimon.getDeck(deckId);
  if (!deck) throw notFound((m) => m.api.noDeck);
  if (deck.user_id !== meId) throw forbidden((m) => m.api.ownNotesOnly);
  if (toEdit && deck.locked) throw new DeckLockedError(deckId);
}

export function deckSwaps(
  deckId: string,
  langs: LangPair,
): { items: Swap[] } {
  const rows = digimon.listDeckAdjustments(deckId);
  const localizer = new CardLocalizer(
    rows.map((r) => r.code),
    langs,
  );
  return {
    items: rows.flatMap(({ id, kind, card_id, quantity, note }) => {
      const card = digimon.getCardById(card_id);
      if (!card) return [];
      const summary = localizer.summary(card);
      return [{ id, kind, card: summary, quantity, note: note ?? "" }];
    }),
  };
}
