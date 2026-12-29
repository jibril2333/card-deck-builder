"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/client";

/**
 * The search filters, which are a sidebar on a desktop and a bottom sheet on a
 * phone.
 *
 * Inline collapsing was the old answer: a "筛选" bar at the top of the results
 * that unfolded a wall of controls and pushed every card off the screen, so
 * you filtered, scrolled back up, closed it, and scrolled down again. A sheet
 * costs no layout at all — it slides over the results, and the results are
 * still there behind it when you change something.
 *
 * Same shape as the 30MS collection app: a round button in the thumb's corner
 * carrying the number of active filters, a dimmed backdrop, and a panel that
 * comes up from the bottom edge and stops at 75% of the screen.
 *
 * Three forms, and the pointer decides which two are even on the table:
 *   · room for the column — it is just there, open, no control at all;
 *   · a mouse without the room (`narrow:`) — the old bar above the results,
 *     collapsed by default;
 *   · fingers without the room (`touch:`) — upright, the sheet from the bottom
 *     edge, opened by the round button. Sideways, where height is what there is
 *     least of, the keyword and the opener move into the site's top bar and
 *     the rest comes in from the right, beside the results instead of over
 *     them.
 *
 * Which one is on screen can change under an open panel: unfolding an iPhone
 * Duo turns the sheet into the column without a reload.
 */

/** The edge the panel slides in from, or null where it is not a sheet. */
function sheetEdge(el: HTMLElement): "bottom" | "right" | null {
  const from = getComputedStyle(el).getPropertyValue("--sheet-from").trim();
  return from === "bottom" || from === "right" ? from : null;
}

export function FilterPanel({
  activeCount,
  bar,
  children,
}: {
  activeCount: number;
  /** What the top bar of a phone held sideways shows beside the opener. */
  bar: React.ReactNode;
  children: React.ReactNode;
}) {
  const { m } = useI18n();
  const [open, setOpen] = useState(false);
  /** Closed, and still on its way off the screen. */
  const [leaving, setLeaving] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    const el = sheetRef.current;
    setLeaving(el !== null && sheetEdge(el) !== null);
    setOpen(false);
  }, []);

  // A closed sheet is hidden, which takes effect at once; `leaving` keeps it in
  // sight for as long as it moves. Asked of the element rather than timed: a
  // sheet dragged all the way out has nothing left to move.
  useEffect(() => {
    const el = sheetRef.current;
    if (open || !leaving || !el) return;
    let current = true;
    Promise.allSettled(el.getAnimations().map((a) => a.finished)).then(() => {
      if (current) setLeaving(false);
    });
    return () => {
      current = false;
    };
  }, [open, leaving]);

  // Escape closes it, and the page behind stops scrolling while it is up —
  // otherwise a flick meant for the sheet's own list carries the results away
  // underneath it. Only the sheet that covers the results does this. Under the
  // desktop bar the panel is part of the page, and locking the page would put
  // its lower half out of reach; from the right the results stand beside it,
  // there to be scrolled.
  //
  // A sheet that stops being one while open (the phone was unfolded) closes.
  // Left open it would hold the lock with nothing on screen to release it.
  useEffect(() => {
    const el = sheetRef.current;
    if (!open || !el) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    if (!sheetEdge(el)) {
      return () => document.removeEventListener("keydown", onKey);
    }
    const previous = document.body.style.overflow;
    const lock = () => {
      document.body.style.overflow =
        sheetEdge(el) === "bottom" ? "hidden" : previous;
    };
    const onResize = () => {
      if (!sheetEdge(el)) setOpen(false);
      else lock();
    };
    window.addEventListener("resize", onResize);
    lock();
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      document.body.style.overflow = previous;
    };
  }, [open, close]);

  // Flick it back the way it came to dismiss it, which is how every other
  // sheet on a phone behaves — reaching back up to the backdrop is a stretch
  // when the sheet takes three quarters of the screen.
  //
  // From the bottom, the gesture only starts when the sheet's own list is
  // already at the top, so scrolling the filters still scrolls them. From the
  // right the two never compete: a drag that sets off vertically is a scroll.
  // The listener has to be native and non-passive: React's onTouchMove cannot
  // preventDefault, and without that the browser scrolls the sheet while the
  // finger is dragging it.
  useEffect(() => {
    const el = sheetRef.current;
    if (!el || !open) return;
    el.style.transform = "";
    el.style.transition = "";

    // Read per gesture, not once: the phone can be turned with the sheet up.
    // Null where this element is a plain column, which a drag must not move.
    let edge: ReturnType<typeof sheetEdge> = null;
    let startX = 0;
    let startY = 0;
    let startedAt = 0;
    /** How far the finger has gone toward the edge the sheet came from. */
    let moved = 0;
    let tracking = false;
    let dragging = false;
    const slide = (to: string) =>
      edge === "right" ? `translateX(${to})` : `translateY(${to})`;

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      edge = sheetEdge(el);
      tracking = edge === "right" || (edge === "bottom" && el.scrollTop <= 0);
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      startedAt = e.timeStamp;
      moved = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (!dragging && edge === "right" && Math.abs(dy) > 6 && Math.abs(dy) > dx) {
        tracking = false;
        return;
      }
      moved = edge === "right" ? dx : dy;
      // A few pixels of slop so a tap on a checkbox is still a tap.
      if (!dragging && moved > 6) {
        dragging = true;
        el.style.transition = "none";
      }
      if (!dragging) return;
      e.preventDefault();
      el.style.transform = slide(`${Math.max(0, moved)}px`);
    };
    const onEnd = (e: TouchEvent) => {
      tracking = false;
      if (!dragging) return;
      dragging = false;
      const speed = moved / Math.max(1, e.timeStamp - startedAt);
      const box = el.getBoundingClientRect();
      const far = moved > (edge === "right" ? box.width : box.height) * 0.25;
      el.style.transition = "";
      if (far || speed > 0.5) {
        // Hand it to the CSS mid-flight: `data-open` comes off on the next
        // render and carries it the rest of the way out.
        el.style.transform = slide("100%");
        close();
      } else {
        el.style.transform = "";
      }
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
      // Off the element again: closed, the stylesheet holds the sheet at the
      // same place, and an inline transform would outlive the sheet — the
      // column it turns into when the phone unfolds would stay pushed away.
      el.style.transform = "";
    };
  }, [open, close]);

  return (
    <>
      {/* A mouse in a narrow window: the old bar, in place, above the results.
          No sheet — nothing here is being reached with a thumb. */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="hidden narrow:flex w-full h-10 mb-3 px-3 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] items-center justify-between text-sm cursor-pointer"
      >
        <span className="flex items-center gap-2 font-medium">
          {m.filters.filterButton}
          {activeCount > 0 ? (
            <span className="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full bg-[var(--color-accent)] text-[var(--color-accent-fg)] text-xs font-bold">
              {activeCount}
            </span>
          ) : null}
        </span>
        <span className="text-[var(--color-muted-fg)]">{open ? "▲" : "▼"}</span>
      </button>

      {/* A phone held sideways: the keyword and the opener, over the site's own
          top bar. Always in the DOM and chosen by the stylesheet, so it is
          there in the first paint. */}
      <div className="search-bar">
        {bar}
        <button
          type="button"
          onClick={() => (open ? close() : setOpen(true))}
          aria-label={m.filters.filter}
          aria-expanded={open}
          className={`shrink-0 h-9 px-3 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] text-sm flex items-center gap-1.5 cursor-pointer ${
            open ? "text-[var(--color-accent)]" : ""
          }`}
        >
          {m.filters.filter}
          {activeCount > 0 ? (
            <span className="inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1 rounded-full bg-[var(--color-accent)] text-[var(--color-accent-fg)] text-[10px] font-bold">
              {activeCount}
            </span>
          ) : null}
        </button>
      </div>

      {/* The opener. Bottom-right, thumb height, and it says how many filters
          are on — that count is the reason to open it. */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={m.filters.filter}
        aria-expanded={open}
        className="filter-fab hidden touch:flex fixed right-4 bottom-[calc(1.25rem+env(safe-area-inset-bottom))] z-40 w-13 h-13 rounded-full bg-[var(--color-accent)] text-[var(--color-accent-fg)] text-xl shadow-lg items-center justify-center cursor-pointer"
      >
        🔍
        {activeCount > 0 ? (
          <span className="absolute -top-1 -right-1 min-w-[1.25rem] h-5 px-1 rounded-full bg-[var(--color-card)] text-[var(--color-accent)] border border-[var(--color-accent)] text-[10px] font-bold flex items-center justify-center">
            {activeCount}
          </span>
        ) : null}
      </button>

      {open || leaving ? (
        <div
          onClick={close}
          className={`filter-backdrop hidden touch:block fixed inset-0 z-40 bg-black/40 transition-opacity duration-200 starting:opacity-0 ${
            open ? "" : "opacity-0 pointer-events-none"
          }`}
        />
      ) : null}

      {/* One panel, two lives: the sheet on a phone, the plain sidebar column
          from `desktop:` up (see `.filter-sheet` in globals.css). Kept as one
          element so the controls inside have one state, not two. */}
      <div
        ref={sheetRef}
        className="filter-sheet"
        data-open={open ? "" : undefined}
        data-leaving={leaving ? "" : undefined}
      >
        {/* The grab handle: it says the sheet came up from the bottom, and now
            it says the truth — drag it back down and it goes. The panel from
            the side has none (see globals.css): the button that opened it is
            still on screen and closes it. */}
        <div
          aria-hidden
          className="sheet-grip hidden touch:block mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--color-border)]"
        />
        {children}
      </div>
    </>
  );
}
