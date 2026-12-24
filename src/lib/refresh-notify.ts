/**
 * What a refresh should push to the phone.
 *
 * The refresh already writes a changelog (scripts/diff-refresh.ts) and a status
 * file, but both of them only exist if you go and look. The two things worth
 * interrupting someone for are a banlist move — it can invalidate a deck you
 * already built — and a refresh that FAILED, because a silent failure means
 * the data quietly stops being current and nothing says so.
 *
 * The third is a price: a card you are still short of got cheaper, which is
 * only worth knowing while it lasts (lib/price-watch decides what counts).
 *
 * A run that changed nothing sends nothing. That's most weeks, and a weekly
 * "no news" notification is how people learn to swipe the channel away.
 */

import admin from "./i18n/sections/admin";
import { ntfyReady, type NtfyConfig } from "./ntfy-config";
import { formatPrice } from "./price-format";
import type { PriceDrop } from "./price-watch";
import type { RefreshFailure, RefreshOutcome } from "./refresh-result";

/** The JSON summary `diff-refresh.ts` prints on its last stdout line. */
export type RefreshSummary = {
  runAt?: string;
  cardsAdded?: number;
  cardsRemoved?: number;
  fieldsChanged?: number;
  translationsAdded?: number;
  translationsChanged?: number;
  restrictions?: number;
  pairs?: number;
  artAdded?: Record<string, number>;
  total?: number;
};

export type Notification = {
  title: string;
  body: string;
  /** ntfy priority: 1 min … 5 max. */
  priority: number;
  tags: string[];
  /** What a tap opens. Empty = no link. */
  click: string;
};

const n = (v: number | undefined) => v ?? 0;

/**
 * The notification for a finished run, or `null` when there's nothing to say.
 * Banlist moves lead — they're the only change here that can make a legal deck
 * illegal — and they raise the priority so the phone actually rings.
 *
 * What failed goes into the same message, one line per source with its reason:
 * the other sources were updated all the same, and a night has one result. Any
 * failure is sent even when nothing changed, because silence there is the
 * actual problem.
 */
export function buildRefreshNotification(
  summary: RefreshSummary,
  opts: {
    outcome: RefreshOutcome;
    failures: RefreshFailure[];
    cardsBefore?: number;
    cardsAfter?: number;
    siteUrl: string;
  },
): Notification | null {
  const { outcome, failures } = opts;
  const banlist = n(summary.restrictions) + n(summary.pairs);
  const total = n(summary.total);
  if (total === 0 && failures.length === 0) return null;

  const bits: string[] = [];
  const add = (label: string, v: number | undefined) => {
    if (n(v) > 0) bits.push(`${label} ${v}`);
  };
  add("新卡", summary.cardsAdded);
  add("卡片消失", summary.cardsRemoved);
  add("字段改动", summary.fieldsChanged);
  add("新译文", summary.translationsAdded);
  add("译文改动", summary.translationsChanged);
  add("禁限", summary.restrictions);
  add("禁卡组合", summary.pairs);

  const art = Object.entries(summary.artAdded ?? {})
    .filter(([, v]) => v > 0)
    .map(([lang, v]) => `${lang} ${v}`);
  if (art.length) bits.push(`新卡图 ${art.join("/")}`);

  const lines = bits.length ? [bits.join(" · ")] : [];
  if (
    opts.cardsBefore !== undefined &&
    opts.cardsAfter !== undefined &&
    opts.cardsAfter !== opts.cardsBefore
  ) {
    lines.push(`卡片总数 ${opts.cardsBefore} → ${opts.cardsAfter}`);
  }
  if (banlist > 0) {
    // Said in words, because the number alone doesn't tell you it's the one
    // that can cost you a deck.
    lines.push("禁限表有变动 —— 受影响的卡组会在卡组页上标出来");
  }
  for (const f of failures) {
    lines.push(`失败:${admin.zh.scriptLabel[f.script] ?? f.script}(${f.reason})`);
  }

  const title = [outcome === "failed" ? "卡表更新失败" : "卡表更新"];
  if (banlist > 0) title.push(`禁限变动 ${banlist}`);
  if (outcome === "partial") title.push(`失败 ${failures.length} 项`);

  return {
    title: title.join(" · "),
    body: lines.join("\n"),
    priority: outcome === "failed" ? 5 : banlist > 0 || outcome === "partial" ? 4 : 3,
    tags: [
      ...(failures.length ? ["warning"] : []),
      ...(banlist > 0 ? ["rotating_light"] : []),
      ...(outcome === "failed" ? [] : ["card_index"]),
    ],
    click:
      n(summary.cardsAdded) > 0
        ? newCardsLink(opts.siteUrl)
        : adminLink(opts.siteUrl),
  };
}

/** Past this the list is longer than a phone shows without opening it. */
const MAX_DROPS = 8;

/** One push for the whole run, biggest saving first; null when there is none. */
export function buildPriceDropNotification(
  drops: PriceDrop[],
  opts: { siteUrl: string },
): Notification | null {
  if (drops.length === 0) return null;
  const lines = drops
    .slice(0, MAX_DROPS)
    .map(
      (d) =>
        `${d.code} ${d.name} ${formatPrice(d.from)} → ${formatPrice(d.to)} · ${d.shop}`,
    );
  if (drops.length > MAX_DROPS) lines.push(`另有 ${drops.length - MAX_DROPS} 种`);
  return {
    title: `缺卡降价 ${drops.length} 种`,
    body: lines.join("\n"),
    priority: 3,
    tags: ["chart_with_downwards_trend"],
    click:
      opts.siteUrl &&
      (drops.length === 1
        ? `${opts.siteUrl}/digimon/card/${encodeURIComponent(drops[0].code)}`
        : `${opts.siteUrl}/digimon/decks`),
  };
}

/**
 * Publish one notification.
 *
 * Posted as JSON to the server root rather than as headers on the topic URL:
 * the titles are Chinese, HTTP header values are latin-1, and the header form
 * would arrive on the phone percent-encoded.
 *
 * Returns a reason instead of throwing — every caller (the refresh script, the
 * admin page's test button) wants to report the failure, not be derailed by it.
 */
export async function sendNtfy(
  cfg: NtfyConfig,
  note: Notification,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!ntfyReady(cfg)) return { ok: false, error: "ntfy 还没配置好" };
  let res: Response;
  try {
    res = await fetch(cfg.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        topic: cfg.topic,
        title: note.title,
        message: note.body,
        priority: note.priority,
        tags: note.tags,
        click: note.click || undefined,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    // 401/403 is the common one and means the token can't publish to this
    // topic — say which topic, since that's usually the actual mistake.
    return {
      ok: false,
      error: `${res.status} ${res.statusText}${detail ? ` — ${detail}` : ""}`,
    };
  }
  return { ok: true };
}

/** The page a push about new cards opens; no link without an address. */
function newCardsLink(siteUrl: string): string {
  return siteUrl && `${siteUrl}/digimon/new`;
}

/** The page a push about the refresh itself opens; no link without an address. */
export function adminLink(siteUrl: string | undefined): string {
  return siteUrl ? `${siteUrl}/digimon/admin` : "";
}

/** The "does this work" push behind the admin panel's test button. */
export function buildTestNotification(adminUrl: string): Notification {
  return {
    title: "测试通知",
    body: "看到这条就说明 ntfy 配好了 —— 卡表有更新或者更新失败时会走同一条路。",
    priority: 3,
    tags: ["white_check_mark"],
    click: adminUrl,
  };
}
