import { afterEach, describe, expect, it } from "vitest";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { REFRESH_STAGES } from "@/lib/refresh-stages";

/**
 * What a run does when a source fails, and what it tells the notifier.
 *
 * Two failures this pins. From 2026-08-20 to 2026-12-18 the daemon passed
 * `ok '{}'` whatever the run had done, which the notifier reads as "nothing
 * changed", so the only pushes that ever arrived were failures. And one failed
 * script used to end the run: seven nights went without prices or a ban list
 * because of an unrelated source, and five cards added on one of them never
 * reached the changelog.
 *
 * The daemon runs for real, with stub scripts standing in for the scrapers,
 * the changelog and the notifier (`CDB_SCRIPTS_DIR`).
 */
describe("refresh-daemon", () => {
  let dir = "";
  const data = () => path.join(dir, "data");
  const file = (name: string) => path.join(data(), name);
  const json = (name: string) => JSON.parse(fs.readFileSync(file(name), "utf8"));
  const env = () => ({
    ...process.env,
    CDB_DATA_DIR: data(),
    CDB_SCRIPTS_DIR: path.join(dir, "scripts"),
  });

  afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    dir = "";
  });

  const sqlite = JSON.stringify(require.resolve("better-sqlite3"));
  const addCards = (...codes: string[]) =>
    `const db = new D(require("path").join(process.env.CDB_DATA_DIR, "digimon.db"));
     db.exec("INSERT INTO cards VALUES ${codes.map((c) => `('${c}')`).join(", ")}");
     db.close();`;

  /**
   * A data directory with one card in it, and a stub for EVERY script — a
   * script with no stub would run from source, against the real site.
   */
  function setUp(bodies: Record<string, string> = {}) {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdb-daemon-"));
    const scripts = path.join(dir, "scripts");
    fs.mkdirSync(data());
    fs.mkdirSync(scripts);

    const db = new Database(file("digimon.db"));
    db.exec("CREATE TABLE cards (code TEXT PRIMARY KEY); INSERT INTO cards VALUES ('BT1-001');");
    db.close();

    for (const script of REFRESH_STAGES.flatMap((s) => s.scripts)) {
      fs.writeFileSync(
        path.join(scripts, script.replace(/\.ts$/, ".js")),
        `const D = require(${sqlite});
         require("fs").appendFileSync(
           require("path").join(process.env.CDB_DATA_DIR, "ran"), "${script}\\n");
         ${bodies[script] ?? ""}`,
      );
    }
    // Noise first, summary last — the daemon must take the LAST line. What it
    // counts is real: the cards the live database has and the snapshot lacks.
    fs.writeFileSync(
      path.join(scripts, "diff-refresh.js"),
      `const D = require(${sqlite});
       const [before, after, runAt] = process.argv.slice(2);
       const n = (f) => {
         const db = new D(f, { readonly: true });
         return db.prepare("SELECT COUNT(*) n FROM cards").get().n;
       };
       console.error("[diff] changes");
       console.log("not the summary");
       const added = n(after) - n(before);
       console.log(JSON.stringify({ cardsAdded: added, total: added, runAt }));`,
    );
    fs.writeFileSync(
      path.join(scripts, "notify-refresh.js"),
      `const f = require("path").join(process.env.CDB_DATA_DIR, "notify-args.json");
       require("fs").writeFileSync(f + ".tmp", JSON.stringify(process.argv.slice(2)));
       require("fs").renameSync(f + ".tmp", f);`,
    );
  }

  async function runOnce(...stages: string[]): Promise<number> {
    return promisify(execFile)(
      "npx",
      ["tsx", "scripts/refresh-daemon.ts", "--once", ...stages],
      { cwd: process.cwd(), env: env() },
    ).then(
      () => 0,
      (e: { code: number }) => e.code,
    );
  }

  function notified() {
    const [outcome, summary, before, after, failures] = json("notify-args.json");
    return {
      outcome,
      summary: JSON.parse(summary),
      before,
      after,
      failures: JSON.parse(failures),
    };
  }
  const ran = () => fs.readFileSync(file("ran"), "utf8").trim().split("\n");

  it("passes the changelog's summary and the card totals on success", async () => {
    setUp({ "scrape-restrictions.ts": addCards("BT28-001", "BT28-002") });
    expect(await runOnce("restrictions")).toBe(0);
    expect(notified()).toMatchObject({
      outcome: "ok",
      summary: { cardsAdded: 2, total: 2 },
      before: "1",
      after: "3",
      failures: [],
    });
    expect(json("refresh-status.json")).toMatchObject({ state: "ok" });
    expect(json("refresh-status.json")).not.toHaveProperty("failures");
  }, 60_000);

  it("carries on past a failed source, and still reports what the rest changed", async () => {
    setUp({
      "sync-cards.ts": addCards("EX14-001"),
      "scrape-digimon-cn.ts": `console.error(new Error("page 1: HTTP 504")); process.exit(1);`,
      "scrape-pao-prices.ts": "process.exit(3);",
    });
    expect(await runOnce()).toBe(1);

    // Every script, once — the two price scripts finish in either order.
    expect(ran().sort()).toEqual(REFRESH_STAGES.flatMap((s) => s.scripts).sort());
    const failures = [
      { stage: "text", script: "scrape-digimon-cn.ts", reason: "page 1: HTTP 504" },
      { stage: "prices", script: "scrape-pao-prices.ts", reason: "exit 3" },
    ];
    expect(notified()).toMatchObject({
      outcome: "partial",
      summary: { cardsAdded: 1 },
      before: "1",
      after: "2",
      failures,
    });
    expect(json("refresh-status.json")).toMatchObject({ state: "partial", failures });
    // The log is what is left to read the next morning.
    expect(fs.readFileSync(file("refresh.log"), "utf8")).toContain(
      "FAILED text: scrape-digimon-cn.ts — page 1: HTTP 504",
    );
    expect(fs.existsSync(file("refresh-resume.json"))).toBe(false);
  }, 60_000);

  it("calls a run that updated nothing failed", async () => {
    setUp({ "scrape-restrictions.ts": "process.exit(3);" });
    expect(await runOnce("restrictions")).toBe(1);
    expect(notified()).toMatchObject({
      outcome: "failed",
      failures: [
        { stage: "restrictions", script: "scrape-restrictions.ts", reason: "exit 3" },
      ],
    });
  }, 60_000);

  it("reports on the whole run after being interrupted in the middle", async () => {
    setUp({ "scrape-restrictions.ts": addCards("BT28-002") });
    // What a replaced container leaves behind: the snapshot from the real
    // start, one card added since, one source already failed.
    fs.copyFileSync(file("digimon.db"), file(".refresh-before.db"));
    const db = new Database(file("digimon.db"));
    db.exec("INSERT INTO cards VALUES ('BT28-001')");
    db.close();
    const startedAt = "2026-12-24T19:00:00.000Z";
    const earlier = { stage: "sets", script: "scrape-digimon-sets.ts", reason: "HTTP 503" };
    fs.writeFileSync(
      file("refresh-resume.json"),
      JSON.stringify({
        stages: ["restrictions"],
        startedAt,
        snapshot: true,
        succeeded: true,
        failures: [earlier],
      }),
    );
    fs.writeFileSync(file("refresh-schedule.json"), JSON.stringify({ enabled: false }));

    // Not --once: resuming is what the long-running daemon does at startup.
    const daemon = spawn(
      process.execPath,
      ["--import", "tsx", "scripts/refresh-daemon.ts"],
      { cwd: process.cwd(), env: env(), stdio: "ignore" },
    );
    try {
      await expect
        .poll(() => fs.existsSync(file("notify-args.json")), { timeout: 30_000 })
        .toBe(true);
    } finally {
      const gone = new Promise((r) => daemon.once("exit", r));
      daemon.kill("SIGKILL");
      await gone;
    }

    expect(ran()).toEqual(["scrape-restrictions.ts"]);
    expect(notified()).toMatchObject({
      outcome: "partial",
      summary: { cardsAdded: 2, runAt: `--run-at=${startedAt}` },
      before: "1",
      after: "3",
      failures: [earlier],
    });
  }, 60_000);
});
