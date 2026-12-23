import { test, expect } from "@playwright/test";

/** Every tab used to read "Digimon · Deck Builder". */
test("each page is named after what is on it", async ({ page }) => {
  for (const [path, title] of [
    ["/digimon", "卡牌检索"],
    ["/digimon?q=greymon", "greymon · 卡牌检索"],
    ["/digimon/card/BT1-084", "Omnimon BT1-084"],
    ["/digimon/decks", "我的卡组"],
    ["/digimon/collection", "已收集"],
    ["/digimon/restrictions", "禁制限卡"],
    ["/digimon/memory", "内存条"],
    ["/digimon/about", "游戏知识"],
    ["/digimon/settings", "设置"],
  ]) {
    await page.goto(path);
    await expect(page).toHaveTitle(`${title} · DCG Deck Builder`);
  }
});

test("a phone's home screen has an icon and a short name", async ({
  page,
  request,
}) => {
  await page.goto("/digimon");
  const href = await page
    .locator('link[rel="apple-touch-icon"]')
    .getAttribute("href");
  const icon = await request.get(href!);
  expect(icon.status()).toBe(200);
  expect(icon.headers()["content-type"]).toBe("image/png");
  await expect(
    page.locator('meta[name="apple-mobile-web-app-title"]'),
  ).toHaveAttribute("content", "DCG Deck");
});
