import Link from "next/link";
import { notFound } from "next/navigation";
import { listUpcomingSets, type UpcomingSet } from "@/lib/db/digimon";
import { upcomingName } from "@/lib/deck-version";
import { isGameId } from "@/lib/games";
import { getLocale, getMessages } from "@/lib/i18n/server";
import { formatPrice } from "@/lib/price-format";

export async function generateMetadata() {
  const m = await getMessages();
  return { title: m.nav.upcoming };
}

export const dynamic = "force-dynamic";

/** The packs announced but not out yet, by release date. */
export default async function UpcomingPage({
  params,
}: {
  params: Promise<{ game: string }>;
}) {
  const m = await getMessages();
  const { game } = await params;
  if (!isGameId(game)) notFound();
  const lang = await getLocale();

  const sets = listUpcomingSets();
  const dates = [...new Set(sets.map((s) => s.release_date))];

  return (
    <main className="w-full mx-auto max-w-[1800px] px-4 sm:px-6 py-6">
      <header className="mb-5">
        <h1 className="text-xl font-semibold flex items-baseline gap-2">
          <span aria-hidden>📅</span>
          {m.nav.upcoming}
          <span className="text-[var(--color-muted-fg)] font-normal text-sm tabular-nums">
            {m.upcoming.count(sets.length)}
          </span>
        </h1>
      </header>

      {sets.length === 0 ? (
        <div className="text-sm text-[var(--color-muted-fg)] py-12 text-center border border-dashed border-[var(--color-border)] rounded-lg">
          {m.upcoming.none}
        </div>
      ) : (
        <div className="space-y-6">
          {dates.map((date) => (
            <section key={date} aria-label={date}>
              <h2 className="mb-2 text-sm font-semibold tabular-nums">{date}</h2>
              <ul className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(20rem,100%),1fr))]">
                {sets
                  .filter((s) => s.release_date === date)
                  .map((s) => (
                    <li key={s.code}>
                      <Pack game={game} pack={s} name={upcomingName(s, lang)} />
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}

async function Pack({
  game,
  pack,
  name,
}: {
  game: string;
  pack: UpcomingSet;
  name: string;
}) {
  const m = await getMessages();
  const cards = new URLSearchParams({ set: pack.set_names.join(",") });
  const button =
    "inline-flex h-9 items-center rounded-md border border-[var(--color-border)] px-3 text-sm tabular-nums";
  const open = `${button} hover:border-[var(--color-fg)] transition-colors`;
  return (
    <article className="flex h-full gap-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3">
      <div className="h-36 w-20 shrink-0">
        {pack.image_url ? (
          <img
            src={pack.image_url}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            className="h-full w-full object-contain"
          />
        ) : null}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="font-mono text-xs text-[var(--color-muted-fg)]">
          {pack.code}
        </div>
        <h3 className="font-semibold leading-snug">{name}</h3>
        {pack.price !== null ? (
          <div className="mt-1 text-sm text-[var(--color-muted-fg)] tabular-nums">
            {m.upcoming.price} {formatPrice(pack.price)}
          </div>
        ) : null}
        <div className="mt-auto flex flex-wrap gap-2 pt-3">
          {pack.card_count > 0 ? (
            <Link href={`/${game}?${cards}`} className={open}>
              {m.upcoming.revealed(pack.card_count)}
            </Link>
          ) : (
            <span className={`${button} text-[var(--color-muted-fg)]`}>
              {m.upcoming.revealed(0)}
            </span>
          )}
          <a
            href={pack.page_url}
            target="_blank"
            rel="noreferrer"
            className={open}
          >
            {m.upcoming.official}
          </a>
        </div>
      </div>
    </article>
  );
}
