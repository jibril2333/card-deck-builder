import { describe, it, expect, afterEach } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import {
  buildPriceDropNotification,
  buildRefreshNotification,
} from "@/lib/refresh-notify";
import { seedDigimonDb, seedUserDb } from "./e2e/fixtures/seed";

const SITE = "https://example.test";
const ADMIN = `${SITE}/digimon/admin`;
const opts = { siteUrl: SITE, outcome: "ok" as const, failures: [] };

describe("buildRefreshNotification", () => {
  it("says nothing when nothing changed", () => {
    // The weekly no-op run. A notification here is how a channel gets muted.
    expect(buildRefreshNotification({ total: 0 }, opts)).toBeNull();
    expect(buildRefreshNotification({}, opts)).toBeNull();
  });

  const names = (n: number) =>
    Array.from({ length: n }, (_, i) => `BT1-0${10 + i} 亚古兽`);

  it("names the new cards, then counts the rest", () => {
    const note = buildRefreshNotification(
      {
        cardsAdded: 2,
        translationsAdded: 30,
        translationsChanged: 10,
        fieldsChanged: 2,
        artAdded: { ja: 12, en: 3 },
        total: 44,
      },
      { ...opts, details: { newCards: names(2), banlist: [] } },
    )!;
    expect(note.title).toBe("新卡 2 张");
    expect(note.body).toBe(
      "BT1-010 亚古兽\nBT1-011 亚古兽\n译文 40 处 · 卡片资料 2 处 · 新卡图 15 张",
    );
    expect(note.priority).toBe(3);
    expect(note.warning).toBe(false);
  });

  it("cuts a long list and says how many are left", () => {
    const lines = buildRefreshNotification(
      { cardsAdded: 18, total: 18 },
      { ...opts, details: { newCards: names(18), banlist: [] } },
    )!.body.split("\n");
    expect(lines).toHaveLength(9);
    expect(lines[8]).toBe("另有 10 张");
  });

  it("counts the new cards when their names could not be read", () => {
    const note = buildRefreshNotification({ cardsAdded: 3, total: 3 }, opts)!;
    expect(note.body).toBe("新卡 3 张");
  });

  it("says so when only the cards' data moved", () => {
    const note = buildRefreshNotification({ fieldsChanged: 1, total: 1 }, opts)!;
    expect(note.title).toBe("卡片资料更新");
    // Counts that are zero are left out.
    expect(note.body).toBe("卡片资料 1 处");
  });

  it("opens the page for what the title says", () => {
    const click = (
      summary: Parameters<typeof buildRefreshNotification>[0],
      over: Partial<Parameters<typeof buildRefreshNotification>[1]> = {},
    ) => buildRefreshNotification(summary, { ...opts, ...over })!.click;
    expect(click({ cardsAdded: 3, total: 3 })).toBe(`${SITE}/digimon/new`);
    expect(click({ cardsAdded: 3, restrictions: 1, total: 4 })).toBe(
      `${SITE}/digimon/restrictions`,
    );
    expect(
      click({ cardsAdded: 3, total: 3 }, { outcome: "partial", failures: [cn] }),
    ).toBe(ADMIN);
    expect(click({ cardsAdded: 0, fieldsChanged: 2, total: 2 })).toBe(ADMIN);
    expect(click({ cardsAdded: 3, total: 3 }, { siteUrl: "" })).toBe("");
  });

  it("leads with a banlist move and raises the priority", () => {
    const note = buildRefreshNotification(
      { cardsAdded: 5, restrictions: 1, pairs: 1, total: 7 },
      {
        ...opts,
        outcome: "partial",
        failures: [cn],
        details: {
          newCards: names(5),
          banlist: [
            { card: "BT1-010 亚古兽", before: null, after: "banned" },
            { card: "A", with: "B", banned: true },
          ],
        },
      },
    )!;
    expect(note.title).toBe("禁限变动 2 项");
    expect(note.body).toBe(
      "BT1-010 亚古兽 无限制 → 禁止\nA + B 禁止同组\n" +
        "中文 更新失败:page 1: HTTP 504\n新卡 5 张",
    );
    expect(note.priority).toBe(4);
    expect(note.warning).toBe(true);
  });

  const cn = {
    stage: "text",
    script: "scrape-digimon-cn.ts",
    reason: "page 1: HTTP 504",
  };
  const pao = { stage: "prices", script: "scrape-pao-prices.ts", reason: "exit 1" };

  it("names what failed, with the reason, beside what did update", () => {
    const note = buildRefreshNotification(
      { cardsAdded: 5, total: 5 },
      {
        ...opts,
        outcome: "partial",
        failures: [cn, pao],
        details: { newCards: names(5), banlist: [] },
      },
    )!;
    expect(note.title).toBe("更新失败 2 项");
    expect(note.body).toBe(
      "中文 更新失败:page 1: HTTP 504\nPAO 更新失败:exit 1\n新卡 5 张",
    );
    expect(note.priority).toBe(4);
    expect(note.warning).toBe(true);
  });

  it("sends a failure even when nothing else changed", () => {
    const note = buildRefreshNotification(
      { total: 0 },
      { ...opts, outcome: "partial", failures: [cn] },
    )!;
    expect(note.body).toBe("中文 更新失败:page 1: HTTP 504");
    expect(note.click).toBe(ADMIN);
  });

  it("reports a run that updated nothing at max priority", () => {
    const note = buildRefreshNotification(
      {},
      { ...opts, outcome: "failed", failures: [cn] },
    )!;
    expect(note.title).toBe("全部更新失败");
    expect(note.body).toBe("中文 更新失败:page 1: HTTP 504");
    expect(note.priority).toBe(5);
  });
});

describe("buildPriceDropNotification", () => {
  const site = { siteUrl: "https://example.test" };
  const drop = (n: number) => ({
    code: `BT1-0${10 + n}`,
    name: "奥米加兽",
    shop: "PAO",
    from: 1200,
    to: 900,
  });

  it("says nothing without a drop", () => {
    expect(buildPriceDropNotification([], site)).toBeNull();
  });

  it("names the card, both prices and the shop, and opens the card", () => {
    const note = buildPriceDropNotification([drop(0)], site)!;
    expect(note.title).toBe("缺卡降价 1 种");
    expect(note.body).toBe("BT1-010 奥米加兽 ¥1,200 → ¥900 · PAO");
    expect(note.click).toBe("https://example.test/digimon/card/BT1-010");
  });

  it("has no link when the deployment has no public address", () => {
    expect(buildPriceDropNotification([drop(0)], { siteUrl: "" })!.click).toBe("");
  });

  it("cuts a long list and says how many are left", () => {
    const note = buildPriceDropNotification(
      Array.from({ length: 11 }, (_, i) => drop(i)),
      site,
    )!;
    expect(note.title).toBe("缺卡降价 11 种");
    expect(note.body.split("\n")).toHaveLength(9);
    expect(note.body).toContain("另有 3 种");
    expect(note.click).toBe("https://example.test/digimon/decks");
  });
});

/**
 * The sender, against a throwaway HTTP server standing in for ntfy.
 *
 * Worth a real process: the interesting parts are all outside the pure
 * function — that the Chinese title survives (it goes as a JSON body rather
 * than an HTTP header for exactly this reason), that the topic is split off
 * the configured URL, and above all that nothing here can fail a refresh.
 */
describe("notify-refresh.ts", () => {
  /** The daemon's arguments for a run whose only script failed. */
  const FAILED = [
    "failed",
    "{}",
    JSON.stringify([
      { stage: "restrictions", script: "scrape-restrictions.ts", reason: "HTTP 503" },
    ]),
  ];

  let dir: string | null = null;
  const ROOT = process.cwd();

  /**
   * Run the script and hand back its log output — which goes to stderr, so
   * stdout stays clean for anything that wants to pipe it.
   *
   * Async on purpose. `spawnSync` blocks this process's event loop, and the
   * stand-in ntfy server lives in this very process: the child's POST would
   * connect, sit in the listen backlog unanswered, and both sides would wait
   * for each other until the suite timed out.
   */
  async function notify(args: string[], env: Record<string, string>): Promise<string> {
    // The whole contract of this script: it can't fail the refresh. execFile
    // rejects on a non-zero exit, so simply not throwing is the assertion.
    const { stderr } = await promisify(execFile)(
      "npx",
      ["tsx", "scripts/notify-refresh.ts", ...args],
      { cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env } },
    );
    return stderr;
  }

  afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    dir = null;
  });

  async function run(
    args: string[],
    env: Record<string, string>,
    settings: Record<string, unknown> = {},
  ): Promise<{ body?: unknown; auth?: string; url?: string; stderr: string }> {
    const received: { body?: unknown; auth?: string; url?: string } = {};
    const server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        received.url = req.url;
        received.auth = req.headers.authorization;
        try {
          received.body = JSON.parse(raw);
        } catch {
          received.body = raw;
        }
        res.writeHead(200).end("{}");
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as { port: number }).port;

    dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdb-ntfy-"));
    // Written the way the admin page writes it — the file IS the interface
    // between the container and this host script.
    fs.writeFileSync(
      path.join(dir, "ntfy.json"),
      JSON.stringify({
        enabled: true,
        url: `http://127.0.0.1:${port}`,
        topic: "dcg",
        token: "tk_test",
        ...settings,
      }),
    );

    const stderr = await notify(args, { CDB_DATA_DIR: dir, ...env });
    // Node's fetch keeps the connection alive, and `close()` waits for open
    // sockets — without this the server never finishes closing and the test
    // sits there until the suite times out.
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    return { ...received, stderr };
  }

  it("posts the notification as JSON, with the topic split off the URL", async () => {
    const { body, auth, url } = await run(
      ["ok", JSON.stringify({ restrictions: 1, total: 1 })],
      {},
    );
    expect(url).toBe("/");
    expect(auth).toBe("Bearer tk_test");
    expect(body).toMatchObject({
      topic: "dcg",
      // Who it is from comes first, on every message.
      title: "DCG Deck · 禁限变动 1 项",
      tags: ["t-rex"],
      priority: 4,
    });
    // The point of the JSON form: this survives as UTF-8.
    expect((body as { message: string }).message).toContain("禁限");
  });

  it("opens the app while the phone has one that runs, the page otherwise", async () => {
    const push = async (settings: Record<string, unknown>) =>
      (
        await run(
          ["ok", JSON.stringify({ cardsAdded: 1, total: 1 })],
          {},
          settings,
        )
      ).body as { click?: string; actions?: unknown };
    const siteUrl = SITE;
    const page = `${SITE}/digimon/new`;
    const inDays = (n: number) =>
      new Date(Date.now() + n * 86_400_000).toISOString();

    const app = await push({ siteUrl, appUntil: inDays(1) });
    expect(app.click).toBe("dcgdeck:///digimon/new");
    expect(app.actions).toEqual([
      { action: "view", label: "打开网页", url: page },
    ]);
    // Expired, never there, or not a date at all.
    for (const appUntil of [inDays(-1), undefined, "soon"]) {
      const { click, actions } = await push({ siteUrl, appUntil });
      expect(click).toBe(page);
      expect(actions).toBeUndefined();
    }
    expect((await push({ appUntil: inDays(1) })).click).toBeUndefined();
  }, 30_000);

  it("sends nothing for a run that changed nothing", async () => {
    const r = await run(["ok", JSON.stringify({ total: 0 })], {});
    expect(r.body).toBeUndefined();
    expect(r.stderr).toContain("nothing changed");
  });

  it("survives a summary that isn't JSON", async () => {
    // diff-refresh failing is already non-fatal upstream; this must not undo
    // that by throwing here.
    const r = await run(["ok", "not json at all"], {});
    expect(r.body).toBeUndefined();
    expect(r.stderr).toContain("unreadable");
  });

  it("reports the failures even when the summary is lost", async () => {
    const { body } = await run(["partial", "not json at all", FAILED[2]], {});
    expect(body).toMatchObject({
      title: "DCG Deck · 更新失败 1 项",
      message: "禁限 更新失败:HTTP 503",
      tags: ["t-rex", "warning"],
      priority: 4,
    });
  });

  it("stays quiet, and exits 0, when no token is configured", async () => {
    const quiet = fs.mkdtempSync(path.join(os.tmpdir(), "cdb-ntfy-none-"));
    const out = await notify(["ok", JSON.stringify({ total: 5, cardsAdded: 5 })], {
      CDB_DATA_DIR: quiet,
      CDB_NTFY_URL: "",
      CDB_NTFY_TOKEN: "",
    });
    expect(out).toContain("not configured");
    fs.rmSync(quiet, { recursive: true, force: true });
  });

  it("exits 0 even when the server is unreachable", async () => {
    // The refresh has already swapped a validated database in by the time this
    // runs. A dead ntfy must not turn that into a failed run.
    const quiet = fs.mkdtempSync(path.join(os.tmpdir(), "cdb-ntfy-dead-"));
    fs.writeFileSync(
      path.join(quiet, "ntfy.json"),
      // Port 1 — nothing listens there.
      JSON.stringify({ enabled: true, url: "http://127.0.0.1:1", topic: "dcg", token: "tk_test" }),
    );
    // notify() asserts exit 0 itself, by not throwing.
    const out = await notify(FAILED, { CDB_DATA_DIR: quiet });
    expect(out).toMatch(/ntfy/);
    fs.rmSync(quiet, { recursive: true, force: true });
  });

  /** The names come out of the changelog that the run itself wrote. */
  it("names the changed cards from the refreshed database", async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), "cdb-ntfy-names-"));
    const cardsDb = path.join(data, "cards.db");
    seedDigimonDb(cardsDb);
    const db = new Database(cardsDb);
    db.exec(`
      DELETE FROM refresh_changes;
      INSERT OR REPLACE INTO card_translations (code, lang, name) VALUES
        ('BT1-001', 'zh', '亚古兽'), ('BT1-084', 'ja', 'オメガモン');
      INSERT INTO refresh_changes (run_at, kind, code, before, after) VALUES
        ('cards', 'card_added', 'BT1-001', NULL, 'English'),
        ('cards', 'field_changed', 'BT1-084', '1', '2'),
        ('bans', 'restriction_added', 'BT1-001', NULL, 'banned'),
        ('bans', 'restriction_changed', 'BT1-084', 'banned', 'limited_1'),
        ('bans', 'restriction_removed', 'XX-1', 'limited_2', NULL),
        ('bans', 'pair_added', 'BT1-001', NULL, 'BT1-084'),
        ('bans', 'pair_removed', 'BT1-001', 'BT1-084', NULL);
    `);
    db.close();
    const push = async (summary: object) =>
      (await run(["ok", JSON.stringify(summary)], { CDB_DIGIMON_DB: cardsDb }))
        .body;

    expect(
      await push({ runAt: "cards", cardsAdded: 1, fieldsChanged: 1, total: 2 }),
    ).toMatchObject({
      title: "DCG Deck · 新卡 1 张",
      message: "BT1-001 亚古兽\n卡片资料 1 处",
    });
    expect(
      await push({ runAt: "bans", restrictions: 3, pairs: 2, total: 5 }),
    ).toMatchObject({
      title: "DCG Deck · 禁限变动 5 项",
      message: [
        "BT1-001 亚古兽 无限制 → 禁止",
        "BT1-084 オメガモン 禁止 → 限 1 张",
        "XX-1 限 2 张 → 无限制",
        "BT1-001 亚古兽 + BT1-084 オメガモン 禁止同组",
        "BT1-001 亚古兽 + BT1-084 オメガモン 解除禁止同组",
      ].join("\n"),
    });
    fs.rmSync(data, { recursive: true, force: true });
  }, 30_000);

  /**
   * Whose missing cards, from real databases: an administrator's starred decks
   * and nobody else's, and not a quote left behind by a shop that no longer
   * lists the card.
   */
  it("pushes a price drop once, for the operator's starred decks only", async () => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), "cdb-ntfy-drop-"));
    const cardsDb = path.join(data, "cards.db");
    const userDb = path.join(data, "user.db");
    seedDigimonDb(cardsDb);
    seedUserDb(userDb);
    const db = new Database(cardsDb);
    db.prepare("ATTACH DATABASE ? AS user").run(userDb);
    db.exec(`
      ALTER TABLE user.users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE user.decks ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
      INSERT INTO user.users (id, email, password_hash, display_name) VALUES
        ('op', 'Op@Test.local', 'x', 'op'), ('friend', 'f@test.local', 'x', 'f');
      INSERT INTO user.decks (id, name, user_id, pinned) VALUES
        ('mine', 'a', 'op', 1), ('shelf', 'b', 'op', 0), ('theirs', 'c', 'friend', 1);
      INSERT INTO user.deck_cards (deck_id, card_id, quantity, purchased) VALUES
        ('mine', 'BT1-084', 4, 1), ('mine', 'BT1-010', 4, 4),
        ('shelf', 'BT1-005', 4, 0), ('theirs', 'BT1-001', 4, 0);
      DELETE FROM external_prices;
      DELETE FROM price_history;
      INSERT INTO external_prices (source, card_id, variant_type, price_yen, in_stock, fetched_at)
      VALUES
        ('pao', 'BT1-084', 'base', 300, 1, CURRENT_TIMESTAMP),
        ('cardrush', 'BT1-084', 'base', 100, 1, datetime('now', '-9 days')),
        ('pao', 'BT1-005', 'base', 300, 1, CURRENT_TIMESTAMP),
        ('pao', 'BT1-010', 'base', 300, 1, CURRENT_TIMESTAMP),
        ('pao', 'BT1-001', 'base', 300, 1, CURRENT_TIMESTAMP);
      INSERT INTO price_history (source, card_id, variant_type, day, price_yen, in_stock)
        SELECT 'pao', card_id, 'base', date('now', '-3 days'), 900, 1
          FROM external_prices WHERE source = 'pao';
    `);
    db.close();

    const env = {
      CDB_DIGIMON_DB: cardsDb,
      CDB_DIGIMON_USER_DB: userDb,
      CDB_ADMIN_EMAILS: "op@test.local",
    };
    const quietRun = ["ok", JSON.stringify({ total: 0 })];
    const first = await run(quietRun, env);
    expect(first.body).toMatchObject({
      title: "DCG Deck · 缺卡降价 1 种",
    });
    // No address saved on the settings page, so there is nothing to open.
    expect(first.body).not.toHaveProperty("click");
    const message = (first.body as { message: string }).message;
    expect(message).toMatch(/^BT1-084 .* ¥900 → ¥300 · PAO$/);

    // The same prices the next night: the reference moved with the push.
    const refs = path.join(dir!, "price-watch.json");
    expect(JSON.parse(fs.readFileSync(refs, "utf8"))).toEqual({ "BT1-084": 300 });
    fs.rmSync(data, { recursive: true, force: true });
  }, 30_000);

  it("links to the address saved on the settings page", async () => {
    const { body } = await run(FAILED, {}, {
      siteUrl: "https://deck.example.com",
    });
    expect(body).toMatchObject({
      click: "https://deck.example.com/digimon/admin",
    });
    expect(
      (await run(FAILED, {}, { siteUrl: "" })).body,
    ).not.toHaveProperty("click");
  }, 30_000);
});
