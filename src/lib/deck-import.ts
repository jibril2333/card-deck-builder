/**
 * Pasted deck lists in, decks out.
 *
 * Reads the digimoncard.io, DCGO and community formats. Used by the website's
 * import button and by `POST /api/v1/decks/import`; whoever calls it does the
 * daily backup first.
 */

import { stripAltArt } from "@/lib/alt-art";
import * as digimon from "@/lib/db/digimon";
import { getDB } from "@/lib/db/connection";
import { parseDecks, type ParsedDeck } from "@/lib/deck-formats";
import { buildSetOrder, deckVersionOf } from "@/lib/deck-version";
import { GAMES } from "@/lib/games";
import type { Messages } from "@/lib/i18n/messages";
import { isEmptyReport, type ImportReport } from "@/lib/import-report";

const STANDARD_MAX = 4;

/** As long as a deck's name may be. */
const NAME_MAX = 100;

export type ImportResult =
  | { ok: true; deckIds: string[]; imported: number; missing: string[] }
  | { ok: false; error: string };

type Placed = { card: digimon.DigimonCard; qty: number };

/** Makes every deck in the text, or none of them. */
export function importDecks(input: {
  userId: string;
  /** For the first deck; empty: the name in the text. */
  name: string;
  text: string;
  m: Messages;
  /** The nth new deck's id, when the caller has them to give. See createDeck. */
  idOf?: (n: number) => string;
}): ImportResult {
  const { userId, text, m } = input;
  if (!text.trim()) return { ok: false, error: m.deck.pasteDeckText };
  const decks = parseDecks(text, m.deck.unparsedLine);
  if (decks[0].lines.length === 0) {
    const { errors } = decks[0];
    return {
      ok: false,
      error: m.deck.nothingParsed(
        errors.length ? errors.slice(0, 3).join("; ") : m.deck.formatUnknown,
      ),
    };
  }

  return getDB("digimon")
    .transaction((): ImportResult => {
      const made = decks.map((deck, n) =>
        importDeck(userId, deck, {
          id: input.idOf?.(n),
          name: (n === 0 && input.name) || deck.name?.slice(0, NAME_MAX),
        }),
      );
      return {
        ok: true,
        deckIds: made.map((d) => d.id),
        imported: made.reduce((sum, d) => sum + d.cards, 0),
        missing: made.flatMap((d) => d.missing),
      };
    })
    .immediate();
}

function importDeck(
  userId: string,
  deck: ParsedDeck,
  given: { id?: string; name?: string },
): { id: string; cards: number; missing: string[] } {
  const { plan, report } = place(deck.lines);
  if (deck.errors.length) report.unparsed = deck.errors.slice(0, 10);

  // The hero is the deck's cover, and its name when nobody gave one:
  // whichever Lv.6 card has the most copies, then by name.
  const hero = plan
    .filter((p) => p.card.level === 6)
    .sort((a, b) => b.qty - a.qty || a.card.name.localeCompare(b.card.name))
    .at(0)?.card;

  const id = digimon.createDeck({
    id: given.id,
    user_id: userId,
    name: given.name || hero?.name || "Imported Deck",
    import_report: isEmptyReport(report) ? null : JSON.stringify(report),
    accent_color: GAMES.digimon.accent,
  });
  for (const p of plan) {
    digimon.setDeckCardQuantity(userId, id, p.card.id, p.qty);
  }
  // After the cards: a cover that is not in the deck renders blank.
  if (hero) digimon.setDeckCover(userId, id, hero.id);
  // Dated by its own contents: the newest pack any card in it needs. Null
  // on a card pool that has no `card_sets` rows yet.
  const version = deckVersionOf(
    plan.map((p) => p.card),
    buildSetOrder(digimon.listCardSets()),
  );
  if (version) digimon.updateDeckMeta(userId, id, { version });

  return {
    id,
    cards: plan.reduce((sum, p) => sum + p.qty, 0),
    missing: (report.missing ?? []).map((x) => x.code),
  };
}

/**
 * Which cards go in, at what count, and what was left out and why.
 *
 * Every clamp is predicted here rather than left to the write, which clamps
 * silently: the report is the only place an importer hears about it.
 */
function place(lines: { code: string; qty: number }[]): {
  plan: Placed[];
  report: ImportReport;
} {
  // Parallels count as the base printing, which is what the banlist limits;
  // stacks that collapse to one code are merged.
  const merged = new Map<string, number>();
  for (const line of lines) {
    const code = stripAltArt(line.code);
    merged.set(code, (merged.get(code) ?? 0) + line.qty);
  }

  const limits = new Map(
    digimon.listRestrictions().map((r) => [r.identity, r.max_count]),
  );
  // Both directions: a pair is broken whichever half came first.
  const opposites = new Map<string, Set<string>>();
  const oppose = (a: string, b: string) =>
    opposites.set(a, (opposites.get(a) ?? new Set()).add(b));
  for (const p of digimon.listBannedPairs()) {
    oppose(p.trigger_identity, p.banned_identity);
    oppose(p.banned_identity, p.trigger_identity);
  }

  const plan: Placed[] = [];
  const placed = new Set<string>();
  const report: ImportReport = {};
  for (const [code, qty] of merged) {
    const card = digimon.getCardByCode(code);
    if (!card) {
      (report.missing ??= []).push({ code, qty });
      continue;
    }
    // The first of a pair in the text wins.
    const conflict = [...(opposites.get(code) ?? [])].find((o) =>
      placed.has(o),
    );
    if (conflict) {
      (report.pairs ??= []).push({ code, with: conflict });
      continue;
    }
    // A few cards license a higher count in their own rules text, so the
    // fallback asks the repo instead of assuming four.
    const cap =
      limits.get(code) ??
      digimon.selfDeclaredCopyLimit(card.id) ??
      STANDARD_MAX;
    if (cap === 0) {
      (report.banned ??= []).push({ code, qty });
      continue;
    }
    if (qty > cap) (report.capped ??= []).push({ code, from: qty, to: cap });
    plan.push({ card, qty: Math.min(qty, cap) });
    placed.add(code);
  }
  return { plan, report };
}
