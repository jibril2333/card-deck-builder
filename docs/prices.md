# Prices

## Two shops

`external_prices` is keyed by `(source, card_id, variant_type)`:

- **cardrush** — `scrape-cardrush-prices.ts`: listings per illustrator, and the
  kana readings.
- **pao** — `scrape-pao-prices.ts`: one quote per printing.

PAO's site-wide search is fuzzy, so the scrape searches inside the Digimon
category (`/view/search?search_keyword=<code>&search_category=DC`), and
`parsePaoSearchPage` drops anything whose name does not contain the code. A
discounted item carries `通常価格` and `特価価格`; the sale price is taken.
Condition and printing are read off the product name: `（傷あり）` damaged,
`【プレイ用】` played, unmarked mint, `（パラレル）` alt art. The headline price
is the best condition available, not the cheapest listing.

Both scripts set `busy_timeout`, since they write the same table at the same
time.

## History

Both write through `quoteWriter` (`src/lib/db/price-history.ts`), which updates
the current price and adds a `price_history` row when the price or the stock
differs from the last one. A row means "from this local day on"; an unchanged
price adds nothing. The card page draws the last year once there are two days
to join (`lib/price-trend.ts`, `components/price-trend.tsx`).

`price_history` is the one table in the card database that cannot be scraped
again. The off-site backup does not cover it, so carry it over when rebuilding
`digimon.db`.

## Price drops

Watched cards are those 缺卡统计 counts as missing: a starred deck, owned by an
administrator, with fewer bought than listed. The price is the cheapest
in-stock base printing seen in the last two days.

It is compared with a reference in `price-watch.json`: the highest price since
the card was last reported. A slow slide therefore adds up and is reported
once. A drop has to be both 10% (`lib/price-watch.ts`) and the amount set in
设置 → 更新通知 (`priceDropMin`, ¥20 unless changed).

## A deck card's price

`getDeckCards` returns three columns:

- `manual_price` — what a person typed.
- `market_price` / `market_source` — the cheapest base-printing quote across
  both shops, in-stock preferred.
- `price` — the first of those, and what every total counts.

The tile binds the input's value to `manual_price` and its placeholder to
`market_price`, so a grey number is the price in force and a white one was
chosen. Blur saves only when the text changed.

## The cart script

购买 mode offers a snippet that fills PAO's cart with what the deck still needs.

- A cart lives in a session on the shop's domain, and `/api/cart/` is
  same-origin, so the reader runs the snippet there themselves.
- The list is built from PAO's own quote (`getShopQuotes(ids, "pao")`), not
  from `market_price`, which may be the other shop's.
- The cart API takes the shop's product id (`external_prices.item_code`). The
  list is built on the click and asks PAO for each missing card then, because a
  stored id can be sold out. A card PAO cannot answer for falls back to the
  stored quote; one with no id or out of stock is left out.
- It adds and nothing else. `tests/cart-script.test.ts` asserts that the only
  URL is `/api/cart/` and the only action is `add`.

`lib/cart-script.ts` builds the text, `buildCartScriptAction` the list.
`CDB_SHOP_FETCH=off` disables the live lookup; playwright.config.ts sets it.
