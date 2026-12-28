/**
 * What `/api/v1` can do to a deck besides its cards: how it is shown, which
 * pack it is for, importing one from text, and deleting it.
 */

import { expect, test } from "@playwright/test";
import { client } from "./fixtures/api-client";

const imported = (text: string, name = "") => ({
  client_request_id: crypto.randomUUID(),
  name,
  text,
});

test("a pasted list becomes a deck, and says what it left out", async ({
  request,
}) => {
  const api = await client(request);
  const body = imported("4 BT1-001\n2 BT1-084\n3 ZZ9-999\n4 BT1-086\n", "导入");
  const made = await api.post("/decks/import", body);
  expect(made.status).toBe(201);
  expect(made.body.deck.name).toBe("导入");
  const counts = Object.fromEntries(
    made.body.cards.map((c: { card: { code: string }; quantity: number }) => [
      c.card.code,
      c.quantity,
    ]),
  );
  expect(counts).toEqual({ "BT1-001": 4, "BT1-084": 2, "BT1-086": 1 });
  expect(made.body.import_issues).toEqual([
    { code: "NOT_FOUND", message: "未收录 ZZ9-999 ×3", card_ids: [] },
    { code: "OVER_LIMIT", message: "已按上限导入 BT1-086 4→1", card_ids: [] },
  ]);
  expect(made.body.notes).toBe("");

  // The retry of a lost response makes nothing new.
  const again = await api.post("/decks/import", body);
  expect(again.status).toBe(200);
  expect(again.body.revision).toBe(made.body.revision);

  const url = `/decks/${made.body.deck.id}`;
  const told = await api.patch(url, { dismiss_import_issues: true });
  expect(told.body.import_issues).toEqual([]);
  expect((await api.delete(url)).status).toBe(204);
});

test("one text can hold several decks, each under its name", async ({
  request,
}) => {
  const api = await client(request);
  const text = "亚军\n40 BT1-001\n40 BT1-084\n\n季军\n40 BT1-084\n3 ZZ9-999\n";
  const body = imported(text);
  const made = await api.post("/decks/import", body);
  expect(made.status).toBe(201);
  expect(made.body.deck.name).toBe("亚军");

  const ids: string[] = made.body.imported_deck_ids;
  expect(ids).toHaveLength(2);
  expect(ids[0]).toBe(made.body.deck.id);
  const second = await api.get(`/decks/${ids[1]}`);
  expect(second.body.deck.name).toBe("季军");
  expect(second.body.import_issues[0].message).toBe("未收录 ZZ9-999 ×3");

  // The retry of a lost response finds both, and makes neither again.
  const again = await api.post("/decks/import", body);
  expect(again.status).toBe(200);
  expect(again.body.imported_deck_ids).toEqual(ids);

  for (const id of ids) {
    expect((await api.delete(`/decks/${id}`)).status).toBe(204);
  }
});

test("text with no cards in it makes no deck", async ({ request }) => {
  const api = await client(request);
  const body = imported("今天天气不错");
  const res = await api.post("/decks/import", body);
  expect(res.status).toBe(400);
  expect(res.body.error.code).toBe("INVALID_INPUT");
  expect((await api.get(`/decks/${body.client_request_id}`)).status).toBe(404);
});

test("how a deck is shown needs no revision, and does not disturb one", async ({
  request,
}) => {
  const api = await client(request);
  const made = await api.post(
    "/decks/import",
    imported("4 BT1-001\n2 BT1-084", "外观"),
  );
  const url = `/decks/${made.body.deck.id}`;

  const shown = await api.patch(url, {
    pinned: true,
    accent_colors: ["#112233", "#AABBCC"],
    cover: { card_id: "BT1-084", variant: "_P1" },
  });
  expect(shown.status).toBe(200);
  expect(shown.body.deck).toMatchObject({
    pinned: true,
    accent_colors: ["#112233", "#aabbcc"],
  });
  expect(shown.body.cover).toEqual({ card_id: "BT1-084", variant: "_P1" });
  expect(shown.body.revision).toBe(made.body.revision);
  // The list says the same.
  const row = (await api.get("/decks")).body.items.find(
    (d: { id: string }) => d.id === made.body.deck.id,
  );
  expect(row).toMatchObject({
    pinned: true,
    accent_colors: ["#112233", "#aabbcc"],
  });

  const one = await api.patch(url, { accent_colors: ["#112233"], cover: null });
  expect(one.body.deck.accent_colors).toEqual(["#112233"]);
  expect(one.body.cover).toBeNull();

  for (const wrong of [
    {},
    { accent_colors: ["red"] },
    { accent_colors: [] },
    { cover: { card_id: "BT1-005" } },
    { version: "XX-99" },
    { pinned: "yes" },
  ]) {
    const res = await api.patch(url, wrong);
    expect(res.status, JSON.stringify(wrong)).toBe(400);
  }
  // A name is still guarded, whatever comes with it.
  const unguarded = await api.patch(url, { pinned: false, name: "改名" });
  expect(unguarded.status).toBe(428);
  expect((await api.get(url)).body.deck.pinned).toBe(true);

  await api.delete(url);
});

test("a deck's pack comes from the list of packs", async ({ request }) => {
  const api = await client(request);
  const sets = (await api.get("/sets")).body.items;
  expect(sets.length).toBeGreaterThan(0);
  expect(Object.keys(sets[0]).sort()).toEqual(["code", "name"]);

  const made = await api.post(
    "/decks/import",
    imported("4 BT1-001", "版本"),
  );
  const url = `/decks/${made.body.deck.id}`;
  const set = await api.patch(url, { version: sets[0].code });
  expect(set.body.deck.version).toBe(sets[0].code);
  const cleared = await api.patch(url, { version: null });
  expect(cleared.body.deck.version).toBeNull();
  await api.delete(url);
});

test("a locked deck is not deleted or restyled, but can be pinned", async ({
  request,
}) => {
  const api = await client(request);
  const made = await api.post("/decks/import", imported("4 BT1-001", "锁"));
  const url = `/decks/${made.body.deck.id}`;
  const locked = await api.patch(url, {
    expected_revision: made.body.revision,
    locked: true,
  });
  expect((await api.delete(url)).status).toBe(423);
  expect((await api.patch(url, { accent_colors: ["#000000"] })).status).toBe(
    423,
  );
  expect((await api.patch(url, { pinned: true })).status).toBe(200);
  expect((await api.patch(url, { pool_id: null })).status).toBe(200);

  await api.patch(url, {
    expected_revision: locked.body.revision,
    locked: false,
  });
  expect((await api.delete(url)).status).toBe(204);
  // Gone, so a repeated delete says so instead of failing some other way.
  expect((await api.delete(url)).status).toBe(404);
});
