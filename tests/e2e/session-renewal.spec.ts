/**
 * A visit starts the session's 30 days over, in the browser's cookie and in the
 * server's row alike: the one that is left behind is the one that signs the
 * user out.
 */
import { expect, test, type BrowserContext } from "@playwright/test";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const DAY = 24 * 60 * 60 * 1000;
const COOKIE = "cdb_session";

function withDb<T>(query: (db: Database.Database) => T): T {
  const dir = fs.readFileSync("tests/e2e/.datadir", "utf8").trim();
  const db = new Database(path.join(dir, "digimon-user.db"));
  try {
    return query(db);
  } finally {
    db.close();
  }
}

/** A browser whose cookie has a day to go, on a session with `left` to go. */
async function signedIn(context: BrowserContext, baseURL: string, left: number) {
  const id = `renewal-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  withDb((db) => {
    db.prepare(
      `INSERT INTO users (id, email, password_hash, display_name) VALUES (?, ?, 'x', 'Renewal')`,
    ).run(id, `${id}@test.local`);
    db.prepare(
      `INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)`,
    ).run(id, id, new Date(Date.now() + left).toISOString());
  });
  await context.clearCookies();
  await context.addCookies([
    {
      name: COOKIE,
      value: id,
      url: baseURL,
      expires: Math.floor((Date.now() + DAY) / 1000),
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  return id;
}

const cookieDaysLeft = async (context: BrowserContext) => {
  const c = (await context.cookies()).find((x) => x.name === COOKIE);
  return c && (c.expires * 1000 - Date.now()) / DAY;
};

const rowDaysLeft = (id: string) => {
  const row = withDb((db) =>
    db.prepare(`SELECT expires_at FROM sessions WHERE id = ?`).get(id),
  ) as { expires_at: string } | undefined;
  return row && (new Date(row.expires_at).getTime() - Date.now()) / DAY;
};

test("opening a page renews the cookie and the session", async ({
  page,
  context,
  baseURL,
}) => {
  const id = await signedIn(context, baseURL!, DAY);
  await page.goto("/digimon/collection");
  await expect(page).toHaveURL(/\/digimon\/collection/);
  expect(await cookieDaysLeft(context)).toBeCloseTo(30, 1);
  expect(rowDaysLeft(id)).toBeCloseTo(30, 1);
});

test("a session that has ended is not brought back", async ({
  page,
  context,
  baseURL,
}) => {
  const id = await signedIn(context, baseURL!, -1000);
  await page.goto("/digimon/collection");
  await expect(page).toHaveURL(/\/login/);
  expect(rowDaysLeft(id)).toBeUndefined();
});

test("only opening a page sends the cookie", async ({ playwright, baseURL }) => {
  const api = await playwright.request.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  const sent = async (url: string, accept: string) =>
    (
      await api.get(url, { headers: { accept, cookie: `${COOKIE}=some-token` } })
    ).headers()["set-cookie"];

  const renewed = await sent("/digimon", "text/html,*/*;q=0.8");
  expect(renewed).toContain(`${COOKIE}=some-token`);
  expect(renewed).toMatch(/HttpOnly/i);
  expect(renewed).toMatch(/SameSite=lax/i);
  // What Next's own fetches send, prefetches included.
  expect(await sent("/digimon", "*/*")).toBeUndefined();
  expect(await sent("/api/health", "text/html")).toBeUndefined();
  expect(await sent("/api/card-image", "text/html")).toBeUndefined();
  await api.dispose();
});
