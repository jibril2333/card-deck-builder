"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  createDeckAction,
  importDecksAction,
} from "@/app/[game]/actions";
import {
  MissingCardsTool,
  type DeckShortfall,
} from "@/components/missing-cards-tool";
import { useI18n } from "@/lib/i18n/client";

/**
 * Compact decks-page toolbar.
 *
 * The deck-name input is shared between two actions:
 *   - "＋ 创建"           → submit form, server creates empty deck
 *   - "⇣ 从剪贴板导入"    → reads navigator.clipboard.readText() then
 *                            POSTs name + text to importDecksAction
 *
 * That's the whole import flow now — no textarea, no panel. The
 * importDecksAction's existing fallback (auto-pick Lv6 hero name + cover
 * for Digimon when name is empty) still applies, so users CAN leave the
 * name blank and let import name it from the deck contents. One deck opens;
 * of several, the list is where they all are.
 *
 * 缺卡统计 keeps its toggle-panel-below pattern. 卡组对比 used to sit here
 * too, as an A/B picker over every deck; it now lives on the deck page
 * itself (`?compare=`), where one side is already decided.
 */
export function DecksToolbar({
  game,
  accent,
  deckCount,
  deckShortfalls,
}: {
  game: string;
  accent: string;
  deckCount: number;
  deckShortfalls: DeckShortfall[];
}) {
  const { m } = useI18n();
  const router = useRouter();
  const [missingOpen, setMissingOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  // `notice` is a single status line below the form — used for both
  // import errors (couldn't read clipboard, parser found nothing, etc.)
  // and import success summaries (e.g. "导入 47 张, 3 张跳过 (禁卡)"). We
  // pick a tone (error/warn/ok) per case so the user can scan at a glance.
  const [notice, setNotice] = useState<{
    tone: "error" | "warn" | "ok";
    text: string;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  function buildFD(extra: Record<string, string> = {}): FormData {
    const fd = new FormData();
    fd.set("game", game);
    fd.set("accent_color", accent);
    fd.set("name", name.trim());
    for (const [k, v] of Object.entries(extra)) fd.set(k, v);
    return fd;
  }

  function onCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setNotice(null);
    startTransition(async () => {
      // createDeckAction tolerates empty name (server fallback = "新卡组")
      // and redirects on success — the throw propagates and Next handles
      // the navigation. So we don't need to clear `name` here; we won't
      // be on this page when this resolves.
      await createDeckAction(buildFD());
    });
  }

  async function onImport() {
    setNotice(null);
    // Read the clipboard FIRST so we can short-circuit on permission /
    // empty-clipboard before we kick off a transition.
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      setNotice({
        tone: "error",
        text: m.decks.clipboardDenied,
      });
      return;
    }
    if (!text.trim()) {
      setNotice({
        tone: "error",
        text: m.decks.clipboardEmpty,
      });
      inputRef.current?.focus();
      return;
    }
    startTransition(async () => {
      const r = await importDecksAction(buildFD({ text }));
      if (!r.ok) {
        setNotice({ tone: "error", text: r.error });
        return;
      }
      // One line only — a deck's own info bar carries the detail (parse
      // errors / banned / pair / overlimit).
      const several = r.deckIds.length > 1;
      const bits: string[] = [
        several
          ? m.decks.importedDecks(r.deckIds.length)
          : m.decks.imported(r.imported),
      ];
      if (r.missing.length > 0) bits.push(m.decks.notInDb(r.missing.length));
      setNotice({ tone: "ok", text: "✓ " + bits.join(" · ") });
      setName("");
      if (!several) router.push(`/${game}/decks/${r.deckIds[0]}`);
    });
  }

  const noticeClass =
    notice?.tone === "ok"
      ? "text-green-600 dark:text-green-400"
      : notice?.tone === "warn"
        ? "text-amber-600 dark:text-amber-400"
        : "text-red-600 dark:text-red-400";

  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold mr-auto">
          {m.decks.mine}{" "}
          <span className="text-[var(--color-muted-fg)] font-normal text-sm">
            ({deckCount})
          </span>
        </h1>

        <form
          onSubmit={onCreate}
          className="flex items-center gap-2 order-3 sm:order-2 w-full sm:w-auto"
        >
          <input
            ref={inputRef}
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={m.decks.namePlaceholder}
            className="flex-1 sm:w-56 h-9 rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
            disabled={pending}
          />
          <Button
            type="submit"
            size="sm"
            disabled={pending}
            
          >
            {m.decks.create}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onImport}
            disabled={pending}
            title={m.decks.importTitle}
          >
            {pending ? m.decks.working : m.decks.import}
          </Button>
        </form>

        <div className="flex items-center gap-2 order-2 sm:order-3">
          {deckShortfalls.length > 0 ? (
            <button
              type="button"
              onClick={() => setMissingOpen((v) => !v)}
              aria-pressed={missingOpen}
              className={`h-9 px-3 rounded-md border text-sm cursor-pointer flex items-center gap-1.5 transition-colors ${
                missingOpen
                  ? "border-[var(--color-accent)] bg-[var(--color-accent)]/10"
                  : "border-[var(--color-border)] hover:bg-[var(--color-muted)]"
              }`}
            >
              {m.decks.missingToolButton}
            </button>
          ) : null}
        </div>
      </div>

      {notice ? (
        <div className={`mt-2 text-xs ${noticeClass}`}>{notice.text}</div>
      ) : null}

      {missingOpen ? (
        <div className="mt-3">
          <MissingCardsTool
            game={game}
            decks={deckShortfalls}
            onClose={() => setMissingOpen(false)}
          />
        </div>
      ) : null}
    </div>
  );
}
