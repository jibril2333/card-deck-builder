import Link from "next/link";
import { notFound } from "next/navigation";
import { listReleases, type Release } from "@/lib/db/digimon";
import { packLabel, packTitle } from "@/lib/deck-version";
import { isGameId } from "@/lib/games";
import { getLocale, getMessages } from "@/lib/i18n/server";
import { formatPrice } from "@/lib/price-format";

export async function generateMetadata() {
  const m = await getMessages();
  return { title: m.nav.packs };
}

export const dynamic = "force-dynamic";

/** The packs by release date: what is coming, then what is out, year by year. */
export default async function PacksPage({
  params,
}: {
  params: Promise<{ game: string }>;
}) {
  const m = await getMessages();
  const { game } = await params;
  if (!isGameId(game)) notFound();

  const packs = listReleases();
  const upcoming = packs.filter((p) => p.upcoming);
  const released = packs.filter((p) => !p.upcoming);
  const yearOf = (p: Release) => p.release_date.slice(0, 4);
  const years = [...new Set(released.map(yearOf))];

  return (
    <main className="w-full mx-auto max-w-[1800px] px-4 sm:px-6 py-6">
      <header className="mb-5">
        <h1 className="text-xl font-semibold flex items-baseline gap-2">
          <span aria-hidden>📅</span>
          {m.nav.packs}
          <span className="text-[var(--color-muted-fg)] font-normal text-sm tabular-nums">
            {m.packs.count(packs.length)}
          </span>
        </h1>
      </header>

      {packs.length === 0 ? (
        <Empty>{m.packs.none}</Empty>
      ) : (
        <div className="space-y-6">
          <Section game={game} title={m.packs.upcoming} packs={upcoming} />
          {years.map((year) => (
            <Section
              key={year}
              game={game}
              title={year}
              packs={released.filter((p) => yearOf(p) === year)}
            />
          ))}
        </div>
      )}
    </main>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-sm text-[var(--color-muted-fg)] py-12 text-center border border-dashed border-[var(--color-border)] rounded-lg">
      {children}
    </div>
  );
}

async function Section({
  game,
  title,
  packs,
}: {
  game: string;
  title: string;
  packs: Release[];
}) {
  const m = await getMessages();
  const lang = await getLocale();
  return (
    <section aria-label={title}>
      <h2 className="mb-2 text-sm font-semibold tabular-nums">{title}</h2>
      {packs.length === 0 ? (
        <Empty>{m.packs.noUpcoming}</Empty>
      ) : (
        <ul className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(20rem,100%),1fr))]">
          {packs.map((p) => (
            <li key={p.code}>
              <Pack game={game} pack={p} name={packTitle(p, lang)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

async function Pack({
  game,
  pack,
  name,
}: {
  game: string;
  pack: Release;
  name: string;
}) {
  const m = await getMessages();
  const cards = (pack.upcoming ? m.packs.revealed : m.packs.cards)(
    pack.card_count,
  );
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
        <div className="flex justify-between gap-2 font-mono text-xs text-[var(--color-muted-fg)]">
          <span>{packLabel(pack.code)}</span>
          <time dateTime={pack.release_date}>{pack.release_date}</time>
        </div>
        <h3 className="font-semibold leading-snug">{name}</h3>
        {pack.price !== null ? (
          <div className="mt-1 text-sm text-[var(--color-muted-fg)] tabular-nums">
            {m.packs.price} {formatPrice(pack.price)}
          </div>
        ) : null}
        <div className="mt-auto flex flex-wrap gap-2 pt-3">
          {pack.card_count > 0 ? (
            <Link href={`/${game}?pack=${pack.code}`} className={open}>
              {cards}
            </Link>
          ) : (
            <span className={`${button} text-[var(--color-muted-fg)]`}>
              {cards}
            </span>
          )}
          <a
            href={pack.page_url}
            target="_blank"
            rel="noreferrer"
            className={open}
          >
            {m.packs.official}
          </a>
        </div>
      </div>
    </article>
  );
}
