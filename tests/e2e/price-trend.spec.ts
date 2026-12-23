/**
 * The price chart on a card's page: a month of history on BT1-084, and none on
 * a card whose prices have been known for a day.
 */
import { expect, test } from "@playwright/test";

test("reads out the day under the pointer, and today without one", async ({
  page,
}) => {
  await page.goto("/digimon/card/BT1-084");
  const plot = page.getByRole("slider", { name: "价格走势" });
  await expect(plot).toBeVisible();
  await expect(plot).toHaveAttribute("aria-valuetext", /Cardrush ¥300 PAO ¥180$/);

  // The left edge is the first day on record.
  await plot.hover({ position: { x: 1, y: 40 } });
  await expect(plot).toHaveAttribute("aria-valuetext", /Cardrush ¥420 PAO ¥250$/);
  await page.mouse.move(0, 0);
  await expect(plot).toHaveAttribute("aria-valuetext", /Cardrush ¥300 PAO ¥180$/);

  await plot.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowLeft");
  await expect(plot).toHaveAttribute("aria-valuetext", /Cardrush ¥380 PAO ¥180$/);
});

test("switches to the parallel printing", async ({ page }) => {
  await page.goto("/digimon/card/BT1-084");
  const plot = page.getByRole("slider", { name: "价格走势" });
  await expect(plot).toBeVisible();
  await page.getByRole("button", { name: "异画", exact: true }).click();
  await expect(plot).toHaveAttribute("aria-valuetext", /PAO ¥3,800$/);
});

test("no chart for a card with no history", async ({ page }) => {
  await page.goto("/digimon/card/BT1-001");
  await expect(page.locator(".card-side")).toBeVisible();
  await expect(page.getByRole("slider", { name: "价格走势" })).toHaveCount(0);
});
