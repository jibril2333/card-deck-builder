import { notFound } from "next/navigation";
import { CardThumb } from "@/components/card-thumb";
import { Pagination } from "@/components/pagination";
import { listNewCards, newCardDays } from "@/lib/db/digimon";
import { isGameId } from "@/lib/games";
import { getLocale, getMessages } from "@/lib/i18n/server";
import { pickNum, type SearchParamsRecord } from "@/lib/search-params";
import { cardTiles } from "../card-tiles";

export async function generateMetadata() {
  const m = await getMessages();
  return { title: m.nav.new };
}

export const dynamic = "force-dynamic";

const PAGE_SIZE = 60;

/**
 * The cards the refresh has brought in, by the day they arrived. What the push
 * about new cards opens (`newCardsLink` in lib/refresh-notify).
 */
export default async function NewCardsPage({
  params,
  searchParams,
}: {
  params: Promise<{ game: string }>;
  searchParams: Promise<SearchParamsRecord>;
}) {
  const m = await getMessages();
  const { game } = await params;
  if (!isGameId(game)) notFound();
  const lang = await getLocale();

  const days = newCardDays();
  const total = days.reduce((sum, d) => sum + d.total, 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const asked = pickNum(await searchParams, "page") ?? 1;
  const page = Math.min(totalPages, Math.max(1, asked));
  const rows = listNewCards({
    art_lang: lang,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });
  const tiles = cardTiles(game, rows, lang);

  return (
    <main className="w-full mx-auto max-w-[1800px] px-4 sm:px-6 py-6">
      <header className="mb-5 flex items-baseline justify-between">
        <h1 className="text-xl font-semibold flex items-baseline gap-2">
          <span aria-hidden>🆕</span>
          {m.nav.new}
          <span className="text-[var(--color-muted-fg)] font-normal text-sm tabular-nums">
            {m.search.cards(total)}
          </span>
        </h1>
        <div className="text-xs text-[var(--color-muted-fg)]">
          {m.search.pageOf(page, totalPages)}
        </div>
      </header>

      {rows.length === 0 ? (
        <div className="text-sm text-[var(--color-muted-fg)] py-12 text-center border border-dashed border-[var(--color-border)] rounded-lg">
          {m.search.noNewCards}
        </div>
      ) : (
        <div className="space-y-6">
          {days.map(({ day, total }) => {
            const here = tiles.filter((_, i) => rows[i].added_on === day);
            // A day on some other page of the list.
            if (here.length === 0) return null;
            return (
              <section key={day} aria-label={day}>
                <h2 className="mb-2 text-sm font-semibold tabular-nums">
                  {day}{" "}
                  <span className="text-xs font-normal text-[var(--color-muted-fg)]">
                    {m.search.cards(total)}
                  </span>
                </h2>
                <div className="card-grid">
                  {here.map((c) => (
                    <CardThumb key={c.id} game={game} card={c} />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Pagination
        page={page}
        totalPages={totalPages}
        hrefFor={(p) => (p > 1 ? `/${game}/new?page=${p}` : `/${game}/new`)}
      />
    </main>
  );
}
