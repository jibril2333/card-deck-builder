/**
 * Relative changes, applied once however often they arrive.
 *
 * "Two more" sent again after a lost response would count twice. The client
 * gives each change an id, and an id seen before is not applied again.
 */

import { getDB } from "./connection";

/** Longer than a phone holds on to a change it could not send. */
const KEPT_DAYS = 180;

/**
 * Runs `apply` unless this account already sent `id`; answers whether it ran.
 *
 * The id is recorded in the same transaction, so a change that throws can be
 * sent again under it.
 */
export function applyOnce(
  userId: string,
  id: string,
  apply: () => void,
): boolean {
  const db = getDB("digimon");
  return db
    .transaction((): boolean => {
      const { changes } = db
        .prepare(
          `INSERT OR IGNORE INTO user.applied_changes (user_id, id)
           VALUES (?, ?)`,
        )
        .run(userId, id.toLowerCase());
      if (changes === 0) return false;
      db.prepare(
        `DELETE FROM user.applied_changes
          WHERE applied_at < datetime('now', ?)`,
      ).run(`-${KEPT_DAYS} days`);
      apply();
      return true;
    })
    .immediate();
}
