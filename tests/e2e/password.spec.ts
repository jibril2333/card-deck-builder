/**
 * Changing the password, with the old one and with a passkey.
 *
 * On accounts of its own: a change signs the account out everywhere else,
 * which on the suite's shared account would be every other spec. Over
 * `localhost`, because a passkey cannot be made for an IP address.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import bcrypt from "bcryptjs";
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const BASE = "http://localhost:3100";
const OLD = "old-password";
const NEW = "new-password";

function makeAccount(name: string): string {
  const dir = fs.readFileSync("tests/e2e/.datadir", "utf8").trim();
  const db = new Database(path.join(dir, "digimon-user.db"));
  const email = `${name}-${Date.now()}@test.local`;
  try {
    db.prepare(
      `INSERT INTO users (id, email, password_hash, display_name) VALUES (?, ?, ?, ?)`,
    ).run(email, email, bcrypt.hashSync(OLD, 4), name);
  } finally {
    db.close();
  }
  return email;
}

/** A device with no cookies, on the login page. */
async function device(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext({
    baseURL: BASE,
    storageState: { cookies: [], origins: [] },
  });
  return ctx.newPage();
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "登录", exact: true }).click();
}

const signedIn = (page: Page) =>
  page.waitForURL((u) => u.pathname !== "/login");

test("with the current password: others are signed out, this device is not", async ({
  browser,
}) => {
  const email = makeAccount("change");
  const here = await device(browser);
  const elsewhere = await device(browser);
  for (const d of [here, elsewhere]) {
    await signIn(d, email, OLD);
    await signedIn(d);
  }

  await here.goto("/digimon/settings");
  const box = here.getByRole("region", { name: "修改密码" });
  const save = box.getByRole("button", { name: "保存", exact: true });
  // No passkey on this account, so no button for one.
  await expect(box.getByRole("button", { name: /Passkey/ })).toHaveCount(0);

  await box.getByLabel("当前密码").fill("not-the-password");
  await box.getByLabel("新密码").fill("short");
  await expect(save).toBeDisabled();
  await box.getByLabel("新密码").fill(NEW);
  await save.click();
  await expect(box.getByRole("status")).toHaveText("当前密码错误。");

  await box.getByLabel("当前密码").fill(OLD);
  await save.click();
  await expect(box.getByRole("status")).toHaveText(
    "密码已修改,其他设备已退出登录",
  );
  await expect(box.getByLabel("新密码")).toHaveValue("");

  await here.goto("/digimon/collection");
  await expect(here).toHaveURL(/\/digimon\/collection/);
  await elsewhere.goto("/digimon/collection");
  await expect(elsewhere).toHaveURL(/\/login/);

  await signIn(elsewhere, email, OLD);
  await expect(elsewhere.getByText("邮箱或密码错误。")).toBeVisible();
  await signIn(elsewhere, email, NEW);
  await signedIn(elsewhere);
});

test("with a passkey, when the current password is forgotten", async ({
  browser,
}) => {
  const email = makeAccount("forgot");
  const page = await device(browser);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await signIn(page, email, OLD);
  await signedIn(page);
  await page.goto("/digimon/settings");
  await page.getByRole("button", { name: /添加 Passkey/ }).click();

  const box = page.getByRole("region", { name: "修改密码" });
  const usePasskey = box.getByRole("button", { name: "🔑 使用 Passkey 保存" });
  await expect(usePasskey).toBeDisabled({ timeout: 15_000 });
  await box.getByLabel("新密码").fill(NEW);
  await usePasskey.click();
  await expect(box.getByRole("status")).toHaveText(
    "密码已修改,其他设备已退出登录",
  );

  await page.context().clearCookies();
  await signIn(page, email, NEW);
  await signedIn(page);
});
