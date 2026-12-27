/**
 * Shared client + row mapping for digimoncard.io's public JSON API.
 *
 * Two scripts consume this: `scrape-digimon-digimoncardio.ts` (pull one named
 * set) and `sync-cards.ts` (diff the whole catalogue to discover new cards).
 * The field mapping lives here so the two can never drift apart and write
 * subtly different rows for the same card.
 */

import { fetchWithRetry } from "./fetch-retry";

const DIGIMONCARDIO_API = "https://digimoncard.io/api-public/search";
const DIGIMONCARDIO_IMG_BASE = "https://images.digimoncard.io/images/cards";
const UA = "card-deck-builder/0.1 (digimoncardio)";

export type ApiCard = {
  id: string;
  name: string;
  type: string | null;
  level: number | null;
  play_cost: number | null;
  evolution_cost: number | null;
  evolution_color: string | null;
  evolution_level: number | null;
  xros_req: string | null;
  color: string | null;
  color2: string | null;
  digi_type: string | null;
  digi_type2: string | null;
  digi_type3: string | null;
  digi_type4: string | null;
  /** Added upstream in 2026-09; nine EX12 cards carry a fifth trait. Optional
   *  because rows captured before then have no such key at all. */
  digi_type5?: string | null;
  form: string | null;
  dp: number | null;
  attribute: string | null;
  rarity: string | null;
  stage: string | null;
  artist: string | null;
  main_effect: string | null;
  source_effect: string | null;
  alt_effect: string | null;
  series: string | null;
  pretty_url: string | null;
  set_name: string[] | string | null;
};

/**
 * The query that returns the whole catalogue.
 *
 * Until 2026-09-11 that was an EMPTY `n=`; the API now answers it with 422
 * "The n field must have a value", and five nightly refreshes failed at their
 * first stage before anyone read why. `n` is matched against the card id as
 * well as the name, and every id contains a hyphen, so `-` selects every row:
 * measured the day the change landed, it returned 5085 rows covering all 4397
 * modern codes the database already held, with none missing.
 *
 * `%` and `_` return the same rows, but only because the API passes them
 * through to a SQL LIKE unescaped — a bug on their side that could be fixed
 * at any time. A hyphen in every card id is a property of the data.
 */
const FULL_CATALOGUE_QUERY = "-";

/**
 * Fetch from the API. `query` is the fuzzy `n=` search, matched against name
 * and id; omitted or blank, it asks for the entire catalogue in one response —
 * there is no result cap and no pagination, which is what makes
 * whole-catalogue diffing practical.
 *
 * Rows used to repeat per alternate printing with identical values; since
 * the 2026-09 change they come back one per id. De-duplicating by id stays
 * in the callers either way — it is safe and order-independent.
 */
export async function fetchCatalogue(query = ""): Promise<ApiCard[]> {
  // A blank `n` is a 422 now, not "everything" — never send one.
  const n = query.trim() || FULL_CATALOGUE_QUERY;
  const res = await fetchWithRetry(`${DIGIMONCARDIO_API}?n=${encodeURIComponent(n)}`, {
    headers: { "user-agent": UA },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`digimoncard.io HTTP ${res.status}`);
  const rows = (await res.json()) as ApiCard[];
  if (!Array.isArray(rows))
    throw new Error("digimoncard.io: unexpected payload");
  return rows;
}

/**
 * Card codes belonging to the CURRENT Digimon Card Game (2020–).
 *
 * The API also carries the late-90s/early-2000s Bandai card games — BO-, DM-,
 * DD- ("DD-001 Tai"), DV- ("DV-001 D-3 Digivice"), MD-, MO-, and a bare `ST-`
 * line with two-digit numbering. Those share our code shape but are a
 * different game entirely, so an unfiltered sync would dump ~620 junk cards
 * into the browser. Modern sets always carry a set NUMBER (ST1-, EX12-, RB1-),
 * which is what separates them from the legacy bare-prefix lines.
 */
const MODERN_CODE = /^(?:BT|EX|ST|RB|AD)\d+-\d+$|^(?:P|LM)-\d+$/;

/**
 * The numbering of DIGIMON ALYSION, the app game. Some of its cards are also
 * printed: ST-25 and ST-26 hold 18 of the 105 the API listed on 2026-12-27.
 * Those name the product they come in; the rest exist only in the app.
 */
const ALYSION_CODE = /^(?:BD|SD|ED)\d+-\d+$/;
const PRINTED_PRODUCT = /\b(?:BT|EX|ST|RB|AD|LM)-?\d+/;

/** Whether a row of the API is a card that belongs in the library. */
export function isModernCard(c: Pick<ApiCard, "id" | "set_name">): boolean {
  if (MODERN_CODE.test(c.id)) return true;
  return (
    ALYSION_CODE.test(c.id) &&
    [c.set_name ?? []].flat().some((title) => PRINTED_PRODUCT.test(title))
  );
}

export type CardRow = {
  code: string;
  name: string;
  rarity: string;
  card_type: string;
  level: number | null;
  color: string;
  color2: string;
  play_cost: number | null;
  dp: number | null;
  attribute: string;
  form: string;
  stage: string;
  digi_types: string;
  evolution_cost: string;
  evolution_requirements: string;
  main_effect: string;
  security_effect: string;
  inherited_effect: string;
  source_effect: string;
  /** Dual cards only: the Option half. Empty on everything else. */
  dual_effect: string;
  dual_cost: number | null;
  /** Link cards only: what the card does while plugged in. */
  link_requirement: string;
  link_effect: string;
  /** [Special Rule] — Overflow and friends. */
  special_rule: string;
  set_names: string;
  image_url: string;
};

/**
 * digimoncard.io's text is wiki-derived, and two kinds of scaffolding leak
 * through into it. Neither is ever card text, and both are user-visible: 42
 * cards were displaying the literal string "|applinkdp =" as their 进化元效果.
 */
const WIKI_MARKUP_RE = /^\s*\|[a-z_]+\s*=\s*$|\{\{/i;
/**
 * io prefixes a block with its own label when it has nowhere else to put it,
 * and it does this in BOTH text fields. The label names the block the text
 * belongs to, which is all we need to route it.
 */
const LEAKED_LABEL_RE =
  /^\s*(Inherited Effect|Security Effect|Card Effect\(s\))\s+/;

/**
 * Overflow is a card-level RULE, printed in the [Special Rule] block — it says
 * what happens when the ACE leaves the field, and is never an inherited
 * effect. This API has no such field, so it hands it over as the second block
 * and it was landing under 进化元效果 on 66 ACE cards.
 */
const OVERFLOW_RE = /^\s*(?:Ace\s+)?[＜<]?Overflow\b/i;

type Slot = "main" | "security" | "inherited";
const LABEL_SLOT: Record<string, Slot> = {
  "Card Effect(s)": "main",
  "Security Effect": "security",
  "Inherited Effect": "inherited",
};

/** Strip a leaked label, returning the text and the slot the label names. */
function splitLeakedLabel(text: string): { slot: Slot | null; body: string } {
  const m = text.match(LEAKED_LABEL_RE);
  if (!m) return { slot: null, body: text };
  return { slot: LABEL_SLOT[m[1]], body: text.slice(m[0].length).trim() };
}

function usableText(s: string | null | undefined): string {
  const v = (s ?? "").trim();
  return WIKI_MARKUP_RE.test(v) ? "" : v;
}

/** Map one API row onto our `cards` columns. */
export function toCardRow(c: ApiCard): CardRow {
  const type = c.type ?? "";
  // The API's `source_effect` is the second effect block: a security effect
  // or an inherited effect, unlabelled. It used to be routed by card type —
  // security on Options and Tamers, inherited on everything else — which is
  // wrong exactly where it matters: 34 Tamers (BT12-088 …) and 4 Options
  // carry an inherited effect, and Digimon such as AD1-017 carry a security
  // effect. Each came out in the other slot, and the official sites, which
  // leave the other slot empty, could never take it back out.
  //
  // The block names itself instead. A security effect is printed with the
  // [Security] timing, and an inherited effect never opens with it: across
  // the official text in production every security effect starts with it and
  // no inherited effect does (2026-12-18).
  //
  // Dual (デジモン/オプション) is a third case: the second block is the whole
  // OPTION HALF of the card, not an inherited effect. It reads as one too
  // ("Use Requirement: …", "add 1 to this card's use cost") — filing it under
  // inherited_effect made the card page label it 进化元效果 on all 18 Dual
  // cards. This API has no field for a second card face, so `dual_effect` is
  // the closest true home; the official sites, which DO split the face out
  // properly, overwrite it with better text once they publish the set.
  const secondBlock = usableText(c.source_effect);
  const isDual = type === "Dual";
  // Link cards hit the same wall from the other side: the second block is what
  // the card does while PLUGGED INTO another Digimon, which is a different
  // thing from what it grants the Digimon it sits under. It announces itself —
  // the condition line always opens with the Link keyword — so it can be
  // recognized without a card list. First line is the condition, rest the
  // effect, exactly as the official JP site splits them.
  const isLink = /^[＜<〈《≪]\s*Link\s*[＞>〉》≫]/.test(secondBlock.trim());
  const isOverflow = OVERFLOW_RE.test(secondBlock);
  const linkLines = secondBlock.replace(/\r\n/g, "\n").split("\n");

  // When a card has ONLY an inherited (or security) effect, io writes it into
  // main_effect with its own label still attached — "Inherited Effect [Your
  // Turn] …" — and leaves source_effect empty. 28 cards, all promos, were
  // showing that as their main effect while the inherited slot sat empty. The
  // label names the block it belongs in, so route by it and drop the prefix.
  const leakedMain = splitLeakedLabel(usableText(c.main_effect));
  const leakedSecond = splitLeakedLabel(secondBlock);
  const bySlot: Record<Slot, string> = {
    main: "",
    security: "",
    inherited: "",
  };
  for (const p of [leakedMain, leakedSecond]) {
    if (p.slot && !bySlot[p.slot]) bySlot[p.slot] = p.body;
  }
  const mainText = leakedMain.slot ? bySlot.main : leakedMain.body;
  // A labelled second block goes where its label says; only an UNlabelled one
  // falls through to being routed by card type.
  const unlabelledSecond = leakedSecond.slot ? "" : secondBlock;
  const secondIsSecurity = /^\[Security\]/i.test(unlabelledSecond.trim());
  // "[Digivolve] Lv.X w/[…]: Cost N" lives in alt_effect (xros_req mirrors it).
  // It has also been seen carrying a Link condition appended after the
  // digivolve line, which then rendered as part of 进化条件 — a Link condition
  // is how the card plugs into another Digimon, not how anything digivolves.
  // The label announces itself, so split rather than guess.
  const rawEvoLine = (c.alt_effect || c.xros_req || "")
    .replace(/\r\n/g, "\n")
    .trim();
  const linkTail = rawEvoLine.search(/^Link Requirements?\s/m);
  const evoLine =
    linkTail >= 0 ? rawEvoLine.slice(0, linkTail).trim() : rawEvoLine;
  const linkFromEvo =
    linkTail >= 0
      ? rawEvoLine
          .slice(linkTail)
          .replace(/^Link Requirements?\s+/, "")
          .trim()
      : "";
  // Compose the "Yellow 3 from Lv.4"-style cost line when the structured
  // pieces are present (they often aren't for newer JP/CN sets).
  const evoCost = c.evolution_color
    ? `${c.evolution_color} ${c.evolution_cost ?? ""} from Lv.${c.evolution_level ?? ""}`
        .replace(/\s+/g, " ")
        .trim()
    : "";
  return {
    code: c.id,
    name: c.name ?? "",
    rarity: c.rarity ?? "",
    card_type: type,
    level: c.level ?? null,
    color: c.color ?? "",
    color2: c.color2 ?? "",
    // A Dual card has no play cost — the official sites print the cost cell as
    // the letter "D", because the card can only be digivolved into or Arts
    // Digivolved. The number this API returns there is the OPTION side's use
    // cost: it matches the official DUAL Cost on all 9 Dual cards both sources
    // carry, 0 mismatches. Left in play_cost it renders as "Play Cost 4" on a
    // card that cannot be played at all.
    play_cost: isDual ? null : (c.play_cost ?? null),
    dual_cost: isDual ? (c.play_cost ?? null) : null,
    dp: c.dp ?? null,
    attribute: c.attribute ?? "",
    form: c.form ?? "",
    stage: c.stage ?? "",
    digi_types: [
      c.digi_type,
      c.digi_type2,
      c.digi_type3,
      c.digi_type4,
      c.digi_type5,
    ]
      .filter((t) => t && t.trim())
      .join(" / "),
    evolution_cost: evoCost,
    evolution_requirements: evoLine,
    main_effect: mainText,
    security_effect:
      bySlot.security ||
      (secondIsSecurity && !isDual && !isLink && !isOverflow ? unlabelledSecond : ""),
    inherited_effect:
      bySlot.inherited ||
      (secondIsSecurity || isDual || isLink || isOverflow ? "" : unlabelledSecond),
    special_rule: isOverflow ? secondBlock : "",
    dual_effect: isDual ? secondBlock : "",
    link_requirement: isLink ? linkLines[0].trim() : linkFromEvo,
    link_effect: isLink ? linkLines.slice(1).join("\n").trim() : "",
    source_effect: "", // legacy column — always empty, matches official scraper
    set_names: Array.isArray(c.set_name)
      ? c.set_name.join("; ")
      : (c.set_name ?? ""),
    image_url: `${DIGIMONCARDIO_IMG_BASE}/${c.id}.jpg`,
  };
}

/** Upsert keyed on the card code (which is also the row id). */
export const UPSERT_CARD_SQL = `
  INSERT INTO cards (
    id, code, name, rarity, card_type, level, color, color2,
    play_cost, dp, attribute, form, stage, digi_types,
    evolution_cost, evolution_requirements,
    main_effect, security_effect, inherited_effect, source_effect,
    set_names, image_url, dual_effect, dual_cost, link_requirement, link_effect,
    special_rule
  ) VALUES (
    @code, @code, @name, @rarity, @card_type, @level, @color, @color2,
    @play_cost, @dp, @attribute, @form, @stage, @digi_types,
    @evolution_cost, @evolution_requirements,
    @main_effect, @security_effect, @inherited_effect, @source_effect,
    @set_names, @image_url, @dual_effect, @dual_cost, @link_requirement, @link_effect,
    @special_rule
  )
  -- COALESCE(NULLIF(...)): a source that can't SEE a block must not erase what
  -- another found. The official site has no Link block; this feed has no
  -- [Special Play Condition]. Whichever runs last used to win, blanking the
  -- other's rows — 20 cards lost their Link requirements every scrape.
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name, rarity = excluded.rarity,
    card_type = excluded.card_type, level = excluded.level,
    color = excluded.color, color2 = excluded.color2,
    play_cost = excluded.play_cost, dp = excluded.dp,
    attribute = COALESCE(NULLIF(excluded.attribute, ''), attribute), form = COALESCE(NULLIF(excluded.form, ''), form),
    stage = COALESCE(NULLIF(excluded.stage, ''), stage), digi_types = COALESCE(NULLIF(excluded.digi_types, ''), digi_types),
    evolution_cost = COALESCE(NULLIF(excluded.evolution_cost, ''), evolution_cost),
    evolution_requirements = COALESCE(NULLIF(excluded.evolution_requirements, ''), evolution_requirements),
    main_effect = COALESCE(NULLIF(excluded.main_effect, ''), main_effect),
    security_effect = COALESCE(NULLIF(excluded.security_effect, ''), security_effect),
    -- On a Dual card this feed used to write the Option half here, and the
    -- COALESCE guard then made that wrong value permanent. dual_name is set
    -- only by the official scrapers, so NULL means nothing authoritative has
    -- ever parsed this card and whatever sits in inherited_effect is our own
    -- mis-slotting — clear it. Once an official pass has spoken, its verdict
    -- on the inherited slot stands and this leaves it alone.
    inherited_effect = CASE
      WHEN excluded.card_type = 'Dual' AND dual_name IS NULL THEN NULL
      WHEN excluded.link_requirement <> '' THEN NULL
      ELSE COALESCE(NULLIF(excluded.inherited_effect, ''), inherited_effect)
    END,
    dual_effect = COALESCE(NULLIF(excluded.dual_effect, ''), dual_effect),
    dual_cost   = COALESCE(dual_cost, excluded.dual_cost),
    link_requirement = COALESCE(NULLIF(excluded.link_requirement, ''), link_requirement),
    link_effect      = COALESCE(NULLIF(excluded.link_effect, ''), link_effect),
    special_rule     = COALESCE(NULLIF(special_rule, ''), NULLIF(excluded.special_rule, '')),
    source_effect = COALESCE(NULLIF(excluded.source_effect, ''), source_effect),
    set_names = COALESCE(NULLIF(excluded.set_names, ''), set_names), image_url = excluded.image_url`;

/** Set prefix of a card code ("EX12-001" → "EX12"), for grouped reporting. */
export function setOf(code: string): string {
  const m = code.match(/^([A-Z]+\d*)-/);
  return m ? m[1] : "?";
}
