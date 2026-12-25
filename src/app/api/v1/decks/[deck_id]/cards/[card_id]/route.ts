/**
 * `PUT /api/v1/decks/{deck_id}/cards/{card_id}` — one card's numbers.
 *
 * Three commands, exactly one per request:
 *
 *   · `quantity`       — how many copies this deck runs. 0 removes the card.
 *   · `purchased`      — set the held count outright.
 *   · `purchased_delta` — move the held count, the ± in purchase mode.
 *
 * They are one endpoint rather than three because they contend for the same
 * row and take the same version, and because "set" and "±1" differ only in
 * how the new number is worked out. Sending two of them in one body is
 * refused rather than ordered: a client that means "three copies, two of
 * them bought" can say so in two requests, and guessing which it wanted
 * applied first is how a deck ends up in a state nobody asked for.
 *
 * ## Held is a shared number
 *
 * In a 共享卡池 the held count belongs to the pool, not to this deck: one
 * physical set of cards, reassembled into whichever deck is being played.
 * So `purchased_delta` moves the POOL's count — `owned_control_value` in the
 * response — and the write is then re-applied to every member deck, each
 * capped at what that deck runs. Deriving the base from this deck's own
 * capped number instead is the classic bug: with a 2-copy deck and a 4-copy
 * deck sharing 3 held, pressing − in the small deck would take the pool to
 * 1 rather than 2.
 *
 * ## A delta kept for later
 *
 * A phone without a connection keeps its ± and sends them when it has one.
 * Those come with a `client_request_id` in place of `expected_revision`:
 * "two more" means the same on whatever the deck has become meanwhile, and
 * the id is what keeps a second sending from counting twice.
 */

import { requireCaller } from "@/lib/api/auth";
import {
  clientRequestId,
  expectedRevision,
  purchasedAdjustment,
  quantityAdjustment,
  writeDeck,
} from "@/lib/api/decks";
import type { Adjustment } from "@/lib/api/dto";
import { ApiError, notFound } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import * as deckWrite from "@/lib/deck-write";
import { applyOnce } from "@/lib/db/applied-changes";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

/** The most copies one request with an id can add or take away. */
const MAX_DELTA = 99;

function count(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new ApiError("INVALID_INPUT", `${name} 必须是不小于 0 的整数。`);
  }
  return value;
}

/**
 * Held counts live on a deck_cards row, so there has to be one.
 *
 * Writing held for a card the deck does not run would either silently do
 * nothing (the UPDATE matches no row) or invent a 0-quantity row that every
 * count then has to special-case.
 */
function requireInDeck(deckId: string, cardId: string): void {
  if (digimon.getDeckCardCounts(deckId, cardId).quantity <= 0) {
    throw notFound((m) => m.api.notInDeck);
  }
}

export const PUT = api<{ deck_id: string; card_id: string }>(
  async (req, { params }) => {
    const { user } = await requireCaller(req);
    const { deck_id: deckId, card_id: cardId } = params;
    const body = await readJson(req);
    const requestId =
      body.purchased_delta !== undefined && body.client_request_id !== undefined
        ? clientRequestId(body)
        : null;
    const revision = requestId === null ? expectedRevision(body) : null;

    const commands = (
      ["quantity", "purchased", "purchased_delta"] as const
    ).filter((k) => body[k] !== undefined);
    if (commands.length !== 1) {
      throw new ApiError(
        "INVALID_INPUT",
        "每次只能提交 quantity、purchased 或 purchased_delta 中的一个。",
      );
    }
    const command = commands[0];
    if (command === "purchased_delta") {
      const delta = body.purchased_delta;
      const most = requestId === null ? 1 : MAX_DELTA;
      if (
        typeof delta !== "number" ||
        !Number.isInteger(delta) ||
        delta === 0 ||
        Math.abs(delta) > most
      ) {
        throw new ApiError(
          "INVALID_INPUT",
          requestId === null
            ? "purchased_delta 只能是 1 或 -1。"
            : `purchased_delta 必须是 -${most} 到 ${most} 之间的非零整数。`,
        );
      }
    }
    if (!digimon.getCardById(cardId)) throw notFound((m) => m.api.noCard);

    const langs = langPair(new URL(req.url));
    return json(
      writeDeck({
        deckId,
        meId: user.id,
        expectedRevision: revision,
        langs,
        apply: () => {
          const adjustments: Adjustment[] = [];
          if (command === "quantity") {
            const wanted = count(body.quantity, "quantity");
            // Asked before the write: afterwards the deck already holds the
            // clamped number, and the cap would read as satisfied.
            const clamp = quantityAdjustment(
              deckId,
              cardId,
              wanted,
              langs.lang,
            );
            if (clamp) adjustments.push(clamp);
            deckWrite.setCardQuantity(user.id, deckId, cardId, wanted);
          } else if (command === "purchased") {
            requireInDeck(deckId, cardId);
            const wanted = count(body.purchased, "purchased");
            const r = deckWrite.setCardPurchased(
              user.id,
              deckId,
              cardId,
              wanted,
            );
            const capped = purchasedAdjustment(
              cardId,
              wanted,
              r.owned,
              langs.lang,
            );
            if (capped) adjustments.push(capped);
          } else {
            const delta = body.purchased_delta as number;
            const move = () => {
              requireInDeck(deckId, cardId);
              const before = deckWrite.currentOwned(user.id, deckId, cardId);
              const r = deckWrite.adjustCardPurchased(
                user.id,
                deckId,
                cardId,
                delta,
              );
              const capped = purchasedAdjustment(
                cardId,
                Math.max(0, before + delta),
                r.owned,
                langs.lang,
              );
              if (capped) adjustments.push(capped);
            };
            if (requestId === null) move();
            else applyOnce(user.id, requestId, move);
          }
          return adjustments;
        },
      }),
    );
  },
);
