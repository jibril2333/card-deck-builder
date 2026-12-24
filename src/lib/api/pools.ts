/** 共享卡池 for `/api/v1`. A pool is its owner's alone, its name included. */

import * as digimon from "@/lib/db/digimon";
import { poolRows, poolTotals } from "@/lib/pool-rows";
import { CardLocalizer, type LangPair } from "./dto";
import { ApiError, notFound } from "./errors";

type Group = NonNullable<ReturnType<typeof digimon.getGroup>>;

const poolSummary = (g: Group) => ({
  id: g.id,
  name: g.name,
  decks: g.decks.map((d) => ({
    id: d.id,
    name: d.name,
    accent_colors: d.accent_color2
      ? [d.accent_color, d.accent_color2]
      : [d.accent_color],
  })),
});

export const poolSummaries = (meId: string) =>
  digimon.listGroups(meId).map(poolSummary);

export function requirePool(meId: string, id: string): Group {
  const group = digimon.getGroup(meId, id);
  if (!group) throw notFound((m) => m.api.noPool);
  return group;
}

export function poolDetail(meId: string, id: string, langs: LangPair) {
  const group = requirePool(meId, id);
  const rows = poolRows(digimon.getGroupPool(id));
  const localizer = new CardLocalizer(
    rows.map((r) => r.code),
    langs,
  );
  const cards = digimon.getCardsByIds(rows.map((r) => r.card_id));
  return {
    pool: poolSummary(group),
    cards: rows.map((r) => ({
      card: localizer.summary(cards.get(r.card_id)!),
      quantities: Object.entries(r.perDeck).map(([deck_id, quantity]) => ({
        deck_id,
        quantity,
      })),
      need: r.need,
      separate: r.separate,
      owned: r.owned,
      missing: r.missing,
    })),
    totals: poolTotals(rows),
  };
}

export function poolName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name || name.length > 100) {
    throw new ApiError("INVALID_INPUT", (m) => m.api.poolName);
  }
  return name;
}

/** Decks of the caller's own: a pool cannot hold anyone else's. */
export function memberDecks(meId: string, raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.some((x) => typeof x !== "string")) {
    throw new ApiError("INVALID_INPUT", "deck_ids 必须是卡组 id 的数组。");
  }
  const ids = [...new Set(raw as string[])];
  if (ids.some((id) => digimon.getDeck(id)?.user_id !== meId)) {
    throw new ApiError("INVALID_INPUT", "deck_ids 只能包含自己的卡组。");
  }
  return ids;
}
