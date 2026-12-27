# Card data

Where the data comes from, how the sources differ, and how to check it.
Running a refresh is in [refresh.md](refresh.md).

## Card types have different fields

Surveyed against the official JP site across 520 cards:

| type | prints |
|---|---|
| Digimon | colour, cost, DP, digivolve cost (some a 2nd), form, attribute, traits |
| Digi-Egg | colour, form, traits — no cost, no DP (attribute only on Appmon) |
| Tamer | colour, cost — no form, no attribute, no DP, no level |
| Option | colour, cost — same, traits on about half |
| Dual | the Digimon set, plus the Option half; its cost cell reads "D", not a number |

`src/lib/cards/digimon-fields.ts` states this as `CARD_TYPE_FIELDS`, and the
card page renders from it. It drives order and grouping only, never
suppression. Digi-Eggs have no cost, yet BT22-007 costs 20 and EX2-007 has
15000 DP; `visibleFields` appends any off-model field that holds a value, and
`scripts/audit-cards.ts` reports it.

Some fields are language-specific and some are not. Effect text, form,
attribute and traits differ per language; levels, costs, DP and the canonical
colour run do not. `FIELD_SOURCE` says which is which, and `buildCardView` is
derived from it. Hand-written `translation.x ?? card.y` chains mix languages
on one card, so do not add any.

Layout keys off `canonical_type`, never the displayed `card_type`, which may be
デジモン or 数码宝贝.

## The sources

| source | authority for | known faults |
|---|---|---|
| digimoncard.com (JP) | which fields a card has, and its type | omits the Overflow rule on EX6-011 and EX6-028 |
| world.digimoncard.com (EN) | English wording | incomplete; wrong types; unreliable parallels |
| dtcgweb-api.digimoncard.cn | Chinese text | no field for several blocks |
| digimoncard.io | sets neither official site has published | wiki-derived mirror |

- **JP.** `scripts/scrape-digimon-jp.ts` clears fields this site does not print
  for a card it returned, and rewrites `cards.card_type` through
  `canonicalJpType`, a closed vocabulary of five words. An unlisted word warns
  and changes nothing. It runs last of the text scrapes, so it has the final
  word over EN. Cards it does not carry are untouched.
- **EN.** Its silence is not evidence: it omits EX10-012's security effect. It
  prints a digivolve cost on Tamers that have none, labels the same trait
  "Attribute" where JP calls it a Type, and calls LM-027…038 "Digimon" when
  they are Options. Its parallel printings can carry another card's text
  (BT11-012's P1 is BT12-012), so `mergePrintings` takes this site's effect
  blocks from the base printing only. It also labels a Lv.2 Digi-Egg's
  inherited effect [Effect] and invents a main effect for P-059…061; both are
  corrected in `mergePrintings`. The JP site's parallels fill real gaps and are
  used.
- **CN.** Has no field for digivolve/DigiXros conditions, Dual halves, Link
  blocks or the Overflow rule, and inlines them into the effect bodies.
  `src/lib/scraper/digimon-cn.ts` splits them back out.
- **digimoncard.io.** Has one unlabelled "second effect block", which is a
  security or an inherited effect; `toCardRow` files it by whether it opens
  with `[Security]`, not by card type. It leaks wiki markup and its own block
  labels into card text, and puts a Dual card's Option-side cost in
  `play_cost`.

## New cards

`scripts/sync-cards.ts` compares digimoncard.io's whole catalogue (one
response, no cap or pagination) with `cards`.

- The query that selects everything is `n=-`: every card id contains a hyphen.
  An empty `n=` answers 422.
- The sanity floor counts distinct modern codes, not rows, because the response
  does not repeat a card per printing.
- `isModernCard` in `src/lib/scraper/digimoncardio.ts` keeps out the 1999-era
  games the same API serves (`BO-`, `DD-`, `DV-`, `MD-`, `MO-`, `DM-`, bare
  `ST-`), and the cards of the app game DIGIMON ALYSION (`BD`, `SD`, `ED`)
  except the ones that name a printed product, such as those in ST-25 and ST-26.
- It never deletes. TOKEN cards (BT22-TOKEN, TOKEN01, …) do not exist upstream,
  and a short response must not be able to empty the database.
- It re-reads only the cards with no `ja` row in `card_translations`, which no
  official source covers. For the rest the official scrapers are better:
  letting this feed overwrite everything would replace thousands of image URLs
  with its own scans, lowercase the rarities and mangle names.

## Blocks no source prints

`COALESCE(NULLIF(excluded.x, ''), x)` in the upserts means a source that cannot
see a block never erases what another found. It also means no upsert ever
removes a wrong one.

Removing them is `scripts/reconcile-effect-blocks.ts`, the last script of the
text stage. The EN and JP scrapers record which blocks each site printed for
every card it returned (`official_blocks`), and a block is cleared on three
kinds of evidence (`src/lib/official-blocks.ts`):

- **placeholder** — no words in it: a dash (`-`, `ー`) or a bare number.
- **unprinted** — both sites returned the card in this run and neither printed
  the block.
- **copy** — the JP site left the block empty and printed another block with
  the same text.

A verdict older than 12 hours does not count, and a card a site did not return
gives that site no vote. Neither site alone is enough. More than 200 clears in
one run is refused as a parser fault. Clears appear in the changelog and the
push like any other edit.

The same count in the container log's `[reconcile]` line on consecutive nights
means a scraper writes the value back every run. Fix it where it is parsed.

## Keywords

The rows on 游戏知识 come from `card_keywords`, scraped from the official search
dropdown; the ja and zh spellings come from `keyword_names`. Nothing upstream
joins the three lists, so `lib/keyword-derive.ts` pairs them by which cards
they appear on, scored by F1. Below 0.34 it returns nothing: a blank is a gap,
a wrong translation is an error nobody notices.
`tests/keyword-derive.test.ts` fails on any wrong pair among the 45 checked by
hand.

The Chinese explanations in `lib/keywords.ts` are written by hand. A keyword
without one renders with its three spellings and no paragraph.

## Kana readings

No official source carries the reading of a Japanese card name. Cardrush puts a
katakana spelling in each product's `model_number`, on the pages the price
scrape already downloads. `parseCardrushNameKana()` strips the shop's noise and
takes the spelling most listings agree on, since the data is typed by hand.

It is stored in `card_translations.name_kana`, only where a ja row exists. The
search matches it beside `name`, together with the hiragana/katakana conversion
in `lib/kana`. A new database has no readings until a price stage has run.

## Checking the data

```
npx tsx scripts/audit-cards.ts              # every set, both official sites
npx tsx scripts/audit-cards.ts --only=BT25
```

Read-only. It compares three ways (ours / EN / JA), because two cannot tell a
fault from a decision.
