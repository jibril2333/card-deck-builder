/** `/api/v1` 返回给用户看的提示。只有开发者会遇到的参数错误不在这里。 */
import { section } from "../define";

export default section({
  zh: {
    notFound: "对象不存在。",
    noDeck: "卡组不存在。",
    noPool: "卡池不存在。",
    noCard: "卡牌不存在。",
    noNote: "备忘不存在。",
    noPasskey: "Passkey 不存在。",
    notInDeck: "卡组中没有这张卡。",
    notInPool: "卡池中没有这张卡。",
    loginFirst: "请先登录。",
    sessionExpired: "会话已过期,请重新登录。",
    ownDecksOnly: "只能修改自己的卡组。",
    ownNotesOnly: "只能查看自己卡组的调整备忘。",
    adminOnly: "仅管理员可用。",
    changedElsewhere: "卡组已在其他设备上改动,请刷新后重试。",
    deckLocked: "卡组已锁定,解锁后才能修改。",
    serverError: "服务器出错,请稍后重试。",
    deckName: "卡组名为 1 到 100 个字符。",
    poolName: "卡池名为 1 到 100 个字符。",
    notesTooLong: "备注过长。",
    reasonTooLong: "理由过长。",
    listTooLong: "卡组文本过长。",
    coverNotInDeck: "封面必须是卡组中的卡。",
    twoColors: "最多同时选择两种颜色。",
    pairRefused: (others: string[]) =>
      others.length
        ? `与 ${others.join("、")} 不能同时加入,未加入`
        : "与卡组中的其他卡不能同时加入,未加入",
    bannedRefused: "这张卡在禁止卡表上,未加入",
    capped: (cap: number, kept: number) => `限 ${cap} 张,已保留 ${kept} 张`,
    heldCapped: (n: number) => `最多记录 ${n} 张`,
    overLimit: (name: string, max: number, has: number) =>
      `${name} 限 ${max} 张,当前 ${has} 张`,
    bannedPair: (name: string, other: string) =>
      `${name} 与 ${other} 不能同时加入`,
  },
  ja: {
    notFound: "対象が見つかりません。",
    noDeck: "デッキが見つかりません。",
    noPool: "共有プールが見つかりません。",
    noCard: "カードが見つかりません。",
    noNote: "メモが見つかりません。",
    noPasskey: "パスキーが見つかりません。",
    notInDeck: "このカードはデッキに入っていません。",
    notInPool: "このカードは共有プールにありません。",
    loginFirst: "ログインしてください。",
    sessionExpired: "セッションの有効期限が切れました。もう一度ログインしてください。",
    ownDecksOnly: "変更できるのは自分のデッキのみです。",
    ownNotesOnly: "調整メモを表示できるのは自分のデッキのみです。",
    adminOnly: "管理者のみ使用できます。",
    changedElsewhere:
      "デッキは他のデバイスで変更されました。更新してから再試行してください。",
    deckLocked: "デッキはロック中です。ロックを解除すると変更できます。",
    serverError:
      "サーバーでエラーが発生しました。しばらくしてから再試行してください。",
    deckName: "デッキ名は 1 ～ 100 文字で入力してください。",
    poolName: "共有プール名は 1 ～ 100 文字で入力してください。",
    notesTooLong: "メモが長すぎます。",
    reasonTooLong: "理由が長すぎます。",
    listTooLong: "デッキのテキストが長すぎます。",
    coverNotInDeck: "カバーに設定できるのはデッキ内のカードのみです。",
    twoColors: "同時に選択できる色は 2 色までです。",
    pairRefused: (others) =>
      others.length
        ? `${others.join("、")} と同時に採用できないため、追加していません`
        : "デッキ内の他のカードと同時に採用できないため、追加していません",
    bannedRefused: "禁止カードのため、追加していません",
    capped: (cap, kept) => `制限 ${cap} 枚のため、${kept} 枚にしました`,
    heldCapped: (n) => `記録できるのは ${n} 枚までです`,
    overLimit: (name, max, has) => `${name} は制限 ${max} 枚、現在 ${has} 枚`,
    bannedPair: (name, other) => `${name} と ${other} は同時に採用できません`,
  },
  en: {
    notFound: "Not found.",
    noDeck: "This deck does not exist.",
    noPool: "This shared pool does not exist.",
    noCard: "This card does not exist.",
    noNote: "This note does not exist.",
    noPasskey: "This passkey does not exist.",
    notInDeck: "This card is not in the deck.",
    notInPool: "This card is not in the shared pool.",
    loginFirst: "Log in first.",
    sessionExpired: "Your session has expired. Log in again.",
    ownDecksOnly: "You can only change your own decks.",
    ownNotesOnly: "You can only see the swap notes of your own decks.",
    adminOnly: "Administrators only.",
    changedElsewhere:
      "This deck was changed on another device. Refresh and try again.",
    deckLocked: "This deck is locked. Unlock it to make changes.",
    serverError: "The server ran into an error. Try again later.",
    deckName: "A deck name is 1 to 100 characters.",
    poolName: "A shared pool name is 1 to 100 characters.",
    notesTooLong: "The notes are too long.",
    reasonTooLong: "The reason is too long.",
    listTooLong: "The deck list is too long.",
    coverNotInDeck: "The cover has to be a card in the deck.",
    twoColors: "Pick at most two colors.",
    pairRefused: (others) =>
      others.length
        ? `Not added: it cannot share a deck with ${others.join(", ")}`
        : "Not added: it cannot share a deck with another card in it",
    bannedRefused: "Not added: this card is banned",
    capped: (cap, kept) => `Limited to ${cap}; kept ${kept}`,
    heldCapped: (n) => `At most ${n} can be recorded`,
    overLimit: (name, max, has) => `${name}: limited to ${max}, has ${has}`,
    bannedPair: (name, other) => `${name} cannot share a deck with ${other}`,
  },
});
