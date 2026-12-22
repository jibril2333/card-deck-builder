/**
 * The search page on an iPhone Duo held sideways, open and closed.
 *
 * Sizes are Safari 27.1's own small viewport heights from WebKit's release
 * notes: 951x585 unfolded, 594x368 on the outer screen. Unfolded there is room
 * for the filters beside the results; folded there is not, and the panel comes
 * in from the right because height is what is missing.
 */
import { expect, test, type Page } from "@playwright/test";

test.use({ hasTouch: true, isMobile: true });

const UNFOLDED = { width: 951, height: 585 };
const FOLDED = { width: 594, height: 368 };

const field = (p: Page) => p.getByPlaceholder("名称 / 编号 · 空格分词");
const fab = (p: Page) => p.getByRole("button", { name: "筛选", exact: true });
const sheet = (p: Page) => p.locator(".filter-sheet");

/** A point just inside the panel's left edge, once it has slid all the way in. */
async function grip(page: Page) {
  await expect
    .poll(async () => {
      const b = (await sheet(page).boundingBox())!;
      return Math.round(b.x + b.width);
    })
    .toBe(FOLDED.width);
  const box = (await sheet(page).boundingBox())!;
  return { x: box.x + 20, y: 300 };
}

async function swipe(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let i = 1; i <= 6; i++) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from.x + (dx * i) / 6, y: from.y + (dy * i) / 6 }],
    });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

test.describe("unfolded", () => {
  test.use({ viewport: UNFOLDED });

  for (const url of ["/digimon", "/digimon/collection"]) {
    test(`${url}: the filters stand beside the results`, async ({ page }) => {
      await page.goto(url);
      await expect(field(page)).toBeInViewport();
      await expect(fab(page)).toBeHidden();

      const filters = (await sheet(page).boundingBox())!;
      const grid = (await page.locator(".card-grid").boundingBox())!;
      expect(grid.x).toBeGreaterThanOrEqual(filters.x + filters.width);
      expect(
        await page
          .locator(".card-grid")
          .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length),
      ).toBe(4);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);
    });
  }

  test("the search box stays when the results scroll", async ({ page }) => {
    await page.goto("/digimon");
    // The fixture has too few cards to scroll; the page's own height is not
    // what this is about.
    await page.locator(".card-grid").evaluate((el) => {
      (el as HTMLElement).style.minHeight = "3000px";
    });
    await page.evaluate(() => window.scrollTo(0, 1500));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1500);
    await expect(field(page)).toBeInViewport();
  });
});

test.describe("folded", () => {
  test.use({ viewport: FOLDED });

  test("the panel comes from the right and leaves the results in view", async ({
    page,
  }) => {
    await page.goto("/digimon");
    await fab(page).click();
    await expect(field(page)).toBeInViewport();
    // Slid all the way in, before anything is measured against it.
    await expect
      .poll(async () => {
        const b = (await sheet(page).boundingBox())!;
        return Math.round(b.x + b.width);
      })
      .toBe(FOLDED.width);

    const box = (await sheet(page).boundingBox())!;
    expect(box.height).toBe(FOLDED.height);
    // Two whole tiles beside it, not one and a half.
    const second = (await page.locator(".card-grid > *").nth(1).boundingBox())!;
    expect(second.x + second.width).toBeLessThanOrEqual(box.x);
  });

  test("a swipe right closes it; a vertical one scrolls it", async ({ page }) => {
    await page.goto("/digimon");
    await fab(page).click();
    await expect(field(page)).toBeInViewport();

    const from = await grip(page);
    await swipe(page, from, 10, -150);
    await expect(sheet(page)).toHaveAttribute("data-open", "");
    await expect.poll(() => sheet(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await swipe(page, from, 200, 0);
    await expect(sheet(page)).not.toHaveAttribute("data-open", "");
    await expect(field(page)).toBeHidden();
  });

  test("unfolding with the panel open leaves a page that scrolls", async ({
    page,
  }) => {
    await page.goto("/digimon");
    await fab(page).click();
    await expect(field(page)).toBeInViewport();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");

    await page.setViewportSize(UNFOLDED);
    await expect
      .poll(() => page.evaluate(() => document.body.style.overflow))
      .toBe("");
    await expect(field(page)).toBeInViewport();
    await expect(fab(page)).toBeHidden();
  });

  test("a panel swiped away is back as the column after unfolding", async ({
    page,
  }) => {
    await page.goto("/digimon");
    await fab(page).click();
    await swipe(page, await grip(page), 200, 0);
    await expect(field(page)).toBeHidden();

    await page.setViewportSize(UNFOLDED);
    await expect(field(page)).toBeInViewport();
  });
});

/**
 * Page zoom changes the size the browser reports: the unfolded screen is
 * 827x509 at 115% and 761x468 at 125%, the outer one 792x490 at 75%. None of
 * them may fall back to the panel from the bottom.
 */
test.describe("sideways at other zoom levels", () => {
  for (const [width, height, form] of [
    [1118, 688, "column"],
    [827, 509, "column"],
    [800, 492, "column"],
    [792, 490, "right"],
    [761, 468, "right"],
    [699, 433, "right"],
    [956, 390, "right"],
  ] as const) {
    test(`${width}x${height}: ${form}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/digimon");
      if (form === "column") {
        await expect(field(page)).toBeInViewport();
        await expect(fab(page)).toBeHidden();
        const filters = (await sheet(page).boundingBox())!;
        const grid = (await page.locator(".card-grid").boundingBox())!;
        expect(grid.x).toBeGreaterThanOrEqual(filters.x + filters.width);
      } else {
        await fab(page).click();
        await expect
          .poll(async () => {
            const b = (await sheet(page).boundingBox())!;
            return [Math.round(b.x + b.width), Math.round(b.y), Math.round(b.height)];
          })
          .toEqual([width, 0, height]);
        expect((await sheet(page).boundingBox())!.x).toBeGreaterThan(width / 2);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);
    });
  }
});
