/**
 * What `/api/v1` says about cards beyond a plain search: the filters and
 * their vocabulary, the cards added lately, and prices.
 */

import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { expect, test } from "@playwright/test";
import { client, expectContract } from "./fixtures/api-client";

const codes = (body: { items: { code: string }[] }) =>
  body.items.map((c) => c.code);

test("the search takes the website's filters and orders", async ({
  request,
}) => {
  const api = await client(request);
  const search = async (query: string) =>
    codes((await api.get(`/cards?page_size=100&${query}`)).body);

  expect(await search("q=BT1-0&rarity=SR&rarity=R&sort=-dp")).toEqual([
    "BT1-084",
    "BT1-021",
    // Cards without DP come last.
    "BT1-085",
    "BT1-086",
  ]);
  expect(await search("q=BT1-0&play_cost_min=2&play_cost_max=6&sort=code"))
    .toEqual(expect.arrayContaining(["BT1-009", "BT1-021"]));
  expect(await search("q=BT1-0&play_cost_min=7&dp_min=9000")).toEqual([
    "BT1-084",
  ]);
  expect(await search("q=BT1-0&level_min=5&sort=level")).toEqual([
    "BT1-021",
    "BT1-084",
  ]);
  // One level, as the first version of the app asks for it.
  expect(await search("q=BT1-0&level=5")).toEqual(["BT1-021"]);
  expect(await search("set=NO%20SUCH%20PRODUCT")).toEqual([]);

  for (const bad of ["sort=price", "owned=1", "has_security=yes", "dp_min=x"]) {
    const refused = await api.get(`/cards?${bad}`);
    expect(refused.status, bad).toBe(400);
    expect(refused.body.error.code, bad).toBe("INVALID_INPUT");
  }
});

test("types and products are unions, and a product's name can hold a comma", async ({
  request,
}) => {
  const DIR = fs.readFileSync("tests/e2e/.datadir", "utf8").trim();
  const db = new Database(path.join(DIR, "digimon.db"));
  const products = { "BT1-084": "Start, Deck", "BT1-021": "Other" };
  try {
    const put = db.prepare(`UPDATE cards SET set_names = ? WHERE code = ?`);
    for (const [code, name] of Object.entries(products)) put.run(name, code);

    const api = await client(request);
    const search = async (query: string) =>
      codes((await api.get(`/cards?q=BT1-0&sort=code&${query}`)).body);
    expect(await search("set=Start%2C%20Deck")).toEqual(["BT1-084"]);
    expect(await search("set=Start%2C%20Deck&set=Other")).toEqual([
      "BT1-021",
      "BT1-084",
    ]);
    const only = {
      Tamer: await search("type=Tamer"),
      Option: await search("type=Option"),
    };
    expect(only.Tamer.length).toBeGreaterThan(0);
    expect(only.Option.length).toBeGreaterThan(0);
    expect(await search("type=Tamer&type=Option")).toEqual(
      [...only.Tamer, ...only.Option].sort(),
    );
  } finally {
    db.exec(`UPDATE cards SET set_names = NULL WHERE set_names IN ('Start, Deck', 'Other')`);
    db.close();
  }
});

test("what is found comes with its price and how much of it there is", async ({
  request,
}) => {
  const api = await client(request);
  const find = async () => (await api.get("/cards?q=BT1-084")).body;
  const page = await find();
  expectContract("CardPage", page);
  expect(page.items[0]).toMatchObject({
    code: "BT1-084",
    market: { price_yen: 300, in_stock: true },
    collected: 0,
  });

  const shelf = "/cards/BT1-084/collection";
  await api.put(shelf, { variant: "", quantity: 2 });
  expect((await find()).items[0].collected).toBe(2);
  await api.put(shelf, { variant: "", quantity: 0 });
});

test("a search can list every printing on its own", async ({ request }) => {
  const DIR = fs.readFileSync("tests/e2e/.datadir", "utf8").trim();
  const db = new Database(path.join(DIR, "digimon.db"));
  try {
    const put = db.prepare(
      `INSERT INTO card_images (code, lang, variant, image_url)
       VALUES ('BT1-084', 'ja', ?, ?)`,
    );
    for (const v of ["", "_P1"]) put.run(v, `https://example.com/${v}.png`);

    const api = await client(request);
    const list = async (query: string) =>
      (await api.get(`/cards/printings?q=BT1-08&sort=code&${query}`)).body;
    const all = await list("");
    expectContract("PrintingPage", all);
    const found = all.items.filter(
      (i: { card: { code: string } }) => i.card.code === "BT1-084",
    );
    expect(found.map((i: { variant: string }) => i.variant)).toEqual([
      "",
      "_P1",
    ]);
    expect(found[1].image_url).toBe("https://example.com/_P1.png");
    // The base printing is the picture the plain search shows.
    expect(found[0].image_url).toBe(found[0].card.image_url);
    // One more than the cards, for the one more printing.
    const cards = (await api.get("/cards?q=BT1-08")).body;
    const card = cards.items.find(
      (i: { code: string }) => i.code === "BT1-084",
    );
    expect(card.variant_count).toBe(2);
    expect(all.total).toBe(cards.total + 1);

    // Owning one printing is not owning the other.
    const shelf = "/cards/BT1-084/collection";
    await api.put(shelf, { variant: "_P1", quantity: 1 });
    const owned = await list("owned=yes");
    expect(owned.items.map((i: { variant: string }) => i.variant)).toEqual([
      "_P1",
    ]);
    await api.put(shelf, { variant: "_P1", quantity: 0 });
  } finally {
    db.exec(`DELETE FROM card_images WHERE code = 'BT1-084'`);
    db.close();
  }
});

test("the filters' values come with their names", async ({ request }) => {
  const api = await client(request);
  const { status, body } = await api.get("/cards/filters");
  expect(status).toBe(200);
  expectContract("CardFilters", body);
  const rarities = body.rarities.map((r: { value: string }) => r.value);
  // By how hard they are to pull, not by the alphabet.
  expect(rarities.indexOf("U")).toBeLessThan(rarities.indexOf("SR"));
  expect(body.levels).toEqual([...body.levels].sort((a, b) => a - b));
});

test("new cards come latest day first, with whole days counted", async ({
  request,
}) => {
  const api = await client(request);
  const first = await api.get("/cards/new?page_size=1");
  expectContract("NewCardPage", first.body);
  expect(first.body).toMatchObject({
    total: 3,
    has_more: true,
    days: [
      { day: "2026-03-05", total: 2 },
      { day: "2026-03-02", total: 1 },
    ],
  });
  expect(first.body.items[0]).toMatchObject({
    added_on: "2026-03-05",
    card: { code: "ZZ3-001" },
  });
  const last = await api.get("/cards/new?page_size=1&page=3");
  expect(last.body.has_more).toBe(false);
  expect(last.body.items[0].card.code).toBe("ZZ3-003");
});

test("packs not out yet come soonest first, with their known cards", async ({
  request,
}) => {
  const api = await client(request);
  const { status, body } = await api.get("/sets/upcoming?lang=zh");
  expect(status).toBe(200);
  expectContract("UpcomingSetList", body);
  expect(body.items).toMatchObject([
    {
      code: "BT-01",
      name: "NEW EVOLUTION",
      release_date: "2099-01-23",
      price_yen: 240,
      card_count: 1,
      set_names: ["BT-01: E2E"],
    },
    // Without an English title the Japanese one stands in.
    { code: "ST-99", name: "アドバンスデッキ テスト", card_count: 0, set_names: [] },
    // Only a month: after the dated ones in it.
    { code: "ST-98", release_date: "2099-03", price_yen: null },
  ]);

  const found = await api.get(
    `/cards?set=${encodeURIComponent(body.items[0].set_names[0])}`,
  );
  expect(codes(found.body)).toEqual(["BT1-009"]);

  const ja = await api.get("/sets/upcoming?lang=ja");
  expect(ja.body.items[0].name).toBe("ブースターパック NEW EVOLUTION");
});

test("every pack by release date, and its cards by its code", async ({
  request,
}) => {
  const api = await client(request);
  const { status, body } = await api.get("/sets/releases?lang=zh");
  expect(status).toBe(200);
  expectContract("ReleaseList", body);
  expect(body.items).toMatchObject([
    { code: "BT-01", label: "BT-01", upcoming: true, card_count: 1 },
    { code: "ST-99", upcoming: true, card_count: 0 },
    { code: "ST-98", upcoming: true },
    { code: "ZZ-04", upcoming: false, release_date: "2020-02" },
    { code: "ZZ-03", upcoming: false, card_count: 2 },
    {
      code: "test-binder-set",
      label: "PB",
      name: "テストバインダーセット",
      card_count: 1,
    },
    { code: "test-gp-set", label: "", card_count: 2 },
  ]);

  const one = await api.get("/cards?pack=ZZ-03&sort=code");
  expect(codes(one.body)).toEqual(["BT1-009", "ZZ3-001"]);
  const both = await api.get("/cards?pack=ZZ-04&pack=BT-01");
  expect(codes(both.body)).toEqual(["BT1-009"]);
  const printings = await api.get("/cards/printings?pack=BT-01");
  expect(printings.body.items[0].card.code).toBe("BT1-009");
});

test("a card's prices: quotes, trend, and the reader's own", async ({
  request,
}) => {
  const api = await client(request);
  const url = "/cards/BT1-084/prices";
  const { status, body } = await api.get(url);
  expect(status).toBe(200);
  expectContract("CardPrices", body);

  expect(body.expected_price_yen).toBeNull();
  expect(body.quotes).toContainEqual({
    shop: "pao",
    kind: "base",
    illustrator: null,
    price_yen: 180,
    in_stock: true,
  });
  const base = body.trends.find((t: { kind: string }) => t.kind === "base");
  const pao = base.lines.find((l: { shop: string }) => l.shop === "pao");
  expect(
    pao.segments.map((s: { price_yen: number; in_stock: boolean }) => [
      s.price_yen,
      s.in_stock,
    ]),
  ).toEqual([
    [250, true],
    [250, false],
    [180, true],
  ]);
  expect(pao.segments[0].to).toBe(pao.segments[1].from);
  expect(pao.segments.at(-1).to).toBe(base.to);

  const set = await api.patch(url, { expected_price_yen: 12.5 });
  expect(set.body.expected_price_yen).toBe(12.5);
  for (const wrong of [-1, "12", undefined]) {
    const refused = await api.patch(url, { expected_price_yen: wrong });
    expect(refused.status).toBe(400);
  }
  const cleared = await api.patch(url, { expected_price_yen: null });
  expect(cleared.body.expected_price_yen).toBeNull();

  expect((await api.get("/cards/nope/prices")).status).toBe(404);
});
