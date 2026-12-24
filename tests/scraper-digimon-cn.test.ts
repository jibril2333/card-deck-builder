import { describe, expect, it } from "vitest";
import {
  cleanEffect,
  cnEvolutionCost,
  splitCnDual,
  splitCnLink,
  splitCnOverflow,
  splitCnRequirements,
} from "@/lib/scraper/digimon-cn";

// Strings below are copied verbatim out of dtcgweb-api.digimoncard.cn
// responses, "enter" line-break tokens and all.

describe("cleanEffect", () => {
  it("turns the literal 'enter' token into newlines and collapses blanks", () => {
    expect(cleanEffect("A效果enter\n\nB效果enter\nC效果")).toBe(
      "A效果\nB效果\nC效果",
    );
  });

  it("treats '-' and blank as absent", () => {
    expect(cleanEffect("-")).toBeNull();
    expect(cleanEffect("   ")).toBeNull();
    expect(cleanEffect(null)).toBeNull();
  });
});

describe("splitCnRequirements", () => {
  it("peels a leading 〔进化〕 line into the requirement field", () => {
    const { main, req } = splitCnRequirements(
      "〔进化〕拥有“光辉黎明”特征的Lv.4：费用3\n" +
        "【进化时】【攻击时】[每回合1次]可丢弃我方驯兽师下方正面朝下的卡牌中最下方的1张。",
    );
    expect(req).toBe("〔进化〕拥有“光辉黎明”特征的Lv.4：费用3");
    expect(main).toBe(
      "【进化时】【攻击时】[每回合1次]可丢弃我方驯兽师下方正面朝下的卡牌中最下方的1张。",
    );
  });

  it("takes several consecutive requirement lines (BT18-041 has 进化 + 合步)", () => {
    const { main, req } = splitCnRequirements(
      "〔进化〕拥有“NSp”特征的Lv.5：费用3\n" +
        "〔合步〕蓝色/黄色Lv.5+绿色/黑色Lv.5：费用0 将指定的2只数码宝贝重叠\n" +
        "【登场时】直到对方的回合结束为止。",
    );
    expect(req?.split("\n")).toHaveLength(2);
    expect(main).toBe("【登场时】直到对方的回合结束为止。");
  });

  it("also peels a leading 数码合体 line (EX6-031 puts it above 〔进化〕)", () => {
    const { main, req } = splitCnRequirements(
      "数码合体-2：“三藏兽”×“悟空兽”；\n" +
        "〔进化〕“三藏兽”/“悟空兽”：费用6\n" +
        "【登场时】【进化时】给与所有的数码宝贝《安防攻击-1》效果。",
    );
    expect(req?.split("\n")).toHaveLength(2);
    expect(main).toBe("【登场时】【进化时】给与所有的数码宝贝《安防攻击-1》效果。");
  });

  it("stops at the first line it doesn't recognize", () => {
    const { main, req } = splitCnRequirements(
      "〔进化〕费用3\n【登场时】做事\n〔进化〕这一行不在开头",
    );
    expect(req).toBe("〔进化〕费用3");
    expect(main).toBe("【登场时】做事\n〔进化〕这一行不在开头");
  });

  it("leaves an ordinary effect body completely alone", () => {
    const body = "【登场时】可以从我方手牌登场1张“拉布拉兽”。\n【我方的回合】…";
    expect(splitCnRequirements(body)).toEqual({ main: body, req: null });
    expect(splitCnRequirements(null)).toEqual({ main: null, req: null });
  });
});

describe("splitCnDual", () => {
  it("lifts the Option half out of the inherited-effect field, rule and all", () => {
    const r = splitCnDual(
      "选项：最终审判\n" +
        "《使用条件《特征“光辉黎明”》》（我方存在指定的卡牌也可以无视颜色条件）\n" +
        "【主要】直到回合结束为止，我方的1只数码宝贝获得《速攻》效果。\n" +
        "【技艺进化】（使用后，可以将我方的卡牌不支付费用进化成此卡牌以代替丢弃）",
    );
    expect(r.inherited).toBeNull();
    expect(r.dualName).toBe("最终审判");
    // The DUAL Rule is a trailing line in CN but its own labelled block on the
    // official sites — split it so all three languages render the same shape.
    expect(r.dualEffect).toBe(
      "《使用条件《特征“光辉黎明”》》（我方存在指定的卡牌也可以无视颜色条件）\n" +
        "【主要】直到回合结束为止，我方的1只数码宝贝获得《速攻》效果。",
    );
    expect(r.dualRule).toBe(
      "【技艺进化】（使用后，可以将我方的卡牌不支付费用进化成此卡牌以代替丢弃）",
    );
  });

  it("keeps an unrecognized trailing line in the effect rather than losing it", () => {
    const r = splitCnDual(
      "选项：某卡\n【主要】做事。\n【未来的新规则】（尚未见过的规则）",
    );
    expect(r.dualEffect).toBe("【主要】做事。\n【未来的新规则】（尚未见过的规则）");
    expect(r.dualRule).toBeNull();
  });

  it("leaves a genuine inherited effect untouched", () => {
    const inherited =
      "【双方的回合】此数码宝贝获得进化源中名称包含“伽马兽”的卡牌的所有效果。";
    expect(splitCnDual(inherited)).toEqual({
      inherited,
      dualName: null,
      dualEffect: null,
      dualRule: null,
    });
    expect(splitCnDual(null)).toEqual({
      inherited: null,
      dualName: null,
      dualEffect: null,
      dualRule: null,
    });
  });
});

describe("splitCnLink", () => {
  it("lifts a Link card's three blocks out of the inherited-effect field", () => {
    const r = splitCnLink(
      "〈链接〉特征“应用兽”：费用1（从手牌/战斗区中，将此卡牌以横向状态插入战斗区中指定的数码宝贝中）\n" +
        "【DP+2000】\n" +
        "《突进》（当此数码宝贝进行攻击时，可以将攻击对象变更为对方1只DP最高且处于活跃状态的数码宝贝）",
    );
    expect(r.inherited).toBeNull();
    expect(r.linkRequirement).toContain("〈链接〉");
    // Numeric, so the page reads the same whichever site filled it in — JP
    // prints "DP+2000", EN prints "+2000 DP", CN prints "【DP+2000】".
    expect(r.linkDp).toBe(2000);
    expect(r.linkEffect).toBe(
      "《突进》（当此数码宝贝进行攻击时，可以将攻击对象变更为对方1只DP最高且处于活跃状态的数码宝贝）",
    );
  });

  it("leaves a genuine inherited effect alone", () => {
    const inherited = "【双方的回合】此数码宝贝获得进化源中的所有效果。";
    expect(splitCnLink(inherited)).toEqual({
      inherited,
      linkRequirement: null,
      linkDp: null,
      linkEffect: null,
    });
    expect(splitCnLink(null).inherited).toBeNull();
  });
});

describe("cnEvolutionCost", () => {
  it("splits the full-width-semicolon alternatives onto their own lines", () => {
    // Matches how the official sites split 進化条件1 / 進化条件2, so
    // EvolutionCost renders one row per alternative in every language.
    expect(cnEvolutionCost("绿Lv.4起4；黑Lv.4起4")).toBe("绿Lv.4起4\n黑Lv.4起4");
    expect(cnEvolutionCost("红Lv.2起0")).toBe("红Lv.2起0");
  });

  it("treats blank and '-' as absent", () => {
    expect(cnEvolutionCost("-")).toBeNull();
    expect(cnEvolutionCost("")).toBeNull();
    expect(cnEvolutionCost(null)).toBeNull();
  });
});

/** The three shapes the feed uses, each from a real card (2026-12-22). */
describe("splitCnOverflow", () => {
  const rule = "《溢出<-3>》（若从区域或卡牌的下方，被送到除此以外的场所的场合，则内存值-3）";

  it("takes the rule when it is the whole field (BT19-064 and 72 others)", () => {
    expect(splitCnOverflow(rule)).toEqual({ inherited: null, specialRule: rule });
  });

  it("keeps an inherited effect the rule follows (BT19-011)", () => {
    const inh = "【双方的回合】此数码宝贝的DP消灭效果上限+3000。";
    expect(splitCnOverflow(`${inh}\n${rule}`)).toEqual({ inherited: inh, specialRule: rule });
  });

  it("keeps an inherited effect the rule precedes (LM-025)", () => {
    const inh = "【攻击时】[每回合1次]将对方的1只数码宝贝《退化1》。";
    const bracketed = "《溢出《-3》》（若从战斗区或卡牌的下方，被送到除此以外的场所的场合，则内存值-3）";
    expect(splitCnOverflow(`${bracketed}\n${inh}`)).toEqual({ inherited: inh, specialRule: bracketed });
  });

  it("passes an ordinary inherited effect through", () => {
    const inh = "【我方的回合】对方废弃区中有5张或更多卡牌的期间，此数码宝贝的DP+1000。"; // BT2-009
    expect(splitCnOverflow(inh)).toEqual({ inherited: inh, specialRule: null });
    expect(splitCnOverflow(null)).toEqual({ inherited: null, specialRule: null });
  });
});
