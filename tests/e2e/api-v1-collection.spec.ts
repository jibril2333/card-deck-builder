/**
 * What `/api/v1` keeps about the cards themselves: copies owned per printing,
 * the pools decks share, and what the 主力卡组 still need.
 *
 * `api-v1-pool.spec.ts` has the rules of a pool's held counts; this has the
 * pool as a thing of its own.
 */

import { expect, test } from "@playwright/test";
import { client, expectContract } from "./fixtures/api-client";

type Api = Awaited<ReturnType<typeof client>>;

/** A deck of these cards, by the text the website imports. */
async function deck(api: Api, name: string, text: string): Promise<string> {
  const made = await api.post("/decks/import", {
    client_request_id: crypto.randomUUID(),
    name,
    text,
  });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.deck.id;
}

test("copies are counted per printing, and the shelf adds them up", async ({
  request,
}) => {
  const api = await client(request);
  const url = "/cards/BT1-084/collection";
  const before = await api.get(url);
  expect(before.status).toBe(200);
  expectContract("CardShelf", before.body);
  expect(before.body.total).toBe(0);
  const [base, ...others] = before.body.printings;
  expect(base.variant).toBe("");

  const empty = (await api.get("/collection?owned=yes")).body;
  expect(empty).toMatchObject({
    items: [],
    total: 0,
    summary: { kinds: 0, copies: 0 },
  });

  const three = await api.put(url, { variant: "", quantity: 3 });
  expect(three.body.total).toBe(3);
  // Setting the same count again changes nothing.
  expect((await api.put(url, { variant: "", quantity: 3 })).body).toEqual(
    three.body,
  );
  for (const { variant } of others) {
    await api.put(url, { variant, quantity: 1 });
  }

  const shelf = (await api.get("/collection?owned=yes")).body;
  expectContract("ShelfPage", shelf);
  expect(shelf.summary).toEqual({
    kinds: 1 + others.length,
    copies: 3 + others.length,
  });
  expect(
    shelf.items.find((i: { variant: string }) => i.variant === ""),
  ).toMatchObject({ card: { id: "BT1-084" }, quantity: 3 });

  // The list has every card, and the search's filters.
  const found = (await api.get("/collection?q=BT1-0&rarity=SR")).body;
  expect(found.items[0].card.code).toBe("BT1-084");
  expect((await api.get("/collection")).body.total).toBeGreaterThan(5);

  for (const { variant } of before.body.printings) {
    await api.put(url, { variant, quantity: 0 });
  }
  expect((await api.get(url)).body).toEqual(before.body);

  const refused = [
    { variant: "", quantity: -1 },
    { variant: "", quantity: 1.5 },
    { variant: "_P99", quantity: 1 },
    { quantity: 1 },
  ];
  for (const body of refused) {
    expect((await api.put(url, body)).status, JSON.stringify(body)).toBe(400);
  }
  expect((await api.get("/cards/NO-1/collection")).status).toBe(404);
});

test("a change counted offline is applied once, on the count as it is", async ({
  request,
}) => {
  const api = await client(request);
  const url = "/cards/BT1-084/collection";
  const move = (delta: unknown, id: unknown = crypto.randomUUID()) =>
    api.put(url, { variant: "", delta, client_request_id: id });

  await api.put(url, { variant: "", quantity: 2 });
  const id = crypto.randomUUID();
  const moved = await move(3, id);
  expect(moved.status).toBe(200);
  expectContract("CardShelf", moved.body);
  expect(moved.body.total).toBe(5);
  // The same change again, as after a lost response.
  expect((await move(3, id)).body.total).toBe(5);
  expect((await move(3, id.toUpperCase())).body.total).toBe(5);
  expect((await move(-1)).body.total).toBe(4);
  expect((await move(-9)).body.total).toBe(0);
  for (const delta of [0, 1.5, 1000, "1"]) {
    expect((await move(delta)).status, `${delta}`).toBe(400);
  }
  expect((await move(1, "again")).status).toBe(400);
  expect((await api.put(url, { variant: "", delta: 1 })).status).toBe(400);
  const both = {
    variant: "",
    quantity: 1,
    delta: 1,
    client_request_id: crypto.randomUUID(),
  };
  expect((await api.put(url, both)).status).toBe(400);
  expect((await api.get(url)).body.total).toBe(0);

  const id1 = await deck(api, "离线", "4 BT1-084");
  const card = `/decks/${id1}/cards/BT1-084`;
  const held = (r: { body: { cards: { purchased: number }[] } }) =>
    r.body.cards[0].purchased;
  const buy = (delta: unknown, id: string) =>
    api.put(card, { purchased_delta: delta, client_request_id: id });
  const first = crypto.randomUUID();
  const bought = await buy(3, first);
  expect(bought.status, JSON.stringify(bought.body)).toBe(200);
  expectContract("DeckDetail", bought.body);
  expect(held(bought)).toBe(3);
  expect(held(await buy(3, first))).toBe(3);
  expect(held(await buy(-1, crypto.randomUUID()))).toBe(2);
  expect((await buy(0, crypto.randomUUID())).status).toBe(400);
  expect((await buy(100, crypto.randomUUID())).status).toBe(400);
  // Without an id it is a change to the version it names, one copy at a time.
  expect((await api.put(card, { purchased_delta: 1 })).status).toBe(428);

  // A refused change is not counted as sent.
  const { revision } = (await api.get(`/decks/${id1}`)).body;
  await api.patch(`/decks/${id1}`, {
    expected_revision: revision,
    locked: true,
  });
  const later = crypto.randomUUID();
  expect((await buy(1, later)).status).toBe(423);
  const locked = (await api.get(`/decks/${id1}`)).body.revision;
  await api.patch(`/decks/${id1}`, {
    expected_revision: locked,
    locked: false,
  });
  expect(held(await buy(1, later))).toBe(3);
  await api.delete(`/decks/${id1}`);
});

test("cards are read several at a time, as each is on its own", async ({
  request,
}) => {
  const api = await client(request);
  const { status, body } = await api.get(
    "/cards/details?id=BT1-084&id=NO-1&id=BT1-001&id=BT1-084&lang=ja",
  );
  expect(status).toBe(200);
  expectContract("CardDetails", body);
  expect(
    body.items.map(
      (i: { detail: { card: { id: string } } }) => i.detail.card.id,
    ),
  ).toEqual(["BT1-084", "BT1-001"]);
  expect(body.items[0]).toEqual({
    detail: (await api.get("/cards/BT1-084?lang=ja")).body,
    prices: (await api.get("/cards/BT1-084/prices")).body,
    collection: (await api.get("/cards/BT1-084/collection")).body,
  });
  expect((await api.get("/cards/details")).status).toBe(400);
  const many = Array.from({ length: 51 }, (_, i) => `id=X-${i}`).join("&");
  expect((await api.get(`/cards/details?${many}`)).status).toBe(400);
  expect((await request.get("/api/v1/cards/details?id=X")).status()).toBe(401);
});

test("a pool is made, filled, counted, renamed and deleted", async ({
  request,
}) => {
  const api = await client(request);
  const small = await deck(api, "池甲", "4 BT1-001\n2 BT1-084");
  const large = await deck(api, "池乙", "4 BT1-084\n1 BT1-009");
  const body = {
    client_request_id: crypto.randomUUID(),
    name: "对战用",
    deck_ids: [small, large],
  };

  const made = await api.post("/pools", body);
  expect(made.status).toBe(201);
  expectContract("PoolDetail", made.body);
  expect(made.body.totals).toEqual({
    need: 9,
    separate: 11,
    saved: 2,
    missing: 9,
  });
  const row = (b: { cards: { card: { code: string } }[] }) =>
    b.cards.find((c) => c.card.code === "BT1-084");
  // The one both decks run comes first.
  expect(made.body.cards[0]).toEqual(row(made.body));
  expect(row(made.body)).toMatchObject({ need: 4, separate: 6, owned: 0 });

  const again = await api.post("/pools", body);
  expect(again.status).toBe(200);
  expect(again.body).toEqual(made.body);

  const url = `/pools/${body.client_request_id}`;
  const held = await api.put(`${url}/cards/BT1-084`, { owned: 3 });
  expect(row(held.body)).toMatchObject({ owned: 3, missing: 1 });
  // Each deck has them, as many as it runs.
  const purchased = async (id: string) =>
    (await api.get(`/decks/${id}`)).body.cards.find(
      (c: { card: { code: string } }) => c.card.code === "BT1-084",
    ).purchased;
  expect([await purchased(small), await purchased(large)]).toEqual([2, 3]);
  const capped = await api.put(`${url}/cards/BT1-084`, { owned: 40 });
  expect(row(capped.body)).toMatchObject({ owned: 4, missing: 0 });

  const renamed = await api.patch(url, { name: "比赛用", deck_ids: [large] });
  expect(renamed.body.pool).toMatchObject({
    name: "比赛用",
    decks: [{ id: large, name: "池乙" }],
  });
  const list = await api.get("/pools");
  expectContract("PoolList", list.body);
  expect(list.body.items).toEqual([renamed.body.pool]);

  expect((await api.put(`${url}/cards/BT1-001`, { owned: 1 })).status).toBe(
    404,
  );
  expect((await api.put(`${url}/cards/BT1-084`, { owned: -1 })).status).toBe(
    400,
  );
  for (const bad of [{}, { name: " " }, { deck_ids: ["nope"] }]) {
    expect((await api.patch(url, bad)).status, JSON.stringify(bad)).toBe(400);
  }

  // From the deck's side: it is in one pool at a time, or in none.
  const other = {
    client_request_id: crypto.randomUUID(),
    name: "练习用",
    deck_ids: [small],
  };
  await api.post("/pools", other);
  const members = async () =>
    Object.fromEntries(
      (await api.get("/pools")).body.items.map(
        (p: { id: string; decks: { id: string }[] }) => [
          p.id,
          p.decks.map((d) => d.id),
        ],
      ),
    );
  const [ours, theirs] = [body.client_request_id, other.client_request_id];
  const moved = await api.patch(`/decks/${large}`, { pool_id: theirs });
  expect(moved.status).toBe(200);
  expectContract("DeckDetail", moved.body);
  expect(moved.body.cards[0].shared).toBe(true);
  expect(
    moved.body.cards.find(
      (c: { card: { code: string } }) => c.card.code === "BT1-009",
    ).sets,
  ).toEqual(["BT-01: E2E", "ST-01: E2E"]);
  const both = await members();
  expect(both[ours]).toEqual([]);
  expect(both[theirs].sort()).toEqual([small, large].sort());
  const left = await api.patch(`/decks/${large}`, { pool_id: null });
  expect(left.body.cards[0].shared).toBe(false);
  expect((await members())[theirs]).toEqual([small]);
  for (const [pool_id, status] of [
    [crypto.randomUUID(), 404],
    [7, 400],
  ] as const) {
    expect((await api.patch(`/decks/${large}`, { pool_id })).status).toBe(
      status,
    );
  }
  expect((await api.delete(`/pools/${theirs}`)).status).toBe(204);

  expect((await api.delete(url)).status).toBe(204);
  expect((await api.get(url)).status).toBe(404);
  // The decks stay, with what they had.
  expect(await purchased(large)).toBe(4);
  for (const id of [small, large]) await api.delete(`/decks/${id}`);
});

test("missing cards are listed for each starred deck", async ({ request }) => {
  const api = await client(request);
  const starred = await deck(api, "主力", "4 BT1-001\n2 BT1-084");
  const other = await deck(api, "其他", "4 BT1-009");
  await api.patch(`/decks/${starred}`, { pinned: true });
  const detail = (await api.get(`/decks/${starred}`)).body;
  const held = await api.put(`/decks/${starred}/cards/BT1-001`, {
    expected_revision: detail.revision,
    purchased: 4,
  });
  expect(held.status).toBe(200);

  const { body } = await api.get("/decks/missing");
  expectContract("MissingCards", body);
  expect(body.items.map((d: { deck_id: string }) => d.deck_id)).toEqual([
    starred,
  ]);
  expect(body.items[0].cards).toMatchObject([
    { card: { code: "BT1-084" }, missing: 2, price_yen: 180 },
  ]);
  for (const id of [starred, other]) await api.delete(`/decks/${id}`);
});

test("a pool and a shelf are their owner's alone", async ({ request }) => {
  for (const path of ["/pools", "/collection", "/decks/missing"]) {
    expect((await request.get(`/api/v1${path}`)).status(), path).toBe(401);
  }
  const api = await client(request);
  expect((await api.get(`/pools/${crypto.randomUUID()}`)).status).toBe(404);
});
