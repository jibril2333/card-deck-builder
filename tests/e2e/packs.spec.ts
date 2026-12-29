/** The packs by release date, coming and out. */
import { expect, test } from "@playwright/test";

test("lists the packs by date, and opens their cards", async ({ page }) => {
  await page.goto("/digimon");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "卡包" })
    .click();
  await expect(page).toHaveURL(/\/digimon\/packs$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /卡包\s*7 个卡包/,
  );

  const sections = page.getByRole("main").getByRole("region");
  await expect(sections.getByRole("heading", { level: 2 })).toHaveText([
    "即将发售",
    "2020",
    "2019",
  ]);
  // Soonest first; only a month comes after the dated ones in it. No price
  // announced and no card known: nothing to open but the product page.
  const upcoming = sections.nth(0).getByRole("article");
  await expect(upcoming).toHaveText([
    /BT-012099-01-23NEW EVOLUTION定价 ¥240已公开 1 张官网/,
    /ST-992099-03-06アドバンスデッキ テスト定价 ¥3,600已公开 0 张官网/,
    /ST-982099-03スタートデッキ テスト已公开 0 张官网/,
  ]);
  await expect(upcoming.nth(2).getByRole("link")).toHaveText(["官网"]);
  // Newest first.
  await expect(sections.nth(1).getByRole("article")).toHaveText([
    /ZZ-042020-02テストパック定价 ¥220收录 0 张官网/,
    /ZZ-032020-01-25テストブースター定价 ¥220收录 2 张官网/,
  ]);

  await expect(sections.nth(2).getByRole("article")).toHaveText([
    /^PB2019-08テストバインダーセット定价 ¥2,500收录 1 张官网/,
    /^2019-07-18テストグランプリセット定价 ¥4,500收录 2 张官网/,
  ]);

  await page.getByRole("link", { name: "收录 2 张" }).first().click();
  await expect(page).toHaveURL(/\/digimon\?pack=ZZ-03$/);
  await expect(page.locator(".card-grid").getByRole("link")).toHaveText([
    /BT1-009/,
    /ZZ3-001/,
  ]);
  await page.getByRole("button", { name: /ZZ-03/ }).click();
  await expect(page).toHaveURL(/\/digimon$/);

  // The one without a number is named in full.
  await page.goto("/digimon/packs");
  await page.getByRole("link", { name: "收录 1 张", exact: true }).click();
  await expect(page).toHaveURL(/\?pack=test-binder-set$/);
  await expect(page.locator(".card-grid").getByRole("link")).toHaveText([
    /ZZ3-001/,
  ]);
  await expect(
    page.getByRole("button", { name: /テストバインダーセット/ }),
  ).toBeVisible();
});
