/**
 * `POST /api/v1/decks/import` — new decks out of a pasted text.
 *
 * Answers with the first deck, and the ids of all of them. Idempotent by
 * `client_request_id`, like `POST /decks`. What could not be placed comes
 * back in each deck's `import_issues`.
 */

import { createHash } from "node:crypto";
import { requireCaller } from "@/lib/api/auth";
import { clientRequestId, createOnce } from "@/lib/api/decks";
import { deckDetail } from "@/lib/api/dto";
import { ApiError, notFound } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import { backupBeforeWrite } from "@/lib/db/connection";
import * as digimon from "@/lib/db/digimon";
import { importDecks } from "@/lib/deck-import";
import { MESSAGES } from "@/lib/i18n/messages";

export const dynamic = "force-dynamic";

/** Several times the longest list any of the formats writes. */
const MAX_TEXT = 50_000;

/**
 * The nth deck's id: the request's own for the first, and one derived from it
 * for the others, so that a retry finds every deck the first try made.
 */
function deckId(request: string, n: number): string {
  if (n === 0) return request;
  const hex = createHash("sha256").update(`${request}/${n}`).digest("hex");
  // Marked as a version 8 UUID, the version for ids of one's own making.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export const POST = api(async (req) => {
  const { user } = await requireCaller(req);
  const langs = langPair(new URL(req.url));
  const body = await readJson(req);
  const id = clientRequestId(body);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length > 100) {
    throw new ApiError("INVALID_INPUT", (m) => m.api.deckName);
  }
  const text = typeof body.text === "string" ? body.text : "";
  if (text.length > MAX_TEXT) {
    throw new ApiError("INVALID_INPUT", (m) => m.api.listTooLong);
  }

  backupBeforeWrite("digimon");
  const created = createOnce(id, user.id, () => {
    const m = MESSAGES[langs.lang];
    const done = importDecks({
      idOf: (n) => deckId(id, n),
      userId: user.id,
      name,
      text,
      m,
    });
    if (!done.ok) throw new ApiError("INVALID_INPUT", done.error);
  });

  const detail = deckDetail(id, user.id, langs);
  if (!detail) throw notFound((m) => m.api.noDeck);
  const ids = [id];
  for (let n = 1; digimon.getDeck(deckId(id, n)); n++) ids.push(deckId(id, n));
  return json(
    { ...detail, imported_deck_ids: ids },
    { status: created ? 201 : 200 },
  );
});
