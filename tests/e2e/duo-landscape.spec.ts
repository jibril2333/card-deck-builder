/**
 * The search page on an iPhone Duo held sideways, open and closed.
 *
 * Sizes are Safari 27.1's own small viewport heights from WebKit's release
 * notes: 951x585 unfolded, 594x368 on the outer screen. Unfolded there is room
 * for the filters beside the results. Folded there is not: the keyword and the
 * filter button sit in the top bar, and the other filters come in from the
 * right, next to the results rather than over them.
 */
import { expect, test, type Page } from "@playwright/test";

test.use({ hasTouch: true, isMobile: true });

const UNFOLDED = { width: 951, height: 585 };
const FOLDED = { width: 594, height: 368 };

const sheet = (p: Page) => p.locator(".filter-sheet");
/** The keyword field in the filters, and the one in the top bar. */
const field = (p: Page) => sheet(p).getByPlaceholder("名称 / 编号 · 空格分词");
const bar = (p: Page) => p.locator(".search-bar");
const barField = (p: Page) => bar(p).getByRole("textbox", { name: "关键词" });
/** Whatever opens the filters here: the round button, or the one in the bar. */
const opener = (p: Page) => p.getByRole("button", { name: "筛选", exact: true });
/** A filter that is in the panel in every form. */
const color = (p: Page) => sheet(p).getByRole("button", { name: "Red", exact: true });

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
      await expect(opener(page)).toBeHidden();
      await expect(bar(page)).toBeHidden();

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
    // React streams the page in hidden and reveals it a moment later, possibly
    // after `load`. Until then nothing has a height, and a scroll goes nowhere.
    const grid = page.locator(".card-grid");
    await expect(grid).toBeVisible();
    // The fixture has too few cards to scroll; the page's own height is not
    // what this is about.
    await grid.evaluate((el) => {
      (el as HTMLElement).style.minHeight = "3000px";
    });
    await page.evaluate(() => window.scrollTo(0, 1500));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1500);
    await expect(field(page)).toBeInViewport();
  });
});

test.describe("folded", () => {
  test.use({ viewport: FOLDED });

  test("searches from the top bar, without opening anything", async ({ page }) => {
    await page.goto("/digimon");
    await expect(barField(page)).toBeInViewport();
    await expect(page.locator(".filter-fab")).toBeHidden();
    // Results straight under the bar.
    const first = (await page.locator(".card-grid > *").first().boundingBox())!;
    expect(first.y).toBeLessThan(80);
    // The menu button is under the bar's box and still takes the tap.
    await page.getByRole("button", { name: "打开菜单" }).click();
    await expect(page.getByRole("button", { name: "关闭" })).toBeVisible();
    await page.getByRole("button", { name: "关闭" }).click();

    await barField(page).fill("BT1-010");
    await expect(page).toHaveURL(/q=BT1-010/);
    await expect(barField(page)).toHaveValue("BT1-010");
    // Enter puts the keyboard away: it covers most of a screen this short.
    await barField(page).press("Enter");
    await expect(barField(page)).not.toBeFocused();
  });

  test("the panel stands beside the results, which stay in use", async ({ page }) => {
    await page.goto("/digimon");
    await opener(page).click();
    await grip(page);
    await expect(color(page)).toBeInViewport();
    // One keyword field on screen, not two.
    await expect(field(page)).toBeHidden();
    await expect(barField(page)).toBeInViewport();

    const box = (await sheet(page).boundingBox())!;
    expect(Math.round(box.y)).toBe(57);
    // On past the bottom edge, under Safari's floating address bar.
    expect(box.y + box.height).toBeGreaterThan(FOLDED.height + 100);
    const tiles = await page.locator(".card-grid > *").evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().right),
    );
    expect(Math.max(...tiles)).toBeLessThanOrEqual(box.x);
    expect(
      await page
        .locator(".card-grid")
        .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length),
    ).toBe(2);

    // Safari looks at the middle of the bottom edge for something fixed, and
    // stops drawing the page under its address bar when it finds it.
    expect(
      await page.evaluate(() => {
        let el = document.elementFromPoint(innerWidth / 2, innerHeight - 4);
        for (; el; el = el.parentElement) {
          if (/fixed|sticky/.test(getComputedStyle(el).position)) return el.className;
        }
        return null;
      }),
    ).toBeNull();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("");

    // The last control can be brought above the edge.
    await sheet(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
    const last = (await sheet(page).locator("button, label, select").last().boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual(FOLDED.height);

    // The button that opened it closes it.
    await opener(page).click();
    await expect(color(page)).toBeHidden();
  });

  test("a swipe right closes it; a vertical one scrolls it", async ({ page }) => {
    await page.goto("/digimon");
    await opener(page).click();

    const from = await grip(page);
    await swipe(page, from, 10, -150);
    await expect(sheet(page)).toHaveAttribute("data-open", "");
    await expect.poll(() => sheet(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await swipe(page, from, 200, 0);
    await expect(sheet(page)).not.toHaveAttribute("data-open", "");
    await expect(color(page)).toBeHidden();
  });

  test("turned upright with the panel open, the page behind is held", async ({
    page,
  }) => {
    await page.goto("/digimon");
    await opener(page).click();
    await grip(page);
    await page.setViewportSize({ width: 382, height: 580 });
    await expect
      .poll(() => page.evaluate(() => document.body.style.overflow))
      .toBe("hidden");
    await expect(field(page)).toBeInViewport();
    await expect(bar(page)).toBeHidden();
  });

  test("a panel left open or swiped away is the column after unfolding", async ({
    page,
  }) => {
    await page.goto("/digimon");
    for (const swiped of [false, true]) {
      await page.setViewportSize(FOLDED);
      await opener(page).click();
      const from = await grip(page);
      if (swiped) {
        await swipe(page, from, 200, 0);
        await expect(color(page)).toBeHidden();
      }
      await page.setViewportSize(UNFOLDED);
      await expect(field(page)).toBeInViewport();
      await expect(opener(page)).toBeHidden();
      await expect
        .poll(() => page.evaluate(() => document.body.style.overflow))
        .toBe("");
    }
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
        await expect(opener(page)).toBeHidden();
      await expect(bar(page)).toBeHidden();
        const filters = (await sheet(page).boundingBox())!;
        const grid = (await page.locator(".card-grid").boundingBox())!;
        expect(grid.x).toBeGreaterThanOrEqual(filters.x + filters.width);
      } else {
        await expect(barField(page)).toBeInViewport();
        await opener(page).click();
        await expect
          .poll(async () => {
            const b = (await sheet(page).boundingBox())!;
            return [Math.round(b.x + b.width), Math.round(b.y)];
          })
          .toEqual([width, 57]);
        expect((await sheet(page).boundingBox())!.x).toBeGreaterThan(width / 2);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);
    });
  }
});
