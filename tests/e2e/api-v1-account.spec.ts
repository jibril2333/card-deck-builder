/** `/accounts`, `/account` and `/admin`, on accounts of their own. */

import { expect, test } from "@playwright/test";
import bcrypt from "bcryptjs";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { client, expectContract } from "./fixtures/api-client";

const PASSWORD = "first-password";
const dir = () => fs.readFileSync("tests/e2e/.datadir", "utf8").trim();

function users<T>(work: (db: Database.Database) => T): T {
  const db = new Database(path.join(dir(), "digimon-user.db"));
  try {
    return work(db);
  } finally {
    db.close();
  }
}

function account(name: string, { admin = false } = {}) {
  const email = `${name}-${Date.now()}@test.local`;
  users((db) => {
    db.prepare(
      `INSERT INTO users (id, email, password_hash, display_name) VALUES (?, ?, ?, ?)`,
    ).run(email, email, bcrypt.hashSync(PASSWORD, 4), name);
    if (admin) {
      db.prepare(`UPDATE users SET is_admin = 1 WHERE id = ?`).run(email);
    }
  });
  return { email, password: PASSWORD };
}

/** The settings files other specs expect to find as they left them. */
const FILES = [
  "ntfy.json",
  "backup.json",
  "refresh-schedule.json",
  "refresh-request",
];
let kept = new Map<string, Buffer>();
test.beforeEach(() => {
  kept = new Map(
    FILES.map((f) => path.join(dir(), f))
      .filter((f) => fs.existsSync(f))
      .map((f) => [f, fs.readFileSync(f)]),
  );
});
test.afterEach(() => {
  for (const f of FILES.map((name) => path.join(dir(), name))) {
    const was = kept.get(f);
    if (was) fs.writeFileSync(f, was);
    else fs.rmSync(f, { force: true });
  }
});

test("an invite makes one account", async ({ request }) => {
  const invite = `INV-${Date.now()}`;
  users((db) =>
    db.prepare(`INSERT INTO invites (code) VALUES (?)`).run(invite),
  );
  const register = (data: object) =>
    request.post("/api/v1/accounts?lang=ja", { data });
  const email = `invited-${Date.now()}@test.local`;
  const form = { email, password: PASSWORD, display_name: "新人", invite };

  const short = await register({ ...form, password: "short" });
  expect(short.status()).toBe(400);
  expect((await short.json()).error.code).toBe("INVALID_INPUT");
  expect((await register({ ...form, invite: "none" })).status()).toBe(400);

  const made = await register(form);
  expect(made.status()).toBe(201);
  const body = await made.json();
  expectContract("LoginResult", body);
  expect(body.account.display_name).toBe("新人");
  const me = await request.get("/api/v1/session", {
    headers: { Authorization: `Bearer ${body.token}` },
  });
  expect(me.status()).toBe(200);

  const again = await register({ ...form, email: `x-${email}` });
  expect(again.status()).toBe(400);
});

test("changing the password signs the other sessions out", async ({
  request,
}) => {
  const who = account("change-api");
  const here = await client(request, who);
  const elsewhere = await client(request, who);
  const next = "second-password";

  const wrong = await here.put("/account/password", {
    current: "not-it-at-all",
    next,
  });
  expect(wrong.status).toBe(401);
  expect(wrong.body.error.code).toBe("INVALID_CREDENTIALS");
  const short = await here.put("/account/password", {
    current: PASSWORD,
    next: "short",
  });
  expect(short.status).toBe(400);

  expect(
    (await here.put("/account/password", { current: PASSWORD, next })).status,
  ).toBe(204);
  expect((await here.get("/session")).status).toBe(200);
  expect((await elsewhere.get("/session")).status).toBe(401);
  await client(request, { email: who.email, password: next });
});

test("the account lists its passkeys and removes one", async ({ request }) => {
  const mine = account("passkeys");
  const other = account("passkeys-other");
  const add = (id: string, user: string, label: string) =>
    users((db) =>
      db
        .prepare(
          `INSERT INTO webauthn_credentials
             (id, user_id, credential_id, public_key, counter, label)
           VALUES (?, ?, ?, ?, 0, ?)`,
        )
        .run(id, user, id, Buffer.from("k"), label),
    );
  const stamp = Date.now();
  add(`mine-${stamp}`, mine.email, "iPhone");
  add(`other-${stamp}`, other.email, "");

  const api = await client(request, mine);
  const { body } = await api.get("/account");
  expectContract("AccountInfo", body);
  expect(body).toMatchObject({
    is_admin: false,
    data: { decks: 0, cards: 0, pools: 0, collection: 0, prices: 0 },
  });
  expect(body.passkeys).toHaveLength(1);
  expect(body.passkeys[0]).toMatchObject({ label: "iPhone" });

  const remove = (id: string) => api.delete(`/account/passkeys/${id}`);
  expect((await remove(`other-${stamp}`)).status).toBe(404);
  expect((await remove(`mine-${stamp}`)).status).toBe(204);
  expect((await api.get("/account")).body.passkeys).toEqual([]);
});

test("an exported file goes back in", async ({ request }) => {
  const api = await client(request, account("mover"));
  const made = await api.post("/decks/import", {
    client_request_id: crypto.randomUUID(),
    name: "搬家",
    text: "4 BT1-001",
  });
  const file = await api.get("/account/export");
  expect(JSON.stringify(file.body)).not.toContain("password_hash");
  expect(file.body.decks).toHaveLength(1);

  await api.delete(`/decks/${made.body.deck.id}`);
  const { status, body } = await api.post("/account/import", file.body);
  expect(status).toBe(200);
  expectContract("ImportReport", body);
  expect(body).toMatchObject({ decks_created: 1, decks_updated: 0, cards: 1 });
  expect((await api.get(`/decks/${made.body.deck.id}`)).status).toBe(200);

  // Replacing empties the account first.
  await api.post("/account/import?replace=1", { ...file.body, decks: [] });
  expect((await api.get(`/decks/${made.body.deck.id}`)).status).toBe(404);

  expect((await api.post("/account/import", { decks: [] })).status).toBe(400);
  expect(
    (await api.post("/account/import", { ...file.body, version: 99 })).status,
  ).toBe(400);
});

const ADMIN_READS = {
  "/admin/refresh": "RefreshStatus",
  "/admin/schedule": "RefreshScheduleView",
  "/admin/changes": "RefreshRuns",
  "/admin/ntfy": "NtfySettings",
  "/admin/backup": "BackupSettings",
};

test("maintenance is the administrators'", async ({ request }) => {
  const someone = await client(request, account("not-admin"));
  const admin = await client(request, account("admin", { admin: true }));
  expect((await admin.get("/account")).body.is_admin).toBe(true);
  for (const [path, schema] of Object.entries(ADMIN_READS)) {
    expect((await someone.get(path)).status, path).toBe(403);
    const { status, body } = await admin.get(path);
    expect(status, path).toBe(200);
    expectContract(schema, body);
  }
  for (const path of ["/admin/refresh", "/admin/ntfy/test"]) {
    expect((await someone.post(path, {})).status, path).toBe(403);
  }
  for (const path of [
    "/admin/schedule",
    "/admin/ntfy",
    "/admin/ntfy/app",
    "/admin/backup",
  ]) {
    expect((await someone.put(path, {})).status, path).toBe(403);
  }
});

test("a refresh is asked for once", async ({ request }) => {
  const api = await client(request, account("refresher", { admin: true }));
  const asked = await api.post("/admin/refresh", {
    stages: ["cards", "no-such-stage"],
  });
  expect(asked.status).toBe(202);
  expect(asked.body).toMatchObject({ state: "running", running: true });
  expect(fs.readFileSync(path.join(dir(), "refresh-request"), "utf8")).toBe(
    "cards",
  );
  const again = await api.post("/admin/refresh", { stages: [] });
  expect(again.status).toBe(409);
  expect(again.body.error.code).toBe("REFRESH_IN_PROGRESS");
});

test("the schedule and the changes read as the panels do", async ({
  request,
}) => {
  const api = await client(request, account("scheduler", { admin: true }));
  const { schedule } = (await api.get("/admin/schedule")).body;
  const saved = await api.put("/admin/schedule", {
    ...schedule,
    frequency: "daily",
    hour: 99,
    stages: ["prices"],
  });
  expect(saved.body.schedule).toMatchObject({
    frequency: "daily",
    hour: 23,
    stages: ["prices"],
  });

  const runs = (await api.get("/admin/changes?lang=ja")).body.items;
  expect(runs[0].total).toBe(3);
  expect(
    runs[0].counts.some((c: { banlist: boolean }) => c.banlist),
  ).toBe(true);
  const run = await api.get(
    `/admin/changes/${encodeURIComponent(runs[0].run_at)}`,
  );
  expectContract("RefreshChanges", run.body);
  expect(run.body.items).toHaveLength(3);
  expect(run.body.items[0]).toMatchObject({ code: "BT1-086", banlist: true });
});

test("a saved secret never comes back, and is kept", async ({ request }) => {
  const api = await client(request, account("secrets", { admin: true }));
  const token = "tk_api_secret_value";
  const ntfy = {
    enabled: true,
    url: "https://ntfy.e2e.test",
    topic: "dcg",
    price_drops: false,
    price_drop_min: 30,
    site_url: "https://deck.example.com",
  };
  const first = await api.put("/admin/ntfy", { ...ntfy, token });
  expect(first.status).toBe(200);
  expectContract("NtfySettings", first.body);
  const second = await api.put("/admin/ntfy", { ...ntfy, topic: "other" });
  expect(second.body).toMatchObject({
    topic: "other",
    token_set: true,
    ready: true,
    price_drops: false,
    price_drop_min: 30,
  });
  expect(
    (await api.put("/admin/ntfy", { ...ntfy, site_url: "http://a b" })).status,
  ).toBe(400);

  // The app's own word survives a change of the settings, and the other way
  // round.
  const until = "2030-01-02T03:04:05.000Z";
  const app = await api.put("/admin/ntfy/app", { opens_until: until });
  expect(app.status).toBe(204);
  await api.put("/admin/ntfy", { ...ntfy, topic: "third" });
  const file = JSON.parse(
    fs.readFileSync(path.join(dir(), "ntfy.json"), "utf8"),
  );
  expect(file).toMatchObject({ appUntil: until, topic: "third", token });
  expect(
    (await api.put("/admin/ntfy/app", { opens_until: "soon" })).status,
  ).toBe(400);

  const secret = "r2_api_secret_value";
  const r2 = {
    enabled: false,
    endpoint: "https://acc.r2.cloudflarestorage.com",
    bucket: "b",
    prefix: "p",
    access_key_id: "AK",
  };
  await api.put("/admin/backup", { ...r2, secret_access_key: secret });
  const kept = await api.put("/admin/backup", { ...r2, bucket: "c" });
  expectContract("BackupSettings", kept.body);
  expect(kept.body.r2).toMatchObject({ bucket: "c", secret_set: true });

  for (const path of ["/admin/ntfy", "/admin/backup"]) {
    const text = JSON.stringify((await api.get(path)).body);
    expect(text).not.toContain(token);
    expect(text).not.toContain(secret);
  }
  const onDisk = (f: string) => fs.readFileSync(path.join(dir(), f), "utf8");
  expect(onDisk("ntfy.json")).toContain(token);
  expect(onDisk("backup.json")).toContain(secret);
});
