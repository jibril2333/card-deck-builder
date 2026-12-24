/** `/api/v1/rules` — the website's 游戏知识 page, in `lang`. */

import { requireCaller } from "@/lib/api/auth";
import { api, json } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import { MESSAGES } from "@/lib/i18n/messages";
import {
  keywordGlossary,
  OFFICIAL_CARD_LIST,
  OFFICIAL_RULES,
  RULES,
} from "@/lib/keyword-glossary";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await requireCaller(req);
  const { lang } = langPair(new URL(req.url));
  const m = MESSAGES[lang].about;
  return json({
    intro: m.intro,
    sections: RULES.map((id) => ({ id, title: m[id], text: m[`${id}Text`] })),
    keywords: keywordGlossary(lang),
    links: [
      { label: m.officialCardList, url: OFFICIAL_CARD_LIST },
      { label: m.comprehensiveRules, url: OFFICIAL_RULES },
    ].map(({ label, url }) => ({ label: label.replace(/[：:]\s*$/, ""), url })),
  });
});
