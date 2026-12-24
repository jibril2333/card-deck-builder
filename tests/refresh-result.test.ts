import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { failureReason } from "@/lib/refresh-result";

/** What Node really prints for `code`, stack and all. */
const stderrOf = (code: string) =>
  spawnSync(process.execPath, ["-e", code], { encoding: "utf8" }).stderr;

describe("failureReason", () => {
  it("takes the message, not the stack", () => {
    expect(
      failureReason(stderrOf(`console.error(new Error("page 1: HTTP 504"))`)),
    ).toBe("page 1: HTTP 504");
  });

  it("drops the script's own prefix", () => {
    expect(
      failureReason(
        stderrOf(`console.error("[sync] ERROR:", new TypeError("fetch failed"))`),
      ),
    ).toBe("fetch failed");
  });

  it("adds the cause, which is the half that says something", () => {
    expect(
      failureReason(
        stderrOf(`console.error(new TypeError("fetch failed", {
          cause: Object.assign(new Error("read ETIMEDOUT"), { code: "ETIMEDOUT" }),
        }))`),
      ),
    ).toBe("fetch failed: read ETIMEDOUT");
    // Node's own shape for "no address answered": a code and no message.
    expect(
      failureReason(
        "TypeError: fetch failed\n    at x (y.js:1:1) {\n" +
          "  [cause]: AggregateError [ETIMEDOUT]: \n      at z\n  }\n}\n",
      ),
    ).toBe("fetch failed: ETIMEDOUT");
  });

  it("reads an uncaught error past Node's footer", () => {
    expect(
      failureReason(stderrOf(`throw new RangeError("database is locked")`)),
    ).toBe("database is locked");
  });

  it("reads a refusal, and not the retries before it", () => {
    expect(
      failureReason(
        "[retry] https://example.com — HTTP 504; trying again in 10s\n" +
          "[sets] only 3 packs parsed — Refusing to write.\n",
      ),
    ).toBe("only 3 packs parsed — Refusing to write.");
    // One set's failure, printed on the way, is not why the script stopped.
    expect(
      failureReason(
        "[jp] BT5: fetch/parse failed TypeError: fetch failed\n    at x {\n" +
          "  [cause]: Error: read ECONNRESET\n}\n" +
          "[jp] 2 set(s) failed the sanity gate\n",
      ),
    ).toBe("2 set(s) failed the sanity gate");
  });

  it("is empty when the script said nothing, and never long", () => {
    expect(failureReason("")).toBe("");
    expect(failureReason("\n   \n")).toBe("");
    expect(failureReason(`Error: ${"x".repeat(900)}`).length).toBeLessThan(170);
  });
});
