/**
 * What this build of the API can do, as flat strings.
 *
 * The client probes `/meta` before it tries anything else, so this is how a
 * new endpoint becomes usable without a version bump: the app asks, and hides
 * the feature when the server it is pointed at has not got it. An old server
 * answers 404 to `/meta` itself, which is a different message ("此服务器尚未
 * 启用 App 接口") and a different remedy.
 *
 * Add a name when a capability ships; never rename one — a client in the
 * wild is matching on the string.
 */
export const API_VERSION = "1";

export const CAPABILITIES = [
  /** email + password login against the website's own accounts. */
  "session",
  /** Card search and card detail. */
  "cards",
  /** The website's card filters and sorting, and `GET /cards/filters`. */
  "card_filters",
  /** `GET /cards/printings`; `type` and `set` can be repeated. */
  "card_printings",
  /** `GET /cards/new`. */
  "new_cards",
  /** `GET /sets/upcoming`. */
  "upcoming_sets",
  /** `GET /sets/releases`, and `pack` on the card searches. */
  "set_releases",
  /** Shop prices, their trend and the expected price. */
  "card_prices",
  /** Deck list and deck detail, including friends' decks read-only. */
  "decks",
  /** Create, rename, note, lock; card quantities and held counts. */
  "deck_write",
  /** Held counts are shared across a deck's 共享卡池 — `owned_control_value`. */
  "pool_shared_held",
  /** Pin, cover, colours and pack version on PATCH; DELETE a deck. */
  "deck_manage",
  /** `POST /decks/import` makes a deck out of pasted text. */
  "deck_import",
  /** 共享卡池: `/pools`. */
  "pools",
  /** `pool_id` on PATCH puts a deck in one pool, or in none. */
  "deck_pool",
  /** `GET /decks/missing`. */
  "missing_cards",
  /** Owned copies per printing: `/collection`, `/cards/{id}/collection`. */
  "collection",
  /** `GET /decks/{id}/stats`. */
  "deck_stats",
  /** `GET /restrictions`. */
  "restrictions",
  /** `PUT /decks/order`. */
  "deck_order",
  /** `GET /decks/{id}/insights`: search targets, ジョグレス pairs, a link. */
  "deck_insights",
  /** 调整备忘: `/decks/{id}/swaps`. */
  "deck_swaps",
  /** 游戏知识: `GET /rules`. */
  "rules",
  /** `POST /accounts` makes an account with an invite. */
  "register",
  /** `/account`: password, passkeys, and moving one's data. */
  "account",
  /** Maintenance for administrators: `/admin/…`. */
  "admin",
  /** `PUT /admin/ntfy/app`: notifications open the app, by the site's paths. */
  "app_links",
  /** `GET /cards/details`: several cards at once, to keep on the device. */
  "card_details",
  /** Held and owned counts moved by a delta under a `client_request_id`. */
  "count_deltas",
  /** `GET /decks/{id}/export` returns the canonical decklist text. */
  "export_text",
] as const;
