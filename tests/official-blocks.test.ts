import { describe, expect, it } from "vitest";
import {
  isPlaceholder,
  planClears,
  printedSlots,
  type CardBlocks,
  type Slot,
} from "@/lib/official-blocks";

/**
 * Every case is a real card from the 2026-12-18 audit of production, as it
 * stood then. The point of the rules is as much what they leave alone (EX10-
 * 012, P-059) as what they clear.
 */
const verdicts = (
  en: Record<string, Slot[]>,
  ja: Record<string, Slot[]>,
) => ({
  en: new Map(Object.entries(en).map(([k, v]) => [k, new Set(v)])),
  ja: new Map(Object.entries(ja).map(([k, v]) => [k, new Set(v)])),
});

const cleared = (cards: CardBlocks[], v: ReturnType<typeof verdicts>) =>
  planClears(cards, v).map((c) => `${c.code}.${c.slot}:${c.rule}`);

describe("isPlaceholder", () => {
  it("is a dash and nothing else", () => {
    for (const s of ["-", "\u30FC", "－", " - ", "—"]) expect(isPlaceholder(s), s).toBe(true);
    for (const s of ["", null, "-1000 DP", "[Your Turn] -", "ー thing"])
      expect(isPlaceholder(s), String(s)).toBe(false);
  });
});

describe("printedSlots", () => {
  it("counts a block only if it holds text", () => {
    expect(
      printedSlots({
        main_effect: "[On Play] Draw 1.",
        security_effect: "",
        inherited_effect: "-",
        link_effect: null,
      }),
    ).toEqual(["main_effect"]);
  });
});

describe("planClears", () => {
  it("clears a placeholder whoever wrote it, with or without verdicts (EX6-015)", () => {
    const card = { code: "EX6-015", main_effect: "[On Play] …", inherited_effect: "-" };
    expect(cleared([card], verdicts({}, {}))).toEqual(["EX6-015.inherited_effect:placeholder"]);
  });

  it("clears a block neither site printed (BT12-088's misfiled security effect)", () => {
    const card = {
      code: "BT12-088",
      main_effect: "[Security] Play this card without paying the cost.",
      security_effect: "[Your Turn] This Digimon gets +2000 DP. (mirror wording)",
      inherited_effect: "[Your Turn] This Digimon gets +2000 DP.",
    };
    const v = verdicts(
      { "BT12-088": ["main_effect", "inherited_effect"] },
      { "BT12-088": ["main_effect", "inherited_effect"] },
    );
    expect(cleared([card], v)).toEqual(["BT12-088.security_effect:unprinted"]);
  });

  it("keeps a block the EN site omits but the JP site prints (EX10-012)", () => {
    const card = { code: "EX10-012", security_effect: "[Security] Play this card." };
    const v = verdicts({ "EX10-012": [] }, { "EX10-012": ["security_effect"] });
    expect(cleared([card], v)).toEqual([]);
  });

  it("needs both sites for 'unprinted': one site's silence is not evidence", () => {
    const card = { code: "AD1-020", security_effect: "[End of Your Turn] …" };
    // Each site missing from this run in turn — a set it has not published,
    // a fetch that failed, a sanity gate that refused the set.
    expect(cleared([card], verdicts({ "AD1-020": [] }, {}))).toEqual([]);
    expect(cleared([card], verdicts({}, { "AD1-020": [] }))).toEqual([]);
  });

  it("clears a copy in the slot the JP site left empty (BT19-019)", () => {
    // The EN site prints the inherited effect twice, once labelled security.
    const text = "[End of Attack] [Once Per Turn] Gain 1 memory.";
    const card = { code: "BT19-019", security_effect: text, inherited_effect: text };
    const v = verdicts(
      { "BT19-019": ["security_effect", "inherited_effect"] },
      { "BT19-019": ["inherited_effect"] },
    );
    expect(cleared([card], v)).toEqual(["BT19-019.security_effect:copy"]);
  });

  it("matches a copy loosely, as the two sites space things differently (BT4-001)", () => {
    const card = {
      code: "BT4-001",
      main_effect: "[When Attacking][Once Per Turn] If this Digimon is level 7, …",
      inherited_effect: "[When Attacking] [Once Per Turn] If this Digimon is level 7, …",
    };
    const v = verdicts(
      { "BT4-001": ["main_effect"] },
      { "BT4-001": ["inherited_effect"] },
    );
    expect(cleared([card], v)).toEqual(["BT4-001.main_effect:copy"]);
  });

  it("leaves a copy alone when the JP site printed neither slot — no way to tell which", () => {
    const text = "[Your Turn] This Digimon gets +2000 DP.";
    const card = { code: "X-1", security_effect: text, inherited_effect: text };
    const v = verdicts(
      { "X-1": ["security_effect", "inherited_effect"] },
      { "X-1": [] },
    );
    expect(cleared([card], v)).toEqual([]);
  });

  it("leaves a block only the EN site prints, when it is not a copy (P-059)", () => {
    // The JP site's main-effect slot is empty for P-059, yet the effect is real.
    const card = {
      code: "P-059",
      main_effect: "[When Digivolving] Trash the top 3 cards of your deck.",
      inherited_effect: "[Your Turn] While you have a [Hiro Amano] …",
    };
    const v = verdicts(
      { "P-059": ["main_effect", "inherited_effect"] },
      { "P-059": ["inherited_effect"] },
    );
    expect(cleared([card], v)).toEqual([]);
  });
});
