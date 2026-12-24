import Link from "next/link";
import { notFound } from "next/navigation";
import { isGameId, type GameId, colorSwatch } from "@/lib/games";
import { getLocale } from "@/lib/i18n/server";
import { splitSetNames } from "@/lib/card-sets";
import { Badge } from "@/components/ui/badge";
import { AddToDeck } from "@/components/add-to-deck";
import { BackLink } from "@/components/back-link";
import { CardImageGallery } from "@/components/card-image-gallery";
import { CardPriceInput } from "@/components/card-price-input";
import { EffectText } from "@/components/effect-text";
import { PriceTrend } from "@/components/price-trend";
import { EvolutionCost, parseEvolutionCost } from "@/components/evolution-cost";
import { CardRulings } from "@/components/card-rulings";
import {
  buildCardView,
  FIELD_SOURCE,
  visibleFields,
  type CardView,
  type FieldKey,
} from "@/lib/cards/digimon-fields";
import { getCurrentUser } from "@/lib/auth/session";
import * as digimon from "@/lib/db/digimon";
import { buildTrend, type Trend } from "@/lib/price-trend";
import { SHOPS, shopSearchUrl, type ShopId } from "@/lib/shops";
import { getMessages } from "@/lib/i18n/server";

/** "亚古兽 BT1-010", the name in the language the page shows it in. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ game: string; code: string[] }>;
}) {
  const { code } = await params;
  const card = digimon.getCardByCode(code.map(decodeURIComponent).join("/"));
  if (!card) return {};
  const t = digimon.getCardTranslation(card.code, await getLocale());
  return { title: `${t?.name || card.name} ${card.code}` };
}

export const dynamic = "force-dynamic";

export default async function CardPage({
  params,
  searchParams,
}: {
  params: Promise<{ game: string; code: string[] }>;
  searchParams: Promise<{ v?: string }>;
}) {
  // Anon → card view is read-only: no AddToDeck widget, no editable price.
  // The empty sentinel id is safe with our queries: listDecksWithCardQty
  // returns zero rows (decks are owned by SOMEONE), getCardPrice falls
  // through to the user_id-IS-NULL global price.
  const me = await getCurrentUser();
  const meId = me?.id ?? "";
  const { game, code } = await params;
  const { v: defaultVariant } = await searchParams;
  if (!isGameId(game)) notFound();
  const decoded = code.map((s) => decodeURIComponent(s)).join("/");

  const card = digimon.getCardByCode(decoded);
  if (!card) notFound();
  const cardLang = await getLocale();
  // Which field comes from which language is declared once, in
  // FIELD_SOURCE — see src/lib/cards/digimon-fields.ts. Hand-writing the
  // fallbacks here is how BT9-104 ended up showing its Japanese trait beside
  // its English attribute.
  const t = digimon.getCardTranslation(card.code, cardLang);
  const view = buildCardView(card, t);
  const decks = me
    ? digimon.listDecksWithCardQty(meId, card.id).map((d) => ({
        id: d.id,
        name: d.name,
        accent_color: d.accent_color,
        accent_color2: d.accent_color2,
        card_qty: d.card_qty,
        total: d.total,
        locked: !!d.locked,
      }))
    : [];
  // Art in the reader's language. getCardImages never interleaves languages:
  // it returns this language's variants, or the EN set when we have no art
  // for this card in that language at all.
  let variants = digimon.getCardImages(card.code, cardLang);
  const haveLocalizedArt = variants.some((v) => v.lang === cardLang);
  // No probed art in this language, but the translation row carries the
  // localized base scan — lead with it so the DEFAULT view is in-language
  // and the EN variants read as clearly-labelled extras behind it.
  if (!haveLocalizedArt && t?.image_url) {
    variants = [
      { variant: `lang-${cardLang}`, image_url: t.image_url, lang: cardLang },
      ...variants,
    ];
  }
  // Last resort: nothing probed for this code yet — use the card's own
  // image_url so the page isn't empty.
  if (variants.length === 0 && card.image_url) {
    variants = [{ variant: "", image_url: card.image_url, lang: "en" }];
  }
  // Cardrush per-illustrator market prices (each distinct printing).
  const listings = digimon.getExternalListings(card.id);
  // PAO quotes the same card without splitting it by illustrator, so it is one
  // price per printing rather than a list. Two shops disagreeing is the point.
  const paoPrices = digimon.getExternalPrices([card.id], "pao");
  const pao = {
    base: paoPrices.get(`${card.id}|base`) ?? null,
    parallel: paoPrices.get(`${card.id}|parallel`) ?? null,
  };
  const history = digimon.getPriceHistory(card.id);
  const trendOf = (kind: "base" | "parallel") =>
    buildTrend(
      history.points.filter((p) => p.variant_type === kind),
      (source) => history.seen.get(`${source}|${kind}`),
    ) ?? undefined;
  const trends = { base: trendOf("base"), parallel: trendOf("parallel") };
  // What the reader's own shelf holds. Null for anon — nobody's shelf.
  const owned = me ? digimon.getCardOwnership(meId, card.id) : null;
  return (
    <DetailShell game={game}>
      <DigimonDetail
        card={view}
        subName={t?.name && t.name !== card.name ? card.name : undefined}
        decks={decks}
        variants={variants}
        defaultVariant={defaultVariant}
        cardLang={cardLang}
        price={digimon.getCardPrice(meId, card.id)}
        marketListings={listings}
        pao={pao}
        trends={trends}
        rulings={digimon.getCardRulings(card.code)}
        owned={owned}
        readonly={!me}
      />
    </DetailShell>
  );
  
}

/**
 * How many of this card the reader owns, linked to the collection page filtered
 * to it — the number is only half an answer if there is no way to correct it.
 *
 * Zero is written as a zero. It is the same measurement as three, and a row
 * that changes its wording at the bottom of the range reads as a different
 * field rather than the same one.
 *
 * The split across printings goes in the tooltip: the total is what anyone
 * came for, and "2 张,其中 P1 一张" on the face of it is noise on every card
 * anybody owns twice.
 */
async function OwnedRow({
  code,
  owned,
}: {
  code: string;
  owned: { total: number; byVariant: { variant: string; quantity: number }[] };
}) {
  const m = await getMessages();
  const split =
    owned.byVariant.length > 1
      ? owned.byVariant
          .map(
            (v) => `${v.variant ? v.variant.replace(/^_/, "") : m.card.baseVersion} ×${v.quantity}`,
          )
          .join(" · ")
      : undefined;
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="font-medium text-[var(--color-muted-fg)] shrink-0">
        {m.card.owned}
      </span>
      <Link
        href={`/digimon/collection?q=${encodeURIComponent(code)}`}
        title={split}
        className="tabular-nums hover:text-[var(--color-accent)] transition-colors"
      >
        {m.card.ownedCopies(owned.total)}
      </Link>
    </div>
  );
}

async function DetailShell({
  game,
  children,
}: {
  game: GameId;
  children: React.ReactNode;
}) {
  const m = await getMessages();
  return (
    <>
      <main className="card-page w-full mx-auto max-w-6xl px-4 sm:px-6 py-6">
        <BackLink
          fallback={`/${game}`}
          className="card-back text-sm text-[var(--color-muted-fg)] hover:text-[var(--color-fg)] inline-flex items-center gap-1 mb-4"
        >
          {m.card.back}
        </BackLink>
        {children}
      </main>
    </>
  );
}

function Stat({
  label,
  value,
}: {
  label: string;
  value: string | number | null | undefined;
}) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] uppercase tracking-wide text-[var(--color-muted-fg)]">
        {label}
      </span>
      <span className="text-sm font-medium">{value}</span>
    </div>
  );
}

function EffectBlock({
  label,
  text,
}: {
  label: string;
  text: string | null | undefined;
}) {
  if (!text) return null;
  return (
    <div>
      <div className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-fg)] mb-1">
        {label}
      </div>
      <div className="text-sm bg-[var(--color-muted)] rounded-md p-3 border border-[var(--color-border)]">
        <EffectText text={text} />
      </div>
    </div>
  );
}

/** Effect blocks, in print order. Their names are the dictionary's. */
const TEXT_BLOCKS: FieldKey[] = [
  "main_effect",
  "security_effect",
  "inherited_effect",
  "source_effect",
  "special_rule",
];

/** The numeric stats, shown as a row rather than as labelled blocks. */
const STAT_FIELDS: FieldKey[] = ["level", "play_cost", "dp", "dual_cost"];

/**
 * The numeric stats this card actually has.
 *
 * A flex row rather than a fixed three-column grid: a Tamer has only a play
 * cost, and reserving two empty columns for the level and DP it will never
 * have was the layout equivalent of the data bugs above.
 */
async function StatRow({ card, fields }: { card: CardView; fields: FieldKey[] }) {
  const m = await getMessages();
  const stats = fields.filter((f) => STAT_FIELDS.includes(f));
  if (stats.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-x-4 sm:gap-x-10 gap-y-3 p-3 rounded-lg bg-[var(--color-muted)] border border-[var(--color-border)]">
      {stats.map((f) => (
        <Stat
          key={f}
          label={m.card.fields[f]}
          value={card[FIELD_SOURCE[f].base] as string | number | null}
        />
      ))}
    </div>
  );
}

/** 形态 / 属性 / 特征 — the fields that say what KIND of card this is. */
async function IdentityBlock({ card, fields }: { card: CardView; fields: FieldKey[] }) {
  const m = await getMessages();
  const has = (f: FieldKey) => fields.includes(f);
  if (!has("form") && !has("attribute") && !has("digi_types")) return null;
  return (
    <div className="rounded-lg bg-[var(--color-muted)] border border-[var(--color-border)] p-3 space-y-2.5">
      {has("form") || has("attribute") ? (
        <div className="flex flex-wrap gap-x-8 gap-y-2">
          {has("form") ? (
            <div>
              <div className="text-[10px] uppercase tracking-wide text-[var(--color-muted-fg)]">
                {m.card.fields.form}
              </div>
              <div className="text-sm font-medium">{card.form}</div>
            </div>
          ) : null}
          {has("attribute") ? (
            <div>
              <div className="text-[10px] uppercase tracking-wide text-[var(--color-muted-fg)]">
                {m.card.fields.attribute}
              </div>
              <div className="text-sm font-medium">{card.attribute}</div>
            </div>
          ) : null}
        </div>
      ) : null}
      {has("digi_types") ? (
        <div>
          <div className="text-[10px] uppercase tracking-wide text-[var(--color-muted-fg)]">
            {m.card.fields.digi_types}
          </div>
          <div className="flex flex-wrap gap-1.5 mt-1">
            {card
              .digi_types!.split("/")
              .map((t) => t.trim())
              .filter(Boolean)
              .map((t) => (
                <span
                  key={t}
                  className="px-2 py-0.5 rounded-md text-sm bg-[var(--color-bg)] border border-[var(--color-border)]"
                >
                  {t}
                </span>
              ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** How this card gets onto the field, when it isn't simply played. */
async function DigivolveBlock({
  card,
  fields,
}: {
  card: CardView;
  fields: FieldKey[];
}) {
  const m = await getMessages();
  const has = (f: FieldKey) => fields.includes(f);
  if (!has("evolution_cost") && !has("evolution_requirements")) return null;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
      {has("evolution_cost") ? (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-[var(--color-muted-fg)]">
            {m.card.fields.evolution_cost}
          </span>
          <EvolutionCost value={card.evolution_cost!} />
        </div>
      ) : null}
      {has("evolution_requirements") ? (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] uppercase tracking-wide text-[var(--color-muted-fg)]">
            {m.card.fields.evolution_requirements}
          </span>
          {/* DigiXros / special-digivolve lines carry the same bracket tokens
              as effect text, so chip them the same way. */}
          <EffectText
            text={card.evolution_requirements!}
            className="text-sm"
            />
        </div>
      ) : null}
    </div>
  );
}

/**
 * The Option half of a Dual card (デジモン/オプション).
 *
 * A Dual card is two cards printed on one, and everything else on this page
 * describes only the Digimon half. Framed as its own panel so it reads as a
 * second card rather than more effect text — which is exactly how the three
 * sources used to mangle it: English filed it under 进化元效果, Japanese threw
 * it away, Chinese kept it but labelled it wrong.
 */
async function DualFace({
  card,
}: {
  card: CardView;
}) {
  const m = await getMessages();
  if (!card.dual_effect && !card.dual_name) return null;
  const colors = card.dual_color
    ? (parseEvolutionCost(card.dual_color)?.colors ?? [])
    : [];
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-[var(--color-muted)] text-[var(--color-muted-fg)]">
          {m.card.optionFace}
        </span>
        {card.dual_name ? (
          <span className="text-sm font-semibold">{card.dual_name}</span>
        ) : null}
        {colors.map((c) => (
          <span
            key={c}
            className="inline-flex items-center gap-1.5 pl-1.5 pr-2 h-6 rounded-md text-xs font-medium border border-[var(--color-border)]"
          >
            <span
              aria-hidden
              className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
              style={colorSwatch(c)}
            />
            {c}
          </span>
        ))}
        {card.dual_cost !== null && card.dual_cost !== undefined ? (
          <Badge>{m.card.fields.dual_cost} {card.dual_cost}</Badge>
        ) : null}
      </div>
      <EffectBlock label={m.card.fields.dual_effect} text={card.dual_effect} />
      <EffectBlock label={m.card.fields.dual_rule} text={card.dual_rule} />
    </div>
  );
}

/**
 * The "plugged in" half of a Link card (リンク).
 *
 * A Link card is played sideways underneath another Digimon and contributes
 * these three things to it. That is a different relationship from an inherited
 * effect (what a card grants the Digimon stacked ON TOP of it), which is
 * exactly the distinction every source lost: the JP scrape dropped all three
 * blocks, and both English sources folded them into 进化元效果.
 */
async function LinkFace({
  card,
}: {
  card: CardView;
}) {
  const m = await getMessages();
  if (!card.link_requirement && !card.link_effect && card.link_dp === null)
    return null;
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-[var(--color-muted)] text-[var(--color-muted-fg)]">
          {m.card.link}
        </span>
        {card.link_dp !== null && card.link_dp !== undefined ? (
          <Badge>DP +{card.link_dp}</Badge>
        ) : null}
      </div>
      <EffectBlock
        label={m.card.fields.link_requirement}
        text={card.link_requirement}
       
      />
      <EffectBlock
        label={m.card.fields.link_effect}
        text={card.link_effect}
       
      />
    </div>
  );
}

async function DigimonDetail({
  card,
  subName,
  decks,
  variants,
  defaultVariant,
  cardLang,
  price,
  marketListings,
  pao,
  trends,
  rulings,
  owned,
  readonly,
}: {
  card: CardView;
  /** Original EN name, shown small under a translated title. */
  subName?: string;
  rulings: import("@/lib/db/rulings-ddl").CardRuling[];
  decks: {
    id: string;
    name: string;
    accent_color: string;
    accent_color2: string | null;
    card_qty: number;
    total: number;
    /** Closed to edits — listed with a 🔒 and no controls. */
    locked: boolean;
  }[];
  variants: digimon.CardImageVariant[];
  defaultVariant?: string;
  /** Reader's card language, so the gallery can flag non-native art. */
  cardLang: string;
  price: number | null;
  marketListings: digimon.ExternalListing[];
  /** The other shop's quote, per printing; null where it stocks none. */
  pao: {
    base: digimon.ExternalPrice | null;
    parallel: digimon.ExternalPrice | null;
  };
  /** What the shops charged over time, once there are two days of it. */
  trends: { base?: Trend; parallel?: Trend };
  /** The reader's own copies of this card; null when nobody is signed in. */
  owned: { total: number; byVariant: { variant: string; quantity: number }[] } | null;
  /** Anon viewer: hide the editable price input + the AddToDeck widget. */
  readonly: boolean;
}) {
  const m = await getMessages();
  const shown = visibleFields(card);
  return (
    // Where each part goes is `.card-detail` in globals.css: a phone, a phone
    // on its side and a wide screen put these same parts in different places.
    <div className="card-detail">
      <CardImageGallery
        name={card.name}
        variants={variants}
        defaultVariant={defaultVariant}
        cardLang={cardLang}
      />

      <div className="card-main">
        <div className="card-head space-y-3">
          <div>
            <div className="text-xs font-mono text-[var(--color-muted-fg)]">
              {card.code}
            </div>
            <h1 className="text-xl md:text-2xl font-bold leading-tight wrap-anywhere">
              {card.name}
            </h1>
            {subName ? (
              <div className="text-sm text-[var(--color-muted-fg)] mt-0.5">
                {subName}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {card.color ? (
                <span className="chip">
                  <span
                    className="chip-dot"
                    style={colorSwatch(card.color)}
                  />
                  {card.color}
                </span>
              ) : null}
              {card.color2 ? (
                <span className="chip">
                  <span
                    className="chip-dot"
                    style={colorSwatch(card.color2)}
                  />
                  {card.color2}
                </span>
              ) : null}
              {card.card_type ? <Badge>{card.card_type}</Badge> : null}
              {card.rarity ? <Badge>{card.rarity}</Badge> : null}
            </div>
          </div>
          <StatRow card={card} fields={shown} />
        </div>

        <div className="card-text space-y-5">
          {/* Everything below is driven by `visibleFields`, so a card only ever
              shows the fields its own type prints — plus any field that
              unexpectedly holds a value, which is kept rather than hidden. */}
          <IdentityBlock card={card} fields={shown} />
          <DigivolveBlock card={card} fields={shown} />

          {TEXT_BLOCKS.filter((f) => shown.includes(f)).map((f) => (
            <EffectBlock
              key={f}
              label={m.card.fields[f]}
              text={card[FIELD_SOURCE[f].base] as string | null}
              />
          ))}

          <DualFace card={card} />

          <LinkFace card={card} />
        </div>

        <div className="card-more space-y-5">
          <SetList sets={splitSetNames(card.set_names)} />

          <CardRulings rulings={rulings} />

          <div className="grid grid-cols-2 gap-3 text-xs text-[var(--color-muted-fg)] pt-3 border-t border-[var(--color-border)]">
            <Stat label={m.card.artist} value={card.artist} />
            {card.source_url ? (
              <div className="flex flex-col gap-0.5">
                <span className="text-[10px] uppercase tracking-wide">{m.card.source}</span>
                <a
                  href={card.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm underline truncate"
                >
                  {m.card.viewPage}
                </a>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Everything in this panel is conditional, so the panel has to be
          too — an anonymous reader looking at a card with no market listings
          and no price got an empty bordered box. */}
      {!readonly ||
      marketListings.length > 0 ||
      pao.base ||
      pao.parallel ||
      price != null ? (
      <div className="card-side rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 space-y-3">
        <MarketListingsBlock listings={marketListings} code={card.code} />
        <PaoPriceBlock pao={pao} code={card.code} />
        {trends.base || trends.parallel ? <PriceTrend trends={trends} /> : null}
        {readonly ? (
          price != null ? (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[var(--color-muted-fg)]">
                {m.card.expectedPrice}
              </span>
              <span className="font-mono tabular-nums">¥{price}</span>
            </div>
          ) : null
        ) : (
          <>
            {owned ? <OwnedRow code={card.code} owned={owned} /> : null}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--color-muted-fg)] shrink-0">
                {m.card.expectedPrice}
              </span>
              <CardPriceInput
                game="digimon"
                cardId={card.id}
                price={price}
                className="w-28"
              />
            </div>
            <AddToDeck game="digimon" cardId={card.id} decks={decks} />
          </>
        )}
      </div>
      ) : null}
    </div>
  );
}

/**
 * One row showing a scraped third-party market price. Renders nothing if
 * `entry` is null (no data scraped for this variant yet). When the cheapest
 * listing scraped was sold out we still show the price but strike it through
 * — it's the most recent signal, even if you can't buy it right now.
 */
/**
 * Cardrush market-price breakout: one row per (variant_type, illustrator)
 * pair. The same card_id can have several rows — e.g. Omnimon's "sasasi"
 * base art (¥100) and "Tonamikanji" re-illustration (¥19,300) both
 * register as "base" but are visually different printings.
 *
 * Renders nothing when no listings have been scraped yet.
 */
/**
 * PAO's quote. One line per printing, in the same shape as the Cardrush block
 * above it so the two read as two answers to one question rather than as two
 * different features.
 */
/**
 * The block's own heading, linking to the page the price was read from. A
 * quote you cannot check is a rumour, and shop prices move faster than a
 * daily scrape.
 */
async function ShopHeading({
  shop,
  code,
  title,
}: {
  shop: ShopId;
  code: string;
  title: string;
}) {
  const m = await getMessages();
  return (
    <a
      href={shopSearchUrl(shop, code)}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      className="text-xs font-medium text-[var(--color-muted-fg)] hover:text-[var(--color-accent)] transition-colors inline-flex items-center gap-1"
    >
      {m.card.marketPrice(SHOPS[shop].label)}
      <span aria-hidden className="text-[10px] opacity-70">
        ↗
      </span>
    </a>
  );
}

async function PaoPriceBlock({
  pao,
  code,
}: {
  pao: {
    base: digimon.ExternalPrice | null;
    parallel: digimon.ExternalPrice | null;
  };
  code: string;
}) {
  const m = await getMessages();
  const rows: ["base" | "parallel", digimon.ExternalPrice][] = [];
  if (pao.base) rows.push(["base", pao.base]);
  if (pao.parallel) rows.push(["parallel", pao.parallel]);
  if (rows.length === 0) return null;
  return (
    <div className="space-y-1">
      <ShopHeading shop="pao" code={code} title={m.card.paoTitle} />
      <div className="space-y-0.5">
        {rows.map(([kind, p]) => (
          <div
            key={kind}
            className="flex items-center justify-between gap-2 text-xs"
          >
            <span
              className={`shrink-0 px-1 py-px text-[9px] rounded font-bold uppercase ${
                kind === "base"
                  ? "bg-[var(--color-muted)] text-[var(--color-muted-fg)]"
                  : "bg-purple-600/15 text-purple-600 dark:text-purple-300"
              }`}
            >
              {kind === "base" ? m.card.baseArt : m.card.parallelArt}
            </span>
            <span
              className={`font-mono tabular-nums shrink-0 ${
                p.in_stock
                  ? "text-[var(--color-fg)]"
                  : "text-[var(--color-muted-fg)] line-through opacity-70"
              }`}
              title={p.in_stock ? m.card.inStock : m.card.soldOut}
            >
              ¥{p.price_yen.toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

async function MarketListingsBlock({
  listings,
  code,
}: {
  listings: {
    variant_type: "base" | "parallel";
    illustrator: string;
    price_yen: number;
    in_stock: boolean;
  }[];
  code: string;
}) {
  const m = await getMessages();
  if (listings.length === 0) return null;
  return (
    <div className="space-y-1">
      <ShopHeading
        shop="cardrush"
        code={code}
        title={m.card.cardrushTitle}
      />
      <div className="space-y-0.5">
        {listings.map((l, i) => (
          <div
            key={`${l.variant_type}|${l.illustrator}|${i}`}
            className="flex items-center justify-between gap-2 text-xs"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <span
                className={`shrink-0 px-1 py-px text-[9px] rounded font-bold uppercase ${
                  l.variant_type === "base"
                    ? "bg-[var(--color-muted)] text-[var(--color-muted-fg)]"
                    : "bg-purple-600/15 text-purple-600 dark:text-purple-300"
                }`}
              >
                {l.variant_type === "base" ? m.card.baseArt : m.card.parallelArt}
              </span>
              <span className="truncate text-[var(--color-muted-fg)]">
                {l.illustrator}
              </span>
            </span>
            <span
              className={`font-mono tabular-nums shrink-0 ${
                l.in_stock
                  ? "text-[var(--color-fg)]"
                  : "text-[var(--color-muted-fg)] line-through opacity-70"
              }`}
              title={l.in_stock ? m.card.inStock : m.card.soldOut}
            >
              ¥{l.price_yen.toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Products this card can be pulled from. A list rather than the raw
 * semicolon-joined string: promos run to seven entries and read as a wall of
 * text otherwise.
 */
async function SetList({ sets }: { sets: string[] }) {
  const m = await getMessages();
  if (sets.length === 0) return null;
  return (
    <div>
      <div className="text-xs font-semibold uppercase tracking-wide text-[var(--color-muted-fg)] mb-1">
        {m.card.setInfo(sets.length)}
      </div>
      <ul className="text-sm bg-[var(--color-muted)] rounded-md p-3 border border-[var(--color-border)] space-y-1">
        {sets.map((s) => (
          <li key={s} className="flex items-start gap-2">
            <span aria-hidden className="text-[var(--color-muted-fg)]">
              ·
            </span>
            <span>{s}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
