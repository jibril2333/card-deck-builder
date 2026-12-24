/**
 * Renders Digimon effect text with its tags as chips, coloured the way the
 * printed card colours them.
 *
 *   TIMING   navy   — 【登場時】 [On Play]. When the effect happens.
 *   LIMITER  red    — ［ターンに1回］ [Once Per Turn]. How often.
 *   KEYWORD  orange — ≪ブロッカー≫ ＜Rush＞ 《阻挡者》. A named ability.
 *   SPECIAL  blue-violet — 〔進化〕 [Digivolve] アセンブリ-6:. Another way onto the
 *                     field; a different mechanic from a timing window.
 *   NAME     italic — 「グレイモン」 [Greymon] [X Antibody]. A reference to
 *                     another card or a trait, part of the sentence.
 *
 * WHICH bracket a tag uses does not decide its family — see
 * `@/lib/cards/effect-vocab`. English writes timings and trait references in
 * the same square brackets, and Chinese wraps whole DigiXros requirement lines
 * in 【】, so the families come from closed vocabularies and everything else in
 * a bracket is a name. That also makes the languages agree: EN [Greymon] now
 * renders like JA 「グレイモン」 instead of as a navy timing chip.
 *
 * Line breaks survive via `whitespace-pre-wrap`. Purely presentational and
 * deterministic; one pass covers EN / 中文 / 日本語.
 */

import { effectRuns } from "@/lib/cards/effect-runs";

/** Card-accurate chip colours. Fixed values, not theme tokens: they encode
 *  what's printed on the card, so they must not drift with the site theme. */
const CHIP_STYLE = {
  timing: "bg-[#1f3a93] text-white",
  limiter: "bg-[#d2232a] text-white",
  keyword: "bg-[#e8830c] text-white",
  // Green. The earlier blue-violet came from sampling two JAPANESE cards
  // (#0e2459 on BT20-007, #0d4356 on EX8-031) without noticing what the two
  // samples were saying: on a JP card this line is tinted with the CARD's own
  // colour, so those were a blue card and a teal one, and averaging them
  // produced a colour no card carries. The Chinese printings use one fixed
  // green for the whole family — 链接 on BT26-010 reads #0f6c49 — so that is
  // the one thing here that is a colour rather than an average.
  special: "bg-[#0f6c49] text-white",
} as const;

const CHIP =
  "inline-block px-1.5 rounded align-[0.05em] text-[0.92em] font-medium " +
  "leading-[1.5] whitespace-nowrap";

/** The chips exactly as card text draws them, for the glossary on the
 *  game-knowledge page: a keyword should look the same wherever it is read.
 *  Orange for keyword effects, green for the requirement lines — 〔进化〕,
 *  链接, 组装 — which the cards print as their own green line. */
export const KEYWORD_CHIP = `${CHIP} ${CHIP_STYLE.keyword}`;
export const SPECIAL_CHIP = `${CHIP} ${CHIP_STYLE.special}`;

export function EffectText({
  text,
  className = "",
}: {
  text: string;
  className?: string;
}) {
  return (
    <span className={`whitespace-pre-wrap leading-relaxed ${className}`}>
      {effectRuns(text).map(({ kind, text }, i) =>
        kind === "text" ? (
          <span key={i}>{text}</span>
        ) : kind === "name" ? (
          <b key={i} className="font-semibold italic">
            {text}
          </b>
        ) : (
          <span key={i} className={`${CHIP} ${CHIP_STYLE[kind]}`}>
            {text}
          </span>
        ),
      )}
    </span>
  );
}
