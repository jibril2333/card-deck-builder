/** What a deck is made of, as the deck page and the native API show it. */

import { MULTI_COLOR, tallyColors, tallyLevels } from "@/lib/deck-tally";
import type { Messages } from "@/lib/i18n/messages";

type StatBar = {
  label: string;
  value: number;
  /** The card colour the bar counts, in the colour panel. */
  color?: string;
};
export type StatPanel = { title: string; bars: StatBar[] };

type StatCard = {
  card_type: string;
  color?: string | null;
  color2?: string | null;
  level?: number | null;
  play_cost?: number | null;
  dp?: number | null;
  digi_types?: string | null;
  quantity: number;
};

/** Tally a key → summed quantity, return sorted bars. */
function tally(
  cards: StatCard[],
  keyFn: (c: StatCard) => string | null | undefined,
  opts: {
    sort: "count" | "label-num";
    limit?: number;
  },
): StatBar[] {
  const m = new Map<string, number>();
  for (const c of cards) {
    const k = keyFn(c);
    if (k === null || k === undefined || k === "") continue;
    m.set(k, (m.get(k) ?? 0) + c.quantity);
  }
  let bars = [...m.entries()].map(([label, value]) => ({ label, value }));
  if (opts.sort === "count") {
    bars.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  } else {
    bars.sort(
      (a, b) =>
        (parseFloat(a.label.replace(/[^\d.]/g, "")) || 0) -
        (parseFloat(b.label.replace(/[^\d.]/g, "")) || 0),
    );
  }
  if (opts.limit) bars = bars.slice(0, opts.limit);
  return bars;
}

export function deckStats(cards: StatCard[], t: Messages): StatPanel[] {
  // Traits: split digi_types by "/"
  const traitCards: StatCard[] = [];
  for (const c of cards) {
    if (!c.digi_types) continue;
    for (const t of c.digi_types.split("/")) {
      const tt = t.trim();
      if (tt) traitCards.push({ ...c, digi_types: tt });
    }
  }
  return [
    {
      title: t.deck.statCardTypes,
      bars: tally(cards, (c) => c.card_type, { sort: "count" }),
    },
    // Both of these keep a rule the generic `tally` can't express — empty
    // rungs, and a card counting for more than one bucket. See lib/deck-tally.
    { title: t.deck.statLevel, bars: tallyLevels(cards) },
    {
      title: t.deck.statColor,
      bars: tallyColors(cards).map((b) => ({
        ...b,
        label: b.label === MULTI_COLOR ? t.deckCards.multiColor : b.label,
        color: b.label === MULTI_COLOR ? undefined : b.label,
      })),
    },
    {
      title: t.deck.statPlayCost,
      bars: tally(
        cards,
        (c) => (c.play_cost != null ? `${c.play_cost} Cost` : null),
        { sort: "label-num" },
      ),
    },
    {
      title: t.deck.statTraits,
      bars: tally(traitCards, (c) => c.digi_types, {
        sort: "count",
        limit: 10,
      }),
    },
    {
      title: "DP",
      bars: tally(
        cards,
        (c) => (c.dp != null && c.dp > 0 ? c.dp.toLocaleString() : null),
        { sort: "label-num" },
      ),
    },
  ];
}
