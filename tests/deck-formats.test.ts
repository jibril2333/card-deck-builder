import { describe, expect, it } from "vitest";
import {
  exportDeckText,
  exportDigimoncardIoUrl,
  parseDecks,
} from "@/lib/deck-formats";

/** The only deck in a text. */
function parseDeckText(text: string) {
  const decks = parseDecks(text);
  expect(decks).toHaveLength(1);
  return decks[0];
}

describe("one deck", () => {
  it("parses qty + code lines", () => {
    const { lines, errors } = parseDeckText(
      [
        "4 BT1-084",
        "3 BT1-086",
        "2 ST1-07",
      ].join("\n"),
    );
    expect(errors).toEqual([]);
    expect(lines).toEqual([
      { qty: 4, code: "BT1-084", name: undefined },
      { qty: 3, code: "BT1-086", name: undefined },
      { qty: 2, code: "ST1-07", name: undefined },
    ]);
  });

  it("parses qty + code + name (canonical export form)", () => {
    const { lines, errors } = parseDeckText(
      [
        "// Mono Red Aggro",
        "",
        "// Egg",
        "4 BT1-001 Botamon",
        "",
        "// Main",
        "4 BT1-084 Greymon",
        "3 BT1-086 Tyrannomon",
      ].join("\n"),
    );
    expect(errors).toEqual([]);
    expect(lines).toEqual([
      { qty: 4, code: "BT1-001", name: "Botamon" },
      { qty: 4, code: "BT1-084", name: "Greymon" },
      { qty: 3, code: "BT1-086", name: "Tyrannomon" },
    ]);
  });

  it('accepts "3x BT1-084" and "3 x BT1-084"', () => {
    const { lines, errors } = parseDeckText(
      ["3x BT1-084", "2 x BT1-085"].join("\n"),
    );
    expect(errors).toEqual([]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ qty: 3, code: "BT1-084" });
    expect(lines[1]).toMatchObject({ qty: 2, code: "BT1-085" });
  });

  it("uppercases card codes on parse", () => {
    const { lines } = parseDeckText("3 bt1-084");
    expect(lines[0].code).toBe("BT1-084");
  });

  it("accepts alt-art codes with _Px suffix", () => {
    const { lines, errors } = parseDeckText("1 BT1-084_P1");
    expect(errors).toEqual([]);
    expect(lines[0].code).toBe("BT1-084_P1");
  });

  it("reports an error for unparseable lines (and continues)", () => {
    const { lines, errors } = parseDeckText(
      ["4 BT1-084", "nonsense line", "3 BT1-086"].join("\n"),
    );
    expect(lines).toHaveLength(2);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/Line 2/);
  });

  it("ignores comments and section dividers", () => {
    const { lines } = parseDeckText(
      [
        "// deck name",
        "# also a comment",
        "===",
        "---",
        "Eggs:",
        "Main",
        "4 BT1-084 Greymon",
      ].join("\n"),
    );
    expect(lines).toHaveLength(1);
  });
});

describe("several decks", () => {
  /** 4 eggs and 50 cards, the way a finished list is written. */
  const whole = (set: string) =>
    [
      `4 Egg ${set}-001`,
      "",
      ...Array.from({ length: 12 }, (_, i) => `4 Card ${set}-0${10 + i}`),
      `2 Card ${set}-030`,
    ].join("\n");
  const shape = (text: string) =>
    parseDecks(text).map((d) => [
      d.name,
      d.lines.reduce((n, l) => n + l.qty, 0),
      d.errors.length,
    ]);

  it("starts a new deck at each name", () => {
    expect(
      shape(
        `冠军 贝尔斯塔兽\n${whole("BT1")}\n\n# BT-26 红混\n${whole("BT2")}\n\nDeck name: Third\n${whole("BT3")}`,
      ),
    ).toEqual([
      ["冠军 贝尔斯塔兽", 54, 0],
      ["BT-26 红混", 54, 0],
      ["Third", 54, 0],
    ]);
  });

  it("reads them out of a chat message", () => {
    expect(
      shape(
        `前三名卡组\n\n**冠军**\n\n\`\`\`text\n${whole("BT1")}\n\`\`\`\n\n**亚军**\n\n\`\`\`text\n${whole("BT2")}\n\`\`\``,
      ),
    ).toEqual([
      ["冠军", 54, 0],
      ["亚军", 54, 0],
    ]);
  });

  it("leaves a deck without a name of its own unnamed", () => {
    expect(shape(`${whole("BT1")}\n亚军\n${whole("BT2")}`)).toEqual([
      [undefined, 54, 0],
      ["亚军", 54, 0],
    ]);
  });

  it("tells a deck one card short from the one after it", () => {
    const short = whole("BT1").replace("2 Card", "1 Card");
    expect(shape(`A\n${short}\nB\n${whole("BT2")}`)).toEqual([
      ["A", 53, 0],
      ["B", 54, 0],
    ]);
  });

  it("keeps the parts of one deck together, whatever they are headed", () => {
    expect(
      shape(
        "My deck\n数码蛋(4张)\n4 Egg BT1-001\nLevel 3\n14 Card BT1-010\n\n" +
          "Digimon (30)\n30 Card BT1-011\nTamers: 6\n6 Card BT1-012",
      ),
      // "Level 3" is on no list of labels, so it is reported and no more.
    ).toEqual([["My deck", 54, 1]]);
  });

  it("does not take a card it cannot read for a name", () => {
    expect(
      shape(`A\n4 Agumon\nOmnimon BT1-084 x3\n${whole("BT1")}`),
    ).toEqual([["A", 54, 2]]);
  });

  it("reports the last line when no cards follow it", () => {
    expect(shape(`A\n${whole("BT1")}\n祝顺利`)).toEqual([["A", 54, 1]]);
    expect(shape("今天天气不错")).toEqual([[undefined, 0, 1]]);
  });
});

describe("exportDeckText / round-trip", () => {
  it("emits '<qty> <name> <code>' (code last), eggs first, no // comments (DCGO)", () => {
    const out = exportDeckText([
      { code: "BT1-084", name: "Greymon", card_type: "Digimon", quantity: 4 },
      { code: "BT1-001", name: "Botamon", card_type: "Digi-Egg", quantity: 4 },
      { code: "BT1-085", name: "MetalGreymon", card_type: "Digimon", quantity: 3 },
    ]);
    // DCGO rejects comments and requires the code as the LAST token.
    expect(out).not.toMatch(/^\s*\/\//m);
    expect(out).toContain("4 Botamon BT1-001");
    expect(out).toContain("4 Greymon BT1-084");
    expect(out).toContain("3 MetalGreymon BT1-085");
    // Every non-blank line must end with the card code.
    for (const ln of out.split("\n").filter((l) => l.trim())) {
      expect(ln).toMatch(/[A-Z]+\d*-\d+(?:_[A-Za-z0-9]+)?$/);
    }
    // Egg card appears before the main-deck cards.
    expect(out.indexOf("BT1-001")).toBeLessThan(out.indexOf("BT1-084"));
  });

  it("round-trips: export -> parse yields the same stacks", () => {
    const cards = [
      { code: "BT1-084", name: "Greymon", card_type: "Digimon", quantity: 4 },
      { code: "BT1-001", name: "Botamon", card_type: "Digi-Egg", quantity: 4 },
      { code: "BT1-085", name: "MetalGreymon", card_type: "Digimon", quantity: 3 },
    ];
    const text = exportDeckText(cards);
    const { lines, errors } = parseDeckText(text);
    expect(errors).toEqual([]);
    const sumByCode = new Map(lines.map((l) => [l.code, l.qty]));
    expect(sumByCode.get("BT1-084")).toBe(4);
    expect(sumByCode.get("BT1-001")).toBe(4);
    expect(sumByCode.get("BT1-085")).toBe(3);
    expect(sumByCode.size).toBe(3);
  });
});

describe("exportDigimoncardIoUrl", () => {
  it("emits the canonical URL format", () => {
    const url = exportDigimoncardIoUrl([
      { code: "BT1-016", name: "x", card_type: "Digimon", quantity: 4 },
      { code: "BT1-010", name: "x", card_type: "Digimon", quantity: 4 },
      { code: "BT1-019", name: "x", card_type: "Digimon", quantity: 3 },
    ]);
    expect(url).toBe(
      "https://digimoncard.io/deckbuilder/?deck=4+BT1-010,4+BT1-016,3+BT1-019",
    );
  });
});
