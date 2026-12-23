import { test, expect, type Page } from "@playwright/test";

/**
 * Where the parts of a card's page go on each kind of screen. The name used to
 * come after the full-width art, the other arts and the prices — more than a
 * screen down on a phone, three on an iPhone Duo held sideways.
 */
const CARD = "/digimon/card/BT1-084";

async function boxes(page: Page) {
  await page.goto(CARD);
  await expect(page.locator(".card-head h1")).toBeVisible();
  return page.evaluate(() => {
    const box = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { top: r.top, left: r.left, right: r.right, bottom: r.bottom };
    };
    return {
      art: box(".card-art"),
      name: box(".card-head h1"),
      text: box(".card-text"),
      side: box(".card-side"),
      more: box(".card-more"),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

test.describe("upright", () => {
  for (const [name, width, height] of [
    ["iPhone", 393, 852],
    ["Duo folded", 382, 580],
    ["Duo unfolded", 669, 867],
  ] as const) {
    test.describe(name, () => {
      test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

      test("the name is beside the art, then text, prices, the rest", async ({
        page,
      }) => {
        const b = await boxes(page);
        expect(b.name.left).toBeGreaterThan(b.art.right);
        expect(b.name.bottom).toBeLessThan(b.art.bottom);
        expect(b.text.top).toBeGreaterThan(b.art.bottom);
        expect(b.text.top).toBeLessThan(height);
        expect(b.side.top).toBeGreaterThan(b.text.bottom);
        expect(b.more.top).toBeGreaterThan(b.side.bottom);
        expect(b.overflow).toBe(0);
      });
    });
  }
});

test.describe("on its side", () => {
  for (const [name, width, height] of [
    ["Duo folded", 594, 368],
    ["iPhone", 852, 340],
  ] as const) {
    test.describe(name, () => {
      test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

      test("the whole card is on screen and stays there", async ({ page }) => {
        const b = await boxes(page);
        expect(b.art.bottom).toBeLessThanOrEqual(height);
        for (const part of [b.name, b.text, b.side, b.more])
          expect(part.left).toBeGreaterThan(b.art.right);
        expect(b.side.top).toBeGreaterThan(b.text.bottom);
        expect(b.more.top).toBeGreaterThan(b.side.bottom);
        expect(b.overflow).toBe(0);

        await page.evaluate(() => window.scrollTo(0, 200));
        await expect
          .poll(() => page.evaluate(() => window.scrollY))
          .toBeGreaterThan(100);
        const art = (await page.locator(".card-art").boundingBox())!;
        // Clear of the top bar, and still all there.
        expect(art.y).toBeGreaterThanOrEqual(56);
        expect(art.y + art.height).toBeLessThanOrEqual(height);
      });
    });
  }
});

test("a wide screen keeps the prices under the art", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const b = await boxes(page);
  expect(b.name.left).toBeGreaterThan(b.art.right);
  expect(b.side.top).toBeGreaterThan(b.art.bottom);
  expect(b.side.top - b.art.bottom).toBeLessThan(40);
  expect(b.side.right).toBeLessThanOrEqual(b.art.right + 1);
  expect(b.text.left).toBeGreaterThan(b.art.right);
});
