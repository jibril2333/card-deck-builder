/** A deck's ジョグレス pairs, read from the database — see `lib/jogress`. */

import * as digimon from "@/lib/db/digimon";
import {
  computeDeckJogress,
  type JogressOption,
  type JogressWords,
} from "@/lib/jogress";

/**
 * By card id. Matched against the Japanese rows, which is where the condition
 * is written, and worded in the reader's language.
 */
export function deckJogress(
  cards: ReturnType<typeof digimon.getDeckCards>,
  words: JogressWords,
): Map<string, JogressOption[]> {
  const jaFacts = digimon.getJapaneseFacts(cards.map((c) => c.code));
  return computeDeckJogress(
    cards.map((c) => {
      const ja = jaFacts.get(c.code);
      return {
        id: c.id,
        code: c.code,
        name: c.name,
        card_type: c.card_type,
        color: c.color,
        color2: c.color2,
        level: c.level,
        quantity: c.quantity,
        jaName: ja?.name,
        jaTraits: ja?.traits,
        jaText: ja?.text,
        jaEvoReq: ja?.evo_req,
      };
    }),
    words,
  );
}
