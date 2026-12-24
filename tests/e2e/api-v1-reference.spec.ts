/** What `/api/v1` answers and nobody writes: the banlist and a deck's stats. */

import { expect, test } from "@playwright/test";
import { client, expectContract } from "./fixtures/api-client";

test("the banlist has each limit, with the card where there is one", async ({
  request,
}) => {
  const api = await client(request);
  const { status, body } = await api.get("/restrictions?lang=ja");
  expect(status).toBe(200);
  expectContract("Restrictions", body);
  expect(body.synced_on).toMatch(/^\d{4}-\d\d-\d\d$/);

  // Banned first, then by how many are allowed.
  const counts = body.items.map((i: { max_count: number }) => i.max_count);
  expect(counts).toEqual([...counts].sort((a, b) => a - b));
  expect(body.items[0]).toMatchObject({ code: "ZZ1-001", card: null });
  expect(
    body.items.find((i: { code: string }) => i.code === "BT1-086"),
  ).toMatchObject({ max_count: 1, card: { name: "石田ヤマト" } });
});

test("a deck's stats are the ones on its page", async ({ page, request }) => {
  const api = await client(request);
  const made = await api.post("/decks/import", {
    client_request_id: crypto.randomUUID(),
    name: "统计",
    text: "4 BT1-001\n3 BT1-084\n2 BT1-085",
  });
  const id = made.body.deck.id;

  const { body } = await api.get(`/decks/${id}/stats`);
  expectContract("DeckStats", body);
  const colors = body.panels.find((p: { title: string }) => p.title === "颜色");
  expect(colors.bars[0].color).toBe(colors.bars[0].label);

  await page.goto(`/digimon/decks/${id}`);
  const panel = page
    .locator("div", { has: page.getByRole("heading", { name: "卡组分布" }) })
    .last();
  for (const { title, bars } of body.panels) {
    const section = panel.locator("div", {
      has: page.getByRole("heading", { name: title, exact: true }),
    });
    for (const { label, value } of bars) {
      await expect(
        section.getByTitle(`${label}: ${value}`, { exact: true }).first(),
      ).toBeVisible();
    }
  }

  expect((await api.delete(`/decks/${id}`)).status).toBe(204);
  expect((await api.get(`/decks/${id}/stats`)).status).toBe(404);
});
