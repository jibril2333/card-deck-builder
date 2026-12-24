"use server";

import { paoCartScript, type CartItem } from "@/lib/cart-script";
import { fetchPaoQuote } from "@/lib/scraper/pao";
import { shopSearchUrl } from "@/lib/shops";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isGameId, type GameId } from "@/lib/games";
import * as digimon from "@/lib/db/digimon";
import * as deckWrite from "@/lib/deck-write";
import { backupBeforeWrite } from "@/lib/db/connection";
import { importDeck } from "@/lib/deck-import";
import { isSearchableQuery } from "@/lib/search-terms";
import { requireUser } from "@/lib/auth/session";
import { field, formAction, z } from "./action-kit";
import { getMessages } from "@/lib/i18n/server";

// ---------- Cache invalidation helpers ----------
//
// Server Actions choose one of these based on what the mutation actually
// changed. The goal is to make each call site's intent obvious and to avoid
// drift (e.g. forgetting to also bump the list page when a list-visible
// attribute changes).
//
// Three flavors:
//   - bumpDeckList: the set of decks changed (create / delete / reorder)
//       or a list-summary attribute changed (rename / cover). Use the
//       combined `bumpDeckAndList` when one specific deck's detail page
//       also needs to refresh.
//   - bumpDeck: only this deck's detail page is affected (card qty /
//       purchased counter / etc). The list intentionally stays cached —
//       its summaries are best-effort.
//   - bumpGame: whole game segment. Use when the change bleeds outside
//       /decks (e.g. a price update shows on the card-detail page too,
//       and a brand-new deck must appear in the "add to deck" widget on
//       every card page).

function bumpDeckList(game: GameId): void {
  revalidatePath(`/${game}/decks`);
}

function bumpDeck(game: GameId, deckId: string): void {
  revalidatePath(`/${game}/decks/${deckId}`);
}

function bumpDeckAndList(game: GameId, deckId: string): void {
  revalidatePath(`/${game}/decks`);
  revalidatePath(`/${game}/decks/${deckId}`);
}

function bumpGame(game: GameId): void {
  revalidatePath(`/${game}`, "layout");
}

export const createDeckAction = formAction(
  { name: field.trimmed, notes: field.trimmed, accent_color: field.trimmed },
  async ({ me, game, input }) => {
    // Empty name is fine — fall back to a generic placeholder. The user can
    // rename via the meta form afterward; this just keeps the create button
    // useful when someone clicks it without filling in the input.
    const id = digimon.createDeck({
      user_id: me.id,
      name: input.name || (await getMessages()).deck.newDeckName,
      notes: input.notes || undefined,
      accent_color: input.accent_color || undefined,
    });
    bumpDeckList(game);
    redirect(`/${game}/decks/${id}`);
  },
);

// Create a deck without redirecting away from the current page.
// Used by the in-card "add to deck" widget.
export const createDeckQuietAction = formAction(
  { name: field.trimmed, accent_color: field.trimmed },
  async ({ me, game, input }): Promise<string> => {
    if (!input.name) throw new Error("name required");
    const id = digimon.createDeck({
      user_id: me.id,
      name: input.name,
      accent_color: input.accent_color || undefined,
    });
    // bumpGame covers the deck list too (same subtree); the card-detail
    // "add to deck" widget needs to see the new deck on every card page.
    bumpGame(game);
    return id;
  },
);

export const updateDeckMetaAction = formAction(
  {
    id: field.id,
    name: field.trimmed,
    // notes follows the same absent/empty/value trinary as accent_color2
    // below. A plain `text` field would turn "absent" into "", and the
    // banner's inline editors save one field at a time — editing the title
    // would have wiped the notes with it.
    notes: field.optionalText,
    accent_color: field.trimmed,
    // accent_color2 semantics:
    //   field absent       → undefined  (don't touch — old form posts)
    //   field present, ""  → null       (explicit clear → single-color mode)
    //   field present, val → string     (set / update)
    accent_color2: field.optionalText,
  },
  async ({ me, game, input }) => {
    const accent2 =
      input.accent_color2 === undefined
        ? undefined
        : input.accent_color2.trim() === ""
          ? null
          : input.accent_color2.trim();
    digimon.updateDeckMeta(me.id, input.id, {
      name: input.name || undefined,
      notes: input.notes,
      accent_color: input.accent_color || undefined,
      accent_color2: accent2,
    });
    bumpDeckAndList(game, input.id);
  },
);

/**
 * Set (or clear) the pack this deck is built for.
 *
 * Its own action rather than a field on updateDeckMeta's form: the picker is a
 * one-control component and sending the whole meta payload from it would make
 * every version change also a chance to clobber the name.
 */
/**
 * Close a deck to edits, or open it again.
 *
 * The lock is enforced in the repo layer (every write path throws
 * `DeckLockedError`), so this action only has to flip the flag — the UI hiding
 * the edit controls is a courtesy, not the mechanism.
 */
export const setDeckLockedAction = formAction(
  { id: field.id, locked: field.flag },
  async ({ me, game, input }) => {
    digimon.setDeckLocked(me.id, input.id, input.locked);
    bumpDeckAndList(game, input.id);
  },
);

export const setDeckVersionAction = formAction(
  { id: field.id, version: field.trimmed },
  async ({ me, game, input }) => {
    digimon.updateDeckMeta(me.id, input.id, { version: input.version || null });
    bumpDeckAndList(game, input.id);
  },
);

export const deleteDeckAction = formAction(
  { id: field.id },
  async ({ me, game, input }) => {
    digimon.deleteDeck(me.id, input.id);
    bumpDeckList(game);
    redirect(`/${game}/decks`);
  },
);

// ---------- Deck groups (shared physical card pools) ----------

function bumpGroups(game: GameId, groupId?: string): void {
  revalidatePath(`/${game}/decks`);
  if (groupId) revalidatePath(`/${game}/groups/${groupId}`);
}

/**
 * A pooled write bleeds outside this deck — every member deck's held count
 * can move — so the whole game segment is revalidated rather than one page.
 * See lib/deck-write for the rules themselves.
 */
function bumpWrite(game: GameId, deckId: string, r: { pooled: boolean }): void {
  if (r.pooled) bumpGame(game);
  else bumpDeck(game, deckId);
}

export const createGroupAction = formAction(
  { name: field.trimmed, deck_id: field.list },
  async ({ me, game, input }) => {
    const id = digimon.createGroup(
      me.id,
      input.name || (await getMessages()).deck.newPoolName,
    );
    // A new group is empty; seed it with any decks ticked on the create form.
    if (input.deck_id.length) {
      digimon.setGroupDecks(me.id, id, input.deck_id);
    }
    bumpGroups(game);
    redirect(`/${game}/groups/${id}`);
  },
);

export const renameGroupAction = formAction(
  { id: field.id, name: field.trimmed },
  async ({ me, game, input }) => {
    if (!input.name) return;
    digimon.renameGroup(me.id, input.id, input.name);
    bumpGroups(game, input.id);
  },
);

export const deleteGroupAction = formAction(
  { id: field.id },
  async ({ me, game, input }) => {
    digimon.deleteGroup(me.id, input.id);
    bumpGroups(game);
    redirect(`/${game}/decks`);
  },
);

export const setGroupDecksAction = formAction(
  { id: field.id, deck_id: field.list },
  async ({ me, game, input }) => {
    digimon.setGroupDecks(me.id, input.id, input.deck_id);
    bumpGroups(game, input.id);
  },
);

/**
 * Membership from the deck's side: which pools this deck belongs to. Pooling
 * re-levels held counts across the affected pools, so every one of them is
 * revalidated, not just the deck.
 */
export const setDeckGroupsAction = formAction(
  { deck_id: field.id, group_id: field.list },
  async ({ me, game, input }) => {
    const { deck_id: deckId, group_id: groupIds } = input;
    // Pools it is leaving need refreshing too, so read membership before the
    // write rather than after.
    const touched = digimon
      .listGroups(me.id)
      .filter(
        (g) => g.decks.some((d) => d.id === deckId) || groupIds.includes(g.id),
      )
      .map((g) => g.id);
    digimon.setDeckGroups(me.id, deckId, groupIds);
    revalidatePath(`/${game}/decks/${deckId}`);
    bumpGroups(game);
    for (const id of touched) revalidatePath(`/${game}/groups/${id}`);
  },
);

/** Dismiss a deck's import report — the 关闭 button on its info bar. */
export const clearImportReportAction = formAction(
  { deck_id: field.id },
  async ({ me, game, input }) => {
    digimon.updateDeckMeta(me.id, input.deck_id, { import_report: null });
    bumpDeck(game, input.deck_id);
  },
);

export const adjustDeckCardAction = formAction(
  { deck_id: field.id, card_id: field.id, delta: field.step },
  async ({ me, game, input }) => {
    const { deck_id: deckId, card_id: cardId } = input;
    const r = deckWrite.adjustCardQuantity(me.id, deckId, cardId, input.delta);
    bumpWrite(game, deckId, r);
  },
);

/** One deck's worth of shop lookups is fine; a crawl is not. */
const MAX_CART_LOOKUPS = 80;

/**
 * Whether the cart action may talk to the shop. Off in e2e — the suite must
 * not depend on a third party being up, and the fixture's stored quotes are
 * what those tests are about.
 */
const SHOP_LOOKUP_LIVE = process.env.CDB_SHOP_FETCH !== "off";

/**
 * Build the shop-cart script for one deck, on demand.
 *
 * Deliberately not computed while the page renders: it needs a quote per card
 * from one shop, and almost nobody opening a deck is about to go shopping.
 * The click is the signal that the query is worth making.
 *
 * Owner-only — a cart list is a shopping list, and whose it is matters.
 */
export async function buildCartScriptAction(
  game: string,
  deckId: string,
): Promise<
  | { ok: true; script: string; kinds: number; cards: number; yen: number }
  | { ok: false; error: string }
> {
  const m = await getMessages();
  const me = await requireUser();
  if (!isGameId(game)) return { ok: false, error: "invalid game" };
  const deck = digimon.getDeck(deckId);
  if (!deck || deck.user_id !== me.id) {
    return { ok: false, error: m.deck.notYourDeck };
  }

  const cards = digimon.getDeckCards(deckId);
  const missing = cards
    .filter((c) => c.quantity - c.purchased > 0)
    .slice(0, MAX_CART_LOOKUPS);
  const stored = digimon.getShopQuotes(
    missing.map((c) => c.id),
    "pao",
  );

  /**
   * Ask the shop now, and only fall back to what the last refresh stored.
   *
   * A product id names one listing, and listings sell out — the stored one can
   * be hours old, or missing entirely if it was scraped before the id was
   * recorded. Looking them up at click time costs a few seconds on a button
   * nobody presses often, and it is the difference between a cart that fills
   * and one that half-fails.
   */
  const live = await Promise.all(
    missing.map((c, i) =>
      SHOP_LOOKUP_LIVE
        ? // A small stagger: this is one person's shopping list, not a crawl.
          new Promise<Awaited<ReturnType<typeof fetchPaoQuote>>>((resolve) =>
            setTimeout(
              () =>
                resolve(fetchPaoQuote(c.code, shopSearchUrl("pao", c.code))),
              (i % 4) * 120 + Math.floor(i / 4) * 260,
            ),
          )
        : Promise.resolve(null),
    ),
  );

  const items: CartItem[] = [];
  for (const [i, c] of missing.entries()) {
    const q = live[i] ?? stored.get(c.id) ?? null;
    // Out of stock is not something a cart can hold, and a listing with no
    // product id is one the cart API cannot name.
    if (!q?.in_stock || !q.item_code) continue;
    items.push({
      code: c.code,
      itemCode: q.item_code,
      quantity: c.quantity - c.purchased,
      name: c.name,
      priceYen: q.price_yen,
    });
  }
  if (items.length === 0) {
    return { ok: false, error: m.deck.paoNothingMissing };
  }
  return {
    ok: true,
    script: paoCartScript(items, m.deck.cartDone, m.deck.cartHeader),
    kinds: items.length,
    cards: items.reduce((n, i) => n + i.quantity, 0),
    yen: items.reduce((n, i) => n + i.priceYen * i.quantity, 0),
  };
}

export const reorderDecksAction = formAction(
  { ids: field.text },
  async ({ me, game, input }) => {
    const ids = input.ids
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (ids.length === 0) return;
    digimon.reorderDecks(me.id, ids);
    bumpDeckList(game);
  },
);

// ── Deck adjustments ──────────────────────────────────────────────────────
// The "considering these swaps" scratch list. Its own table, read by nothing
// else, so none of these touch deck totals / prices / shortfalls / the pool.

export const addDeckAdjustmentAction = formAction(
  { deck_id: field.id, card_id: field.id, kind: z.enum(["add", "remove"]) },
  async ({ me, game, input }) => {
    digimon.addDeckAdjustment(me.id, input.deck_id, input.card_id, input.kind);
    bumpDeck(game, input.deck_id);
  },
);

export const removeDeckAdjustmentAction = formAction(
  { id: field.id, deck_id: field.text },
  async ({ me, game, input }) => {
    digimon.removeDeckAdjustment(me.id, input.id);
    if (input.deck_id) bumpDeck(game, input.deck_id);
  },
);

export const setDeckAdjustmentQuantityAction = formAction(
  // The repo clamps the range; `strictNumber` only rejects outright nonsense.
  { id: field.id, deck_id: field.text, quantity: field.strictNumber },
  async ({ me, game, input }) => {
    digimon.setDeckAdjustmentQuantity(me.id, input.id, input.quantity);
    if (input.deck_id) bumpDeck(game, input.deck_id);
  },
);

export const setDeckAdjustmentNoteAction = formAction(
  { id: field.id, deck_id: field.text, note: field.text },
  async ({ me, game, input }) => {
    digimon.setDeckAdjustmentNote(me.id, input.id, input.note);
    if (input.deck_id) bumpDeck(game, input.deck_id);
  },
);

export type CardPickerHit = {
  id: string;
  code: string;
  name: string;
  image_url: string | null;
  /** Copies already in the deck this picker belongs to (0 when unrelated). */
  in_deck: number;
  /** Copies on the searcher's own shelf, summed over printings. */
  collected: number;
};

/**
 * Card lookup for the in-page pickers (deck build mode, adjustment memo).
 * Read-only, capped, and requires a session — the app is public through the
 * tunnel, so an unbounded anonymous query endpoint isn't something to hand out.
 *
 * Names come back in `lang` so results match what the rest of the page shows.
 * Pass `deckId` to have each hit report how many copies that deck already has.
 */
export async function searchCardsAction(
  game: string,
  q: string,
  opts?: { lang?: string; deckId?: string },
): Promise<CardPickerHit[]> {
  const me = await requireUser();
  if (!isGameId(game)) throw new Error("invalid game");
  const query = q.trim();
  if (!isSearchableQuery(query)) return [];
  // Name/code only, ranked by how well the name matches. Both callers — the
  // build-mode picker and the adjustment memo — are "I know which card I want
  // and I'm typing its name". Matching effect text there buried the card:
  // searching ドラゴン returned twelve cards, not one of them named that.
  const { rows } = digimon.searchCards({
    q: query,
    limit: 12,
    q_mode: "name",
  });

  const lang = opts?.lang;
  const names =
    game === "digimon" && (lang === "zh" || lang === "ja")
      ? digimon.getDisplayTranslations(
          rows.map((r) => r.code),
          lang,
        )
      : null;

  const inDeck = new Map<string, number>();
  if (opts?.deckId) {
    for (const c of digimon.getDeckCards(opts.deckId)) {
      inDeck.set(c.id, c.quantity);
    }
  }

  const owned = digimon.getOwnedCounts(me.id);

  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: names?.get(r.code)?.name ?? r.name,
    image_url: r.image_url,
    in_deck: inDeck.get(r.id) ?? 0,
    collected: owned.get(r.id) ?? 0,
  }));
}

/**
 * Pick WHICH printing of the cover card the deck shows — "" for the base art,
 * or a `card_images.variant` key like "_P1" for an alt art.
 */
export const setDeckCoverVariantAction = formAction(
  { deck_id: field.id, variant: field.text },
  async ({ me, game, input }) => {
    digimon.setDeckCoverVariant(me.id, input.deck_id, input.variant);
    bumpDeck(game, input.deck_id);
    bumpDeckList(game);
  },
);

/**
 * Mark a deck as one you actually play ("主力") or just keep on record.
 * Affects the deck list's ordering only — shortfall/diff tools still see
 * every deck.
 */
export const setDeckPinnedAction = formAction(
  { deck_id: field.id, pinned: field.flag },
  async ({ me, game, input }) => {
    // Owner-scoped in the repo: someone else's deck id is a silent no-op.
    digimon.setDeckPinned(me.id, input.deck_id, input.pinned);
    bumpDeckList(game);
  },
);

export const setCardPriceAction = formAction(
  // Empty clears the price, so this can't be a number field — "" and "abc"
  // both have to arrive here and become null.
  { card_id: field.id, price: field.trimmed },
  async ({ me, game, input }) => {
    const price = input.price === "" ? null : Number(input.price);
    digimon.setCardPrice(
      me.id,
      input.card_id,
      price !== null && Number.isFinite(price) ? price : null,
    );
    // Price shows on deck pages and the card detail; refresh the whole game
    // segment.
    bumpGame(game);
  },
);

export const setDeckCoverAction = formAction(
  // Absent or empty card_id clears the cover, so it is optional text rather
  // than an id.
  { deck_id: field.id, card_id: field.text },
  async ({ me, game, input }) => {
    digimon.setDeckCover(me.id, input.deck_id, input.card_id || null);
    bumpDeckAndList(game, input.deck_id);
  },
);

export const setDeckCardQuantityAction = formAction(
  { deck_id: field.id, card_id: field.id, quantity: field.count },
  async ({ me, game, input }) => {
    const { deck_id: deckId, card_id: cardId } = input;
    const r = deckWrite.setCardQuantity(me.id, deckId, cardId, input.quantity);
    bumpWrite(game, deckId, r);
  },
);

export const adjustDeckCardPurchasedAction = formAction(
  { deck_id: field.id, card_id: field.id, delta: field.step },
  async ({ me, game, input }) => {
    const { deck_id: deckId, card_id: cardId, delta } = input;
    const r = deckWrite.adjustCardPurchased(me.id, deckId, cardId, delta);
    bumpWrite(game, deckId, r);
  },
);

/** Set a card's shared held count for a whole pool (from the pool view). */
export const setPoolCardOwnedAction = formAction(
  { group_id: field.id, card_id: field.id, owned: field.count },
  async ({ me, game, input }) => {
    const { group_id: groupId, card_id: cardId } = input;
    // Ownership: getGroup returns undefined unless the caller owns the group.
    if (!digimon.getGroup(me.id, groupId)) throw new Error("not found");
    const members = digimon.groupMemberDeckIds(groupId);
    const capped = Math.min(
      input.owned,
      digimon.maxNeedForCard(members, cardId),
    );
    digimon.reconcilePoolCard(members, cardId, capped);
    bumpGroups(game, groupId);
  },
);

/**
 * Import a deck from pasted text. The work is lib/deck-import, which the
 * native API uses too.
 */
export async function importDeckAction(formData: FormData): Promise<{
  ok: boolean;
  deckId?: string;
  imported?: number;
  missing?: string[];
  error?: string;
}> {
  const m = await getMessages();
  const me = await requireUser();
  const game = String(formData.get("game"));
  const rawName = String(formData.get("name") ?? "").trim();
  const text = String(formData.get("text") ?? "");
  if (!isGameId(game)) return { ok: false, error: "invalid game" };
  backupBeforeWrite(game);

  const done = importDeck({ userId: me.id, name: rawName, text, m });
  if (done.ok) bumpDeckList(game);
  return done;
}

export const setDeckCardPurchasedAction = formAction(
  { deck_id: field.id, card_id: field.id, purchased: field.count },
  async ({ me, game, input }) => {
    const { deck_id: deckId, card_id: cardId, purchased } = input;
    const r = deckWrite.setCardPurchased(me.id, deckId, cardId, purchased);
    bumpWrite(game, deckId, r);
  },
);

// ────────────────────────────────────────────────────────────────────────
// Card collection
// ────────────────────────────────────────────────────────────────────────

function bumpCollection(game: GameId): void {
  revalidatePath(`/${game}/collection`);
}

export const setCardCollectionAction = formAction(
  { card_id: field.id, variant: field.text, quantity: field.count },
  async ({ me, game, input }) => {
    digimon.setCardCollectionQuantity(
      me.id,
      input.card_id,
      input.variant,
      input.quantity,
    );
    bumpCollection(game);
  },
);

export const adjustCardCollectionAction = formAction(
  { card_id: field.id, variant: field.text, delta: field.step },
  async ({ me, game, input }) => {
    digimon.adjustCardCollection(
      me.id,
      input.card_id,
      input.variant,
      input.delta,
    );
    bumpCollection(game);
  },
);
