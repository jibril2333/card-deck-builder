import { describe, expect, it } from "vitest";
import { parseReleaseDate, parseReleases } from "@/lib/scraper/releases";

const PAGE = "https://digimoncard.com/products/";

/** Shaped like the real page, whitespace and all. */
const product = (
  kind: string,
  href: string,
  title: string,
  date: string | null,
  price = "240円（税込）",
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
  </ul>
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
        name: "ブースターパック ABYSS OF X",
        release_date: "2027-03-06",
        price: 240,
        image_url: "https://digimoncard.com/images/products/pack/ver28/img_pkg.png",
        page_url: "https://digimoncard.com/products/pack/ver28/",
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

  it("leaves out sleeves and Premium Bandai boxes", () => {
    const html = [
      product("goods", "goods/sleeve_20.php", "デジモンカードゲーム スリーブ Ver.4", "2026年12月"),
      product("premium", "goods/royal-knights.php", "デジモンカードゲーム PREMIUM BATTLE SET【PB-27】", "2027年3月"),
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
