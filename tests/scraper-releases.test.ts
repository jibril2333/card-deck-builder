import { describe, expect, it } from "vitest";
import {
  codeInCards,
  eventOf,
  keyOfPage,
  parseEventStart,
  parseReleaseDate,
  parseReleases,
} from "@/lib/scraper/releases";

const PAGE = "https://digimoncard.com/products/";

/** Shaped like the real page, whitespace and all. */
const product = (
  kind: string,
  href: string,
  title: string,
  date: string | null,
  price = "240円（税込）",
  /** The card list button: with a link, still without one, or not there. */
  cards?: string,
) => `
<article class="genrecol-pack spec itemWrap framecorner is-anchor js-${kind}" data-url="${href}">
  <div class="image"><img src="../images/products/${href}img_pkg.png" alt=""></div>
  <h4 class="prodname">${title}</h4>
  <ul>${
    date === null
      ? ""
      : `
    <li><dl class="release">
      <dt>
        発売日              </dt>
      <dd>${date}</dd>
    </dl></li>`
  }
    <li><dl class="maker"><dt>メーカー希望小売価格</dt><dd>${price}</dd></dl></li>
  </ul>${
    cards === undefined
      ? ""
      : cards === ""
        ? '<a class="btn_smallest unreleased"><span>カードリスト</span></a>'
        : `<a class="btn_smallest" href="${cards}"><span>カードリスト</span></a>`
  }
</article>`;

describe("parseReleases", () => {
  it("reads code, title, date, price and links", () => {
    const html = product(
      "pack",
      "pack/ver28/",
      "デジモンカードゲーム ブースターパック<br>ABYSS OF X【BT-28】",
      "2027年3月6日（土）",
    );
    expect(parseReleases(html, PAGE)).toEqual([
      {
        code: "BT-28",
        premium: false,
        name: "ブースターパック ABYSS OF X",
        release_date: "2027-03-06",
        price: 240,
        image_url: "https://digimoncard.com/images/products/pack/ver28/img_pkg.png",
        page_url: "https://digimoncard.com/products/pack/ver28/",
        cards_url: null,
      },
    ]);
  });

  it("reads the English page's titles", () => {
    const html = product(
      "deck",
      "/products/deck/st-27/",
      "DIGIMON CARD GAME <br>Diaboromon [ST-27]",
      "March 5, 2027",
      "31.99 USD",
    );
    expect(parseReleases(html, "https://world.digimoncard.com/products/")).toMatchObject([
      { code: "ST-27", name: "Diaboromon", release_date: null, price: null },
    ]);
  });

  it("takes what Premium Bandai sells with cards in it, and no playmats", () => {
    const html = [
      product("premium", "goods/royal-knights.php", "デジモンカードゲーム PREMIUM BATTLE SET【PB-27】", "2027年3月", "6,600円（税込み）", ""),
      product("premium", "goods/omegamon-binder-set.php", "デジモンカードゲーム オメガモンバインダーセット【PB-19】", "2025年1月発送予定", "8,000円（税込）", "/cards/?search=true&notes=オメガモン【PB-19】"),
      product("premium", "goods/playmat_wargreymon.php", "デジモンカードゲーム プレイマット ウォーグレイモン【PB-03】", "2021年6月"),
    ].join("");
    expect(parseReleases(html, PAGE)).toMatchObject([
      { code: "PB-27", release_date: "2027-03", cards_url: null },
      {
        code: "PB-19",
        cards_url: `https://digimoncard.com/cards/?search=true&notes=${encodeURIComponent("オメガモン【PB-19】")}`,
      },
    ]);
  });

  it("keeps a product with cards but no number, whoever sells it", () => {
    const html = [
      product("premium", "goods/nexus-of-digimon/", "デジモンカードゲーム TAMER’S CARD SET", "2026年11月より 順次発送予定", "24,200円（税込）", "/cards/?free=x"),
      product("premium", "goods/sleeve_digimon25th.php", "デジモンカードゲーム スリーブセット", "2022年11月発送予定"),
      product("premium", "goods/next.php", "デジモンカードゲーム NEXT SET", "2027年5月", "3,000円（税込）", ""),
      product("goods", "goods/world-tamers-box-01.php", "デジモンカードゲーム WORLD TAMER'S BOX", "2025年4月", "3,000円（税込）", "/cards/?free=y"),
    ].join("");
    expect(parseReleases(html, PAGE)).toMatchObject([
      { code: null, premium: true, name: "TAMER’S CARD SET", release_date: "2026-11" },
      { code: null, premium: true, name: "NEXT SET", cards_url: null },
      { code: null, premium: false, name: "WORLD TAMER'S BOX", release_date: "2025-04" },
    ]);
  });

  it("leaves out sleeves", () => {
    const html = [
      product("goods", "goods/sleeve_20.php", "デジモンカードゲーム スリーブ Ver.4", "2026年12月"),
      product("goods", "goods/limited-lm-07.php", "デジモンカードゲーム リミテッドカードパック ANOTHER KNIGHT【LM-07】", "2026年3月発送予定", "3,300円（税込）"),
    ].join("");
    expect(parseReleases(html, PAGE)).toMatchObject([
      { code: "LM-07", release_date: "2026-03", price: 3300 },
    ]);
  });

  it("takes the site's other hyphen for one", () => {
    const html = product("deck", "deck/st-11/", "デジモンカードゲーム スペシャルエントリーセット【ST‐11】", "2022年3月25日（金）");
    expect(parseReleases(html, PAGE)).toMatchObject([
      { code: "ST-11", name: "スペシャルエントリーセット" },
    ]);
  });

  it("does not borrow the next product's date", () => {
    const html =
      product("goods", "goods/limited-lm-09.php", "デジモンカードゲーム DISTANCIA CERO【LM-09】", null) +
      product("deck", "deck/st-24/", "デジモンカードゲーム DIGIMON SAVERS【ST-24】", "2026年5月16日（土）");
    expect(parseReleases(html, PAGE).map((r) => r.release_date)).toEqual([
      null,
      "2026-05-16",
    ]);
  });
});

describe("codeInCards", () => {
  const from = (source: string) =>
    `<dl><dt class="cardInfoTit">入手情報</dt>
      <dd class="cardInfoData">
        ${source}              <ul></ul></dd></dl>`;

  it("reads the number off the cards, however the name is spaced", () => {
    const html = from("TAMER'S CARD SET -NEXUS-【PB-24】");
    expect(codeInCards(html, "TAMER’S CARD SET  - NEXUS -")).toBe("PB-24");
  });

  it("does not take another product's number", () => {
    // One product's button leads to the cards of another.
    const html = from("TAMER'S EVOLUTION BOX2【PB-06】");
    expect(codeInCards(html, "メモリアルコレクション 25th Anniversary")).toBeNull();
    expect(codeInCards(from("メモリアルレジェンドコレクション"), "メモリアルレジェンドコレクション")).toBeNull();
  });
});

describe("keyOfPage", () => {
  it("is the name of the product's page", () => {
    expect(keyOfPage(`${PAGE}goods/d-storage-set.php`)).toBe("d-storage-set");
    expect(keyOfPage(`${PAGE}goods/nexus-of-digimon/`)).toBe("nexus-of-digimon");
  });
});

describe("the date of a pack sold at an event first", () => {
  it("follows the product page to the event and reads its first day", () => {
    const productPage = `
      <nav><a href="/event/2025/other/">イベント</a></nav>
      <main id="mainCol"><a class="btn" href="../../event/2026/dc1-gp/season2/">DC-1</a></main>`;
    expect(eventOf(productPage, "https://digimoncard.com/products/goods/limited-lm-09.php")).toBe(
      "https://digimoncard.com/event/2026/dc1-gp/season2/",
    );
    expect(
      parseEventStart(`<dl>
        <dt>開催日時</dt>
        <dd>2026年12月26日(土) ～ 2027年1月17日(日)</dd></dl>`),
    ).toBe("2026-12-26");
  });

  it("takes the game's own day at BANDAI CARD GAMES Fest", () => {
    const fest = "https://www.bandaicardgames-fest.com/26-27/jp/tokyo/";
    expect(eventOf(`<main><a class="btn" href="${fest}" target="_blank"></a></main>`, PAGE)).toBe(fest);
    expect(
      parseEventStart(`
        <h5>開催日程</h5> <p>2027年2月20日(土) ～ 2月21日(日) / 3月6日(土) ～ 3月7日(日)</p>
        <h6>UNION ARENA</h6> <p>開催日程：2027年2月20日(土) ～ 2月21日(日)<br>TOC</p>
        <h6>バトルスピリッツ</h6> <h6>デジモンカードゲーム\u200B</h6>
        <p>開催日程：2027年3月6日(土) ～ 3月7日(日)<br>池袋</p>`),
    ).toBe("2027-03-06");
  });

  it("is null without one", () => {
    expect(eventOf("<main></main>", PAGE)).toBeNull();
    expect(parseEventStart("<dl></dl>")).toBeNull();
  });
});

describe("parseReleaseDate", () => {
  it("keeps to the month when that is all there is", () => {
    expect(parseReleaseDate("2027年1月発送予定")).toBe("2027-01");
    expect(parseReleaseDate("2026年11月より 順次発送予定")).toBe("2026-11");
  });

  it("is null for anything else", () => {
    expect(parseReleaseDate("")).toBeNull();
    expect(parseReleaseDate("未定")).toBeNull();
  });
});
