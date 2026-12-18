import { afterEach, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";

/**
 * What the refresh daemon tells the notifier at the end of a run.
 *
 * From 2026-08-20, when the refresh moved into the container, until 2026-12
 * the daemon passed `ok '{}'` whatever the run had done. The notifier reads an
 * empty summary as "nothing changed", so 45 runs that added cards or fixed
 * card types sent nothing, and the only pushes that ever reached the phone
 * were failures — which read as "every recent update failed".
 *
 * The daemon runs for real here, one stage, with stub scripts standing in for
 * the scraper, the changelog and the notifier (`CDB_SCRIPTS_DIR`).
 */
describe("refresh-daemon → notify-refresh", () => {
  let dir: string | null = null;

  afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  async function runOnce(scraper: string): Promise<string[]> {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdb-daemon-"));
    const data = path.join(dir, "data");
    const scripts = path.join(dir, "scripts");
    fs.mkdirSync(data);
    fs.mkdirSync(scripts);

    const db = new Database(path.join(data, "digimon.db"));
    db.exec("CREATE TABLE cards (code TEXT PRIMARY KEY); INSERT INTO cards VALUES ('BT1-001');");
    db.close();

    const sqlite = JSON.stringify(require.resolve("better-sqlite3"));
    fs.writeFileSync(
      path.join(scripts, "scrape-restrictions.js"),
      `const D = require(${sqlite});\n${scraper}`,
    );
    // Noise first, summary last — the daemon must take the LAST line.
    fs.writeFileSync(
      path.join(scripts, "diff-refresh.js"),
      `console.error("[diff] 2 changes");
       console.log("not the summary");
       console.log(JSON.stringify({ cardsAdded: 2, total: 2 }));`,
    );
    fs.writeFileSync(
      path.join(scripts, "notify-refresh.js"),
      `require("fs").writeFileSync(
         require("path").join(process.env.CDB_DATA_DIR, "notify-args.json"),
         JSON.stringify(process.argv.slice(2)),
       );`,
    );

    await promisify(execFile)(
      "npx",
      ["tsx", "scripts/refresh-daemon.ts", "--once", "restrictions"],
      {
        cwd: process.cwd(),
        env: { ...process.env, CDB_DATA_DIR: data, CDB_SCRIPTS_DIR: scripts },
      },
    ).catch(() => {
      /* a failed run exits 1; the notifier's arguments are the assertion */
    });
    return JSON.parse(fs.readFileSync(path.join(data, "notify-args.json"), "utf8"));
  }

  it("passes the changelog's summary and the card totals on success", async () => {
    const args = await runOnce(
      `const db = new D(require("path").join(process.env.CDB_DATA_DIR, "digimon.db"));
       db.exec("INSERT INTO cards VALUES ('BT28-001'), ('BT28-002')");
       db.close();`,
    );
    expect(args).toEqual(["ok", JSON.stringify({ cardsAdded: 2, total: 2 }), "1", "3"]);
  }, 60_000);

  it("names the failed stage and its real exit code", async () => {
    const args = await runOnce("process.exit(3);");
    expect(args).toEqual(["failed", "restrictions", "3"]);
  }, 60_000);
});
