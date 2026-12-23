/**
 * `scripts/reset-password.ts`: the way back in for someone without a passkey.
 * In child processes, since `getDB` caches its connection per process.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = process.cwd();
let dir: string;

const run = (...args: string[]) =>
  promisify(execFile)("npx", ["tsx", ...args], {
    cwd: ROOT,
    env: { ...process.env, CDB_DATA_DIR: dir, CDB_ADMIN_PASSWORD: "first-password" },
  });

async function probe(body: string): Promise<unknown> {
  const file = path.join(dir, "probe.ts");
  fs.writeFileSync(
    file,
    `import * as repo from "${ROOT}/src/lib/auth/repo";
     (async () => { console.log("OUT" + JSON.stringify(await (async () => { ${body} })())); })();`,
  );
  const { stdout } = await run(file);
  return JSON.parse(stdout.split("OUT")[1]);
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "cdb-reset-"));
  await run("scripts/init-db.ts");
}, 30_000);
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("reset-password", () => {
  it("replaces the password and ends every session", async () => {
    const token = await probe(
      `const u = await repo.verifyPassword("admin@localhost", "first-password");
       return repo.createSession(u!.id).id;`,
    );
    const { stdout } = await run("scripts/reset-password.ts", "Admin@localhost");
    const password = stdout.match(/New password: (\S+)/)![1];
    expect(password.length).toBeGreaterThanOrEqual(16);
    expect(
      await probe(
        `return {
           old: !!(await repo.verifyPassword("admin@localhost", "first-password")),
           now: !!(await repo.verifyPassword("admin@localhost", "${password}")),
           session: repo.findSession("${token}"),
         };`,
      ),
    ).toEqual({ old: false, now: true, session: null });
  }, 30_000);

  it("says so when there is no such account", async () => {
    await expect(
      run("scripts/reset-password.ts", "nobody@example.com"),
    ).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("no account") });
  }, 30_000);
});
