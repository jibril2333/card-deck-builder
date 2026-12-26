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
  /** As printed: 'BT-28'. */
  code: string;
  /** Without the game's name and the code: 'ブースターパック ABYSS OF X'. */
  name: string;
  /** 'YYYY-MM-DD', or 'YYYY-MM' when only the month is announced. */
  release_date: string | null;
  price: number | null;
  image_url: string | null;
  page_url: string;
};

/**
 * Premium Bandai boxes carry codes too (PB-26), but they are goods with a few
 * reprints inside: no card says it is from one, and no deck is built for one.
 */
const NOT_A_PACK = /^PB-/;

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

/** Every pack on the page, in its order. `pageUrl` resolves the links in it. */
export function parseReleases(html: string, pageUrl: string): ScrapedRelease[] {
  const out: ScrapedRelease[] = [];
  const seen = new Set<string>();
  const articles = html.matchAll(
    /<article [^>]*data-url="([^"]*)"[^>]*>([\s\S]*?)<\/article>/g,
  );
  for (const [, href, body] of articles) {
    const title = text(body.match(/class="prodname">([\s\S]*?)<\/h4>/)?.[1] ?? "");
    // The site writes some codes with U+2010 instead of a hyphen.
    const printed = title.match(/[【[]([A-Z]+[-‐]\d+)[】\]]/);
    if (!printed) continue;
    const code = printed[1].replace("‐", "-");
    if (NOT_A_PACK.test(code) || seen.has(code)) continue;
    seen.add(code);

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
      name: title
        .replace(printed[0], "")
        .replace(/^(デジモンカードゲーム|DIGIMON CARD GAME)/i, "")
        .trim(),
      release_date: parseReleaseDate(field("release")),
      price: yen ? Number(yen[1].replace(/,/g, "")) : null,
      image_url: image ? new URL(image, pageUrl).href : null,
      page_url: new URL(href, pageUrl).href,
    });
  }
  return out;
}
