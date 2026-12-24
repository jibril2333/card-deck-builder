/**
 * No placeholder may name a payment-card field.
 *
 * Safari on iOS reads a field's placeholder to decide what AutoFill should
 * offer, against a fixed keyword list. "card number" and "カード番号" are both
 * on it, so the card search was classified as a credit-card number. The iPhone
 * then gave it a password field's keyboard, which has no Chinese, Japanese or
 * Korean input: the search box could only be typed into in Latin or Greek
 * letters. Chinese was unaffected, because 编号 is not on the list.
 */

import { describe, expect, it } from "vitest";
import { MESSAGES } from "@/lib/i18n/messages";

// The entries of Safari's list (WBSFormAutoFillKeywords.json, macOS 27.2,
// creditCardAutoFill) that copy about trading cards could plausibly contain.
const PAYMENT_CARD =
  /card\s*(number|num|#|holder)|name on card|security code|カード番号|カード名義|セキュリティコード/i;

function placeholders(node: unknown, path: string): [string, string][] {
  if (typeof node === "string") {
    return /placeholder$/i.test(path) ? [[path, node]] : [];
  }
  if (node === null || typeof node !== "object") return [];
  return Object.entries(node).flatMap(([k, v]) =>
    placeholders(v, `${path}.${k}`),
  );
}

describe("placeholders", () => {
  const all = Object.entries(MESSAGES).flatMap(([locale, m]) =>
    placeholders(m, locale),
  );

  it("finds the search box's in every language", () => {
    expect(all.map(([path]) => path)).toEqual(
      expect.arrayContaining([
        "zh.filters.keywordPlaceholder",
        "ja.filters.keywordPlaceholder",
        "en.filters.keywordPlaceholder",
      ]),
    );
  });

  it("never reads as a payment-card field", () => {
    expect(all.filter(([, text]) => PAYMENT_CARD.test(text))).toEqual([]);
  });
});
