/** The cards behind a refresh's counts, for the notification to name. */

import type Database from "better-sqlite3";
import type { RefreshDetails } from "../refresh-notify";

type Row = {
  kind: string;
  code: string;
  before: string | null;
  after: string | null;
};

export function readRefreshDetails(
  db: Database.Database,
  runAt: string,
): RefreshDetails {
  const rows = db
    .prepare(
      `SELECT kind, code, before, after FROM refresh_changes
        WHERE run_at = ?
          AND (kind = 'card_added' OR kind LIKE 'restriction%' OR kind LIKE 'pair%')
        ORDER BY id`,
    )
    .all(runAt) as Row[];

  const nameOf = db.prepare(
    `SELECT COALESCE(NULLIF(zh.name, ''), NULLIF(ja.name, ''), c.name) AS name
       FROM cards c
       LEFT JOIN card_translations zh ON zh.code = c.code AND zh.lang = 'zh'
       LEFT JOIN card_translations ja ON ja.code = c.code AND ja.lang = 'ja'
      WHERE c.code = ?`,
  );
  const card = (code: string | null): string => {
    const found = nameOf.get(code) as { name: string } | undefined;
    return found ? `${code} ${found.name}` : String(code);
  };

  const newCards: string[] = [];
  const banlist: RefreshDetails["banlist"] = [];
  for (const r of rows) {
    if (r.kind === "card_added") {
      newCards.push(card(r.code));
    } else if (r.kind.startsWith("restriction")) {
      banlist.push({ card: card(r.code), before: r.before, after: r.after });
    } else {
      banlist.push({
        card: card(r.code),
        with: card(r.after ?? r.before),
        banned: r.kind === "pair_added",
      });
    }
  }
  return { newCards, banlist };
}
