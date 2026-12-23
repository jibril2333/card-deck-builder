import { describe, expect, it } from "vitest";
import { colorHex, colorSwatch } from "@/lib/games";

describe("colorSwatch", () => {
  it("fills with the card's colour", () => {
    expect(colorSwatch("Red")).toEqual({ background: colorHex("Red") });
    expect(colorSwatch(null)).toEqual({ background: colorHex(null) });
  });

  it("draws black as black with an outline, not as the colour of a panel", () => {
    expect(colorSwatch("Black").background).not.toBe(colorHex("Black"));
    expect(colorSwatch("Black").boxShadow).toContain("inset");
  });
});
