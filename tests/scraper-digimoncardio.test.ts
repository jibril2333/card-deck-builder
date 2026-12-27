import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchCatalogue,
  isModernCard,
  toCardRow,
  type ApiCard,
} from "@/lib/scraper/digimoncardio";

/**
 * digimoncard.io returns ONE "second effect block" per card and leaves it to
 * the caller to work out what that block actually is. Getting that wrong is
 * invisible in the data and very visible on the card page, so pin all three
 * branches down.
 */
function api(overrides: Partial<ApiCard> = {}): ApiCard {
  return {
    id: "BT1-001",
    name: "Test",
    type: "Digimon",
    level: 3,
    play_cost: 3,
    evolution_cost: null,
    evolution_color: null,
    evolution_level: null,
    xros_req: null,
    color: "Red",
    color2: null,
    digi_type: null,
    digi_type2: null,
    digi_type3: null,
    digi_type4: null,
    form: null,
    dp: 2000,
    attribute: null,
    rarity: "C",
    stage: null,
    artist: null,
    main_effect: "main text",
    source_effect: "second block",
    alt_effect: null,
    series: null,
    pretty_url: null,
    set_name: null,
    ...overrides,
  };
}

/**
 * The second block is a security effect or an inherited effect, unlabelled.
 * It used to be filed by card type — security on Options and Tamers — and the
 * cards below are the ones that came out in the wrong slot, where the official
 * sites (which leave the other slot empty) could never take them back out.
 */
describe("toCardRow routes the second effect block by its own [Security] timing", () => {
  it("Digimon → inherited effect", () => {
    const r = toCardRow(api({ type: "Digimon" }));
    expect(r.inherited_effect).toBe("second block");
    expect(r.security_effect).toBe("");
    expect(r.dual_effect).toBe("");
  });

  it("an Option's [Security] line → security effect", () => {
    const text = "[Security] Activate this card's [Main] effect.";
    const r = toCardRow(api({ type: "Option", source_effect: text }));
    expect(r.security_effect).toBe(text);
    expect(r.inherited_effect).toBe("");
  });

  it("a Tamer's inherited effect stays an inherited effect (BT12-088)", () => {
    const text = "[Your Turn] This Digimon gets +2000 DP.";
    const r = toCardRow(api({ type: "Tamer", source_effect: text }));
    expect(r.inherited_effect).toBe(text);
    expect(r.security_effect).toBe("");
  });

  it("an Option's inherited effect stays an inherited effect (EX5-070)", () => {
    const text = "[All Turns] When this Digimon would leave the battle area, …";
    const r = toCardRow(api({ type: "Option", source_effect: text }));
    expect(r.inherited_effect).toBe(text);
    expect(r.security_effect).toBe("");
  });

  it("a Digimon's [Security] line is a security effect (AD1-017)", () => {
    const text = "[Security] Give 1 of your opponent's Digimon ＜Security A. -1＞.";
    const r = toCardRow(api({ type: "Digimon", source_effect: text }));
    expect(r.security_effect).toBe(text);
    expect(r.inherited_effect).toBe("");
  });

  it("Dual → the Option HALF, not an inherited effect", () => {
    // This feed has no field for a second card face, so it appends the whole
    // Option half here. Filing it under inherited_effect is what made all 18
    // Dual cards show their Option text labelled 进化元效果.
    const r = toCardRow(
      api({
        type: "Dual",
        source_effect:
          "Use Requirement: Glowing Dawn trait\r\n[Main] Delete 1 Digimon.",
      }),
    );
    expect(r.dual_effect).toBe(
      "Use Requirement: Glowing Dawn trait\r\n[Main] Delete 1 Digimon.",
    );
    expect(r.inherited_effect).toBe("");
    expect(r.security_effect).toBe("");
  });
});

describe("toCardRow rejects things that aren't card text", () => {
  it("drops raw wiki template markup", () => {
    // digimoncard.io is wiki-derived; 42 cards were displaying the literal
    // string "|applinkdp =" as their inherited effect.
    const r = toCardRow(api({ type: "Digimon", source_effect: "|applinkdp =" }));
    expect(r.inherited_effect).toBe("");
  });

  it("routes a leaked label in the SECOND field too", () => {
    // EX10-012 and three siblings kept their genuine security effect here,
    // labelled and in the inherited slot, so the page showed it as 进化元效果.
    // world.digimoncard.com omits the block entirely, so nothing else was ever
    // going to correct it.
    const r = toCardRow(
      api({
        type: "Digimon",
        main_effect: "{Hand} [Main] Do the main thing.",
        source_effect: "Security Effect [Security] Do the security thing.",
      }),
    );
    expect(r.main_effect).toBe("{Hand} [Main] Do the main thing.");
    expect(r.security_effect).toBe("[Security] Do the security thing.");
    expect(r.inherited_effect).toBe("");
  });

  it("drops a 'Card Effect(s)' copy of the main effect", () => {
    const r = toCardRow(
      api({
        type: "Digimon",
        main_effect: "[On Play] Official wording.",
        source_effect: "Card Effect(s) [On Play] Stale mirror wording.",
      }),
    );
    expect(r.main_effect).toBe("[On Play] Official wording.");
    expect(r.inherited_effect).toBe("");
  });

  it("routes a leaked block label to the block it names", () => {
    // When a card has only an inherited effect, io writes it into main_effect
    // with its own label still attached and leaves source_effect empty.
    const r = toCardRow(
      api({
        type: "Digimon",
        main_effect: "Inherited Effect [Your Turn] This Digimon gets +1000 DP.",
        source_effect: "",
      }),
    );
    expect(r.main_effect).toBe("");
    expect(r.inherited_effect).toBe("[Your Turn] This Digimon gets +1000 DP.");
  });
});

describe("toCardRow respects each card type's own field set", () => {
  it("files a Dual card's cost as the Option-side use cost, not a play cost", () => {
    // The official sites print a Dual card's cost cell as the letter "D" — it
    // cannot be played, only digivolved into. The number this API returns
    // there is the DUAL cost; it matched the official value on all 9 Dual
    // cards both sources carry.
    const r = toCardRow(api({ type: "Dual", play_cost: 4 }));
    expect(r.play_cost).toBeNull();
    expect(r.dual_cost).toBe(4);
  });

  it("leaves an ordinary card's play cost alone", () => {
    const r = toCardRow(api({ type: "Digimon", play_cost: 3 }));
    expect(r.play_cost).toBe(3);
    expect(r.dual_cost).toBeNull();
  });
});

describe("toCardRow separates a Link condition from the digivolve line", () => {
  it("splits the two apart when alt_effect carries both", () => {
    // A Link condition is how the card plugs into another Digimon, not how
    // anything digivolves into it, so it must not end up under 进化条件.
    const r = toCardRow(
      api({
        type: "Digimon",
        alt_effect:
          "[Digivolve] Lv.2 w/[Appmon] trait: Cost 0\r\nLink Requirements [Link] [Appmon] trait: Cost 3\r\n(Plug this card in sideways.)",
      }),
    );
    expect(r.evolution_requirements).toBe(
      "[Digivolve] Lv.2 w/[Appmon] trait: Cost 0",
    );
    expect(r.link_requirement).toBe(
      "[Link] [Appmon] trait: Cost 3\n(Plug this card in sideways.)",
    );
  });

  it("leaves an ordinary digivolve line untouched", () => {
    const r = toCardRow(
      api({ type: "Digimon", alt_effect: "[Digivolve] Lv.4 w/[X] trait: Cost 3" }),
    );
    expect(r.evolution_requirements).toBe("[Digivolve] Lv.4 w/[X] trait: Cost 3");
    expect(r.link_requirement).toBe("");
  });
});

describe("toCardRow files an ACE card's Overflow as a special rule", () => {
  it("keeps Overflow out of the inherited slot", () => {
    // Overflow says what happens when the ACE leaves the field. It's printed
    // in the [Special Rule] block and is never an inherited effect; this API
    // has no such field, so it arrives as the second block.
    const r = toCardRow(
      api({
        type: "Digimon",
        source_effect: "Ace Overflow ＜-4＞ (As this card moves from the field…)",
      }),
    );
    expect(r.inherited_effect).toBe("");
    expect(r.special_rule).toContain("Overflow");
  });

  it("still routes an ordinary second block to the inherited slot", () => {
    const r = toCardRow(
      api({ type: "Digimon", source_effect: "[Your Turn] +1000 DP." }),
    );
    expect(r.inherited_effect).toBe("[Your Turn] +1000 DP.");
    expect(r.special_rule).toBe("");
  });
});

describe("toCardRow keeps every trait", () => {
  it("includes the fifth trait the API added in 2026-09", () => {
    // Nine EX12 cards carry one — EX12-047 is Shaman / … / Shambala / TB —
    // and the mapping stopped at the fourth, dropping it without a trace.
    const r = toCardRow(
      api({
        digi_type: "Shaman",
        digi_type2: "Mage",
        digi_type3: "Ancient",
        digi_type4: "Shambala",
        digi_type5: "TB",
      }),
    );
    expect(r.digi_types).toBe("Shaman / Mage / Ancient / Shambala / TB");
  });

  it("still maps a row captured before the field existed", () => {
    const r = toCardRow(api({ digi_type: "Dragon" }));
    expect(r.digi_types).toBe("Dragon");
  });
});

/**
 * The query the whole-catalogue sync sends.
 *
 * An empty `n=` returned every card until 2026-09-11, when the API began
 * answering it with 422 and the nightly refresh failed at its first stage for
 * five days running. Nothing in the response gave it away beforehand, so the
 * only defence is to never send one.
 */
describe("fetchCatalogue", () => {
  afterEach(() => vi.unstubAllGlobals());

  function sentQueries(): string[] {
    const sent: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        sent.push(new URL(String(url)).searchParams.get("n") ?? "<absent>");
        return new Response("[]", {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    return sent;
  }

  it("never sends a blank n — asks for everything with a hyphen instead", async () => {
    const sent = sentQueries();
    await fetchCatalogue();
    await fetchCatalogue("");
    await fetchCatalogue("   ");
    expect(sent).toEqual(["-", "-", "-"]);
  });

  it("passes a real query through untouched", async () => {
    const sent = sentQueries();
    await fetchCatalogue("EX12");
    expect(sent).toEqual(["EX12"]);
  });

  it("reports the status when the API refuses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 422 })),
    );
    await expect(fetchCatalogue()).rejects.toThrow("digimoncard.io HTTP 422");
  });
});

describe("isModernCard", () => {
  const card = (id: string, set_name: ApiCard["set_name"] = []) =>
    isModernCard({ id, set_name });

  it("takes the numbered packs, promos and limited packs", () => {
    for (const id of ["BT26-001", "ST25-01", "RB1-010", "P-035", "LM-027"]) {
      expect(card(id), id).toBe(true);
    }
  });

  it("leaves out the games of the 1990s", () => {
    for (const id of ["DD-001", "BO-12", "ST-01"]) {
      expect(card(id), id).toBe(false);
    }
  });

  it("takes an ALYSION card only when it is printed", () => {
    const deck = "ST-25: STARTER DECK DIGIMON ALYSION RUBEUSDRAMON";
    expect(card("BD01-02", ["ST-25 & ST-26: Welcome Tamers Pack", deck])).toBe(true);
    expect(card("ED01-09", deck)).toBe(true);
    expect(card("BD04-09")).toBe(false);
    expect(card("BD5-004", null)).toBe(false);
    expect(card("BD04-09", ["BD-04: Digimon ALYSION"])).toBe(false);
  });
});
