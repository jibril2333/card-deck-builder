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
 *
 * The phone gets pushes from several projects on one screen, so each of them
 * says who it is first: the site's emoji and its name, then the one thing the
 * message is about. `sendNtfy` puts those on, so no message can go without.
 * The body holds the items, one per line.
 */

import admin from "./i18n/sections/admin";
import { ntfyReady, type NtfyConfig } from "./ntfy-config";
import { formatPrice } from "./price-format";
import type { PriceDrop } from "./price-watch";
import type { RefreshFailure, RefreshOutcome } from "./refresh-result";
import { APP_SCHEME, SITE_NTFY_TAG, SITE_SHORT_NAME } from "./site";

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

/** One card's status before and after, or two cards that may not meet. */
type BanlistChange =
  | { card: string; before: string | null; after: string | null }
  | { card: string; with: string; banned: boolean };

/** What a run changed, with the cards written as "code name". */
export type RefreshDetails = {
  newCards: string[];
  banlist: BanlistChange[];
};

export type Notification = {
  /** What happened, without the site's name. */
  title: string;
  body: string;
  /** ntfy priority: 1 min … 5 max. */
  priority: number;
  /** Something is broken: marked with ⚠️. */
  warning?: boolean;
  /** What a tap opens. Empty = no link. */
  click: string;
};

const n = (v: number | undefined) => v ?? 0;

/** Past this the list is longer than a phone shows without opening it. */
const MAX_LINES = 8;

function capped(lines: string[], unit: string): string[] {
  if (lines.length <= MAX_LINES) return lines;
  return [
    ...lines.slice(0, MAX_LINES),
    `另有 ${lines.length - MAX_LINES} ${unit}`,
  ];
}

/** How a ban list status reads; a card that is not on the list has none. */
function status(raw: string | null): string {
  if (raw === null) return "无限制";
  if (raw === "banned") return "禁止";
  const limit = /^limited_(\d+)$/.exec(raw);
  return limit ? `限 ${limit[1]} 张` : raw;
}

function banlistLine(c: BanlistChange): string {
  return "with" in c
    ? `${c.card} + ${c.with} ${c.banned ? "禁止同组" : "解除禁止同组"}`
    : `${c.card} ${status(c.before)} → ${status(c.after)}`;
}

/**
 * The notification for a finished run, or `null` when there's nothing to say.
 *
 * The title names one thing, the most pressing: a banlist move, because it can
 * make a legal deck illegal, then a failure, then new cards. A tap opens the
 * page for that thing. Whatever else the run did is in the body.
 *
 * Any failure is sent even when nothing changed, because silence there is the
 * actual problem.
 */
export function buildRefreshNotification(
  summary: RefreshSummary,
  opts: {
    outcome: RefreshOutcome;
    failures: RefreshFailure[];
    details?: RefreshDetails;
    siteUrl: string;
  },
): Notification | null {
  const { outcome, failures, siteUrl } = opts;
  const banlist = n(summary.restrictions) + n(summary.pairs);
  const added = n(summary.cardsAdded);
  if (n(summary.total) === 0 && failures.length === 0) return null;

  let title: string;
  let click: string;
  if (banlist > 0) {
    title = `禁限变动 ${banlist} 项`;
    click = pageLink(siteUrl, "restrictions");
  } else if (failures.length > 0) {
    title =
      outcome === "failed" ? "全部更新失败" : `更新失败 ${failures.length} 项`;
    click = adminLink(siteUrl);
  } else if (added > 0) {
    title = `新卡 ${added} 张`;
    click = pageLink(siteUrl, "new");
  } else {
    title = "卡片资料更新";
    click = adminLink(siteUrl);
  }

  const lines = capped((opts.details?.banlist ?? []).map(banlistLine), "项");
  for (const f of failures) {
    lines.push(
      `${admin.zh.scriptLabel[f.script] ?? f.script} 更新失败:${f.reason}`,
    );
  }
  // By name when they are what the message is about, as a count otherwise.
  const names = opts.details?.newCards ?? [];
  const listed = names.length > 0 && banlist === 0 && failures.length === 0;
  if (listed) lines.push(...capped(names, "张"));

  const counts: string[] = [];
  const count = (label: string, v: number, unit: string) => {
    if (v > 0) counts.push(`${label} ${v} ${unit}`);
  };
  if (!listed) count("新卡", added, "张");
  count("消失的卡", n(summary.cardsRemoved), "张");
  count(
    "译文",
    n(summary.translationsAdded) + n(summary.translationsChanged),
    "处",
  );
  count("卡片资料", n(summary.fieldsChanged), "处");
  count(
    "新卡图",
    Object.values(summary.artAdded ?? {}).reduce((sum, v) => sum + v, 0),
    "张",
  );
  if (counts.length) lines.push(counts.join(" · "));

  return {
    title,
    body: lines.join("\n"),
    priority:
      outcome === "failed" ? 5 : banlist > 0 || failures.length > 0 ? 4 : 3,
    warning: failures.length > 0,
    click,
  };
}

/** One push for the whole run, biggest saving first; null when there is none. */
export function buildPriceDropNotification(
  drops: PriceDrop[],
  opts: { siteUrl: string },
): Notification | null {
  if (drops.length === 0) return null;
  const lines = drops.map(
    (d) =>
      `${d.code} ${d.name} ${formatPrice(d.from)} → ${formatPrice(d.to)} · ${d.shop}`,
  );
  return {
    title: `缺卡降价 ${drops.length} 种`,
    body: capped(lines, "种").join("\n"),
    priority: 3,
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
        title: `${SITE_SHORT_NAME} · ${note.title}`,
        // ntfy fills an empty message in with a word of its own.
        message: note.body || note.title,
        priority: note.priority,
        tags: [SITE_NTFY_TAG, ...(note.warning ? ["warning"] : [])],
        ...tap(cfg, note.click),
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

/**
 * What a tap opens: the phone's app while it runs, the page otherwise.
 *
 * Decided here because ntfy opens one address and tries no other when that
 * fails. For an app that was removed since, the page is behind a button.
 */
function tap(cfg: NtfyConfig, page: string) {
  if (!page) return {};
  const app = Date.parse(cfg.appUntil ?? "") > Date.now();
  if (!app || !URL.canParse(page)) return { click: page };
  return {
    // The app knows the website's own paths.
    click: `${APP_SCHEME}://${new URL(page).pathname}`,
    actions: [{ action: "view", label: "打开网页", url: page }],
  };
}

/** The page a push opens; no link without an address. */
function pageLink(siteUrl: string, page: string): string {
  return siteUrl && `${siteUrl}/digimon/${page}`;
}

/** The page a push about the refresh itself opens; no link without an address. */
export function adminLink(siteUrl: string | undefined): string {
  return pageLink(siteUrl ?? "", "admin");
}

/** The "does this work" push behind the admin panel's test button. */
export function buildTestNotification(adminUrl: string): Notification {
  return {
    title: "测试通知",
    body: "通知配置有效",
    priority: 3,
    click: adminUrl,
  };
}
