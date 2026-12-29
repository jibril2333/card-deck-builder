/**
 * Which cards a pack holds, from the official Japanese card list.
 *
 * `cards.set_names` cannot say it for every pack: it names the English
 * products, and those are not cut the same way. BT-01 to BT-03 came out as one
 * "RELEASE SPECIAL BOOSTER", BT-18 to BT-20 as two, and LM-02 to LM-05 under
 * titles without a code. The Japanese list has a page per pack, reprints
 * included, and says on each entry where that printing is from.
 */

import { isPackNumber } from "../deck-version";
import { isFrom } from "./releases";

/**
 * The codes of the cards in a pack, each once however many printings.
 *
 * The page also lists what came with a box or a campaign, as
 * `…【BT-18】BOX購入特典`. Those are not in the pack, so only an entry whose
 * source ends with the pack itself counts. A notice can follow it, in a tag.
 *
 * A product without a number is told by its name. The cards can call it
 * something else, `DC-1グランプリ2022セット` for `DC-1グランプリセット2022`:
 * then the page is its own if all of it is from one such product.
 */
export function parseSetCards(
  html: string,
  pack: { code: string; name: string },
): string[] {
  const listed: { card: string; from: string }[] = [];
  for (const entry of html.split('<div class="popupCol" id="').slice(1)) {
    // `BT18-001_P1` is another printing of BT18-001; tokens are `BT27-TOKEN`.
    const card = entry.match(/^[A-Z\d]+-[A-Z\d]+/)?.[0];
    const from = entry.match(/入手情報<\/dt>\s*<dd[^>]*>([^<]*)/)?.[1].trim();
    if (card && from) listed.push({ card, from });
  }
  const codes = (of: typeof listed) => [...new Set(of.map((c) => c.card))];

  if (isPackNumber(pack.code)) {
    return codes(listed.filter((c) => c.from.endsWith(`【${pack.code}】`)));
  }
  const named = listed.filter((c) => isFrom(c.from, pack.name));
  if (named.length > 0) return codes(named);
  const first = listed[0]?.from ?? "";
  const alone = !first.includes("【") && listed.every((c) => isFrom(c.from, first));
  return alone ? codes(listed) : [];
}
