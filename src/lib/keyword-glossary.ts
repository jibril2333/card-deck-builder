/**
 * 游戏知识: the rules in the order they are read, and the keyword table.
 *
 * Read by the website's page and by the native API, which is why the two show
 * the same rows in the same order.
 */

import * as digimon from "@/lib/db/digimon";
import type { Locale } from "@/lib/i18n/locale";
import { KEYWORDS } from "@/lib/keywords";

/** The dictionary's rule texts, each `<id>` and `<id>Text`, in page order. */
export const RULES = [
  "colors",
  "cardTypes",
  "terms",
  "winning",
  "turn",
  "breeding",
  "zones",
  "attackFlow",
  "blocking",
  "securityCheck",
  "ruleCheck",
  "battle",
  "deckbuilding",
] as const;

export const OFFICIAL_CARD_LIST = "https://world.digimoncard.com/cardlist/";
export const OFFICIAL_RULES = "https://world.digimoncard.com/rule/";

export type GlossaryEntry = {
  /**
   * The keyword as each card language prints it, all three rather than only
   * the reader's own: the point of the table is recognising a keyword on a
   * card, and the cards you're holding, the ones on the site and the ones in
   * an English article won't agree on which language that is.
   */
  forms: string[];
  /**
   * One of the requirement lines rather than a keyword effect.
   *
   * The cards draw the two differently — a keyword effect is an orange chip
   * inside the text, a requirement (〔进化〕, 链接, 组装-N) is its own green
   * line above it.
   */
  requirement: boolean;
  /** The write-up, in the reader's language, where one has been written. */
  explain: string | null;
};

type Row = {
  official: string;
  ja: string | null;
  zhName: string | null;
  /** How card text writes it, e.g. ＜Blocker＞. */
  display: string;
  explain: string | null;
};

/**
 * The official keyword list, with our own write-up merged in where there is
 * one.
 *
 * The list comes from the database — it is scraped on every 关键词 refresh —
 * so a keyword introduced by a new set shows up here with its three spellings
 * the day the set ships, and only the explanation waits for a person. Before
 * the first scrape there is nothing to read from, so the hand-written list is
 * the whole table.
 */
function rows(locale: Locale): Row[] {
  const byName = new Map<string, (typeof KEYWORDS)[number]>();
  for (const k of KEYWORDS) {
    byName.set(k.official, k);
    byName.set(k.ja, k);
    for (const a of k.aka ?? []) byName.set(a, k);
  }
  const rowOf = (k: (typeof KEYWORDS)[number]): Row => ({
    official: k.official,
    ja: k.ja,
    zhName: k.zhName,
    display: k.display,
    explain: k.explain[locale],
  });

  const official = digimon.listKeywordGlossary();
  if (official.length === 0) return KEYWORDS.map(rowOf);

  // Both dropdowns feed this, and the same keyword reaches it from each: the
  // English list calls it DNA Digivolution, the Japanese one ジョグレス. One
  // row per write-up, keyed by whatever identified it.
  const used = new Set<(typeof KEYWORDS)[number]>();
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const { official: name, ja, zh } of official) {
    const k = byName.get(name ?? "") ?? byName.get(ja ?? "");
    const id = k?.official ?? name ?? ja ?? "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (k) used.add(k);
    out.push({
      official: id,
      ja: k?.ja ?? ja,
      zhName: k?.zhName ?? zh,
      display: k?.display ?? (name ? `＜${name}＞` : `≪${ja}≫`),
      explain: k ? k.explain[locale] : null,
    });
  }

  // Mechanics neither dropdown carries — 数码合体, 应用合体, 进化. They are
  // printed on the cards in their own line, so the table would be lying by
  // omission without them.
  for (const k of KEYWORDS) if (!used.has(k)) out.push(rowOf(k));
  return out.sort((a, b) => a.official.localeCompare(b.official));
}

/**
 * How the three languages print this keyword. English carries its own
 * brackets (they encode the numeric form, ＜Security A. +N／−N＞); the other
 * two are stored bare and are wrapped here in the brackets their cards use —
 * ≪…≫ in Japanese, 《…》 in Chinese, or ［…］ for the few keywords that are
 * written that way in every language.
 */
function printedForms(k: Row): string[] {
  const first = k.display[0];
  // A requirement line (组装-N:…) is printed bare, so its other spellings are
  // too; ［…］ and 〔…〕 keep their own bracket in every language; everything
  // else is a keyword effect, which each language brackets its own way.
  const wrap =
    first === "＜"
      ? (name: string, open: string, close: string) => `${open}${name}${close}`
      : first === "［" || first === "〔"
        ? (name: string) => `${first}${name}${first === "［" ? "］" : "〕"}`
        : (name: string) => name;
  return [
    k.display,
    k.zhName ? wrap(k.zhName, "《", "》") : null,
    k.ja ? wrap(k.ja, "≪", "≫") : null,
  ].filter((x): x is string => Boolean(x));
}

export function keywordGlossary(locale: Locale): GlossaryEntry[] {
  return rows(locale).map((k) => ({
    forms: printedForms(k),
    // The bracket is what says which: ＜＞ for keywords, 〔〕／［］ or no
    // bracket at all for requirements.
    requirement: !k.display.startsWith("＜"),
    explain: k.explain,
  }));
}
