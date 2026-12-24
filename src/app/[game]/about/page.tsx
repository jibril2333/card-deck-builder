import { Fragment } from "react";
import { notFound } from "next/navigation";
import { isGameId, colorSwatch } from "@/lib/games";
import {
  keywordGlossary,
  OFFICIAL_CARD_LIST,
  OFFICIAL_RULES,
  RULES,
  type GlossaryEntry,
} from "@/lib/keyword-glossary";
import { KEYWORD_CHIP, SPECIAL_CHIP } from "@/components/effect-text";
import { getLocale, getMessages } from "@/lib/i18n/server";

export async function generateMetadata() {
  const m = await getMessages();
  return { title: m.nav.about };
}

export default async function AboutPage({
  params,
}: {
  params: Promise<{ game: string }>;
}) {
  const { game } = await params;
  if (!isGameId(game)) notFound();
  return (
    <>
      <main className="w-full mx-auto max-w-3xl px-4 py-8 prose prose-sm">
        <DigimonAbout keywords={keywordGlossary(await getLocale())} />
      </main>
    </>
  );
}

function H({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-lg font-semibold mt-7 mb-2 pb-1 border-b border-[var(--color-border)]">
      {children}
    </h2>
  );
}

function P({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p className={`text-sm leading-relaxed mb-3 ${className ?? ""}`}>
      {children}
    </p>
  );
}

/**
 * The dictionary's paragraphs, rendered.
 *
 * Rules prose is full of emphasis and line breaks, and splitting each
 * paragraph into a key per bold run would leave the translator holding a bag
 * of fragments. So a paragraph is ONE string carrying `**bold**` and
 * newlines, and this turns it back into markup.
 */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => (
        <span key={i}>
          {i > 0 ? <br /> : null}
          {line.split(/\*\*(.+?)\*\*/g).map((part, j) =>
            j % 2 === 1 ? <b key={j}>{part}</b> : part,
          )}
        </span>
      ))}
    </>
  );
}

function ColorList({ colors }: { colors: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5 not-prose">
      {colors.map((c) => (
        <span key={c} className="chip">
          <span className="chip-dot" style={colorSwatch(c)} />
          {c}
        </span>
      ))}
    </div>
  );
}

function KeywordList({ items }: { items: GlossaryEntry[] }) {
  return (
    <dl className="not-prose grid grid-cols-1 gap-y-2.5 text-sm">
      {items.map((k) => (
        <div key={k.forms[0]}>
          {/* All three spellings wear the card's own keyword chip: the table's
              job is recognising a keyword on a card, and it reads faster when
              it looks like the thing being recognised. */}
          <dt className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
            {k.forms.map((form) => (
              <span
                key={form}
                className={k.requirement ? SPECIAL_CHIP : KEYWORD_CHIP}
              >
                {form}
              </span>
            ))}
          </dt>
          {k.explain ? (
            <dd className="text-[var(--color-fg)] leading-relaxed mt-0.5">
              {k.explain}
            </dd>
          ) : null}
        </div>
      ))}
    </dl>
  );
}

async function DigimonAbout({ keywords }: { keywords: GlossaryEntry[] }) {
  const m = await getMessages();
  return (
    <>
      <h1 className="text-2xl font-bold">Digimon Card Game</h1>
      <P>{m.about.intro}</P>

      {RULES.map((id) => (
        <Fragment key={id}>
          {/* The table is what the rules above it keep referring to. */}
          {id === "deckbuilding" ? (
            <>
              <H>{m.about.keywords}</H>
              <P className="!mt-0 text-xs">
                {m.about.keywordsNote(keywords.length)}
              </P>
              <KeywordList items={keywords} />
            </>
          ) : null}
          <H>{m.about[id]}</H>
          {id === "colors" ? (
            <ColorList
              colors={[
                "Red",
                "Blue",
                "Yellow",
                "Green",
                "Black",
                "Purple",
                "White",
              ]}
            />
          ) : null}
          <P className={id === "colors" ? "mt-3" : undefined}>
            <Rich text={m.about[`${id}Text`]} />
          </P>
        </Fragment>
      ))}

      <H>{m.about.resources}</H>
      <ul className="text-sm space-y-1 list-disc pl-5">
        <li>
          {m.about.officialCardList}
          <a
            href={OFFICIAL_CARD_LIST}
            target="_blank"
            rel="noreferrer"
            className="underline ml-1"
          >
            world.digimoncard.com ↗
          </a>
        </li>
        <li>
          {m.about.comprehensiveRules}
          <a
            href={OFFICIAL_RULES}
            target="_blank"
            rel="noreferrer"
            className="underline ml-1"
          >
            world.digimoncard.com/rule ↗
          </a>
        </li>
        <li>{m.about.imageSource}</li>
      </ul>
    </>
  );
}
