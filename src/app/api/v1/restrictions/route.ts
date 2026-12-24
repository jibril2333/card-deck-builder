/**
 * `GET /api/v1/restrictions` — the banlist, as the website's 禁制限卡 page
 * shows it.
 *
 * `card` is null for a number the card table does not have.
 */

import { requireCaller } from "@/lib/api/auth";
import { CardLocalizer } from "@/lib/api/dto";
import { api, json } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";
import * as digimon from "@/lib/db/digimon";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await requireCaller(req);
  const langs = langPair(new URL(req.url));
  const limits = digimon.listRestrictions();
  const pairs = digimon.listBannedPairs();

  // A restriction names a card by its number, which is also the card's id.
  const codes = [
    ...new Set([
      ...limits.map((r) => r.identity),
      ...pairs.flatMap((p) => [p.trigger_identity, p.banned_identity]),
    ]),
  ];
  const cards = digimon.getCardsByIds(codes);
  const localizer = new CardLocalizer(codes, langs);
  const entry = (code: string) => {
    const card = cards.get(code);
    return { code, card: card ? localizer.summary(card) : null };
  };

  const banned = new Map<string, string[]>();
  for (const p of pairs) {
    const others = banned.get(p.trigger_identity) ?? [];
    banned.set(p.trigger_identity, [...others, p.banned_identity]);
  }
  const fetched = [...limits, ...pairs].map((r) => r.fetched_at).sort();

  return json({
    items: limits.map((r) => ({
      ...entry(r.identity),
      max_count: r.max_count,
      includes_parallel: r.includes_parallel === 1,
    })),
    pairs: [...banned].map(([trigger, others]) => ({
      trigger: entry(trigger),
      banned: others.map(entry),
    })),
    synced_on: fetched.at(-1)?.slice(0, 10) ?? null,
  });
});
