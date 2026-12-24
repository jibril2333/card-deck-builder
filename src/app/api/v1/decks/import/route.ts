/**
 * `POST /api/v1/decks/import` — a new deck out of a pasted list.
 *
 * Idempotent by `client_request_id`, like `POST /decks`. What could not be
 * placed comes back in the deck's `import_issues`.
 */

import { requireCaller } from "@/lib/api/auth";
import { clientRequestId, createOnce } from "@/lib/api/decks";
import { deckDetail } from "@/lib/api/dto";
import { ApiError, notFound } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import { backupBeforeWrite } from "@/lib/db/connection";
import { importDeck } from "@/lib/deck-import";
import { MESSAGES } from "@/lib/i18n/messages";

export const dynamic = "force-dynamic";

/** Several times the longest list any of the formats writes. */
const MAX_TEXT = 50_000;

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
    const done = importDeck({ id, userId: user.id, name, text, m });
    if (!done.ok) throw new ApiError("INVALID_INPUT", done.error);
  });

  const detail = deckDetail(id, user.id, langs);
  if (!detail) throw notFound((m) => m.api.noDeck);
  return json(detail, { status: created ? 201 : 200 });
});
