/**
 * `/api/v1/decks/{deck_id}` — read a deck, change anything about it but its
 * cards, or delete it.
 *
 * Reading is open to any signed-in account, which is the website's rule:
 * decks are friend-readable. `can_edit` says whether this caller may write,
 * and it is false for someone else's deck AND for your own locked one.
 *
 * Writing goes through `writeDeck`, so it carries the version check and the
 * transaction. The lock is not a UI state: a locked deck refuses
 * every edit here with 423 except unlocking, pinning and choosing its pool.
 */

import { requireCaller } from "@/lib/api/auth";
import { expectedRevision, writeDeck } from "@/lib/api/decks";
import { deckDetail } from "@/lib/api/dto";
import { requirePool } from "@/lib/api/pools";
import { ApiError, forbidden, notFound, type Words } from "@/lib/api/errors";
import { api, json, noContent, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import { backupBeforeWrite } from "@/lib/db/connection";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

export const GET = api<{ deck_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  const detail = deckDetail(
    params.deck_id,
    user.id,
    langPair(new URL(req.url)),
  );
  if (!detail) throw notFound((m) => m.api.noDeck);
  return json(detail);
});

export const PATCH = api<{ deck_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  const body = await readJson(req);
  const patch = readPatch(body);
  const guarded = GUARDED.some((k) => patch[k] !== undefined);

  return json(
    writeDeck({
      deckId: params.deck_id,
      meId: user.id,
      expectedRevision: guarded ? expectedRevision(body) : null,
      langs: langPair(new URL(req.url)),
      apply: ({ deck, deckId, meId }) => {
        if (
          deck.locked &&
          (patch.name !== undefined || patch.notes !== undefined)
        ) {
          // Not an ownership problem and not a validation one: the deck is
          // yours and the field is fine, but you closed it.
          throw new ApiError("DECK_LOCKED", (m) => m.api.deckLocked);
        }
        const { cover, accents, pool_id: pool } = patch;
        if (pool) requirePool(meId, pool);
        if (cover?.card_id) {
          const { quantity } = digimon.getDeckCardCounts(deckId, cover.card_id);
          if (quantity === 0) {
            throw new ApiError("INVALID_INPUT", (m) => m.api.coverNotInDeck);
          }
        }
        if (cover !== undefined) {
          digimon.setDeckCover(meId, deckId, cover?.card_id ?? null);
          if (cover?.variant) {
            digimon.setDeckCoverVariant(meId, deckId, cover.variant);
          }
        }
        // `updateDeckMeta` writes the fields that are present and refuses a
        // locked deck, so it is not called for a patch that has none of them.
        const meta = {
          ...(patch.name !== undefined && { name: patch.name }),
          ...(patch.notes !== undefined && { notes: patch.notes }),
          ...(patch.version !== undefined && { version: patch.version }),
          ...(accents && {
            accent_color: accents[0],
            accent_color2: accents[1] ?? null,
          }),
          ...(patch.dismiss_import_issues && { import_report: null }),
        };
        if (Object.keys(meta).length > 0) {
          digimon.updateDeckMeta(meId, deckId, meta);
        }
        if (patch.pinned !== undefined) {
          digimon.setDeckPinned(meId, deckId, patch.pinned);
        }
        if (pool !== undefined) {
          digimon.setDeckGroups(meId, deckId, pool ? [pool] : []);
        }
        if (patch.locked !== undefined) {
          digimon.setDeckLocked(meId, deckId, patch.locked);
        }
        return [];
      },
    }),
  );
});

/**
 * 204, and 404 for a deck that is already gone — a client retrying a delete
 * whose answer was lost can read both as done. A locked deck is 423.
 */
export const DELETE = api<{ deck_id: string }>(async (req, { params }) => {
  const { user } = await requireCaller(req);
  const deck = digimon.getDeck(params.deck_id);
  if (!deck) throw notFound((m) => m.api.noDeck);
  if (deck.user_id !== user.id) throw forbidden();
  backupBeforeWrite("digimon");
  digimon.deleteDeck(user.id, deck.id);
  return noContent();
});

/**
 * The fields a write can go wrong over, so they need `expected_revision`.
 * The rest say how the deck is shown: the last one to set them wins, and a
 * list that has no revision at hand can still pin a deck.
 */
const GUARDED = ["name", "notes", "locked"] as const;

type Patch = {
  name?: string;
  notes?: string;
  locked?: boolean;
  pinned?: boolean;
  cover?: { card_id: string; variant: string } | null;
  accents?: string[];
  version?: string | null;
  /** The one 共享卡池 the deck is in; null takes it out of any. */
  pool_id?: string | null;
  dismiss_import_issues?: true;
};

function readPatch(body: Record<string, unknown>): Patch {
  const bad = (words: Words) => new ApiError("INVALID_INPUT", words);
  const patch: Patch = {};

  const { name, notes, version, cover, pool_id: pool } = body;
  if (name !== undefined) {
    if (typeof name !== "string" || !name.trim() || name.length > 100) {
      throw bad((m) => m.api.deckName);
    }
    patch.name = name.trim();
  }
  if (notes !== undefined) {
    if (typeof notes !== "string" || notes.length > 10_000) {
      throw bad((m) => m.api.notesTooLong);
    }
    patch.notes = notes;
  }
  for (const key of ["locked", "pinned"] as const) {
    const flag = body[key];
    if (flag === undefined) continue;
    if (typeof flag !== "boolean") throw bad(`${key} 必须是布尔值。`);
    patch[key] = flag;
  }
  if (cover !== undefined) {
    const c = cover as { card_id?: unknown; variant?: unknown } | null;
    const variant = c?.variant ?? "";
    if (
      c !== null &&
      (typeof c.card_id !== "string" ||
        typeof variant !== "string" ||
        variant.length > 40)
    ) {
      throw bad("cover 必须是 { card_id, variant } 或 null。");
    }
    patch.cover = c && { card_id: c.card_id as string, variant: `${variant}` };
  }
  if (body.accent_colors !== undefined) {
    const accents = body.accent_colors;
    if (
      !Array.isArray(accents) ||
      accents.length < 1 ||
      accents.length > 2 ||
      !accents.every((c) => /^#[0-9a-f]{6}$/i.test(String(c)))
    ) {
      throw bad("accent_colors 必须是一到两个 #rrggbb。");
    }
    patch.accents = accents.map((c) => String(c).toLowerCase());
  }
  if (version !== undefined) {
    if (
      version !== null &&
      !digimon.listCardSets().some((s) => s.code === version)
    ) {
      throw bad("version 必须是 /sets 中的卡包或 null。");
    }
    patch.version = version as string | null;
  }
  if (pool !== undefined) {
    if (pool !== null && typeof pool !== "string") {
      throw bad("pool_id 必须是卡池 id 或 null。");
    }
    patch.pool_id = pool;
  }
  if (body.dismiss_import_issues === true) patch.dismiss_import_issues = true;

  if (Object.keys(patch).length === 0) throw bad("没有要修改的字段。");
  return patch;
}
