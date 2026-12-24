/**
 * The card refresh as an administrator sees it: how it is going, and asking
 * for one.
 *
 * Asking only drops a request file into the data directory;
 * scripts/refresh-daemon.ts, beside the server in the same container, picks it
 * up on its next tick. See docs/refresh.md.
 */

import fs from "node:fs";
import path from "node:path";
import { readJsonFile } from "@/lib/json-file";
import {
  clearProgress,
  readProgress,
  type RefreshProgress,
} from "@/lib/refresh-progress";
import type { RefreshFailure, RefreshOutcome } from "@/lib/refresh-result";
import { REFRESH_STAGE_IDS } from "@/lib/refresh-stages";
import { healthReport, type SourceHealth } from "@/lib/scrape-health";

const DATA_DIR =
  process.env.CDB_DATA_DIR ?? path.join(process.cwd(), "data.nosync");
const STATUS_FILE = path.join(DATA_DIR, "refresh-status.json");
const REQUEST_FILE = path.join(DATA_DIR, "refresh-request");
const LOCK_DIR = path.join(DATA_DIR, ".refresh.lock");
/** Left by a run that never reached its end; the daemon finishes it on its
 *  next start. See scripts/refresh-daemon.ts. */
const RESUME_FILE = path.join(DATA_DIR, "refresh-resume.json");

type Status = {
  /** "paused" = a container replacement stopped it; the next start resumes. */
  state: "idle" | "running" | "paused" | RefreshOutcome;
  /** The stage running now, or how the last run ended. */
  message?: string;
  /** What was asked for, separated by spaces. */
  stages?: string;
  /** What did not update in the last run; absent when everything did. */
  failures?: RefreshFailure[];
  startedAt?: string;
  updatedAt?: string;
};

export type RefreshStatus = Status & {
  running: boolean;
  progress: RefreshProgress[];
  health: SourceHealth[];
};

const inFlight = () => fs.existsSync(LOCK_DIR) || fs.existsSync(REQUEST_FILE);

export function refreshStatus(): RefreshStatus {
  const status = (readJsonFile(STATUS_FILE) as Status | undefined) ?? {
    state: "idle",
  };
  // The status file records how the LAST run ended; the lock is what says a
  // run is happening right now. Without this a crashed run would leave the
  // button greyed out as "running" forever.
  const running = inFlight();
  return {
    ...status,
    // No lock and a status still saying "running" means the process went away
    // mid-run. A resume file says why: the container was replaced, and the
    // rest of the stages are waiting for the new one — that is a pause, not a
    // failure. Deploys are frequent enough that the difference matters.
    state: running
      ? "running"
      : status.state === "running"
        ? fs.existsSync(RESUME_FILE)
          ? "paused"
          : "failed"
        : status.state,
    running,
    // Only while something is actually in flight: leftover counts from a run
    // that has finished are numbers pretending to be news. Plural: the price
    // stage runs its two scrapes at once.
    progress: running ? readProgress() : [],
    // Always: a source that stopped returning rows is a fact about the data
    // sitting in the database right now, not about the run in flight.
    health: healthReport(),
  };
}

/**
 * Ask for the named stages, or for all of them when none is a real one. The
 * daemon validates every name again; this is defence in depth.
 */
export function requestRefresh(
  wanted: unknown,
):
  | { ok: true; stages: string[] }
  | { ok: false; reason: "refreshInProgress" | "cannotWriteRequest" } {
  if (inFlight()) return { ok: false, reason: "refreshInProgress" };
  const stages = Array.isArray(wanted)
    ? wanted.filter(
        (s): s is string =>
          typeof s === "string" && REFRESH_STAGE_IDS.includes(s),
      )
    : [];
  try {
    // A new run starts with no progress: the panel would otherwise show the
    // last run's tail for the seconds before the first script reports.
    clearProgress();
    fs.writeFileSync(REQUEST_FILE, stages.join(" "), "utf8");
  } catch (err) {
    console.error("[admin/refresh] could not write request file:", err);
    return { ok: false, reason: "cannotWriteRequest" };
  }
  return { ok: true, stages: stages.length ? stages : REFRESH_STAGE_IDS };
}
