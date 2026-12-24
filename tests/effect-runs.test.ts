import { describe, expect, it } from "vitest";
import { effectRuns } from "@/lib/cards/effect-runs";

const kinds = (s: string) => effectRuns(s).map((r) => [r.kind, r.text]);

describe("effectRuns", () => {
  it("cuts a sentence into its tags and the words between", () => {
    expect(kinds("【登场时】［每回合1次］获得《阻挡者》。")).toEqual([
      ["timing", "【登场时】"],
      ["limiter", "［每回合1次］"],
      ["text", "获得"],
      ["keyword", "《阻挡者》"],
      ["text", "。"],
    ]);
  });

  it("keeps a nested 《》 whole", () => {
    expect(kinds("《使用条件《特征“光辉黎明”》》")).toEqual([
      ["keyword", "《使用条件《特征“光辉黎明”》》"],
    ]);
  });

  it("boxes only the marker of a requirement line wrapped in 【】", () => {
    expect(kinds("【数码合体-2：“高吼兽”×“弩炮兽”】")).toEqual([
      ["special", "数码合体-2："],
      ["text", "“高吼兽”×“弩炮兽”"],
    ]);
  });

  it("loses nothing else", () => {
    const text = "[On Play] Reveal 3.\n＜Rush＞ [Greymon] (Rule)";
    expect(effectRuns(text).map((r) => r.text).join("")).toBe(text);
  });
});
