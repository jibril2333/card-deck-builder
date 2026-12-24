/**
 * `/api/v1/account/import` — load an exported file, sent as the body.
 *
 * `?replace=1` empties the account first. One transaction, so a file that
 * fails leaves everything as it was.
 */

import { requireCaller } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import { api, json, readJson } from "@/lib/api/handler";
import { enumParam, langPair } from "@/lib/api/params";
import { backupBeforeWrite } from "@/lib/db/connection";
import { importUserData } from "@/lib/db/user-transfer";
import { MESSAGES } from "@/lib/i18n/messages";
import { isUserExport, USER_EXPORT_VERSION } from "@/lib/user-data";

export const dynamic = "force-dynamic";

export const POST = api(async (req) => {
  const { user } = await requireCaller(req);
  const url = new URL(req.url);
  const m = MESSAGES[langPair(url).lang].account;
  const replace = enumParam(url, "replace", ["0", "1"], "0") === "1";

  const data: unknown = await readJson(req);
  if (!isUserExport(data)) {
    throw new ApiError("INVALID_INPUT", m.notOurExport);
  }
  if (data.version > USER_EXPORT_VERSION) {
    throw new ApiError(
      "INVALID_INPUT",
      m.newerVersion(data.version, USER_EXPORT_VERSION),
    );
  }

  backupBeforeWrite("digimon");
  const report = importUserData(user.id, data, { replace });
  return json({
    decks_created: report.decks.created,
    decks_updated: report.decks.updated,
    cards: report.cards,
    pools: report.groups,
    collection: report.collection,
    prices: report.prices,
    missing_cards: report.missingCards,
    conflicts: report.conflicts,
  });
});
