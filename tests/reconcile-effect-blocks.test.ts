import { afterEach, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { OFFICIAL_BLOCKS_DDL, SLOTS } from "@/lib/official-blocks";

/**
 * The script around `planClears`: which verdicts it trusts, the cap, and that
 * it writes. The rules themselves are tested in official-blocks.test.ts.
 */
describe("reconcile-effect-blocks.ts", () => {
  let dir: string | null = null;

  afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  function seed(
    cards: Record<string, Partial<Record<(typeof SLOTS)[number], string>>>,
    verdicts: { source: string; code: string; printed: string; ageHours: number }[],
  ): string {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdb-reconcile-"));
    const db = new Database(path.join(dir, "digimon.db"));
    db.exec(`CREATE TABLE cards (code TEXT PRIMARY KEY, ${SLOTS.map((s) => `${s} TEXT`).join(", ")})`);
    db.exec(OFFICIAL_BLOCKS_DDL);
    const insert = db.prepare(
      `INSERT INTO cards (code, ${SLOTS.join(", ")}) VALUES (@code, ${SLOTS.map((s) => `@${s}`).join(", ")})`,
    );
    for (const [code, slots] of Object.entries(cards)) {
      insert.run({ code, ...Object.fromEntries(SLOTS.map((s) => [s, slots[s] ?? null])) });
    }
    const verdict = db.prepare(
      "INSERT INTO official_blocks (source, code, printed, seen_at) VALUES (?, ?, ?, ?)",
    );
    for (const v of verdicts) {
      verdict.run(v.source, v.code, v.printed, new Date(Date.now() - v.ageHours * 3600_000).toISOString());
    }
    db.close();
    return dir;
  }

  async function run(data: string, ...args: string[]) {
    const { stdout } = await promisify(execFile)(
      "npx",
      ["tsx", "scripts/reconcile-effect-blocks.ts", ...args],
      { cwd: process.cwd(), env: { ...process.env, CDB_DATA_DIR: data } },
    );
    const db = new Database(path.join(data, "digimon.db"), { readonly: true });
    const rows = db.prepare("SELECT * FROM cards ORDER BY code").all() as Record<string, string | null>[];
    db.close();
    return { stdout, rows: Object.fromEntries(rows.map((r) => [r.code, r])) };
  }

  it("clears with this run's verdicts and ignores yesterday's", async () => {
    const data = seed(
      {
        "BT12-088": { security_effect: "[Your Turn] mirror copy", inherited_effect: "[Your Turn] official" },
        "BT7-085": { security_effect: "[Your Turn] mirror copy", inherited_effect: "[Your Turn] official" },
        "EX6-015": { inherited_effect: "-" },
      },
      [
        { source: "en", code: "BT12-088", printed: "inherited_effect", ageHours: 0.1 },
        { source: "ja", code: "BT12-088", printed: "inherited_effect", ageHours: 0.05 },
        // Seen a day ago: this run's scrape did not return it.
        { source: "en", code: "BT7-085", printed: "inherited_effect", ageHours: 24 },
        { source: "ja", code: "BT7-085", printed: "inherited_effect", ageHours: 24 },
      ],
    );
    const { rows } = await run(data);
    expect(rows["BT12-088"].security_effect).toBeNull();
    expect(rows["BT12-088"].inherited_effect).toBe("[Your Turn] official");
    expect(rows["BT7-085"].security_effect).toBe("[Your Turn] mirror copy");
    expect(rows["EX6-015"].inherited_effect).toBeNull();
  }, 60_000);

  it("writes nothing on --dry-run", async () => {
    const data = seed({ "EX6-015": { inherited_effect: "-" } }, []);
    const { stdout, rows } = await run(data, "--dry-run");
    expect(stdout).toContain("EX6-015 inherited_effect [placeholder]");
    expect(rows["EX6-015"].inherited_effect).toBe("-");
  }, 60_000);

  it("refuses a run that would clear more than 200 blocks", async () => {
    // What a parser that stopped seeing a block looks like from here.
    const cards = Object.fromEntries(
      Array.from({ length: 201 }, (_, i) => [`EX6-${String(i).padStart(3, "0")}`, { inherited_effect: "-" }]),
    );
    const data = seed(cards, []);
    const { rows } = await run(data);
    expect(rows["EX6-000"].inherited_effect).toBe("-");
    expect(rows["EX6-200"].inherited_effect).toBe("-");
  }, 60_000);
});
