/** 即将发售页。 */
import { section } from "../define";

export default section({
  zh: {
    count: (n: number) => `${n} 个卡包`,
    none: "暂无即将发售的卡包",
    price: "定价",
    revealed: (n: number) => `已公开 ${n} 张`,
    official: "官网",
  },
  ja: {
    count: (n) => `${n} 商品`,
    none: "発売予定のパックはありません",
    price: "希望小売価格",
    revealed: (n) => `公開済み ${n} 枚`,
    official: "公式サイト",
  },
  en: {
    count: (n) => `${n} ${n === 1 ? "set" : "sets"}`,
    none: "No upcoming sets",
    price: "MSRP",
    revealed: (n) => `${n} ${n === 1 ? "card" : "cards"} revealed`,
    official: "Official site",
  },
});
