<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# DCG Deck Builder

A Digimon card search and deck builder: Next.js App Router over two SQLite
files, shipped as one Docker image that also scrapes its own card data.

This file has the rules. The detail is in `docs/`; read the one that covers
what you are about to change:

| about to change | read |
|---|---|
| scrapers, card fields, which source wins | [docs/card-data.md](docs/card-data.md) |
| the refresh daemon, its stages, notifications | [docs/refresh.md](docs/refresh.md) |
| shop prices, price history, the cart script | [docs/prices.md](docs/prices.md) |
| the image, CI, the NAS, backups, environment variables | [docs/deploy.md](docs/deploy.md) |
| `/api/v1`, which the iOS app uses | [docs/api.md](docs/api.md) |
| any text on a page | [docs/i18n.md](docs/i18n.md) and 界面文案 below |

These files describe how things are now. Leave how they came to be to the
commit message.

## Working on it

```
npm run dev                                   # localhost:3000, data in data.nosync/
npx tsc --noEmit
npm run lint                                  # not `eslint .`, which reads build output
npx knip                                      # unused files, exports, packages
npx vitest run
npx playwright test                           # builds the app, uses its own databases
```

- Run them before pushing. An ordinary change goes straight to `main`, and
  **a push to `main` is a release**: CI repeats the checks, builds the image and
  puts it on the NAS. Never build or start production by hand.
- `data.nosync/` is a working copy. The real data is on the NAS.
- `node_modules` has to be a real directory. Through a symlink webpack bundles
  better-sqlite3 and its native file fails to load. If the tools break,
  `npm ci`.
- Commit messages, pull requests and the README are in a formal register.

## Rules

- **The site's public address appears nowhere in this repository**: not in code,
  comments, docs, commit messages or pull requests. The repository and the image
  are public. Write `example.com`. Code that needs the real one takes it from
  the request or from a setting.
- **What the operator adjusts is a setting on the settings page**, not an
  environment variable.
- **Never add a self-hosted runner, and never mount the Docker socket** into the
  container ([docs/deploy.md](docs/deploy.md)).
- **Everything the site needs is inside the image.** No scripts on the host.
- **Every write in `src/lib/db` runs as `tx.immediate(…)`.** Litestream writes to
  the same file, and a deferred transaction fails without waiting.
- **A migration that touches `user.*` checks before it changes**, with a
  `hasColumn` guard. `PRAGMA user_version` is on the card database while the
  tables are in the user database, so the two can disagree. To repair one, add
  a new migration; do not edit an old one.
- **Do not write a database from outside while a container has it open**
  ([docs/deploy.md](docs/deploy.md#sqlite-and-file-locks)).
- **Do not run a scraper by hand against a live database.** Go through the
  daemon ([docs/refresh.md](docs/refresh.md)).

## Where the code lives

Four layers. A change that crosses one is usually in the wrong place.

- **`src/lib/db/`** — SQL and nothing else. `digimon.ts` has the card queries and
  re-exports the deck repo, which `deck-shared.ts` assembles from
  `deck-repo/*.ts`; the comment at its top is the dependency graph.
  `card-search.ts` turns filters into SQL without touching a database, so it is
  tested without one.
- **`src/app/[game]/actions.ts`** — every mutation. Form-backed actions declare
  their fields through `formAction` in `action-kit.ts`, which does the session,
  the game id, validation and the daily backup.
- **Pages** load, **components** render. `decks/[id]/load.ts` returns one view
  model and `page.tsx` lays it out; give a page that shape when the `const`s
  before its JSX fill a second screen.
- **`scripts/`** — what runs beside the server: the daemons, the scrapers, and
  one-off tools. The Dockerfile bundles them into `scripts-dist/`.

There is one game. `[game]` stays in the URL because shared links use it, but
nothing varies by it and `isGameId` answers 404 for anything else.

**Tests.** `tests/*.test.ts` covers the pure pieces, `tests/e2e/*.spec.ts` what
the site does. A refactor may change a unit test; one that needs an e2e changed
is not a refactor.

## Name and icon

`src/lib/site.ts` has the full name and the short one. `src/app/icon.svg` is the
only icon; `favicon.ico` and `apple-icon.png` are the same picture at fixed
sizes. The Homepage labels in the Dockerfile repeat both, and
`tests/site-name.test.ts` compares them.

## Phones and the iPhone Duo

Every page has to work on a phone and on an iPhone Duo, folded and unfolded,
upright and sideways. Layout is chosen by pointer and size, through the variants
at the top of `globals.css`:

| variant | what it is |
|---|---|
| `desktop:` | the sidebar column: a wide screen, or a narrower one with a mouse |
| `narrow:` | a mouse without room for the column |
| `touch:` | phones, and tablets upright |
| `sideways:` | a phone on its side, where height is what runs out |

An unfolded Duo in landscape is none of these: it has touch and room for a
filter column. Sizes to check (CSS px): phone 393×852 and 852×340; Duo folded
382×580 and 594×368; Duo unfolded 669×867 and 951×585.

Text in an input is at least 16px, or iOS zooms the page on focus.

## Deck comparison

`?compare=<deckId>` on a deck's page, rendered on the server (`deck-diff.tsx`),
so it survives a reload and can be shared. The open deck is always the left
side. `compareKeep` carries `mode` through the picker's links. Identity is the
exact `code`: `BT1-009` and `BT1-009_p1` are different cards here.

## 界面文案

源语言是中文:先写中文,再译日文和英文。写法按产品文案,不按说话:

- 数量为 0 就写 `0 张`,不写「还没有」。同一个字段在任何取值下用同一种措辞和格式。
- 空状态统一「暂无…」(暂无卡组 / 暂无 Passkey / 暂无记录)。
- 完成态只陈述事实(「已全部备齐」),不用感叹号、不用 🎉 之类的庆祝语。
- 术语全站一致(备齐、已收集、暂无),不用同义词轮换。
- 表情符号只当图标用(📦 已收集、🔍 检索),不当情绪用。
- 能用控件本身表达的就不写说明文字。实现细节和设计意图写在注释和 commit
  message 里,不写在页面上。

e2e 会断言文案原文,改文案时一并改。
