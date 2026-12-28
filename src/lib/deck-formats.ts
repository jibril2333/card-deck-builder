/**
 * Text-format import/export for Digimon decks.
 *
 * Format used by digimoncard.io, DCGO / Project Drasil, Digital Gate Open and most
 * community tools: one line per stack, "<qty> <code>" or "<qty> <code> <name>".
 *
 * Variants we accept on import:
 *   "3 BT1-084"
 *   "3 BT1-084 Omnimon"
 *   "3x BT1-084"
 *   "3 x BT1-084"
 *   "3 Omnimon BT1-084"      (qty + name + code, name optional middle word)
 *   blank lines and lines starting with "//" are comments
 *   "===", "---", "Eggs:" etc are treated as section dividers (ignored)
 *
 * One text may hold several decks, each under a line with its name:
 * "冠军 贝尔斯塔兽", "# 冠军 贝尔斯塔兽" or "Deck name: …". See `parseDecks`.
 *
 * On export we produce the "<qty> <name> <code>" form (name BEFORE code) —
 * DCGO's importer requires the code to be the LAST token on the line. Egg-deck
 * cards (Digi-Egg type) come first, then a blank line, then the main deck, with
 * NO "//" comment lines (DCGO rejects those too). digimoncard.io extracts the
 * code by pattern regardless of position, so this stays compatible with both.
 *
 * We also accept a JSON-array export (used by app.digicamoe.cn and similar):
 *   ["exported from app.digicamoe.cn", "EX12-061", "EX12-061", "EX12-061", ...]
 * i.e. a flat array where each code is repeated once per copy and the first
 * element(s) may be a provenance string. We count occurrences → quantity.
 */

import { DECK_TARGET } from "@/lib/deck-legality";

type ParsedLine = {
  qty: number;
  code: string;
  name?: string;
};

export type ParsedDeck = {
  /** The line above its cards, when there is one. */
  name?: string;
  lines: ParsedLine[];
  /** Lines this could not read, worded for the importer. */
  errors: string[];
};

/** A bare card code, e.g. "EX12-061", "ST15-14", "BT1-084_P1". */
const BARE_CODE_RE = /^[A-Za-z]+\d*-\d+(?:_[A-Za-z0-9]+)?$/;

/**
 * Parse the JSON-array deck format (app.digicamoe.cn export): a flat array of
 * strings where each card code is repeated once per copy. Non-code strings
 * (the "exported from …" header, any labels) are ignored. Returns null when
 * the text isn't a JSON array of codes, so the caller falls back to the
 * line-based parser.
 */
function tryParseJsonDeck(text: string): ParsedDeck | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;

  const counts = new Map<string, number>();
  for (const el of parsed) {
    if (typeof el !== "string") continue;
    const s = el.trim();
    if (!BARE_CODE_RE.test(s)) continue; // skips the provenance header / labels
    const code = s.toUpperCase();
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  if (counts.size === 0) return null; // valid JSON but no card codes → not a deck

  const lines: ParsedLine[] = [...counts.entries()].map(([code, qty]) => ({
    qty,
    code,
  }));
  return { lines, errors: [] };
}

// Match codes case-insensitively — the parse step .toUpperCase()s the captured
// code below, so accepting "bt1-084" as well as "BT1-084" makes that step do
// something useful (e.g. for hand-typed lists or sloppy clipboard paste).
const LINE_PATTERNS = [
  // "3x BT1-084 Omnimon" / "3 x BT1-084 Omnimon" / "3 BT1-084 Omnimon"
  /^(\d+)\s*[x×]?\s+([A-Za-z]+\d*-\d+(?:_[A-Za-z0-9]+)?)\s*(.*)$/,
  // "3 Omnimon BT1-084" (name before code)
  /^(\d+)\s*[x×]?\s+(.+?)\s+([A-Za-z]+\d*-\d+(?:_[A-Za-z0-9]+)?)\s*$/,
];

const COMMENT_OR_SECTION =
  /^\s*(?:\/\/|===|---|```|egg|eggs|main|main deck|side|sideboard)/i;

/** What other tools and people head the parts of one deck with. */
const PART_LABELS = new Set(
  (
    "digiegg digieggs digimon tamer tamers option options " +
    "数码蛋 数码蛋卡组 蛋 蛋卡 蛋卡组 主卡组 主卡 数码宝贝 数码兽 驯兽师 选项 选项卡 " +
    "デジタマ デジタマデッキ メイン メインデッキ デジモン テイマー オプション"
  ).split(" "),
);

/** A card number anywhere in a line; "BT-26", a pack, is not one. */
const HAS_CODE = /[A-Za-z]+\d+-\d{2}|[A-Za-z]+-\d{3}/;

/** A line that can be a deck's name: not a card nobody could read. */
function titleOf(ln: string): string | null {
  const name = ln
    .replace(/^(?:deck ?name|卡组名|デッキ名)\s*[:：]/i, "")
    .replace(/^[#*\s]+|[*\s]+$/g, "");
  if (!name || HAS_CODE.test(name) || /^\d{1,2}\s*[x×]?\s/.test(name)) {
    return null;
  }
  return /https?:|^exported /i.test(name) ? null : name;
}

const isPartLabel = (ln: string) =>
  PART_LABELS.has(ln.toLowerCase().replace(/[^\p{L}]|[张張枚]/gu, ""));

const copies = (d: ParsedDeck) => d.lines.reduce((sum, l) => sum + l.qty, 0);

/**
 * The decks in a pasted text, in order: never none, though a text without
 * cards comes back as one deck without lines.
 *
 * A line that is neither a card nor a comment may be the next deck's name or
 * just a label inside this one ("Level 4"). Size tells them apart: cards that
 * still fit in the deck above belong to it, and the line is reported as not
 * understood; cards that would overfill it are another deck.
 */
export function parseDecks(
  text: string,
  /**
   * How to word a line this could not read. The importer passes the
   * reader's language; the default is only for callers with no request to
   * take one from (tests, scripts).
   */
  unparsed: (line: number, raw: string) => string = (line, raw) =>
    `Line ${line}: cannot parse "${raw}"`,
): ParsedDeck[] {
  // JSON-array format (app.digicamoe.cn etc.) — try it first when the text
  // looks like a JSON array; fall through to line parsing otherwise.
  const trimmed = text.trim();
  if (trimmed.startsWith("[")) {
    const json = tryParseJsonDeck(trimmed);
    if (json) return [json];
  }

  // The text cut at every line that could be a name, which `title` words as
  // an error for when it turns out not to be one.
  type Part = ParsedDeck & { title?: string };
  const parts: Part[] = [{ lines: [], errors: [] }];
  const raw = text.split(/\r?\n/);
  for (let i = 0; i < raw.length; i++) {
    const ln = raw[i].trim();
    if (!ln || COMMENT_OR_SECTION.test(ln) || isPartLabel(ln)) continue;
    const part = parts[parts.length - 1];

    // Try pattern 1: qty first, code immediately after
    let m = ln.match(LINE_PATTERNS[0]);
    if (m) {
      const qty = parseInt(m[1], 10);
      const code = m[2].toUpperCase();
      const name = m[3]?.trim() || undefined;
      part.lines.push({ qty, code, name });
      continue;
    }
    // Pattern 2: qty + name + code (code at end)
    m = ln.match(LINE_PATTERNS[1]);
    if (m) {
      const qty = parseInt(m[1], 10);
      const name = m[2].trim();
      const code = m[3].toUpperCase();
      part.lines.push({ qty, code, name });
      continue;
    }
    const error = unparsed(i + 1, ln);
    const name = titleOf(ln);
    if (name) parts.push({ name, title: error, lines: [], errors: [] });
    else part.errors.push(error);
  }

  const decks: ParsedDeck[] = [];
  // Said before the first card: a heading over all the decks, usually. Only
  // worth reporting when no cards follow it at all.
  const preamble: string[] = [];
  for (const { title, ...part } of parts) {
    const above = decks.at(-1);
    const said = title ? [title, ...part.errors] : part.errors;
    if (!above && part.lines.length === 0) {
      preamble.push(...said);
    } else if (
      above &&
      copies(above) + copies(part) <= DECK_TARGET.main + DECK_TARGET.egg
    ) {
      above.lines.push(...part.lines);
      above.errors.push(...said);
    } else {
      decks.push(part);
    }
  }
  return decks.length ? decks : [{ lines: [], errors: preamble }];
}

export type DeckCardForExport = {
  code: string;
  name: string;
  card_type: string;
  quantity: number;
};

/**
 * Canonical text format: lines `<qty> <code> <name>`, Digi-Egg cards first,
 * then a blank line, then the main deck.
 *
 * NO `//` comment lines (not even the deck name or section labels): DCGO's
 * importer rejects comments, and every other tool detects egg vs. main by
 * card type rather than by a label, so the comments were cosmetic-only and
 * cost us cross-tool compatibility. A single blank line between the two
 * blocks is universally treated as a skippable empty line.
 */
export function exportDeckText(cards: DeckCardForExport[]): string {
  const eggs = cards.filter((c) => c.card_type === "Digi-Egg");
  const main = cards.filter((c) => c.card_type !== "Digi-Egg");

  // "<qty> <name> <code>" — code last (DCGO requires it); name omitted-safe.
  const line = (c: DeckCardForExport) =>
    `${c.quantity} ${c.name} ${c.code}`.replace(/\s+/g, " ").trim();
  const block = (list: DeckCardForExport[]) =>
    list.sort((a, b) => a.code.localeCompare(b.code)).map(line);

  const out: string[] = [];
  if (eggs.length) out.push(...block(eggs));
  if (eggs.length && main.length) out.push("");
  if (main.length) out.push(...block(main));
  return out.join("\n") + "\n";
}

/**
 * digimoncard.io's URL-shareable format:
 *   /deckbuilder/?deck=4+BT1-010,4+BT1-016,3+BT1-019
 */
export function exportDigimoncardIoUrl(cards: DeckCardForExport[]): string {
  const parts = cards
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((c) => `${c.quantity}+${c.code}`)
    .join(",");
  return `https://digimoncard.io/deckbuilder/?deck=${parts}`;
}
