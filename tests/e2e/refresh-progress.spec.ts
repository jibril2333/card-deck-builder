/**
 * The refresh panel while a run is in flight.
 *
 * A run is driven by a daemon outside this process, so the panel's only source
 * is the pair of files in the data directory: `refresh-status.json` (which
 * stage) and `refresh-progress.json` (how far into it). Writing those two is
 * exactly what a running scrape looks like from here.
 */
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// Not process.env: a spec runs in a worker with its own fixture directory.
// global-setup leaves the server's here.
const DIR = fs.readFileSync("tests/e2e/.datadir", "utf8").trim();
const status = path.join(DIR, "refresh-status.json");
const progress = path.join(DIR, "refresh-progress-scrape-pao-prices.json");
const lock = path.join(DIR, ".refresh.lock");

test.afterEach(() => {
  for (const f of [
    status,
    progress,
    path.join(DIR, "refresh-progress-scrape-cardrush-prices.json"),
    path.join(DIR, "refresh-resume.json"),
  ]) {
    fs.rmSync(f, { force: true });
  }
  fs.rmSync(lock, { recursive: true, force: true });
});

test("shows which stage, and how far into it", async ({ page }) => {
  fs.writeFileSync(
    status,
    JSON.stringify({
      state: "running",
      message: "prices",
      stages: "cards prices restrictions",
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
  );
  // Both price scrapes report at once — one file each.
  fs.writeFileSync(
    progress,
    JSON.stringify({
      script: "scrape-pao-prices",
      done: 1234,
      total: 4402,
      note: "BT15-076",
      updatedAt: new Date().toISOString(),
    }),
  );
  fs.writeFileSync(
    path.join(DIR, "refresh-progress-scrape-cardrush-prices.json"),
    JSON.stringify({
      script: "scrape-cardrush-prices",
      done: 2201,
      total: 4402,
      note: "BT26-010",
      updatedAt: new Date().toISOString(),
    }),
  );
  fs.mkdirSync(lock, { recursive: true });

  await page.goto("/digimon/settings");
  await expect(page.getByText("第 2 / 3 项 · 价格与读音")).toBeVisible();
  await expect(page.getByText("PAO · 1,234 / 4,402 · BT15-076")).toBeVisible();
  await expect(
    page.getByText("Cardrush · 2,201 / 4,402 · BT26-010"),
  ).toBeVisible();

  // The bar is filled to (1 whole stage + the two scrapes' average, 28% and
  // 50%, so 39% of this one) / 3 ≈ 46%.
  const bar = page.locator("div.bg-\\[var\\(--color-accent\\)\\]").first();
  const width = await bar.evaluate((el) => el.style.width);
  expect(Number.parseFloat(width)).toBeGreaterThan(40);
  expect(Number.parseFloat(width)).toBeLessThan(52);
});

test("a run cut short by a redeploy reads as paused, not failed", async ({
  page,
}) => {
  // What the container leaves behind when a new image replaces it mid-run:
  // a status still saying "running", no lock, and the stages it never reached.
  fs.writeFileSync(
    status,
    JSON.stringify({
      state: "running",
      message: "prices",
      stages: "cards prices restrictions",
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
  );
  fs.writeFileSync(
    path.join(DIR, "refresh-resume.json"),
    JSON.stringify({ stages: ["prices", "restrictions"], trigger: "manual" }),
  );

  await page.goto("/digimon/settings");
  await expect(page.getByText("已暂停,重启后继续")).toBeVisible();
  await expect(page.getByText("失败")).toHaveCount(0);

  // Without the resume file the same state is a crash, and says so.
  fs.rmSync(path.join(DIR, "refresh-resume.json"), { force: true });
  await page.reload();
  await expect(page.getByText("失败")).toBeVisible();
});

test("a source that failed is named, with its reason", async ({ page }) => {
  fs.writeFileSync(
    status,
    JSON.stringify({
      state: "partial",
      message: "4660 cards",
      stages: "cards text prices",
      startedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      failures: [
        {
          stage: "text",
          script: "scrape-digimon-cn.ts",
          reason: "page 1: HTTP 504",
        },
      ],
    }),
  );
  await page.goto("/digimon/settings");
  await expect(page.getByText("部分失败")).toBeVisible();
  await expect(page.getByText("page 1: HTTP 504")).toBeVisible();

  // The next run is under way: the last one's failures are not about it.
  fs.mkdirSync(lock, { recursive: true });
  await page.reload();
  await expect(page.getByText("运行中")).toBeVisible();
  await expect(page.getByText("page 1: HTTP 504")).toHaveCount(0);
});

test("no run, no bar", async ({ page }) => {
  await page.goto("/digimon/settings");
  await expect(page.getByText(/第 \d+ \/ \d+ 项/)).toHaveCount(0);
});
