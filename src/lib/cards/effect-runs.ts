/**
 * Card text cut into its tags and the prose between them.
 *
 * Which tag belongs to which family is `effect-vocab`'s; this finds the tags.
 * The website draws the runs as chips (`components/effect-text`), and the
 * native API sends them, so that both colour a card the same way.
 */

import { BARE_REQUIREMENT_RE, classifyTag, type TagKind } from "./effect-vocab";

export type EffectRun = { kind: TagKind | "text"; text: string };

/**
 * One capturing split regex, so `String.split` hands back text and tags
 * interleaved.
 *
 * 《》 allows ONE level of nesting, because the CN text nests it:
 * 《使用条件《特征“光辉黎明”》》. Matching lazily to the first 》 chopped that in
 * half and left a stray bracket loose in the sentence.
 *
 * The last alternative is the bracket-less requirement line — アセンブリ-6: and
 * friends — which is a tag with no bracket to key off, so it's recognized by
 * its shape here rather than by scanning the prose for vocabulary words.
 */
const TOKEN_RE = new RegExp(
  "(" +
    [
      "【[^】]*】",
      "〔[^〕]*〕",
      "\\[[^\\]]+\\]",
      "［[^］]+］",
      "\\{[^}]+\\}",
      "《(?:[^《》]|《[^》]*》)*》",
      "≪[^≫]*≫",
      "＜[^＞]*＞",
      // U+3008/3009, a different character from the ＜＞ above and used by the
      // JP/CN text for the Link condition and for rules notes.
      "〈[^〉]*〉",
      "「[^」]*」",
      "“[^”]*”",
      BARE_REQUIREMENT_RE.source,
    ].join("|") +
    ")",
  "g",
);

/**
 * "Once per turn"-style limiters that the vocabulary can't catch because they
 * carry a number — ［ターンに2回］ — rather than being a fixed phrase.
 */
// The JP text writes this BOTH ways — [ターンに1回] 1357 times and [ターン1回]
// 148 times — so the に has to be optional or those 148 fall through to being
// rendered as a name.
const LIMITER_RE =
  /^(?:ターンに?\s*\d+\s*回|(?:每)?回合\s*\d+\s*次|\d+\s*Per Turn)$/i;

/**
 * A requirement line the CN source wrapped in its own 【】 — captures the
 * marker and the remaining prose separately.
 */
const WRAPPED_REQUIREMENT_RE = new RegExp(
  `^【(${BARE_REQUIREMENT_RE.source})([^】]*)】$`,
);

const PAIRS: Record<string, string> = {
  "【": "】", "〔": "〕", "[": "]", "［": "］", "{": "}",
  "《": "》", "≪": "≫", "＜": "＞", "〈": "〉", "「": "」", "“": "”",
};

function kindOf(tok: string): TagKind {
  const open = tok[0];
  const close = PAIRS[open];
  // No bracket at all → the bare requirement line, which is always special.
  if (!close || !tok.endsWith(close)) return "special";
  const inner = tok.slice(1, -1);
  // A numbered limiter can't be a fixed vocabulary entry.
  if (LIMITER_RE.test(inner.trim())) return "limiter";
  return classifyTag(open, inner);
}

export function effectRuns(text: string): EffectRun[] {
  // split() with one capture group interleaves: even = text, odd = tag.
  return text.split(TOKEN_RE).flatMap((part, i): EffectRun[] => {
    if (!part) return [];
    if (i % 2 === 0) return [{ kind: "text", text: part }];
    // The CN source wraps a whole requirement LINE in 【】 —
    // 【数码合体-2：“高吼兽”×“弩炮兽”…】 — but the card only boxes the
    // marker; the rest is ordinary text. Chip the marker alone and drop
    // the source's line brackets, which aren't on the card either.
    const wrapped = part.match(WRAPPED_REQUIREMENT_RE);
    if (wrapped) {
      const [, marker, rest] = wrapped;
      return [
        { kind: "special", text: marker },
        ...(rest ? [{ kind: "text" as const, text: rest }] : []),
      ];
    }
    return [{ kind: kindOf(part), text: part }];
  });
}
