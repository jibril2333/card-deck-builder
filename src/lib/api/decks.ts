/**
 * Writing a deck through the API: the version check, the transaction, and
 * the report of what the server did differently.
 *
 * ## Why every write goes through one function
 *
 * Three things have to happen together or not at all — read the deck's
 * current version, compare it with the client's, and apply the change — and
 * "together" means inside one SQLite transaction. Split across two calls, a
 * write landing from the website in the gap is invisible: the version check
 * passes against a state that no longer exists by the time the change is
 * written. better-sqlite3 is synchronous, so a transaction really is a
 * critical section here, as long as nothing inside it awaits.
 *
 * The shared pool is the reason this matters in practice rather than in
 * theory. A held edit rewrites every member deck's row, so two phones on two
 * decks of the same pool are writing the same cards.
 *
 * ## What is deliberately NOT in the transaction
 *
 * Reading the deck back. Those three steps are all the atomicity the write
 * needs; assembling the response is fifty priced rows and the pool's held
 * counts, and running it inside the transaction held a write lock — and,
 * because the driver is synchronous, the whole event loop — for the length
 * of the most expensive query in the app, on every tap of a ± button.
 *
 * What that gives up is narrow and not worth the cost: another writer can
 * land between the commit and the read, so the client may be handed a state
 * one edit newer than the one its own write produced. That state is correct,
 * and it carries the revision that goes with it, so the next write checks
 * against the right thing. The alternative — serialising every reader behind
 * every writer — buys a stricter promise than the client can use.
 *
 * ## Adjustments
 *
 * The repo clamps silently — a fourth copy of a card limited to one is
 * written as one, and the website's optimistic number snaps back. That is
 * the wrong behaviour for a client that cannot see the page rerender: the
 * app has to be able to say 「限 1 张,已保留 1 张」. So each write reports
 * what it asked for, what it got, and why, and the client shows the reason
 * instead of a number that quietly changed.
 */

import type { CardLang } from "@/lib/card-lang";
import { backupBeforeWrite } from "@/lib/db/connection";
import { getDB } from "@/lib/db/connection";
import { deckRevision } from "@/lib/deck-revision";
import * as digimon from "@/lib/db/digimon";
import { MESSAGES } from "@/lib/i18n/messages";
import { ApiError, forbidden, notFound } from "./errors";
import {
  deckDetail,
  type Adjustment,
  type DeckDetail,
  type LangPair,
} from "./dto";

export type WriteCtx = {
  deckId: string;
  meId: string;
  /** The deck row as it is at the start of the transaction. */
  deck: NonNullable<ReturnType<typeof digimon.getDeck>>;
};

/**
 * Run a deck write under its version check, and answer with the deck.
 *
 * `apply` returns whatever adjustments it had to make; the response is the
 * deck as it stands afterwards, which is what the client replaces its state
 * with. Returning a patch instead would ask every client to re-implement the
 * pool rules to work out what else moved.
 */
export function writeDeck(opts: {
  deckId: string;
  meId: string;
  /** Null for a change no other write depends on — see PATCH /decks/{id}. */
  expectedRevision: string | null;
  langs: LangPair;
  apply: (ctx: WriteCtx) => Adjustment[];
}): DeckDetail {
  const { deckId, meId, expectedRevision, langs } = opts;
  // Outside the transaction: it copies files, and the daily backup is about
  // the day's first write, not about this one.
  backupBeforeWrite("digimon");

  const adjustments = getDB("digimon").transaction((): Adjustment[] => {
    const deck = digimon.getDeck(deckId);
    if (!deck) throw notFound((m) => m.api.noDeck);
    // A friend may read this deck. Writing it is 403 whoever asks, and the
    // same 403 covers "no such deck of yours" — see handler.ts.
    if (deck.user_id !== meId) throw forbidden();

    if (expectedRevision !== null) {
      const state = digimon.deckRevisionState(deckId);
      if (!state) throw notFound((m) => m.api.noDeck);
      if (deckRevision(state) !== expectedRevision) {
        throw new ApiError(
          "REVISION_CONFLICT",
          (m) => m.api.changedElsewhere,
        );
      }
    }

    return opts.apply({ deckId, meId, deck });
  }).immediate();

  const after = deckDetail(deckId, meId, langs, adjustments);
  if (!after) throw notFound((m) => m.api.noDeck);
  return after;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The id a create is retried under, which becomes the deck's. */
export function clientRequestId(body: Record<string, unknown>): string {
  const id = body.client_request_id;
  if (typeof id !== "string" || !UUID_RE.test(id)) {
    throw new ApiError("INVALID_INPUT", "client_request_id 必须是 UUID。");
  }
  return id;
}

const deckOwner = (id: string) => digimon.getDeck(id)?.user_id;

/**
 * Run `create` unless this id already made a deck — or whatever `ownerOf`
 * looks up; answers whether it ran.
 *
 * A retry leaves the deck as it stands — a create must not undo edits made
 * between the lost response and this request.
 */
export function createOnce(
  id: string,
  meId: string,
  create: () => void,
  ownerOf: (id: string) => string | null | undefined = deckOwner,
): boolean {
  return getDB("digimon")
    .transaction((): boolean => {
      const owner = ownerOf(id);
      if (owner === undefined) {
        create();
        return true;
      }
      if (owner !== meId) {
        throw new ApiError("ID_CONFLICT", "这个 id 已被占用,请换一个重试。");
      }
      return false;
    })
    .immediate();
}

/** Pull `expected_revision` out of a body, or say which rule it broke. */
export function expectedRevision(body: Record<string, unknown>): string {
  const raw = body.expected_revision;
  if (raw === undefined || raw === null || raw === "") {
    throw new ApiError(
      "REVISION_REQUIRED",
      "请先读取卡组详情,再带上 expected_revision 提交修改。",
    );
  }
  if (typeof raw !== "string") {
    throw new ApiError("INVALID_INPUT", "expected_revision 必须是字符串。");
  }
  return raw;
}

/**
 * Why a requested quantity was not the quantity written.
 *
 * Asked BEFORE the write, because afterwards the deck already holds the
 * clamped number and the question "how many were you allowed" has a
 * different answer. `null` when nothing was clamped.
 */
export function quantityAdjustment(
  deckId: string,
  cardId: string,
  requested: number,
  lang: CardLang,
): Adjustment | null {
  const m = MESSAGES[lang].api;
  const cap = digimon.explainQuantityCap(deckId, cardId, requested);
  if (cap.reason === null || cap.allowed === requested) return null;
  const message =
    cap.reason === "banned_pair"
      ? m.pairRefused(
          digimon
            .overlayDisplay(
              cap.conflictsWith.flatMap((id) => digimon.getCardById(id) ?? []),
              lang,
            )
            .map((c) => c.name),
        )
      : cap.reason === "banned"
        ? m.bannedRefused
        : m.capped(cap.cap, cap.allowed);
  return {
    code: cap.reason === "banned_pair" ? "BANNED_PAIR" : "COPY_LIMIT",
    message,
    card_id: cardId,
    requested,
    actual: cap.allowed,
  };
}

/** Why a requested held count was not the held count written. */
export function purchasedAdjustment(
  cardId: string,
  requested: number,
  actual: number,
  lang: CardLang,
): Adjustment | null {
  if (requested === actual) return null;
  return {
    code: "HELD_CAPPED",
    // The cap is what the pool needs: holding more copies than any member
    // deck runs is not something this app records.
    message: MESSAGES[lang].api.heldCapped(actual),
    card_id: cardId,
    requested,
    actual,
  };
}
