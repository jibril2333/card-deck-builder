import { describe, expect, it } from "vitest";
import { parseSetCards } from "@/lib/scraper/set-cards";

/** Shaped like the real page: `id` is the printing, `from` its source. */
const entry = (id: string, from: string) => `
<li class="image_lists_item data page-1">
  <a class="card_img" href="javascript:void(0);" data-src="#${id}"></a>
  <div class="popupCol" id="${id}">
    <dl class="cardInfoBox"><dt class="cardInfoTit">[進化元効果]</dt>
      <dd class="cardInfoData">名称に「BT9-999」を含む</dd></dl>
    <dl class="cardInfoBox">
      <dt class="cardInfoTit">入手情報</dt>
      <dd class="cardInfoData">
        ${from}              <ul class="cardInfoLink"><li>カードリスト</li></ul>
      </dd>
    </dl>
  </div>
</li>`;

describe("parseSetCards", () => {
  it("lists each card once, reprints included", () => {
    const html =
      entry("BT18-001", "ブースターパック エレメントサクセサー【BT-18】") +
      entry("BT18-001_P1", "ブースターパック エレメントサクセサー【BT-18】") +
      entry("EX2-044_P2", "ブースターパック エレメントサクセサー【BT-18】") +
      entry("BT18-TOKEN", "ブースターパック エレメントサクセサー【BT-18】");
    expect(parseSetCards(html, { code: "BT-18", name: "" })).toEqual([
      "BT18-001",
      "EX2-044",
      "BT18-TOKEN",
    ]);
  });

  it("leaves out what came with a box or a campaign", () => {
    const html =
      entry("BT24-001", "ブースターパック TIME STRANGER【BT-24】") +
      entry("BT17-087_P3", "ブースターパック TIME STRANGER【BT-24】 BOX購入特典") +
      entry("BT2-004_P5", "アドバンスデッキ【ST-14】特典再録カード");
    expect(parseSetCards(html, { code: "BT-24", name: "" })).toEqual(["BT24-001"]);
  });

  it("reads past a notice after the source", () => {
    const html = entry(
      "BT9-088",
      "ブースターパック Xレコード【BT-09】<br><a href='#'>※お知らせがあります</a>",
    );
    expect(parseSetCards(html, { code: "BT-09", name: "" })).toEqual(["BT9-088"]);
  });

  it("goes by the name of a product without a number", () => {
    const html =
      entry("BT6-112_P2", "プレミアムバインダーセット") +
      entry("BT3-058_P1", "TAMER'S SELECTION BOX 超！テイマーバトル2022（ダークドラモン）") +
      entry("BT2-033_P1", "TAMER'S EVOLUTION BOX2【PB-06】") +
      entry("BT1-010_P2", "メモリアルコレクション01");
    const of = (code: string, name: string) => parseSetCards(html, { code, name });
    // The cards can leave out the year.
    expect(of("premium_binderset2023", "プレミアムバインダーセット2023")).toEqual(["BT6-112"]);
    expect(
      of("tamer_selection_box2022", "TAMER’S SELECTION BOX 超!テイマーバトル2022 （ダークドラモン）"),
    ).toEqual(["BT3-058"]);
    expect(of("25th_memorialcollection", "メモリアルコレクション 25th Anniversary")).toEqual([]);
  });

  it("finds nothing on a page of another shape", () => {
    expect(parseSetCards("<html></html>", { code: "BT-18", name: "" })).toEqual([]);
  });
});
