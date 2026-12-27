/**
 * The card search as `/api/v1` exposes it: reading a request into
 * `DigimonFilters`, and the values those filters can take.
 *
 * Each filter means what it means on the website: two colours are an
 * intersection, every other list is a union, `pack` is a pack code, and `set`
 * is a product title.
 * Titles contain commas, so `set` is only ever repeated and never split.
 */

import type { CardLang } from "@/lib/card-lang";
import type { DigimonFilters } from "@/lib/db/card-search";
import * as digimon from "@/lib/db/digimon";
import { buildSetOrder, cardSet } from "@/lib/deck-version";
import { ApiError } from "./errors";
import { enumParam, intParam, listParam, stringParam } from "./params";

const COLORS = ["Red", "Blue", "Yellow", "Green", "Black", "Purple", "White"];

/** By how hard they are to pull; a rarity not listed here goes last. */
const RARITIES = ["C", "U", "R", "SR", "SEC", "UR", "P"];

const SORTS = ["code", "name", "level", "play_cost", "dp"] as const;

const SORT_VALUES = SORTS.flatMap((s) => [s, `-${s}`] as const);

export function cardFilters(url: URL, meId: string): DigimonFilters {
  const colors = listParam(url, "color");
  if (colors.length > 2) {
    throw new ApiError("INVALID_INPUT", (m) => m.api.twoColors);
  }
  for (const c of colors) {
    if (!COLORS.includes(c)) {
      throw new ApiError("INVALID_INPUT", `color 不认识 ${c}。`);
    }
  }
  const sets = url.searchParams.getAll("set").filter(Boolean);
  // One level, or a range of them.
  const level = intParam(url, "level", { min: 2, max: 7 });
  const bound = (name: string, max: number) =>
    intParam(url, name, { min: 0, max });
  const flag = (name: string) => enumParam(url, name, ["0", "1"], "0") === "1";
  const owned = enumParam(url, "owned", ["any", "yes", "no"], "any");
  const sort = enumParam(url, "sort", ["default", ...SORT_VALUES], "default");
  const some = (name: string) => {
    const values = listParam(url, name);
    return values.length ? values : undefined;
  };

  return {
    q: stringParam(url, "q"),
    // "effect" on the wire is `all` in the query builder — the website's mode
    // names predate this contract and searching effects also searches names.
    q_mode:
      enumParam(url, "q_mode", ["name", "effect"], "name") === "effect"
        ? "all"
        : "name",
    colors: colors.length ? colors : undefined,
    card_types: some("type"),
    rarities: some("rarity"),
    forms: some("form"),
    attributes: some("attribute"),
    sets: sets.length ? sets : undefined,
    packs: some("pack"),
    level_min: level ?? bound("level_min", 7),
    level_max: level ?? bound("level_max", 7),
    play_cost_min: bound("play_cost_min", 99),
    play_cost_max: bound("play_cost_max", 99),
    dp_min: bound("dp_min", 99_999),
    dp_max: bound("dp_max", 99_999),
    has_inherited: flag("has_inherited"),
    has_security: flag("has_security"),
    owned: owned === "any" ? undefined : owned,
    owned_by: meId,
    sort_field: sort === "default" ? undefined : sort.replace("-", ""),
    sort_dir: sort.startsWith("-") ? "desc" : "asc",
  };
}

/** What each filter has to offer, named in the reader's language. */
export function filterVocabulary(lang: CardLang) {
  const rarities = [
    // The data has both "SEC" and "sec".
    ...new Set(digimon.distinct("rarity").map((r) => r.toUpperCase())),
  ];
  const rank = (r: string) => (RARITIES.indexOf(r) + 1 || RARITIES.length + 1);

  // The packs newest first, then what has no pack number: promos and the like.
  const order = buildSetOrder(digimon.listCardSets());
  const released = (title: string) =>
    cardSet({ code: "", set_names: title }, order)?.release_order ?? -1;

  return {
    rarities: rarities
      .sort((a, b) => rank(a) - rank(b))
      .map((r) => ({ value: r, label: r })),
    forms: digimon.distinctNamed("form", lang),
    attributes: digimon.distinctNamed("attribute", lang),
    levels: digimon.distinctNumbers("level"),
    play_costs: digimon.distinctNumbers("play_cost"),
    dps: digimon.distinctNumbers("dp"),
    sets: digimon
      .distinctSetNames()
      .map((title) => ({ title, at: released(title) }))
      .sort((a, b) => b.at - a.at)
      .map(({ title }) => ({ value: title, label: title })),
  };
}
