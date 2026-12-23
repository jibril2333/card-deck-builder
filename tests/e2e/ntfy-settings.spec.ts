/**
 * The admin page's push-notification settings.
 *
 * The part worth a browser is the token's one-way trip: it goes in, it is
 * never rendered back, and saving with the box empty must not wipe it. That's
 * three round trips through a real server and a real file, which is exactly
 * what a unit test of the parser can't tell you.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const panel = (p: import("@playwright/test").Page) =>
  p.getByRole("region", { name: "更新通知" });

test("saves the server and topic, and keeps the token to itself", async ({
  page,
}) => {
  await page.goto("/digimon/settings");
  const box = panel(page);
  await expect(box).toBeVisible();

  // Pasting the full topic URL is what someone copying it out of the ntfy app
  // will do — the topic should come off it rather than being posted as a path.
  await box.getByPlaceholder("https://ntfy.example.com").fill("https://ntfy.e2e.test/dcg");
  await box.getByPlaceholder("tk_…").fill("tk_e2e_secret_value");
  await box.getByRole("checkbox", { name: "启用" }).check();
  // On until someone turns it off.
  const drops = "★ 主力卡组缺卡降价";
  await expect(box.getByRole("checkbox", { name: drops })).toBeChecked();
  // The amount goes with the switch.
  const min = box.getByLabel("最低降幅");
  await expect(min).toHaveValue("20");
  await min.fill("35");
  await box.getByRole("checkbox", { name: drops }).uncheck();
  await expect(min).toBeDisabled();
  await box.getByRole("button", { name: "保存" }).click();
  // Exact: the token hint line also contains the words "已保存".
  await expect(box.getByText("已保存", { exact: true })).toBeVisible();

  await page.reload();
  const back = panel(page);
  await expect(back.getByPlaceholder("https://ntfy.example.com")).toHaveValue(
    "https://ntfy.e2e.test",
  );
  await expect(back.getByPlaceholder("dcg")).toHaveValue("dcg");
  await expect(back.getByRole("checkbox", { name: "启用" })).toBeChecked();
  await expect(back.getByRole("checkbox", { name: drops })).not.toBeChecked();
  await expect(back.getByLabel("最低降幅")).toHaveValue("35");

  // The token: shown masked, with no input box to mistake for "cleared", and
  // the real value nowhere in the page.
  await expect(back).toContainText("tk_e2…alue");
  await expect(back.getByPlaceholder("tk_…")).toHaveCount(0);
  expect(await page.content()).not.toContain("tk_e2e_secret_value");

  // Replacing it is an explicit act, and abandoning it puts the saved one back.
  await back.getByRole("button", { name: "更换" }).click();
  await expect(back.getByPlaceholder("tk_…")).toHaveValue("");
  await back.getByRole("button", { name: "取消" }).click();
  await expect(back).toContainText("tk_e2…alue");
});

test("offers this page's address as the link, and remembers another one", async ({
  page,
}) => {
  // The first test has saved already; go back to a file from before the field.
  const datadir = fs.readFileSync("tests/e2e/.datadir", "utf8").trim();
  const file = path.join(datadir, "ntfy.json");
  const { siteUrl: _, ...before } = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, JSON.stringify(before));

  await page.goto("/digimon/settings");
  const link = () => panel(page).getByLabel("通知跳转网址");
  const save = async () => {
    await panel(page).getByRole("button", { name: "保存" }).click();
    await expect(panel(page).getByText("已保存", { exact: true })).toBeVisible();
  };
  await expect(link()).toHaveValue(new URL(page.url()).origin);

  await link().fill("https://deck.example.com/digimon/settings");
  await save();
  await page.reload();
  await expect(link()).toHaveValue("https://deck.example.com");

  // Cleared is a choice, not "never set".
  await link().fill("");
  await save();
  await page.reload();
  await expect(panel(page).getByPlaceholder("dcg")).toHaveValue("dcg");
  await expect(link()).toHaveValue("");

  await link().fill("not an address");
  await panel(page).getByRole("button", { name: "保存" }).click();
  await expect(panel(page).getByText("跳转网址格式不对")).toBeVisible();
  expect(JSON.parse(fs.readFileSync(file, "utf8")).siteUrl).toBe("");
});

test("editing another field can't wipe the saved token", async ({ page }) => {
  await page.goto("/digimon/settings");
  const box = panel(page);
  // Only touch the topic, the way you would when fixing a typo.
  await box.getByPlaceholder("dcg").fill("dcg2");
  await box.getByRole("button", { name: "保存" }).click();
  await expect(box.getByText("已保存", { exact: true })).toBeVisible();

  await page.reload();
  await expect(panel(page).getByPlaceholder("dcg")).toHaveValue("dcg2");
  await expect(panel(page)).toContainText("tk_e2…alue");
});

test("won't test unsaved edits, and says why the send failed", async ({ page }) => {
  await page.goto("/digimon/settings");
  const box = panel(page);
  const testBtn = box.getByRole("button", { name: "发送测试通知" });

  await box.getByPlaceholder("dcg").fill("dcg3");
  // Green from a config the refresh isn't going to use would be a lie.
  await expect(testBtn).toBeDisabled();

  // Point it at a closed local port so the failure is real and stays on this
  // machine — no test should be reaching out to someone's ntfy server.
  await box.getByPlaceholder("https://ntfy.example.com").fill("http://127.0.0.1:1");
  await box.getByRole("button", { name: "保存" }).click();
  await expect(box.getByText("已保存", { exact: true })).toBeVisible();
  await expect(testBtn).toBeEnabled();

  await testBtn.click();
  await expect(box.getByText(/发送失败/)).toBeVisible();
});
