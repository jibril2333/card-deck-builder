/** 卡包页。 */
import { section } from "../define";

export default section({
  zh: {
    count: (n: number) => `${n} 个卡包`,
    none: "暂无卡包",
    upcoming: "即将发售",
    noUpcoming: "暂无即将发售的卡包",
    price: "定价",
    revealed: (n: number) => `已公开 ${n} 张`,
    cards: (n: number) => `收录 ${n} 张`,
    official: "官网",
  },
  ja: {
    count: (n) => `${n} 商品`,
    none: "パックはありません",
    upcoming: "発売予定",
    noUpcoming: "発売予定のパックはありません",
    price: "希望小売価格",
    revealed: (n) => `公開済み ${n} 枚`,
    cards: (n) => `収録 ${n} 枚`,
    official: "公式サイト",
  },
  en: {
    count: (n) => `${n} ${n === 1 ? "set" : "sets"}`,
    none: "No sets",
    upcoming: "Upcoming sets",
    noUpcoming: "No upcoming sets",
    price: "MSRP",
    revealed: (n) => `${n} ${n === 1 ? "card" : "cards"} revealed`,
    cards: (n) => `${n} ${n === 1 ? "card" : "cards"}`,
    official: "Official site",
  },
});
