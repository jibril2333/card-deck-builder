/** The packs announced but not out yet. */
import { expect, test } from "@playwright/test";

test("lists the packs not out yet by date, and opens their cards", async ({
  page,
}) => {
  await page.goto("/digimon");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "即将发售" })
    .click();
  await expect(page).toHaveURL(/\/digimon\/upcoming$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /即将发售\s*3 个卡包/,
  );

  const dates = page.getByRole("main").getByRole("region");
  await expect(dates.getByRole("heading", { level: 2 })).toHaveText([
    "2099-01-23",
    "2099-03-06",
    "2099-03",
  ]);
  await expect(dates.nth(0).getByRole("article")).toHaveText(
    /BT-01NEW EVOLUTION定价 ¥240已公开 1 张官网/,
  );
  // No price announced and no card known: nothing to open but the product page.
  await expect(dates.nth(2).getByRole("article")).toHaveText(
    /ST-98スタートデッキ テスト已公开 0 张官网/,
  );
  await expect(dates.nth(2).getByRole("link")).toHaveText(["官网"]);

  await page.getByRole("link", { name: "已公开 1 张" }).click();
  await expect(page.locator(".card-grid").getByRole("link")).toHaveText([
    /BT1-009/,
  ]);
});
