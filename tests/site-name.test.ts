import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { SITE_NAME } from "@/lib/site";

/** The places that carry the name or the icon and cannot import either. */
describe("the site's name and icon outside the app", () => {
  const dockerfile = fs.readFileSync("Dockerfile", "utf8");
  const label = (k: string) =>
    dockerfile.match(new RegExp(`homepage\\.${k}="([^"]*)"`))?.[1];

  it("the dashboard card uses the site's name and a file that exists", () => {
    expect(label("name")).toBe(SITE_NAME);
    expect(fs.existsSync(label("icon")!.split("@main/")[1])).toBe(true);
  });

  it("the public image does not say where it is deployed", () => {
    expect(label("href")).toBeUndefined();
  });

  it("the README opens with the name", () => {
    expect(fs.readFileSync("README.md", "utf8").split("\n")[0]).toBe(
      `# ${SITE_NAME}`,
    );
  });
});
