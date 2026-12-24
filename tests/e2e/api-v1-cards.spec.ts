/**
 * What `/api/v1` says about cards beyond a plain search: the filters and
 * their vocabulary, the cards added lately, and prices.
 */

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
