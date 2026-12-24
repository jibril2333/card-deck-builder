/**
 * `/api/v1/decks` — the deck list, and creating one.
 *
 * ## The list
 *
 * Every deck the caller may read, in the server's order: the caller's
 * pinned decks, then the rest of theirs, then everyone else's. Friends'
 * decks are readable here exactly as they are on the website — `owner.is_me`
 * is how the client knows which ones it may offer to edit, and `can_edit` on
 * the detail is the answer the server will actually enforce.
 *
 * ## Creating one, twice
 *
 * The client sends a UUID it generated, and that UUID becomes the deck's id.
 * A phone that loses the response to a create has no way to know whether the
 * deck exists, and the two obvious recoveries are both wrong: retrying blind
 * makes a second deck, and not retrying loses the first. With the id in the
 * request, the retry is the same request — 201 the first time, 200 with the
 * deck that already exists every time after, and no second row.
 *
 * The id must be a UUID, and a UUID that belongs to somebody else's deck is
 * ID_CONFLICT rather than 403: it is not a permission problem, it is a
 * collision, and the remedy is a new id rather than a different account.
 */

import { requireCaller } from "@/lib/api/auth";
import { clientRequestId, createOnce } from "@/lib/api/decks";
import { deckDetail, deckSummaries } from "@/lib/api/dto";
import { ApiError, notFound } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import { backupBeforeWrite } from "@/lib/db/connection";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  const { user } = await requireCaller(req);
  return json({ items: deckSummaries(user.id, langPair(new URL(req.url)).lang) });
});

export const POST = api(async (req) => {
  const { user } = await requireCaller(req);
  const langs = langPair(new URL(req.url));
  const body = await readJson(req);

  const id = clientRequestId(body);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 100) {
    throw new ApiError("INVALID_INPUT", (m) => m.api.deckName);
  }
  const notes = typeof body.notes === "string" ? body.notes : "";
  if (notes.length > 10_000) {
    throw new ApiError("INVALID_INPUT", (m) => m.api.notesTooLong);
  }

  backupBeforeWrite("digimon");
  const created = createOnce(id, user.id, () => {
    digimon.createDeck({ id, user_id: user.id, name, notes });
  });

  const detail = deckDetail(id, user.id, langs);
  if (!detail) throw notFound((m) => m.api.noDeck);
  return json(detail, { status: created ? 201 : 200 });
});
