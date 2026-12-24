import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWithRetry } from "@/lib/scraper/fetch-retry";

/**
 * The two nightly failures this exists for (2026-12-08, 2026-12-17) were a 504
 * and a TCP read timeout on the first page of the Chinese card API. Both are
 * replayed here; so is the 422 that must NOT be retried.
 */
describe("fetchWithRetry", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const fast = { delaysMs: [1, 1] };

  function serve(...answers: (number | Error)[]) {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        const a = answers[Math.min(calls.length - 1, answers.length - 1)];
        if (a instanceof Error) throw a;
        return new Response(String(a), { status: a });
      }),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    return calls;
  }

  function timedOut(): Error {
    return Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("read ETIMEDOUT"), { code: "ETIMEDOUT" }),
    });
  }

  it("tries again after a gateway timeout", async () => {
    const calls = serve(504, 200);
    const res = await fetchWithRetry("https://api.test/page=1", {}, fast);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(2);
  });

  it("tries again when no response arrives at all", async () => {
    const calls = serve(timedOut(), timedOut(), 200);
    const res = await fetchWithRetry("https://api.test/page=1", {}, fast);
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(3);
  });

  it("does not retry an answer — a 4xx comes straight back", async () => {
    const calls = serve(422, 200);
    const res = await fetchWithRetry("https://api.test/?n=", {}, fast);
    expect(res.status).toBe(422);
    expect(calls).toHaveLength(1);
  });

  it("gives up after three attempts and hands back the last response", async () => {
    const calls = serve(503);
    const res = await fetchWithRetry("https://api.test/page=1", {}, fast);
    expect(res.status).toBe(503);
    expect(calls).toHaveLength(3);
  });

  it("rethrows the last network error once it runs out of attempts", async () => {
    serve(timedOut());
    await expect(fetchWithRetry("https://api.test/page=1", {}, fast)).rejects.toThrow(
      "fetch failed",
    );
  });

  it("says in the log what it is retrying and why", async () => {
    serve(timedOut(), 504, 200);
    await fetchWithRetry("https://api.test/page=1", {}, fast);
    const lines = vi.mocked(console.error).mock.calls.map((c) => String(c[0]));
    expect(lines[0]).toContain("ETIMEDOUT");
    expect(lines[1]).toContain("HTTP 504");
  });
});
