/**
 * The product list on the official site: what comes out when.
 *
 * `card_sets` comes from the card list's pack dropdown, which only gains a
 * pack once its cards are up and says nothing about dates. The product page
 * announces a pack months earlier, with its date, price and packaging. The
 * Japanese and the English site render the same markup, so one parser reads
 * both; the dates used are the Japanese ones.
 */

export type ScrapedRelease = {
  /** As printed: 'BT-28'. Null where the page has none. */
  code: string | null;
  /** Sold by Premium Bandai. */
  premium: boolean;
  /** Without the game's name and the code: 'ブースターパック ABYSS OF X'. */
  name: string;
  /** 'YYYY-MM-DD', or 'YYYY-MM' when only the month is announced. */
  release_date: string | null;
  price: number | null;
  image_url: string | null;
  page_url: string;
  /** The card list narrowed to this product, once its cards are up. */
  cards_url: string | null;
};

function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** `2027年3月6日（土）` → `2027-03-06`; `2027年1月発送予定` → `2027-01`. */
export function parseReleaseDate(raw: string): string | null {
  const m = raw.match(/(\d{4})年\s*(\d{1,2})月(?:\s*(\d{1,2})日)?/);
  if (!m) return null;
  return [m[1], m[2], m[3]]
    .filter((part) => part !== undefined)
    .map((part) => part.padStart(2, "0"))
    .join("-");
}

/**
 * Every product with cards in it, in the page's order. `pageUrl` resolves the
 * links in it.
 *
 * A number does not tell one: a set sold at an event has none, and Premium
 * Bandai numbers its playmats too (PB-03). There the card list button does. See
 * `codeInCards` and `keyOfPage` for the ones without a number.
 */
export function parseReleases(html: string, pageUrl: string): ScrapedRelease[] {
  const out: ScrapedRelease[] = [];
  const seen = new Set<string>();
  const articles = html.matchAll(
    /<article ([^>]*)data-url="([^"]*)"[^>]*>([\s\S]*?)<\/article>/g,
  );
  for (const [, attributes, href, body] of articles) {
    const title = text(body.match(/class="prodname">([\s\S]*?)<\/h4>/)?.[1] ?? "");
    // The site writes some codes with U+2010 instead of a hyphen.
    const printed = title.match(/[【[]([A-Z]+[-‐]\d+)[】\]]/);
    const code = printed?.[1].replace("‐", "-") ?? null;
    const button = body.match(/<a class="btn_smallest[^"]*"(?: href="([^"]*)")?/);
    const premium = /\bjs-premium\b/.test(attributes);
    if (!button && (premium || code === null)) continue;
    if (code !== null && seen.has(code)) continue;
    if (code !== null) seen.add(code);

    const field = (name: string) =>
      text(
        body.match(
          new RegExp(`class="${name}">[\\s\\S]*?<dd>([\\s\\S]*?)</dd>`),
        )?.[1] ?? "",
      );
    const yen = field("maker").match(/^([\d,]+)円/);
    const image = body.match(/<img [^>]*src="([^"]+)"/)?.[1];
    out.push({
      code,
      premium,
      name: title
        .replace(printed?.[0] ?? "", "")
        .replace(/^(デジモンカードゲーム|DIGIMON CARD GAME)/i, "")
        .trim(),
      release_date: parseReleaseDate(field("release")),
      price: yen ? Number(yen[1].replace(/,/g, "")) : null,
      image_url: image ? new URL(image, pageUrl).href : null,
      page_url: new URL(href, pageUrl).href,
      cards_url: button?.[1]
        ? new URL(text(button[1]), pageUrl).href
        : null,
    });
  }
  return out;
}

/** How a product is written differs in spaces and quotes from page to page. */
const plain = (name: string) =>
  text(name).normalize("NFKC").replace(/[\s'’‘]/g, "").toLowerCase();

/** Whether a card from `source` is from the product `name`. */
export function isFrom(source: string, name: string): boolean {
  return plain(source) === plain(name);
}

/** What stands in for the number of a product without one: its page's name. */
export function keyOfPage(pageUrl: string): string {
  const parts = new URL(pageUrl).pathname.split("/").filter(Boolean);
  return parts[parts.length - 1].replace(/\.\w+$/, "");
}

/**
 * The code of the product called `name`, from its card list: each card says
 * where it is from, as `…【PB-24】`.
 */
export function codeInCards(html: string, name: string): string | null {
  for (const [, from] of html.matchAll(/入手情報<\/dt>\s*<dd[^>]*>([^<]*)/g)) {
    const m = text(from).match(/^(.*)【([A-Z]+-\d+)】$/);
    if (m && plain(m[1]) === plain(name)) return m[2];
  }
  return null;
}

/**
 * The event a product page links to, on this site or the one of BANDAI CARD
 * GAMES Fest. What is sold at one first has no date of its own.
 */
export function eventOf(html: string, pageUrl: string): string | null {
  const page = html.match(/<main[\s\S]*<\/main>/)?.[0] ?? "";
  const href = page.match(
    /<a [^>]*href="([^"]*\/event\/\d{4}\/[^"]*|https:\/\/www\.bandaicardgames-fest\.com\/[^"]*)"/,
  )?.[1];
  return href ? new URL(href, pageUrl).href : null;
}

/** The day an event begins. At a Fest each game has its own. */
export function parseEventStart(html: string): string | null {
  const when =
    html.match(/開催日時<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/) ??
    html.match(/デジモンカードゲーム[\s\u200B]*<\/h6>\s*<p>開催日程：([^<]*)/);
  return parseReleaseDate(text(when?.[1] ?? ""));
}
