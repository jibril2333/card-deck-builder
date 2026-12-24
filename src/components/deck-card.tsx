"use client";

import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  adjustDeckCardAction,
  setDeckCardQuantityAction,
  setDeckCoverAction,
  adjustDeckCardPurchasedAction,
  setDeckCardPurchasedAction,
} from "@/app/[game]/actions";
import { colorSwatch } from "@/lib/games";
import { CardPriceInput } from "@/components/card-price-input";
import { useCardPreview } from "@/components/card-preview";
import { SearchTargets } from "@/components/search-targets";
import { JogressBadge, type JogressView } from "@/components/jogress-badge";
import type { SearchGroup } from "@/lib/deck-search";
import { useI18n } from "@/lib/i18n/client";

export type DeckCardData = {
  id: string;
  code: string;
  name: string;
  /** Products this card can be pulled from (parsed from cards.set_names). */
  sets?: string[];
  color?: string | null;
  rarity?: string | null;
  image_url?: string | null;
  quantity: number;
  purchased: number;
  /** What this card counts as: the typed price, or the shop floor. */
  price: number | null;
  /** Only what a person typed — null when `price` is a shop's number. */
  manualPrice?: number | null;
  /** The shop floor itself, for the placeholder, the label and the cart. */
  market?: {
    price_yen: number;
    source: string;
    item_code?: string | null;
  } | null;
  /**
   * Copies of this card in the VIEWER's collection, summed over printings.
   * Undefined when nobody is signed in — a zero would claim something.
   */
  collected?: number;
};

export type DeckMode = "browse" | "build" | "purchase";

// A `dispatch` is a closure that turns a server-action call into a transition,
// optimistically patches the card row, then awaits + refreshes. Subcomponents
// only need this — they don't need to know about useTransition or the form data.
type Dispatch = (
  action: (fd: FormData) => Promise<void>,
  extra: Record<string, string>,
  optimistic?: Partial<DeckCardData>,
) => void;

export function DeckCard({
  game,
  deckId,
  card,
  isCover,
  mode,
  mine,
  searchTargets,
  jogress,
  violation = false,
}: {
  game: string;
  deckId: string;
  card: DeckCardData;
  isCover: boolean;
  mode: DeckMode;
  /** True iff the deck is owned by the current user. Gates the cover ★ toggle
   *  so non-owners (friend viewing a shared deck) can't change someone else's
   *  cover. Always true when mode is build/purchase (those modes are owner-only). */
  mine: boolean;
  /** Digimon only: per-slot groups of deck cards this card's search effect
   *  can fetch. When present, a 🔍 badge opens a popover listing them. */
  searchTargets?: SearchGroup[];
  /** Digimon only: this card's ジョグレス conditions, resolved against the
   *  deck. When present, a 联展 badge opens a popover listing the pairs. */
  jogress?: JogressView[];
  /** The current banlist disagrees with this card's presence or count. Marked,
   *  never corrected — the notice above the grid says what and why. */
  violation?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const href = `/${game}/card/${card.code.split("/").map(encodeURIComponent).join("/")}`;
  // Hover preview (browse mode only) — reports the hovered card to the
  // CardPreviewProvider, which floats a big image on the right. No-ops when
  // there's no provider (build/purchase grids aren't wrapped).
  const preview = useCardPreview();
  const onHover =
    mode === "browse" && preview
      ? (e: React.MouseEvent<HTMLElement>) => {
          // Pass the tile's rect so the panel can sit beside THIS card rather
          // than at one fixed spot on screen (where it covered the grid).
          const r = e.currentTarget.getBoundingClientRect();
          preview.set({
            image_url: card.image_url ?? null,
            name: card.name,
            code: card.code,
            sets: card.sets,
            anchor: {
              top: r.top,
              bottom: r.bottom,
              left: r.left,
              right: r.right,
            },
          });
        }
      : undefined;
  // Hide it again when the pointer leaves this tile — the provider waits a
  // beat first, so moving on to the next card swaps the panel instead of
  // blinking it. Paired with onHover: both exist, or neither does.
  const onLeave = onHover ? () => preview!.clear() : undefined;

  // Optimistic copy of the card row. Lets +/- and the quantity/purchased
  // inputs update the number on screen the instant the user clicks, while the
  // Server Action runs in the background. If the action throws (caught by
  // error.tsx) React drops the optimistic state and we revert to `card`.
  const [optimisticCard, setOptimisticCard] = useOptimistic(
    card,
    (state: DeckCardData, patch: Partial<DeckCardData>): DeckCardData => ({
      ...state,
      ...patch,
    }),
  );

  const owned = optimisticCard.purchased;
  const want = optimisticCard.quantity;
  const done = mode === "purchase" && owned >= want;
  const missing = mode === "purchase" && owned < want;
  const none = mode === "purchase" && owned === 0;

  function toggleCover(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const fd = new FormData();
    fd.set("game", game);
    fd.set("deck_id", deckId);
    fd.set("card_id", isCover ? "" : card.id);
    startTransition(async () => {
      await setDeckCoverAction(fd);
      router.refresh();
    });
  }

  const dispatch: Dispatch = (action, extra, optimistic) => {
    const fd = new FormData();
    fd.set("game", game);
    fd.set("deck_id", deckId);
    fd.set("card_id", card.id);
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    startTransition(async () => {
      // setOptimistic must be called inside a transition (React 19 rule).
      if (optimistic) setOptimisticCard(optimistic);
      await action(fd);
      router.refresh();
    });
  };

  return (
    <div
      onMouseEnter={onHover}
      onMouseLeave={onLeave}
      className={`group relative rounded-lg overflow-hidden border bg-[var(--color-card)] transition-colors ${
        done
          ? "border-green-500/60 ring-1 ring-green-500/30"
          : missing
            ? "border-amber-500/50"
            : "border-[var(--color-border)] hover:border-[var(--color-fg)]"
      } ${pending ? "opacity-90" : ""}`}
    >
      {/* Search/tutor badge — sits outside the Link (nested anchors are
          invalid) and below the quantity badge at top-left. */}
      {searchTargets && searchTargets.length > 0 ? (
        <div className="absolute top-8 left-1.5 z-20">
          <SearchTargets game={game} groups={searchTargets} />
        </div>
      ) : null}
      {/* Stacked under the search badge when a card has both — a Digimon that
          tutors AND DNA digivolves is rare but real (e.g. EX8-029). */}
      {jogress && jogress.length > 0 ? (
        <div
          className={`absolute left-1.5 z-20 ${
            searchTargets && searchTargets.length > 0
              ? "top-[3.75rem]"
              : "top-8"
          }`}
        >
          <JogressBadge game={game} options={jogress} />
        </div>
      ) : null}
      <Link href={href} className="block relative">
        <div className="card-thumb relative">
          <CardImage
            src={card.image_url}
            alt={card.name}
            mode={mode}
            none={none}
            missing={missing}
          />

          <TileBadges
            mode={mode}
            owned={owned}
            want={want}
            done={done}
            rarity={card.rarity ?? null}
            collected={optimisticCard.collected}
            violation={violation}
            canSetCover={mine}
            isCover={isCover}
            pending={pending}
            onToggleCover={toggleCover}
          />
        </div>

        <TileCaption card={card} />
      </Link>

      <TilePrice game={game} card={card} mode={mode} />

      {mode === "build" ? (
        <BuildControlsBar want={want} pending={pending} dispatch={dispatch} />
      ) : mode === "purchase" ? (
        <PurchaseControlsBar
          want={want}
          owned={owned}
          done={done}
          pending={pending}
          dispatch={dispatch}
        />
      ) : null}
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────
// Image + image-overlay subcomponents
// ────────────────────────────────────────────────────────────────────────

/**
 * "📦 2/4" — copies owned, copies the deck wants. The box is the icon the
 * sidebar already uses for 已收集, so the number needs no label; amber when
 * the deck asks for more than the shelf has.
 *
 * Purchase mode drops the second half (`withWant`) and stays neutral: amber
 * there already means "partly bought", and the tile's own badge is carrying
 * the ratio.
 */
/** The code line (colour dot, code, reprint count) and the card's name. */
function TileCaption({ card }: { card: DeckCardData }) {
  const { m } = useI18n();
  return (
    <div className="px-2 py-1.5">
      {/* card-code / card-name / card-price are styling hooks, not
          behaviour: the deck grid shrinks them on a phone (globals.css). */}
      <div className="card-code flex items-center gap-1.5 text-[10px] text-[var(--color-muted-fg)] font-mono">
        {card.color ? (
          <span
            className="chip-dot shrink-0"
            style={colorSwatch(card.color)}
          />
        ) : null}
        <span className="truncate">{card.code}</span>
        {/* Only shown when the card is reprinted across products — the code
            already names the single-set case. */}
        {card.sets && card.sets.length > 1 ? (
          <span
            className="shrink-0 px-1 rounded bg-[var(--color-muted)] text-[9px] font-sans"
            title={m.deckCards.setsTitle(card.sets.length, card.sets.join("\n"))}
          >
            {m.deckCards.packs(card.sets.length)}
          </span>
        ) : null}
      </div>
      <div className="card-name text-xs font-medium truncate group-hover:text-[var(--color-accent)]">
        {card.name}
      </div>
    </div>
  );
}

/**
 * A number to read, or a box to type in.
 *
 * Browsing someone's deck (or your own, not editing) shows what the card
 * counts as, and says which kind of number it is: a price someone typed is the
 * deck's accent colour, a shop's is grey. Every other mode is editing, so the
 * same spot becomes the input.
 */
function TilePrice({
  game,
  card,
  mode,
}: {
  game: string;
  card: DeckCardData;
  mode: DeckMode;
}) {
  const { m } = useI18n();
  if (mode !== "browse") {
    return (
      <div className="px-2 pb-1.5">
        <CardPriceInput
          game={game}
          cardId={card.id}
          price={card.manualPrice ?? null}
          market={card.market ?? null}
        />
      </div>
    );
  }
  if (card.price == null) return null;
  const typed = card.manualPrice != null;
  return (
    <div
      className={`card-price px-2 pb-1.5 text-xs tabular-nums ${
        typed
          ? "text-[var(--color-accent2)]"
          : // Nobody typed this one: shown quieter, as the shop's number.
            "text-[var(--color-muted-fg)]"
      }`}
      title={
        typed
          ? m.deckCards.priceTyped
          : m.deckCards.marketPrice(card.market?.source === "pao" ? "PAO" : "Cardrush")
      }
    >
      ¥{card.price}
    </div>
  );
}

/**
 * Everything stacked on top of the art.
 *
 * The four things a mode changes about a tile all live here, so the rules read
 * as one list instead of as four ternaries three hundred lines apart:
 *
 *   · the count badge — bought-vs-wanted while shopping, wanted otherwise
 *   · the 📦 held count — bare while shopping (the badge above already shows
 *     a ratio, and two ratios side by side read as one wrong number)
 *   · the corner — a cover star you can toggle, or a ✓ when the card is done
 *   · the progress bar — shopping only
 */
function TileBadges({
  mode,
  owned,
  want,
  done,
  rarity,
  collected,
  violation,
  canSetCover,
  isCover,
  pending,
  onToggleCover,
}: {
  mode: DeckMode;
  owned: number;
  want: number;
  done: boolean;
  rarity: string | null;
  /** Copies on the viewer's own shelf; undefined when nobody is signed in. */
  collected: number | undefined;
  violation: boolean;
  /** The viewer owns this deck — only then is the cover theirs to change. */
  canSetCover: boolean;
  isCover: boolean;
  pending: boolean;
  onToggleCover: (e: React.MouseEvent) => void;
}) {
  const shopping = mode === "purchase";
  return (
    <>
      {shopping ? (
        <PurchaseQtyBadge owned={owned} want={want} done={done} />
      ) : (
        <WantQtyBadge want={want} violation={violation} />
      )}

      {rarity ? <RarityBadge rarity={rarity} /> : null}

      {collected !== undefined ? (
        <CollectedBadge held={collected} want={want} withWant={!shopping} />
      ) : null}

      {canSetCover && !shopping ? (
        <CoverToggleButton
          isCover={isCover}
          pending={pending}
          onToggle={onToggleCover}
        />
      ) : done ? (
        <DoneCheckBadge />
      ) : null}

      {shopping ? (
        <PurchaseProgressBar owned={owned} want={want} done={done} />
      ) : null}
    </>
  );
}

function CollectedBadge({
  held,
  want,
  withWant,
}: {
  held: number;
  want: number;
  withWant: boolean;
}) {
  const { m } = useI18n();
  const short = withWant && held < want;
  return (
    <span
      title={m.deckCards.collectedTitle(held, want)}
      className={`absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md text-[10px] font-medium tabular-nums shadow ${
        short ? "bg-amber-500/90 text-white" : "bg-black/65 text-white"
      }`}
    >
      📦 {withWant ? `${held}/${want}` : held}
    </span>
  );
}

function CardImage({
  src,
  alt,
  mode,
  none,
  missing,
}: {
  src?: string | null;
  alt: string;
  mode: DeckMode;
  none: boolean;
  missing: boolean;
}) {
  const { m } = useI18n();
  if (!src) {
    return (
      <div className="w-full h-full flex items-center justify-center text-[var(--color-muted-fg)] text-xs">
        {m.common.noImage}
      </div>
    );
  }
  // In purchase mode, fade unbought cards (and fully grey out un-purchased)
  // so the user's eyes naturally skip the "done" stacks.
  const tint =
    mode === "purchase"
      ? none
        ? "opacity-30 grayscale"
        : missing
          ? "opacity-75"
          : ""
      : "";
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      className={tint}
    />
  );
}

function WantQtyBadge({
  want,
  violation,
}: {
  want: number;
  violation?: boolean;
}) {
  const { m } = useI18n();
  return (
    <span
      // Red when the current banlist disagrees with this count. The count is
      // left exactly as it is — the notice above the grid explains it.
      title={violation ? m.deckCards.violationTitle : undefined}
      className={`absolute top-1.5 left-1.5 px-2 py-0.5 text-xs rounded-md font-bold tabular-nums ${
        violation ? "bg-red-600 text-white" : "bg-black/75 text-white"
      }`}
    >
      ×{want}
    </span>
  );
}

function PurchaseQtyBadge({
  owned,
  want,
  done,
}: {
  owned: number;
  want: number;
  done: boolean;
}) {
  const bg = done
    ? "bg-green-600/90"
    : owned > 0
      ? "bg-amber-600/90"
      : "bg-black/75";
  return (
    <span
      className={`absolute top-1.5 left-1.5 px-2 py-0.5 text-xs rounded-md text-white font-bold tabular-nums shadow ${bg}`}
    >
      {owned} / {want}
    </span>
  );
}

function RarityBadge({ rarity }: { rarity: string }) {
  return (
    <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 text-[10px] rounded-md bg-black/65 text-white font-medium">
      {rarity}
    </span>
  );
}

function CoverToggleButton({
  isCover,
  pending,
  onToggle,
}: {
  isCover: boolean;
  pending: boolean;
  onToggle: (e: React.MouseEvent) => void;
}) {
  const { m } = useI18n();
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={pending}
      title={isCover ? m.deckCards.isCover : m.deckCards.setCover}
      // The ★ state stays visible — it tells you WHICH card is the cover. The
      // empty ☆ is an affordance, not information, so `hover-reveal` keeps it
      // off the art until you point at the tile (see globals.css: it also
      // handles keyboard focus, and stays visible on touch where there is no
      // hover to reveal it).
      className={`absolute top-1.5 right-1.5 w-7 h-7 rounded-md flex items-center justify-center text-base transition-all cursor-pointer ${
        isCover
          ? "bg-yellow-400 text-yellow-900 hover:bg-yellow-300"
          : "hover-reveal bg-black/55 text-white/60 hover:text-yellow-300 hover:bg-black/75"
      }`}
    >
      {isCover ? "★" : "☆"}
    </button>
  );
}

function DoneCheckBadge() {
  const { m } = useI18n();
  return (
    <span
      className="absolute top-1.5 right-1.5 w-7 h-7 rounded-md flex items-center justify-center bg-green-500 text-white text-sm font-bold shadow"
      title={m.deckCards.doneTitle}
    >
      ✓
    </span>
  );
}

function PurchaseProgressBar({
  owned,
  want,
  done,
}: {
  owned: number;
  want: number;
  done: boolean;
}) {
  const pct = Math.min(100, (owned / Math.max(1, want)) * 100);
  return (
    <div className="absolute bottom-0 left-0 right-0 h-1 bg-black/30">
      <div
        className={done ? "h-full bg-green-500" : "h-full bg-amber-500"}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

// ────────────────────────────────────────────────────────────────────────
// Controls-bar subcomponents (the bottom row of −/input/+/×|✓ buttons)
// ────────────────────────────────────────────────────────────────────────

function BuildControlsBar({
  want,
  pending,
  dispatch,
}: {
  want: number;
  pending: boolean;
  dispatch: Dispatch;
}) {
  const { m } = useI18n();
  return (
    <div className="flex items-stretch border-t border-[var(--color-border)] divide-x divide-[var(--color-border)]">
      <button
        type="button"
        onClick={() =>
          dispatch(
            adjustDeckCardAction,
            { delta: "-1" },
            { quantity: Math.max(0, want - 1) },
          )
        }
        disabled={pending}
        className="flex-1 h-8 hover:bg-[var(--color-muted)] text-sm cursor-pointer disabled:cursor-wait"
        title="−1"
      >
        −
      </button>
      <input
        type="number"
        min={0}
        defaultValue={want}
        key={`q-${want}`}
        onBlur={(e) => {
          const v = Math.max(0, Number(e.currentTarget.value));
          if (v !== want)
            dispatch(
              setDeckCardQuantityAction,
              { quantity: String(v) },
              { quantity: v },
            );
        }}
        className="w-10 h-8 text-center text-sm bg-transparent tabular-nums focus:outline-none focus:bg-[var(--color-muted)]"
      />
      <button
        type="button"
        onClick={() =>
          dispatch(adjustDeckCardAction, { delta: "1" }, { quantity: want + 1 })
        }
        disabled={pending}
        className="flex-1 h-8 hover:bg-[var(--color-muted)] text-sm cursor-pointer disabled:cursor-wait"
        title="+1"
      >
        ＋
      </button>
      <button
        type="button"
        onClick={() =>
          dispatch(
            setDeckCardQuantityAction,
            { quantity: "0" },
            { quantity: 0 },
          )
        }
        disabled={pending}
        className="w-8 h-8 hover:bg-red-500/10 text-red-500 text-sm cursor-pointer disabled:cursor-wait"
        title={m.deckCards.remove}
      >
        ×
      </button>
    </div>
  );
}

function PurchaseControlsBar({
  want,
  owned,
  done,
  pending,
  dispatch,
}: {
  want: number;
  owned: number;
  done: boolean;
  pending: boolean;
  dispatch: Dispatch;
}) {
  const { m } = useI18n();
  return (
    <div className="flex items-stretch border-t border-[var(--color-border)] divide-x divide-[var(--color-border)]">
      <button
        type="button"
        onClick={() =>
          dispatch(
            adjustDeckCardPurchasedAction,
            { delta: "-1" },
            { purchased: Math.max(0, owned - 1) },
          )
        }
        disabled={pending || owned === 0}
        className="flex-1 h-8 hover:bg-[var(--color-muted)] text-sm cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
        title={m.deckCards.buyLess}
      >
        −
      </button>
      <input
        type="number"
        min={0}
        defaultValue={owned}
        key={`p-${owned}`}
        onBlur={(e) => {
          const v = Math.max(0, Number(e.currentTarget.value));
          if (v !== owned)
            dispatch(
              setDeckCardPurchasedAction,
              { purchased: String(v) },
              { purchased: v },
            );
        }}
        className="w-10 h-8 text-center text-sm bg-transparent tabular-nums focus:outline-none focus:bg-[var(--color-muted)]"
      />
      <button
        type="button"
        onClick={() =>
          dispatch(
            adjustDeckCardPurchasedAction,
            { delta: "1" },
            { purchased: owned + 1 },
          )
        }
        disabled={pending}
        className="flex-1 h-8 hover:bg-[var(--color-muted)] text-sm cursor-pointer disabled:cursor-wait"
        title={m.deckCards.buyMore}
      >
        ＋
      </button>
      <button
        type="button"
        onClick={() =>
          dispatch(
            setDeckCardPurchasedAction,
            { purchased: String(want) },
            { purchased: want },
          )
        }
        disabled={pending || done}
        className="w-10 h-8 hover:bg-green-500/10 text-green-600 text-xs cursor-pointer disabled:opacity-40"
        title={m.deckCards.fillUp}
      >
        ✓
      </button>
    </div>
  );
}
