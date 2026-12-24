"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { INTL_LOCALE } from "@/lib/i18n/locale";
import { formatPrice } from "@/lib/price-format";
import {
  priceTicks,
  quoteOn,
  segments,
  type Trend,
  type TrendSeries,
} from "@/lib/price-trend";
import { SHOPS, type ShopId } from "@/lib/shops";

type Variant = "base" | "parallel";

const shop = (source: string) => SHOPS[source as ShopId];

/**
 * What the shops have charged for this card, one line per shop.
 *
 * The row above the plot is the legend and the readout at once: the latest
 * prices, or those of the day under the pointer. A floating box would cover
 * half of a plot this size, and under a finger most of it.
 *
 * The lines are steps because the prices are: a shop changes a number and it
 * stays until it is changed again. A stretch in which the card was sold out is
 * drawn faint, as the struck-through price above it is.
 */
export function PriceTrend({
  trends,
}: {
  trends: Partial<Record<Variant, Trend>>;
}) {
  const { m, locale } = useI18n();
  const kinds = (["base", "parallel"] as const).filter((k) => trends[k]);
  const [picked, setPicked] = useState<Variant>(kinds[0]);
  const [day, setDay] = useState<number | null>(null);
  const trend = trends[picked];
  if (!trend) return null;

  const { from, to, series } = trend;
  const at = day ?? to;
  const ticks = priceTicks(
    series.flatMap((s) => segments(s, from).map((g) => g.price)),
  );
  const [lo, hi] = [ticks[0], ticks[ticks.length - 1]];
  const x = (d: number) => ((d - from) / (to - from)) * 100;
  const y = (p: number) => (1 - (p - lo) / (hi - lo)) * 100;

  const spansYears =
    new Date(from * 864e5).getUTCFullYear() !==
    new Date(to * 864e5).getUTCFullYear();
  const date = (d: number) =>
    new Date(d * 864e5).toLocaleDateString(INTL_LOCALE[locale], {
      year: spansYears ? "numeric" : undefined,
      month: "numeric",
      day: "numeric",
      timeZone: "UTC",
    });

  /** Across the days, and down or up at each change. */
  function path(s: TrendSeries, inStockOnly: boolean): string {
    const segs = segments(s, from);
    return segs
      .map((g, i) => {
        if (inStockOnly && !g.inStock) return "";
        const next = segs[i + 1];
        const drop =
          next && (!inStockOnly || next.inStock) ? `V${y(next.price)}` : "";
        return `M${x(g.from)} ${y(g.price)}H${x(g.to)}${drop}`;
      })
      .join("");
  }

  const readout = series.map((s) => ({ s, q: quoteOn(s, at) }));

  function point(e: React.PointerEvent<HTMLElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    setDay(Math.round(from + f * (to - from)));
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--color-muted-fg)]">
          {m.card.priceTrend}
        </span>
        {kinds.length > 1 ? (
          <div className="flex gap-0.5 p-0.5 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)]">
            {kinds.map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={k === picked}
                onClick={() => {
                  setPicked(k);
                  setDay(null);
                }}
                className={`px-2 h-5 rounded text-[11px] cursor-pointer transition-colors ${
                  k === picked
                    ? "bg-[var(--color-muted)] text-[var(--color-fg)] font-medium"
                    : "text-[var(--color-muted-fg)] hover:text-[var(--color-fg)]"
                }`}
              >
                {k === "base" ? m.card.baseArt : m.card.parallelArt}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex items-center gap-3 text-xs">
        {readout.map(({ s, q }) => (
          <span key={s.source} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className="w-3 h-0.5 rounded-full shrink-0"
              style={{ background: shop(s.source)?.color }}
            />
            <span className="text-[var(--color-muted-fg)]">
              {shop(s.source)?.label ?? s.source}
            </span>
            <span
              title={q ? (q.inStock ? m.card.inStock : m.card.soldOut) : undefined}
              className={`font-mono tabular-nums ${
                q?.inStock
                  ? ""
                  : "text-[var(--color-muted-fg)] line-through opacity-70"
              }`}
            >
              {q ? formatPrice(q.price) : "—"}
            </span>
          </span>
        ))}
        <span className="ml-auto tabular-nums text-[var(--color-muted-fg)]">
          {date(at)}
        </span>
      </div>

      <div className="flex gap-1.5 text-[10px] tabular-nums text-[var(--color-muted-fg)]">
        <div
          role="slider"
          tabIndex={0}
          aria-label={m.card.priceTrend}
          aria-valuemin={from}
          aria-valuemax={to}
          aria-valuenow={at}
          aria-valuetext={[
            date(at),
            ...readout.map(
              ({ s, q }) =>
                `${shop(s.source)?.label ?? s.source} ${q ? formatPrice(q.price) : "—"}`,
            ),
          ].join(" ")}
          onPointerDown={point}
          onPointerMove={point}
          onPointerLeave={() => setDay(null)}
          onBlur={() => setDay(null)}
          onKeyDown={(e) => {
            const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
            if (!step) return;
            e.preventDefault();
            setDay(Math.min(to, Math.max(from, at + step)));
          }}
          // Sideways is the chart's, up and down stays the page's.
          className="price-plot relative flex-1 h-24 touch-pan-y cursor-crosshair rounded-sm"
        >
          {ticks.map((t) => (
            <div
              key={t}
              className="absolute inset-x-0 h-px bg-[var(--color-border)]"
              style={{ top: `${y(t)}%` }}
            />
          ))}
          <svg
            aria-hidden
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full overflow-visible"
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {series.map((s) => (
              <g key={s.source} stroke={shop(s.source)?.color}>
                <path
                  d={path(s, false)}
                  opacity={0.35}
                  vectorEffect="non-scaling-stroke"
                />
                <path d={path(s, true)} vectorEffect="non-scaling-stroke" />
              </g>
            ))}
          </svg>
          {day !== null ? (
            <div
              className="absolute inset-y-0 w-px bg-[var(--color-muted-fg)]"
              style={{ left: `${x(day)}%` }}
            />
          ) : null}
          {readout.map(({ s, q }) =>
            q ? (
              <span
                key={s.source}
                className="absolute w-2 h-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[var(--color-card)]"
                style={{
                  left: `${x(at)}%`,
                  top: `${y(q.price)}%`,
                  background: shop(s.source)?.color,
                }}
              />
            ) : null,
          )}
        </div>
        <div aria-hidden className="relative w-10 shrink-0">
          {ticks.map((t) => (
            <span
              key={t}
              className="absolute left-0 -translate-y-1/2 leading-none"
              style={{ top: `${y(t)}%` }}
            >
              {formatPrice(t)}
            </span>
          ))}
        </div>
      </div>
      <div
        aria-hidden
        className="flex justify-between pr-[2.875rem] text-[10px] tabular-nums text-[var(--color-muted-fg)]"
      >
        <span>{date(from)}</span>
        <span>{date(to)}</span>
      </div>

      <table className="sr-only">
        <caption>{m.card.priceTrend}</caption>
        <tbody>
          {series.flatMap((s) =>
            segments(s, from).map((g) => (
              <tr key={`${s.source}|${g.from}`}>
                <td>{date(g.from)}</td>
                <td>{shop(s.source)?.label ?? s.source}</td>
                <td>{formatPrice(g.price)}</td>
                <td>{g.inStock ? m.card.inStock : m.card.soldOut}</td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </div>
  );
}
