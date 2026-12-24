/**
 * When the refresh runs by itself.
 *
 * The app only writes a JSON file into the shared data volume; the clock that
 * reads it is `scripts/refresh-daemon.ts`, running beside the server in this
 * same container. A request handler is not a scheduler, and the refresh takes
 * an hour.
 */

import fs from "node:fs";
import path from "node:path";
import { readJsonFile } from "@/lib/json-file";
import { parseSchedule, type RefreshSchedule } from "@/lib/refresh-schedule";
import { REFRESH_STAGE_IDS } from "@/lib/refresh-stages";

const DATA_DIR =
  process.env.CDB_DATA_DIR ?? path.join(process.cwd(), "data.nosync");
const SCHEDULE_FILE = path.join(DATA_DIR, "refresh-schedule.json");
const STATE_FILE = path.join(DATA_DIR, "refresh-schedule-state.json");

/**
 * The state is what the CLOCK computed (next run, last run) rather than
 * something worked out here: whichever process owns the schedule is the one
 * whose local time "04:30" means, and it isn't necessarily this one.
 */
export function readSchedule(): {
  schedule: RefreshSchedule;
  state: {
    describe?: string;
    nextRunAt?: string | null;
    lastSlot?: string;
    lastStartedAt?: string;
    checkedAt?: string;
  };
} {
  return {
    schedule: parseSchedule(readJsonFile(SCHEDULE_FILE), REFRESH_STAGE_IDS),
    state: (readJsonFile(STATE_FILE) ?? {}) as ReturnType<
      typeof readSchedule
    >["state"],
  };
}

/** What was saved, or null when it could not be. */
export function saveSchedule(raw: unknown): RefreshSchedule | null {
  // Parsed through the same validator the host uses, so what gets written is
  // already clamped — the tick should never be the first thing to discover
  // that hour 99 doesn't exist.
  const schedule = parseSchedule(raw, REFRESH_STAGE_IDS);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    // Atomic: the daemon reads this file every minute, and a half-written one
    // is exactly the "present but unparseable" case that stops it running.
    const tmp = `${SCHEDULE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(schedule, null, 2));
    fs.renameSync(tmp, SCHEDULE_FILE);
  } catch (err) {
    console.error("[admin/schedule] write failed:", err);
    return null;
  }
  return schedule;
}
