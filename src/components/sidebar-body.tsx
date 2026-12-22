"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { GAMES, type GameId } from "@/lib/games";
import { cn } from "@/lib/utils";
import { UserMenu } from "@/components/user-menu";
import { CardLangSwitcher } from "@/components/card-lang-switcher";
import { useI18n } from "@/lib/i18n/client";
import { BuildStamp } from "@/components/build-stamp";
import type { BuildInfo } from "@/lib/build-info";

type NavId =
  | "search"
  | "decks"
  | "collection"
  | "restrictions"
  | "memory"
  | "about"
  | "settings";

/** Order is the sidebar's; the words come from the dictionary. */
const NAV: { id: NavId; icon: string }[] = [
  { id: "search", icon: "🔍" },
  { id: "decks", icon: "🗂️" },
  { id: "collection", icon: "📦" },
  { id: "restrictions", icon: "🚫" },
  { id: "memory", icon: "🎚️" },
  { id: "about", icon: "📖" },
];

// Everyone signed in has settings (passkeys, their own data); admins see the
// card-data panels on the same page. The gate is inside the page, not here.
const SETTINGS_NAV = { id: "settings" as const, icon: "⚙️" };

function hrefFor(id: NavId, game: string): string {
  return id === "search" ? `/${game}` : `/${game}/${id}`;
}

/** Which nav item the current path belongs to. */
function activeFor(pathname: string, game: string): NavId {
  const base = `/${game}`;
  if (
    pathname.startsWith(`${base}/decks`) ||
    pathname.startsWith(`${base}/groups`)
  )
    return "decks";
  if (pathname.startsWith(`${base}/collection`)) return "collection";
  if (pathname.startsWith(`${base}/restrictions`)) return "restrictions";
  if (pathname.startsWith(`${base}/memory`)) return "memory";
  if (pathname.startsWith(`${base}/about`)) return "about";
  if (pathname.startsWith(`${base}/settings`)) return "settings";
  return "search"; // /[game], /[game]/card/... and fallbacks
}

/**
 * Left sidebar shell (uptcg-style): brand, game switcher, section nav with
 * icons, and — pinned to the bottom — the card-language switcher and user
 * menu. On desktop it's a sticky full-height column; on phones it collapses
 * Three states, not two:
 *   · ≥64rem — the full column, icons and labels.
 *   · a mouse and ≥48rem — the same column narrowed to an ICON RAIL. A window
 *     on half a laptop screen has room for 56px of nav and not for 240px, and
 *     taking the nav away entirely (which is what it used to do) is a worse
 *     trade than dropping the words. The labels come back as tooltips, which
 *     only works because this branch is the one with a pointer.
 *   · anything else — a top bar with a slide-in drawer.
 */
export function SidebarBody({
  game,
  loggedIn,
  user,
  build,
}: {
  game: GameId;
  loggedIn: boolean;
  user: React.ComponentProps<typeof UserMenu>["user"] | null;
  build: BuildInfo;
}) {
  const { m } = useI18n();
  const pathname = usePathname() ?? `/${game}`;
  const active = activeFor(pathname, game);
  const [open, setOpen] = useState(false);

  // Collection is the current user's own — hide it for anon.
  const base = NAV.filter((n) => loggedIn || n.id !== "collection");
  const items = loggedIn ? [...base, SETTINGS_NAV] : base;

  /** In the rail there is no room for the name — the dot is the mark. */
  const railBrand = (
    <Link
      href="/"
      className="flex items-center gap-2 min-w-0 justify-center lg:justify-start"
    >
      <span
        aria-hidden
        className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
        style={{ background: GAMES[game].accent }}
      />
      <span className="hidden lg:inline font-semibold tracking-tight truncate">
        DCG Deck Builder
      </span>
    </Link>
  );

  const brand = (
    <Link href="/" className="flex items-center gap-2 min-w-0">
      <span
        aria-hidden
        className="inline-block w-2.5 h-2.5 rounded-full shrink-0"
        style={{ background: GAMES[game].accent }}
      />
      <span className="font-semibold tracking-tight truncate">
        DCG Deck Builder
      </span>
    </Link>
  );

  /**
   * The nav, in two forms.
   *
   * `rail` is the 56px column: icons only, labels as tooltips. The DRAWER is
   * not that — it is 256px of empty space that only exists while you are
   * looking at it, so it shows the words. They can't share one form gated on
   * width: both live below `lg`, and a media query cannot tell "in the rail"
   * from "in the drawer".
   */
  const navList = (rail: boolean) => (
    <nav className="flex flex-col gap-0.5">
      <div
        className={cn(
          "px-2 pb-1 text-[10px] uppercase tracking-wider text-[var(--color-muted-fg)]",
          rail && "hidden lg:block",
        )}
      >
        {m.nav.menu}
      </div>
      {items.map((n) => {
        const isActive = n.id === active;
        return (
          <Link
            key={n.id}
            href={hrefFor(n.id, game)}
            onClick={() => setOpen(false)}
            aria-current={isActive ? "page" : undefined}
            // Only useful in the rail, and that branch always has a pointer —
            // a tooltip is a thing that can actually be reached there.
            title={rail ? m.nav[n.id] : undefined}
            className={cn(
              "flex items-center gap-2.5 h-10 rounded-lg text-sm transition-colors",
              rail
                ? "justify-center px-0 lg:justify-start lg:px-2.5"
                : "px-2.5",
              isActive
                ? "bg-[var(--color-accent)]/12 text-[var(--color-accent)] font-medium"
                : "text-[var(--color-muted-fg)] hover:text-[var(--color-fg)] hover:bg-[var(--color-muted)]",
            )}
          >
            <span
              aria-hidden
              className="text-base leading-none w-5 text-center"
            >
              {n.icon}
            </span>
            <span className={rail ? "hidden lg:inline" : ""}>{m.nav[n.id]}</span>
          </Link>
        );
      })}
    </nav>
  );

  /** The drawer's footer: always the full-width version. */
  const footer = (
    <div className="flex flex-col gap-2">
      <CardLangSwitcher />
      {user ? (
        <UserMenu user={user} />
      ) : (
        <Link
          href="/login"
          onClick={() => setOpen(false)}
          className="text-sm text-[var(--color-muted-fg)] hover:text-[var(--color-fg)] border border-[var(--color-border)] rounded-lg px-3 h-9 flex items-center gap-2"
        >
          <span aria-hidden>👤</span> {m.nav.login}
        </Link>
      )}
      <BuildStamp info={build} />
    </div>
  );

  /**
   * The column's footer, which has to survive being 56px wide: the language
   * buttons stack, the account name disappears behind its avatar, and the
   * build stamp goes entirely — it is the least useful thing here and the
   * only one that can't be shortened.
   */
  const railFooter = (
    <div className="flex flex-col gap-2">
      <CardLangSwitcher className="flex-col lg:flex-row items-stretch lg:items-center" />
      {user ? (
        <UserMenu user={user} compact />
      ) : (
        <Link
          href="/login"
          title={m.nav.login}
          className="text-sm text-[var(--color-muted-fg)] hover:text-[var(--color-fg)] border border-[var(--color-border)] rounded-lg h-9 flex items-center justify-center lg:justify-start gap-2 lg:px-3"
        >
          <span aria-hidden>👤</span>
          <span className="hidden lg:inline">{m.nav.login}</span>
        </Link>
      )}
      <div className="hidden lg:block">
        <BuildStamp info={build} />
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop: sticky full-height column, narrowed to an icon rail when
          there isn't room for the labels.

          `w-14` is a BASE utility rather than `desktop:w-14`: two variants
          that both match at 1280px are resolved by source order, and a custom
          variant is emitted after `lg:` — the column would stay 56px wide
          forever. */}
      <aside className="hidden desktop:flex desktop:flex-col w-14 lg:w-60 desktop:shrink-0 desktop:h-screen desktop:sticky desktop:top-0 border-r border-[var(--color-border)] bg-[var(--color-card)] px-2 lg:px-3 py-4 gap-4">
        <div className="px-1">{railBrand}</div>
        {/* min-h-0 so this actually shrinks-and-scrolls in a short window
            rather than overflowing the column and hiding the footer. */}
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
          {navList(true)}
        </div>
        {railFooter}
      </aside>
      {/* Mobile: sticky top bar */}
      <div className="desktop:hidden sticky top-0 z-30 backdrop-blur bg-[var(--color-bg)]/85 border-b border-[var(--color-border)]">
        <div className="flex items-center gap-2 h-14 px-3">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label={m.nav.openMenu}
            className="w-9 h-9 rounded-md border border-[var(--color-border)] flex items-center justify-center text-lg cursor-pointer"
          >
            ☰
          </button>
          {/* `topbar-rest` gives way to the search bar on a phone held
              sideways (globals.css). The drawer has both of these too. */}
          <div className="topbar-rest min-w-0">{brand}</div>
          <div className="topbar-rest ml-auto flex items-center gap-2">
            <CardLangSwitcher />
          </div>
        </div>
      </div>
      {/* Mobile: slide-in drawer */}
      {open ? (
        <div className="desktop:hidden fixed inset-0 z-50 flex">
          <div
            className="absolute inset-0 bg-black/60"
            onClick={() => setOpen(false)}
          />
          {/* Same three-band layout as the desktop column: brand + switcher
              pinned at the top, ONLY the nav scrolls, footer pinned at the
              bottom. Scrolling the whole drawer instead pushes the last nav
              item and the footer past the fold on short viewports (a phone in
              landscape is ~375px tall — the 6th item landed at y=349). */}
          <div className="relative w-64 max-w-[80%] h-full bg-[var(--color-card)] border-r border-[var(--color-border)] px-3 py-4 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              {brand}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={m.nav.close}
                className="w-8 h-8 rounded-md hover:bg-[var(--color-muted)] cursor-pointer text-lg"
              >
                ×
              </button>
            </div>
            {/* min-h-0: without it a flex child refuses to shrink below its
                content height and never scrolls. */}
            <div className="flex-1 min-h-0 overflow-y-auto">
              {navList(false)}
            </div>
            {footer}
          </div>
        </div>
      ) : null}
    </>
  );
}
