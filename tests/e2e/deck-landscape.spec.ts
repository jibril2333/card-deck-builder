/**
 * A deck's page on a phone held sideways. Its banner, buttons and counts used
 * to fill the 368px of a folded iPhone Duo, with the first card below them.
 */
import { expect, test, type Page } from "@playwright/test";

test.use({ hasTouch: true, isMobile: true });

/** A deck with cards, and a pool to file it in: the fullest toolbar there is. */
async function makeDeck(page: Page): Promise<string> {
  await page.goto("/digimon/decks");
  await page.getByRole("button", { name: /新建卡池/ }).click();
  await page.waitForURL(/\/groups\//);
  await page.goto("/digimon/decks");
  await page.getByPlaceholder("卡组名").fill(`横屏 ${Date.now()}`);
  await page.getByRole("button", { name: /创建/ }).click();
  await page.waitForURL(/\/digimon\/decks\/[a-z0-9-]+/i);
  const url = page.url().replace(/\?.*$/, "");
  await page.goto(`${url}?mode=build`);
  for (const name of ["Omnimon", "MetalGreymon"]) {
    await page.getByPlaceholder("搜卡加入卡组…").fill(name);
    await page.getByLabel(`加入卡组 ${name}`).click();
    await expect(page.locator(".deck-cards")).toContainText(name);
  }
  return url;
}

const top = async (page: Page, sel: string) =>
  (await page.locator(sel).boundingBox())!.y;

for (const [name, width, height] of [
  ["Duo folded", 594, 368],
  ["iPhone", 852, 340],
] as const) {
  test.describe(name, () => {
    test.use({ viewport: { width, height } });

    test("the cards start in the upper half of the screen", async ({ page }) => {
      const url = await makeDeck(page);
      for (const [mode, limit] of [
        ["", 205],
        ["?mode=build", 245],
        ["?mode=purchase", 270],
      ] as const) {
        await page.goto(url + mode);
        await expect(page.locator(".deck-cards")).toBeVisible();
        expect(await top(page, ".deck-cards")).toBeLessThan(limit);
        // One line: the way back beside the banner.
        const back = (await page.locator(".deck-back").boundingBox())!;
        const head = (await page.locator(".deck-header").boundingBox())!;
        expect(head.x).toBeGreaterThan(back.x + back.width);
        expect(head.height).toBeLessThan(50);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
        ).toBeLessThanOrEqual(0);
      }
    });
  });
}

test.describe("upright", () => {
  test.use({ viewport: { width: 393, height: 852 } });

  test("the banner keeps its own row", async ({ page }) => {
    const url = await makeDeck(page);
    await page.goto(url);
    await expect(page.locator(".deck-cards")).toBeVisible();
    const back = (await page.locator(".deck-back").boundingBox())!;
    expect(await top(page, ".deck-header")).toBeGreaterThan(back.y + back.height);
  });
});
