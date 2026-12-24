/**
 * The headers next.config.ts puts on every response, checked on one of each
 * kind: a page, a route handler, a static file.
 */
import { expect, test } from "@playwright/test";

for (const path of ["/login", "/digimon", "/api/health", "/icon.svg"]) {
  test(`${path} cannot be framed elsewhere or sniffed`, async ({ request }) => {
    const headers = (await request.get(path)).headers();
    expect(headers["content-security-policy"]).toBe("frame-ancestors 'self'");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-powered-by"]).toBeUndefined();
  });
}

test("what the image proxy returns cannot run as a page", async ({
  request,
}) => {
  // Refused before anything is fetched; the header is on the route either way.
  const res = await request.get(
    "/api/card-image?url=https%3A%2F%2Fexample.com%2Fa.png",
  );
  expect(res.status()).toBe(403);
  const csp = res.headers()["content-security-policy"];
  expect(csp).toContain("sandbox");
  expect(csp).toContain("default-src 'none'");
});
