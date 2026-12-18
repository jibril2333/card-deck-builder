/**
 * Which text blocks a card really has, decided by the two official sites.
 *
 * Every block on `cards` is written with `COALESCE(NULLIF(new, ''), old)`, so a
 * source that cannot see a block never erases what another one found. The flip
 * side is that nothing ever removes a block: a wrong value stays for good once
 * the official sites have nothing to put in its place. An audit on 2026-12-18
 * found 132 such blocks on 130 cards, from three causes:
 *
 *   placeholder  53  "-" or "ー" stored as the inherited effect — the EN site's
 *                    way of printing "none" (EX6, EX8, BT26)
 *   copy         36  the same text in two slots: a Tamer's [Security] line
 *                    also filed as its inherited effect, a Digi-Egg's
 *                    inherited effect also filed as its main effect
 *   unprinted    43  a block neither official site prints — the second block
 *                    of digimoncard.io filed by card-type guess (a Tamer's
 *                    inherited effect as a security effect)
 *
 * The EN site cannot decide this alone: it omits blocks that exist (EX10-012's
 * security effect) and files the same text in two slots (BT19-019). The JP
 * site cannot either: it leaves out effects that exist (P-059's [When
 * Digivolving]). So each rule asks for the evidence it needs and no more —
 * see `planClears`. The 16 cases that none of them can settle (P-059's main
 * effect, EX6-011's Overflow rule, …) are left alone and stay in the audit.
 *
 * What the sites printed is recorded per run by the two scrapers in
 * `official_blocks`; `scripts/reconcile-effect-blocks.ts` applies the plan at
 * the end of the text stage.
 */

/** The blocks this decides about — the text slots, not the numbers. */
export const SLOTS = [
  "main_effect",
  "security_effect",
  "inherited_effect",
  "link_requirement",
  "link_effect",
  "special_rule",
  "dual_effect",
] as const;
export type Slot = (typeof SLOTS)[number];

export type Source = "en" | "ja";

export const OFFICIAL_BLOCKS_DDL = `
  CREATE TABLE IF NOT EXISTS official_blocks (
    source  TEXT NOT NULL,          -- 'en' | 'ja'
    code    TEXT NOT NULL,
    printed TEXT NOT NULL,          -- the slots the site printed, comma-separated
    seen_at TEXT NOT NULL,          -- ISO time of the scrape that saw it
    PRIMARY KEY (source, code)
  )
`;

export const UPSERT_OFFICIAL_BLOCKS_SQL = `
  INSERT INTO official_blocks (source, code, printed, seen_at)
  VALUES (@source, @code, @printed, @seen_at)
  ON CONFLICT(source, code) DO UPDATE SET
    printed = excluded.printed,
    seen_at = excluded.seen_at
`;

/**
 * A block that says "there is nothing here". The EN site prints "-" for an
 * empty inherited effect, and "ー" on BT26; neither is card text in any
 * language.
 */
export function isPlaceholder(s: string | null | undefined): boolean {
  const v = (s ?? "").trim();
  // \u30FC is the katakana long-vowel mark, \uFF0D the full-width hyphen.
  return v !== "" && /^[-\u2010-\u2015\u30FC\uFF0D\s]+$/.test(v);
}

const hasText = (s: string | null | undefined) =>
  !!s && s.trim() !== "" && !isPlaceholder(s);

/** The slots a parsed card actually carries text in. */
export function printedSlots(card: Partial<Record<Slot, string | null>>): Slot[] {
  return SLOTS.filter((s) => hasText(card[s]));
}

/** Loose equality, as the audit uses: punctuation and spacing ignored. */
function sameText(a: unknown, b: unknown): boolean {
  const norm = (s: unknown) =>
    String(s ?? "")
      .replace(/[\s　]/g, "")
      .replace(/[.,;:!?、。！？「」『』（）()［］[\]【】〔〕《》≪≫＜＞<>"'`~\u30FC\-—–]/g, "")
      .toLowerCase();
  const x = norm(a);
  return x !== "" && x === norm(b);
}

export type Clear = {
  code: string;
  slot: Slot;
  rule: "placeholder" | "copy" | "unprinted";
  value: string;
};

export type CardBlocks = { code: string } & Partial<Record<Slot, string | null>>;

/**
 * What to clear, given our rows and what each site printed in this run.
 *
 *   placeholder  always — "-" is not card text whoever wrote it
 *   unprinted    both sites returned the card and neither printed the slot
 *   copy         the JP site returned the card and left this slot empty, and
 *                our text here is the same as a slot the JP site DID print
 *
 * A card a site did not return in this run says nothing about that site's
 * verdict, so it is simply absent from the map: no rule but the placeholder
 * one fires without the evidence it names.
 */
export function planClears(
  cards: CardBlocks[],
  printed: Record<Source, Map<string, Set<Slot>>>,
): Clear[] {
  const out: Clear[] = [];
  for (const card of cards) {
    const en = printed.en.get(card.code);
    const ja = printed.ja.get(card.code);
    for (const slot of SLOTS) {
      const value = card[slot];
      if (!value || value.trim() === "") continue;
      if (isPlaceholder(value)) {
        out.push({ code: card.code, slot, rule: "placeholder", value });
        continue;
      }
      if (!ja || ja.has(slot)) continue;
      if (en && !en.has(slot)) {
        out.push({ code: card.code, slot, rule: "unprinted", value });
        continue;
      }
      const copied = SLOTS.some(
        (other) => other !== slot && ja.has(other) && sameText(card[other], value),
      );
      if (copied) out.push({ code: card.code, slot, rule: "copy", value });
    }
  }
  return out;
}
