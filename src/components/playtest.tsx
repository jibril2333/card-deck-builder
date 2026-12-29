"use client";

import { useMemo, useState } from "react";
import { pAtLeastOne, expectedCount, pNone } from "@/lib/probability";
import { useI18n } from "@/lib/i18n/client";

/**
 * Deck playtesting: an opening-hand simulator and a hypergeometric
 * probability table ("when will I see this card?").
 *
 * Rules baked in per game:
 *   - digimon: 50-card main deck, opening hand 5, top 5 set aside as
 *     security after the hand is kept, Digi-Egg cards live in a separate
 *     egg deck and are never drawn. One mulligan (full redraw, must keep).
 *
 * The probability table treats "seen by turn T" as opening hand + T draws —
 * a uniform random subset of the deck (see src/lib/probability.ts), so
 * security cards don't bias it. Mulligan and search effects aren't modeled;
 * real odds are at least as good as shown.
 */

export type PlaytestCard = {
  id: string;
  code: string;
  name: string;
  image_url: string | null;
  quantity: number;
  /** Digimon Digi-Egg cards — separate deck, excluded from draws. */
  isEgg: boolean;
  /** Digimon only, and only on Digimon-type cards. Drives the level table. */
  level: number | null;
  /** Canonical English type ("Digimon" / "Option" / …). */
  cardType: string;
};

type SimCard = { key: string; card: PlaytestCard };

function shuffled(cards: SimCard[]): SimCard[] {
  const a = [...cards];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function CardFace({
  card,
  size = "md",
}: {
  card: PlaytestCard;
  size?: "md" | "sm";
}) {
  return (
    <div
      className={`${
        size === "md" ? "w-20 sm:w-24" : "w-14"
      } shrink-0 aspect-[5/7] rounded-md overflow-hidden border border-[var(--color-border)] bg-[var(--color-muted)] relative`}
      title={`${card.code} ${card.name}`}
    >
      {card.image_url ? (
        <img
          src={card.image_url}
          alt={card.name}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="p-1 text-[9px] leading-tight text-[var(--color-muted-fg)]">
          {card.code}
          <br />
          {card.name}
        </div>
      )}
    </div>
  );
}

function FaceDown({ onClick }: { onClick?: () => void }) {
  const { m: msg } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`w-14 shrink-0 aspect-[5/7] rounded-md border border-[var(--color-border)] bg-gradient-to-br from-indigo-900 to-slate-800 flex items-center justify-center text-white/40 text-lg ${
        onClick ? "cursor-pointer hover:from-indigo-800" : ""
      }`}
      title={onClick ? msg.playtest.flipOpen : undefined}
    >
      ◆
    </button>
  );
}

export function Playtest({
  game,
  cards,
}: {
  game: string;
  cards: PlaytestCard[];
}) {
  const { m: msg } = useI18n();
  const isDigimon = game === "digimon";
  const HAND = isDigimon ? 5 : 7;
  const SECURITY = isDigimon ? 5 : 0;

  // Expand quantities into individual sim cards (main deck only).
  const pile = useMemo(() => {
    const out: SimCard[] = [];
    for (const c of cards) {
      if (c.isEgg) continue;
      for (let i = 0; i < c.quantity; i++)
        out.push({ key: `${c.id}#${i}`, card: c });
    }
    return out;
  }, [cards]);

  const eggCount = useMemo(
    () => cards.filter((c) => c.isEgg).reduce((s, c) => s + c.quantity, 0),
    [cards],
  );

  // ── simulator state ──────────────────────────────────────────────────
  type Sim = {
    hand: SimCard[];
    security: SimCard[];
    deck: SimCard[];
    revealed: boolean[]; // security face-up flags
    mulliganed: boolean;
    turnDraws: number;
  };
  const [sim, setSim] = useState<Sim | null>(null);

  function deal(): Sim {
    const d = shuffled(pile);
    const hand = d.slice(0, HAND);
    const security = d.slice(HAND, HAND + SECURITY);
    return {
      hand,
      security,
      deck: d.slice(HAND + SECURITY),
      revealed: security.map(() => false),
      mulliganed: false,
      turnDraws: 0,
    };
  }

  const canSim = pile.length >= HAND + SECURITY;

  // ── probability table ────────────────────────────────────────────────
  // One row per PRINTING, not per name. Sharing a name does not make two
  // cards interchangeable in this game — BT1-009 and BT5-008 are both
  // "Monodramon" and do entirely different things — so adding their copies
  // together answered a question nobody asked and overstated the odds for
  // each of them. Tick several rows to get the combined probability, which
  // is what the old grouping was really for.
  //
  // Deliberately NOT sorted: `cards` arrives in the deck's own order (the
  // server hands both pages the same `getDeckCards` result, ordered by level
  // then code), and re-sorting here by copy count meant the same deck read in
  // two different orders depending on which page you were looking at. Keeping
  // the array as given is also the only way the two stay in step — sorting by
  // "level then code" here instead would be a second copy of a rule that lives
  // in the query.
  const rows = useMemo(
    () =>
      cards
        .filter((c) => !c.isEgg)
        .map((c) => ({ key: c.id, card: c, qty: c.quantity })),
    [cards],
  );

  const N = pile.length;

  // Expected Digimon per level in the opening hand. The number that decides
  // whether a curve works: you need a Lv.3 to start, and "how many Lv.3s do
  // I actually see" is not something the per-card odds add up to by eye.
  // Hypergeometric expectation is linear, so it is just HAND × K / N — no
  // independence assumption smuggled in.
  const levelRows = useMemo(() => {
    const m = new Map<number, number>();
    for (const c of cards) {
      if (c.isEgg || c.cardType !== "Digimon" || c.level == null) continue;
      m.set(c.level, (m.get(c.level) ?? 0) + c.quantity);
    }
    return [...m.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([level, qty]) => ({ level, qty }));
  }, [cards]);

  const [picked, setPicked] = useState<Set<string>>(new Set());
  const pickedQty = rows
    .filter((r) => picked.has(r.key))
    .reduce((s, r) => s + r.qty, 0);

  const fmt = (p: number) => `${(p * 100).toFixed(1)}%`;
  /** Extra cards drawn after the opening hand, for the brick-odds columns. */
  const DRAW_STEPS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  /**
   * Eleven steps is a wide table. Below `sm` only the even ones show — the
   * shape of the decay survives at half the resolution, and the row fits
   * without scrolling sideways on a phone.
   */
  const STEP_HIDDEN = (t: number) => (t % 2 === 1 ? " hidden sm:table-cell" : "");
  const seenAt = (turn: number) => HAND + turn;

  return (
    <div className="flex flex-col gap-6">
      {/* ── opening hand simulator ── */}
      <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-4">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="font-bold">{msg.playtest.simTitle}</h2>
          <span className="text-xs text-[var(--color-muted-fg)]">
            {msg.playtest.mainCount(N)}
            {isDigimon ? msg.playtest.eggsNote(eggCount) : ""}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSim(deal())}
              disabled={!canSim}
              className="h-8 px-3 rounded-md text-sm font-medium bg-[var(--color-accent)] text-[var(--color-accent-fg)] hover:opacity-90 disabled:opacity-40 cursor-pointer"
            >
              {sim ? msg.playtest.restart : msg.playtest.start}
            </button>
            {sim ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setSim((s) => {
                      if (!s || s.mulliganed || s.turnDraws > 0) return s;
                      const next = deal();
                      next.mulliganed = true;
                      return next;
                    })
                  }
                  disabled={sim.mulliganed || sim.turnDraws > 0}
                  className="h-8 px-3 rounded-md text-sm border border-[var(--color-border)] hover:bg-[var(--color-muted)] disabled:opacity-40 cursor-pointer"
                  title={msg.playtest.mulliganTitle}
                >
                  {msg.playtest.mulligan}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSim((s) => {
                      if (!s || s.deck.length === 0) return s;
                      const [top, ...rest] = s.deck;
                      return {
                        ...s,
                        hand: [...s.hand, top],
                        deck: rest,
                        turnDraws: s.turnDraws + 1,
                      };
                    })
                  }
                  disabled={sim.deck.length === 0}
                  className="h-8 px-3 rounded-md text-sm border border-[var(--color-border)] hover:bg-[var(--color-muted)] disabled:opacity-40 cursor-pointer"
                >
                  {msg.playtest.drawOne}
                </button>
              </>
            ) : null}
          </div>
        </div>

        {!canSim ? (
          <p className="text-sm text-[var(--color-muted-fg)] mt-3">
            {msg.playtest.needMore(HAND + SECURITY)}
          </p>
        ) : null}

        {sim ? (
          <div className="mt-4 flex flex-col gap-4">
            <div>
              <div className="text-xs text-[var(--color-muted-fg)] mb-1.5">
                {msg.playtest.hand(sim.hand.length)}
                {sim.turnDraws > 0 ? msg.playtest.handDetail(HAND, sim.turnDraws) : ""}
                {sim.mulliganed ? msg.playtest.mulliganed : ""}
              </div>
              <div className="flex flex-wrap gap-2">
                {sim.hand.map((c) => (
                  <CardFace key={c.key} card={c.card} />
                ))}
              </div>
            </div>
            {SECURITY > 0 ? (
              <div>
                <div className="text-xs text-[var(--color-muted-fg)] mb-1.5">
                  {msg.playtest.security(sim.security.length)}
                </div>
                <div className="flex flex-wrap gap-2">
                  {sim.security.map((c, i) =>
                    sim.revealed[i] ? (
                      <CardFace key={c.key} card={c.card} size="sm" />
                    ) : (
                      <FaceDown
                        key={c.key}
                        onClick={() =>
                          setSim((s) =>
                            s
                              ? {
                                  ...s,
                                  revealed: s.revealed.map((r, j) =>
                                    j === i ? true : r,
                                  ),
                                }
                              : s,
                          )
                        }
                      />
                    ),
                  )}
                </div>
              </div>
            ) : null}
            <div className="text-xs text-[var(--color-muted-fg)]">
              {msg.playtest.deckLeft(sim.deck.length)}
            </div>
          </div>
        ) : null}
      </section>

      {/* Side by side: the table's four number columns are narrow and the
          name column doesn't need the slack, so the row was mostly empty
          space between them. The level panel fills it and stops being a
          band the reader has to scroll past to reach the table. */}
      <div className="playtest-cols">
        {/* ── probability table ── */}
        <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 sm:p-4">
          <h2 className="font-bold">{msg.playtest.oddsTitle}</h2>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="text-left text-xs text-[var(--color-muted-fg)] border-b border-[var(--color-border)]">
                  <th className="py-1.5 pr-2 w-8"></th>
                  {/* w-full makes the name column absorb the slack rather than
                      every column widening evenly. The numeric columns then get
                      a floor of their own (sm:min-w-[5.5rem]) so they read as a
                      block instead of a thin strip pushed to the far right —
                      absorbing ALL of it was the other half of the problem. */}
                  <th className="py-1.5 pr-2 max-sm:last:pr-0 sm:pr-3 w-full">{msg.playtest.colCardName}</th>
                  <th className="py-1.5 pr-2 max-sm:last:pr-0 sm:pr-3 text-right whitespace-nowrap sm:min-w-[5.5rem]">
                    {msg.playtest.colCount}
                  </th>
                  <th className="py-1.5 pr-2 max-sm:last:pr-0 sm:pr-3 text-right whitespace-nowrap sm:min-w-[5.5rem]">
                    {msg.playtest.opening}
                  </th>
                  {/* The middle turns only appear once there's room for them.
                      Narrow screens keep 起手/T3/T5 — three points is enough to
                      read a curve — and a wide one gets every turn instead of
                      spending the width on a wider 卡名 column.

                      A raw pixel breakpoint, not `xl`: Tailwind's breakpoints
                      measure the VIEWPORT, and 240px of it is the sidebar plus
                      another 240 the level rail, so `xl` (1280) fires when this
                      table has only ~780px and the columns crush. 1400 is where
                      it actually has room. */}
                  <th className="py-1.5 pr-2 max-sm:last:pr-0 sm:pr-3 text-right whitespace-nowrap sm:min-w-[5.5rem] hidden min-[1400px]:table-cell">T1</th>
                  <th className="py-1.5 pr-2 max-sm:last:pr-0 sm:pr-3 text-right whitespace-nowrap sm:min-w-[5.5rem] hidden min-[1400px]:table-cell">T2</th>
                  <th className="py-1.5 pr-2 max-sm:last:pr-0 sm:pr-3 text-right whitespace-nowrap sm:min-w-[5.5rem]">T3</th>
                  <th className="py-1.5 pr-2 max-sm:last:pr-0 sm:pr-3 text-right whitespace-nowrap sm:min-w-[5.5rem] hidden min-[1400px]:table-cell">T4</th>
                  <th className="py-1.5 pr-2 max-sm:last:pr-0 sm:pr-3 text-right whitespace-nowrap sm:min-w-[5.5rem]">T5</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.key}
                    className="border-b border-[var(--color-border)]/50 hover:bg-[var(--color-muted)]/40 cursor-pointer"
                    onClick={() =>
                      setPicked((p) => {
                        const n = new Set(p);
                        if (n.has(r.key)) n.delete(r.key);
                        else n.add(r.key);
                        return n;
                      })
                    }
                  >
                    <td className="py-1.5 pr-2">
                      <input
                        type="checkbox"
                        readOnly
                        checked={picked.has(r.key)}
                        className="accent-[var(--color-accent)] pointer-events-none"
                      />
                    </td>
                    <td className="py-1.5 pr-2 max-sm:last:pr-0 sm:pr-3">
                      <div className="flex items-center gap-2 min-w-0">
                        {/* Same art as the hand simulator above — a row of set
                            codes is not how anyone recognises a card.

                            The aspect ratio goes on the IMAGE, not on a
                            wrapper it fills with height:100%. This cell is a
                            `flex items-center` child, so the wrapper is not
                            stretched, and WebKit will not resolve a
                            percentage height against a box whose own height
                            came from aspect-ratio — the image fell back to
                            its intrinsic 601px, was clipped to the visible
                            45px, and rendered blank in Safari while looking
                            correct in Chrome.

                            contain, not cover: a 5:7 box against a 430×601
                            scan crops ~1.25% off each side, which is exactly
                            the card's printed frame. */}
                        {r.card.image_url ? (
                          <img
                            src={r.card.image_url}
                            alt=""
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-8 shrink-0 aspect-[5/7] object-contain rounded bg-[var(--color-muted)]"
                          />
                        ) : (
                          <span className="w-8 shrink-0 aspect-[5/7] rounded bg-[var(--color-muted)]" />
                        )}
                        <span className="min-w-0 max-sm:wrap-anywhere">
                          <span className="font-medium">{r.card.name}</span>
                          {r.card.level != null ? (
                            <span className="ml-1.5 text-[10px] px-1 rounded bg-[var(--color-muted)] text-[var(--color-muted-fg)]">
                              Lv.{r.card.level}
                            </span>
                          ) : null}
                          <span className="block text-xs font-mono text-[var(--color-muted-fg)]">
                            {r.card.code}
                          </span>
                        </span>
                      </div>
                    </td>
                    <td className="py-1.5 pr-2 max-sm:last:pr-0 sm:pr-3 text-right tabular-nums">
                      {r.qty}
                    </td>
                    <td className="py-1.5 pr-2 max-sm:last:pr-0 sm:pr-3 text-right tabular-nums">
                      {fmt(pAtLeastOne(N, r.qty, HAND))}
                    </td>
                    {[1, 2, 3, 4, 5].map((t) => (
                      <td
                        key={t}
                        className={`py-1.5 pr-2 max-sm:last:pr-0 sm:pr-3 text-right tabular-nums${
                          t === 3 || t === 5 ? "" : " hidden min-[1400px]:table-cell"
                        }`}
                      >
                        {fmt(pAtLeastOne(N, r.qty, seenAt(t)))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Under the table and stuck to the bottom of the screen, not above
              it: there, ticking the first row would push the table down and
              the row being aimed at out from under the cursor. */}
          {picked.size ? (
            <div
              role="status"
              className="sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-10 mt-3 rounded-md border border-[var(--color-accent)]/40 bg-[var(--color-bg)] shadow-lg p-3"
            >
              <div className="text-sm font-medium">
                {msg.playtest.pickedLine(picked.size, pickedQty)}
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 mt-1.5 text-sm">
                <span>
                  {msg.playtest.opening} <b>{fmt(pAtLeastOne(N, pickedQty, HAND))}</b>
                </span>
                {[1, 2, 3, 4, 5].map((t) => (
                  <span key={t}>
                    T{t} <b>{fmt(pAtLeastOne(N, pickedQty, seenAt(t)))}</b>
                  </span>
                ))}
                <span className="text-[var(--color-muted-fg)]">
                  {msg.playtest.expectedOpening(expectedCount(N, pickedQty, HAND).toFixed(2))}
                </span>
              </div>
            </div>
          ) : null}
        </section>

        {/* ── per-level draw odds ── */}
        {levelRows.length ? (
          <section className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3 sm:p-4">
            <h2 className="font-bold">{msg.playtest.levelTitle}</h2>
            {/* A real table, not a stack of cards. The cards were four boxes
                each cramming ten numbers into 240px at 9px type; as rows the
                same numbers line up in columns, which is the only way to
                compare Lv.5 against Lv.6 at a glance. */}
            {/* Capped, not stretched. Below 1500 this table sits full width
                under the main one, and a 4-row table spread across 1000px puts
                the whole page's leftover margin back in between its columns —
                which is the thing that made it unreadable in the first place.
                In the 27rem rail the cap never binds. */}
            <div className="mt-3 overflow-x-auto">
              <table className="w-full max-w-[46rem] text-sm border-collapse">
                <thead>
                  <tr className="text-xs text-[var(--color-muted-fg)]">
                    <th className="py-1 pr-2 text-left font-normal" rowSpan={2}>
                      {msg.playtest.colLevel}
                    </th>
                    <th className="py-1 px-0.5 sm:px-1 text-right font-normal" rowSpan={2}>
                      {msg.playtest.colCount}
                    </th>
                    <th className="py-1 px-0.5 sm:px-1 text-right font-normal" rowSpan={2}>
                      {msg.playtest.opening}
                      <br />
                      {msg.playtest.expected}
                    </th>
                    <th
                      className="py-1 pl-1.5 sm:pl-3 text-center font-normal border-l border-[var(--color-border)]"
                      colSpan={DRAW_STEPS.length}
                    >
                      {msg.playtest.missHeader}
                    </th>
                  </tr>
                  <tr className="text-xs text-[var(--color-muted-fg)] border-b border-[var(--color-border)]">
                    {DRAW_STEPS.map((t) => (
                      <th
                        key={t}
                        className={`py-1 px-0.5 sm:px-1 text-right font-normal${
                          t === 0 ? " pl-1.5 sm:pl-3 border-l border-[var(--color-border)]" : ""
                        }${STEP_HIDDEN(t)}`}
                      >
                        +{t}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {levelRows.map(({ level, qty }) => (
                    <tr
                      key={level}
                      className="border-b border-[var(--color-border)]/50"
                    >
                      <td className="py-1.5 pr-2 font-medium whitespace-nowrap">
                        Lv.{level}
                      </td>
                      <td className="py-1.5 px-0.5 sm:px-1 text-right tabular-nums">
                        {qty}
                      </td>
                      <td className="py-1.5 px-0.5 sm:px-1 text-right tabular-nums font-medium">
                        {expectedCount(N, qty, HAND).toFixed(2)}
                      </td>
                      {/* The complement of the ≥1 figure this panel used to
                          carry beside it — one of the two was redundant, and
                          this is the one you compare across levels. */}
                      {DRAW_STEPS.map((t) => (
                        <td
                          key={t}
                          className={`py-1.5 px-0.5 sm:px-1 text-right tabular-nums${
                            t === 0
                              ? " pl-1.5 sm:pl-3 border-l border-[var(--color-border)]"
                              : ""
                          }${STEP_HIDDEN(t)}`}
                        >
                          {(pNone(N, qty, HAND + t) * 100).toFixed(1)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
