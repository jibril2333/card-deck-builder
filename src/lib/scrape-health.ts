/**
 * Is each scrape source still returning what it used to?
 *
 * A scraper fails loudly when the site is down and the daemon says so. The
 * case this file exists for is the quiet one: the page still returns 200, the
 * script still exits 0, and the selector it was written against now matches
 * nothing. The run "succeeds" with 12 rows instead of 4,400 and the only
 * evidence is a number in a log nobody reads.
 *
 * So every source records how much it got, each run, and is judged against
 * what it got recently:
 *
 *   dead — nothing at all, when it used to return something
 *   warn — under 70% of its own recent best
 *   ok   — everything else
 *
 * The baseline is the BEST of the last few runs, not the last one: judging
 * against the previous run lets a source decay a little every day and never
 * trip, and a single bad run would move the goalposts for the next.
 *
 * Notifications fire on a CHANGE of level, not on every bad run — including
 * the recovery. A source that is dead for a week should say so once, the way
 * the refresh notification stays quiet on a week with no changes.
 */

import fs from "node:fs";
import path from "node:path";
import { readJsonFile } from "./json-file";
import type { Notification } from "./refresh-notify";

export type Level = "ok" | "warn" | "dead";

type SourceState = {
  /** Row counts from the last few runs, newest last. */
  history: number[];
  level: Level;
  /** The level before the most recent run — what makes a change detectable
   *  from another process. The scripts record; the notifier reads. */
  prev: Level | null;
  /** ISO timestamp of the most recent run. */
  at: string;
};

export type SourceHealth = {
  source: string;
  /** What this run got. */
  ok: number;
  /** The best of the runs before it — what "normal" looks like. */
  baseline: number;
  level: Level;
  /** The level before this run, when there was one. */
  was: Level | null;
};

/** How many runs of history to keep per source. */
const HISTORY = 5;

/** Under this share of the baseline, a source is suspect. */
const DROP_RATIO = 0.7;

const FILE = "scrape-health.json";

function dataDir(): string {
  return process.env.CDB_DATA_DIR ?? path.join(process.cwd(), "data.nosync");
}

function file(): string {
  return path.join(dataDir(), FILE);
}

export function judge(ok: number, baseline: number): Level {
  // A source with no history yet is fine by definition — there is nothing to
  // compare it against, and calling a first run "dead" would train the alarm
  // to be ignored.
  if (baseline <= 0) return "ok";
  if (ok <= 0) return "dead";
  return ok < baseline * DROP_RATIO ? "warn" : "ok";
}

function readStates(): Record<string, SourceState> {
  const raw = readJsonFile(file());
  if (!raw || typeof raw !== "object") return {};
  return raw as Record<string, SourceState>;
}

function writeStates(states: Record<string, SourceState>): void {
  fs.mkdirSync(dataDir(), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(states, null, 2));
}

/**
 * Flags that narrow a run to a subset of what it normally covers.
 *
 * A partial run's yield must never become a baseline, and must never be judged
 * against one: `--only=BT1-084` legitimately returns one card, and comparing
 * that to yesterday's 4,391 would fire a priority-5 "this source is dead" at
 * whoever was debugging one card by hand. The check lives here rather than at
 * each call site so a scraper added later gets it without knowing to ask.
 */
const NARROWING = ["--only", "--limit", "--missing", "--codes", "--dry-run"];

export function isPartialRun(argv: string[] = process.argv.slice(2)): boolean {
  return argv.some((a) =>
    NARROWING.some((flag) => a === flag || a.startsWith(`${flag}=`)),
  );
}

/**
 * Record one source's result and return how it looks.
 *
 * Called at the end of a scrape script with the number that matters for that
 * source — cards written, cards priced, rulings found. Which number it is
 * doesn't matter as long as the same one is passed every run: this compares a
 * source against itself, never against another source.
 */
export function recordSourceRun(
  source: string,
  ok: number,
  opts: { partial?: boolean } = {},
): SourceHealth {
  const partial = opts.partial ?? isPartialRun();
  if (partial) {
    console.log(`[health] ${source}: 局部运行,不计入基线`);
    return { source, ok, baseline: 0, level: "ok", was: null };
  }
  const states = readStates();
  const prev = states[source];
  const history = prev?.history ?? [];
  const baseline = history.length ? Math.max(...history) : 0;
  const level = judge(ok, baseline);
  states[source] = {
    history: [...history, ok].slice(-HISTORY),
    level,
    prev: prev?.level ?? null,
    at: new Date().toISOString(),
  };
  writeStates(states);
  return { source, ok, baseline, level, was: prev?.level ?? null };
}

/**
 * Every source's current standing, worst first.
 *
 * Read by the admin panel and by the notifier — which runs in its own process
 * after every script has finished, and gets `was` from the stored `prev`
 * rather than from the record call it never saw.
 */
export function healthReport(): SourceHealth[] {
  const order: Record<Level, number> = { dead: 0, warn: 1, ok: 2 };
  return Object.entries(readStates())
    .map(([source, s]) => {
      const before = s.history.slice(0, -1);
      return {
        source,
        ok: s.history[s.history.length - 1] ?? 0,
        baseline: before.length ? Math.max(...before) : 0,
        level: s.level,
        was: s.prev ?? null,
      };
    })
    .sort(
      (a, b) =>
        order[a.level] - order[b.level] || a.source.localeCompare(b.source),
    );
}

/**
 * The line for one source in a notification: what it got, against what it
 * used to get.
 */
export function describeHealth(h: SourceHealth): string {
  const rows = (v: number) => `${v.toLocaleString("en-US")} 条`;
  if (h.level === "ok") return `${h.source} ${rows(h.ok)}`;
  const share =
    h.level === "warn" ? `,${Math.round((h.ok / h.baseline) * 100)}%` : "";
  return `${h.source} ${rows(h.ok)}(过去 ${rows(h.baseline)}${share})`;
}

/**
 * What to push, given this run's results. Null when no source changed level —
 * which is every ordinary run.
 */
export function buildHealthNotification(
  results: SourceHealth[],
  opts: { adminUrl: string },
): Notification | null {
  const changed = results.filter((h) => h.was !== null && h.level !== h.was);
  if (changed.length === 0) return null;

  const at = (level: Level) => changed.filter((h) => h.level === level);
  const [dead, warn, recovered] = [at("dead"), at("warn"), at("ok")];
  const bad = dead.length + warn.length > 0;

  // The title is about the worst of them; the rest are in the body.
  const [event, about] =
    dead.length > 0
      ? ["抓取没有结果", dead]
      : warn.length > 0
        ? ["抓取结果变少", warn]
        : ["抓取恢复", recovered];

  const lines = [
    ...[...dead, ...warn].map(describeHealth),
    ...recovered.map((h) => `${describeHealth(h)},已恢复`),
  ];
  // The point that isn't obvious from the numbers: nothing crashed, so
  // nothing else is going to tell you.
  if (bad) lines.push("抓取未报错,可能是来源页面改版");

  return {
    title: `${event} · ${about.map((h) => h.source).join("、")}`,
    body: lines.join("\n"),
    priority: dead.length > 0 ? 5 : bad ? 4 : 3,
    warning: bad,
    click: opts.adminUrl,
  };
}
