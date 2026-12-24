/**
 * The cards added since the library was first filled, by day. The seed dates
 * three of them; everything else is the first fill.
 */
import { expect, test } from "@playwright/test";

test("lists new cards by the day they were added, latest first", async ({
  page,
}) => {
  await page.goto("/digimon");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "新卡" })
    .click();
  await expect(page).toHaveURL(/\/digimon\/new$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/新卡\s*3 张/);

  const days = page.getByRole("main").getByRole("region");
  await expect(days.getByRole("heading")).toHaveText([
    "2026-03-05 2 张",
    "2026-03-02 1 张",
  ]);
  // Within a day by number, whichever of its runs brought the card in.
  await expect(days.first().getByRole("link")).toHaveText([/ZZ3-001/, /ZZ3-002/]);
  await expect(days.last().getByRole("link")).toHaveText([/ZZ3-003/]);

  // Past the end is the last page, not an empty one.
  await page.goto("/digimon/new?page=9");
  await expect(page.getByText("第 1 / 1 页")).toBeVisible();
  await expect(days).toHaveCount(2);

  await days.last().getByRole("link").click();
  await expect(page).toHaveURL(/\/digimon\/card\/ZZ3-003$/);
});

test("is open to a visitor who is not signed in", async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
  });
  const page = await context.newPage();
  await page.goto("/digimon/new");
  await expect(page.getByRole("main").getByRole("region")).toHaveCount(2);
  await expect(
    page.getByRole("navigation").getByRole("link", { name: "新卡" }),
  ).toBeVisible();
  await context.close();
});
