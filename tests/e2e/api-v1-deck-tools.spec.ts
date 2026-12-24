/** What a deck page offers beyond its cards: order, links, 调整备忘, rules. */

import { expect, test } from "@playwright/test";
import { client, expectContract } from "./fixtures/api-client";
import { JOGRESS_DECK, VERSION_DECK } from "./fixtures/seed";

type Deck = { id: string; owner: { is_me: boolean } };

test("decks keep the order they are put in", async ({ request }) => {
  const api = await client(request);
  const ids: string[] = [];
  for (const name of ["排序一", "排序二", "排序三"]) {
    const made = await api.post("/decks", {
      client_request_id: crypto.randomUUID(),
      name,
    });
    ids.push(made.body.deck.id);
  }
  const wanted = [ids[2], ids[0], ids[1]];
  const listed = (body: { items: Deck[] }) =>
    body.items.map((d) => d.id).filter((id) => ids.includes(id));

  // Someone else's deck in the list changes nothing about theirs.
  const { status, body } = await api.put("/decks/order", {
    deck_ids: [JOGRESS_DECK.id, ...wanted],
  });
  expect(status).toBe(200);
  expect(listed(body)).toEqual(wanted);
  expect(listed((await api.get("/decks")).body)).toEqual(wanted);

  expect((await api.put("/decks/order", { deck_ids: "x" })).status).toBe(400);
  for (const id of ids) await api.delete(`/decks/${id}`);
});

test("insights name the pairs, the newer cards and a link", async ({
  request,
}) => {
  const api = await client(request);
  const { body } = await api.get(`/decks/${JOGRESS_DECK.id}/insights`);
  expectContract("DeckInsights", body);
  // None of these cards searches.
  expect(body.searches).toEqual([]);
  expect(body.jogress).toHaveLength(1);
  const [{ card_id, options }] = body.jogress;
  expect(card_id).toBe(JOGRESS_DECK.target);
  expect(options[0]).toMatchObject({
    label: "黄 Lv.6 ＋ 黑 Lv.6",
    cost: 0,
    parsed: true,
  });
  expect(options[0].pairs.map((p: string[]) => p.toSorted())).toEqual([
    [JOGRESS_DECK.yellow, JOGRESS_DECK.black],
  ]);
  expect(body.share_url).toContain(`1+${JOGRESS_DECK.target}`);

  const newer = await api.get(`/decks/${VERSION_DECK.id}/insights`);
  expect(newer.body.newer_count).toBe(2);
  expect((await api.get("/decks/none/insights")).status).toBe(404);
});

test("调整备忘 is the owner's, and closed with the deck", async ({
  request,
}) => {
  const api = await client(request);
  const made = await api.post("/decks", {
    client_request_id: crypto.randomUUID(),
    name: "备忘",
  });
  const { id } = made.body.deck;
  const path = `/decks/${id}/swaps`;

  expect((await api.get(path)).body).toEqual({ items: [] });
  await api.post(path, { card_id: "BT1-001", kind: "add" });
  const twice = await api.post(path, { card_id: "BT1-001", kind: "add" });
  expectContract("DeckSwaps", twice.body);
  expect(twice.body.items).toHaveLength(1);
  const [swap] = twice.body.items;
  expect(swap).toMatchObject({ kind: "add", quantity: 2, note: "" });
  expect(swap.card.code).toBe("BT1-001");

  const noted = await api.patch(`${path}/${swap.id}`, {
    quantity: 3,
    note: "试试",
  });
  expect(noted.body.items[0]).toMatchObject({ quantity: 3, note: "试试" });
  // It is a note about the deck, not a change to it.
  const deck = await api.get(`/decks/${id}`);
  expect(deck.body.revision).toBe(made.body.revision);
  expect(deck.body.totals.total).toBe(0);

  expect((await api.patch(`${path}/${swap.id}`, {})).status).toBe(400);
  expect(
    (await api.patch(`${path}/${swap.id}`, { quantity: 0 })).status,
  ).toBe(400);
  expect((await api.patch(`${path}/none`, { quantity: 1 })).status).toBe(404);
  expect(
    (await api.post(path, { card_id: "BT1-001", kind: "x" })).status,
  ).toBe(400);
  expect((await api.post(path, { card_id: "none", kind: "add" })).status).toBe(
    404,
  );

  await api.patch(`/decks/${id}`, {
    expected_revision: deck.body.revision,
    locked: true,
  });
  expect((await api.delete(`${path}/${swap.id}`)).status).toBe(423);
  expect((await api.get(path)).body.items).toHaveLength(1);
  const locked = await api.get(`/decks/${id}`);
  await api.patch(`/decks/${id}`, {
    expected_revision: locked.body.revision,
    locked: false,
  });
  expect((await api.delete(`${path}/${swap.id}`)).body.items).toEqual([]);
  expect((await api.delete(`${path}/${swap.id}`)).status).toBe(200);
  await api.delete(`/decks/${id}`);

  // A friend's half-formed plans are not for reading.
  expect((await api.get(`/decks/${JOGRESS_DECK.id}/swaps`)).status).toBe(403);
});

test("the rules are the page's, in the language asked for", async ({
  page,
  request,
}) => {
  const api = await client(request);
  const { body } = await api.get("/rules?lang=zh");
  expectContract("Rules", body);
  await page.goto("/digimon/about");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    ...body.sections.slice(0, -1).map((s: { title: string }) => s.title),
    "关键字（Keywords）",
    body.sections.at(-1).title,
    "资源",
  ]);

  const blocker = body.keywords.find((k: { forms: string[] }) =>
    k.forms.includes("＜Blocker＞"),
  );
  expect(blocker).toMatchObject({
    forms: ["＜Blocker＞", "《阻挡者》", "≪ブロッカー≫"],
    requirement: false,
  });
  expect(blocker.explain).toContain("阻挡");
  await expect(page.locator("dl > div")).toHaveCount(body.keywords.length);

  const ja = await api.get("/rules?lang=ja");
  expect(ja.body.sections[0].title).toBe("色");
});
