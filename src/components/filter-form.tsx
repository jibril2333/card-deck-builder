"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Input, Select } from "@/components/ui/input";
import { colorHex } from "@/lib/games";
import { useComposition } from "@/lib/use-composition";
import { useDebouncedField } from "@/lib/use-debounced-field";
import { useI18n } from "@/lib/i18n/client";

export type FilterField =
  | {
      type: "search";
      key: string;
      label: string;
      placeholder?: string;
      /**
       * Renders a checkbox under the input that WIDENS what `q` matches,
       * writing "1" to this query key. Lives with the field rather than as a
       * filter of its own because it isn't one — it changes how the box above
       * it behaves, and a row further down the sidebar wouldn't say that.
       */
      wideKey?: string;
      wideLabel?: string;
    }
  | {
      type: "multi";
      key: string;
      label: string;
      options: string[];
      colorChips?: boolean;
      /** Max number of values selectable at once (e.g. 2 for intersection color filter). */
      maxSelect?: number;
    }
  | {
      type: "multi-scroll";
      key: string;
      label: string;
      options: string[];
    }
  | {
      type: "select";
      key: string;
      label: string;
      /** Plain strings when the value IS the label; pairs when it isn't. */
      options: string[] | { value: string; label: string }[];
      placeholder?: string;
    }
  | {
      type: "range";
      key: string;
      label: string;
      min?: number;
      max?: number;
      /**
       * If provided, render as two dropdowns instead of number inputs.
       * Pass `number[]` for raw values, or `{value,label}[]` for custom display.
       */
      options?: number[] | { value: number; label: string }[];
    }
  | {
      type: "boolean";
      key: string;
      label: string;
    }
  | {
      type: "group";
      key: string; // group identifier (for collapsed state key)
      label: string;
      fields: FilterField[]; // nested fields (no further groups inside)
      defaultOpen?: boolean;
    };

type Props = {
  basePath: string;
  fields: FilterField[];
  sortOptions: { value: string; label: string }[];
};

/** Filters live in the URL: patch some keys, keep the rest, go to page one. */
function useFilterNav(basePath: string) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();

  function nav(patch: Record<string, string | string[] | undefined | null>) {
    const out = new URLSearchParams();
    for (const [k, v] of searchParams.entries()) {
      if (k === "page") continue;
      if (k in patch) continue;
      out.set(k, v);
    }
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined || v === null || v === "") continue;
      if (Array.isArray(v)) {
        if (v.length) out.set(k, v.join(","));
      } else {
        out.set(k, String(v));
      }
    }
    const qs = out.toString();
    startTransition(() => {
      router.push(qs ? `${basePath}?${qs}` : basePath);
    });
  }

  function clearAll() {
    startTransition(() => router.push(basePath));
  }

  return { nav, clearAll, isPending, searchParams };
}

/**
 * The keyword on its own, for the top bar of a phone held sideways (see
 * `.search-bar` in globals.css). Reads and writes the same query key as the
 * field inside the panel, which that layout hides.
 */
export function KeywordBar({
  basePath,
  fields,
  count,
}: {
  basePath: string;
  fields: FilterField[];
  /** The size of the result, where the page's own heading is hidden. */
  count?: string;
}) {
  const { nav, searchParams } = useFilterNav(basePath);
  const field = fields.find((f) => f.type === "search");
  if (!field) return null;
  return (
    <>
      <div className="flex-1 min-w-0">
        <KeywordInput
          id={`${field.key}-bar`}
          field={field}
          value={searchParams.get(field.key) ?? ""}
          onCommit={(v) => nav({ [field.key]: v || undefined })}
          className="h-9"
          dismissOnEnter
        />
      </div>
      {count ? (
        <span className="shrink-0 text-xs text-[var(--color-muted-fg)] tabular-nums">
          {count}
        </span>
      ) : null}
    </>
  );
}

export function FilterForm({ basePath, fields, sortOptions }: Props) {
  const { m } = useI18n();
  const { nav, clearAll, isPending, searchParams } = useFilterNav(basePath);

  const hasAny = [...searchParams.entries()].some(([k]) => k !== "page");

  function renderField(f: FilterField): React.ReactNode {
    if (f.type === "search") {
      return (
        <SearchField
          key={f.key}
          field={f}
          value={searchParams.get(f.key) ?? ""}
          onCommit={(v) => nav({ [f.key]: v || undefined })}
          wide={f.wideKey ? searchParams.get(f.wideKey) === "1" : false}
          onWide={(on) =>
            f.wideKey ? nav({ [f.wideKey]: on ? "1" : undefined }) : undefined
          }
        />
      );
    }
    if (f.type === "multi") {
      const selected = parseList(searchParams.get(f.key));
      return (
        <MultiField
          key={f.key}
          field={f}
          selected={selected}
          onToggle={(v) => {
            const has = selected.includes(v);
            let next: string[];
            if (has) {
              next = selected.filter((x) => x !== v);
            } else if (f.maxSelect != null) {
              // Append, then keep only the most-recent maxSelect (evict oldest).
              next = [...selected, v].slice(-f.maxSelect);
            } else {
              next = [...selected, v];
            }
            nav({ [f.key]: next.length ? next : undefined });
          }}
        />
      );
    }
    if (f.type === "multi-scroll") {
      const selected = parseList(searchParams.get(f.key));
      return (
        <MultiScrollField
          key={f.key}
          field={f}
          selected={selected}
          onToggle={(v) => {
            const next = selected.includes(v)
              ? selected.filter((x) => x !== v)
              : [...selected, v];
            nav({ [f.key]: next.length ? next : undefined });
          }}
        />
      );
    }
    if (f.type === "select") {
      return (
        <div key={f.key}>
          <FieldLabel>{f.label}</FieldLabel>
          <Select
            value={searchParams.get(f.key) ?? ""}
            onChange={(e) => nav({ [f.key]: e.target.value || undefined })}
            className="h-8 text-xs w-full"
            aria-label={f.label}
          >
            <option value="">{f.placeholder ?? m.filters.all}</option>
            {f.options.map((o) => {
              const { value, label } =
                typeof o === "string" ? { value: o, label: o } : o;
              return (
                <option key={value} value={value}>
                  {label}
                </option>
              );
            })}
          </Select>
        </div>
      );
    }
    if (f.type === "range") {
      return (
        <RangeField
          key={f.key}
          field={f}
          minValue={searchParams.get(`${f.key}_min`) ?? ""}
          maxValue={searchParams.get(`${f.key}_max`) ?? ""}
          onCommit={(min, max) =>
            nav({
              [`${f.key}_min`]: min || undefined,
              [`${f.key}_max`]: max || undefined,
            })
          }
        />
      );
    }
    if (f.type === "boolean") {
      const checked = searchParams.get(f.key) === "1";
      return (
        <label
          key={f.key}
          className="flex items-center gap-1.5 text-xs cursor-pointer select-none py-0.5"
        >
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) =>
              nav({ [f.key]: e.target.checked ? "1" : undefined })
            }
            className="cursor-pointer"
          />
          {f.label}
        </label>
      );
    }
    // group
    const activeCount = countActiveInGroup(f, searchParams);
    return (
      <GroupField
        key={f.key}
        field={f}
        activeCount={activeCount}
        renderField={renderField}
      />
    );
  }

  return (
    <div className={`text-sm ${isPending ? "opacity-70" : ""}`}>
      {/* Top bar: sort + clear */}
      <div className="flex items-center gap-1.5 mb-3">
        {sortOptions.length ? (
          <Select
            value={searchParams.get("sort") ?? ""}
            onChange={(e) => nav({ sort: e.target.value || undefined })}
            className="h-8 text-xs flex-1"
            aria-label={m.filters.sort}
          >
            <option value="">{m.filters.defaultSort}</option>
            {sortOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        ) : null}
        {hasAny ? (
          <button
            type="button"
            onClick={clearAll}
            className="px-2 h-8 text-xs rounded-md border border-[var(--color-border)] hover:bg-[var(--color-muted)] cursor-pointer text-[var(--color-muted-fg)]"
            title={m.filters.clearAll}
          >
            {m.filters.clear}
          </button>
        ) : null}
      </div>

      <div className="space-y-2.5">{fields.map((f) => renderField(f))}</div>
    </div>
  );
}

function countActiveInGroup(
  f: Extract<FilterField, { type: "group" }>,
  sp: URLSearchParams,
): number {
  let n = 0;
  for (const inner of f.fields) {
    if (inner.type === "range") {
      if (sp.get(`${inner.key}_min`) || sp.get(`${inner.key}_max`)) n++;
    } else if (inner.type === "boolean") {
      if (sp.get(inner.key) === "1") n++;
    } else if ("key" in inner) {
      const v = sp.get(inner.key);
      if (v) {
        if (inner.type === "multi" || inner.type === "multi-scroll") {
          n += v.split(",").filter(Boolean).length;
        } else {
          n++;
        }
      }
    }
  }
  return n;
}

function GroupField({
  field,
  activeCount,
  renderField,
}: {
  field: Extract<FilterField, { type: "group" }>;
  activeCount: number;
  renderField: (f: FilterField) => React.ReactNode;
}) {
  const [open, setOpen] = useState(
    () => field.defaultOpen ?? activeCount > 0,
  );
  // Auto-open when filters become active. Compare-during-render pattern
  // (React 19) instead of useEffect, to avoid the cascading-render lint.
  const [lastActiveCount, setLastActiveCount] = useState(activeCount);
  if (lastActiveCount !== activeCount) {
    setLastActiveCount(activeCount);
    if (activeCount > 0) setOpen(true);
  }

  return (
    <div className="border-t border-[var(--color-border)] pt-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center justify-between w-full text-[11px] uppercase tracking-wide text-[var(--color-muted-fg)] hover:text-[var(--color-fg)] cursor-pointer"
      >
        <span className="font-medium">
          {field.label}
          {activeCount > 0 ? (
            <span className="ml-1.5 inline-flex items-center justify-center min-w-[1.25rem] h-4 px-1 rounded-full bg-[var(--color-accent)] text-[var(--color-accent-fg)] text-[10px] font-bold">
              {activeCount}
            </span>
          ) : null}
        </span>
        <span className="text-xs">{open ? "▾" : "▸"}</span>
      </button>
      {open ? (
        <div className="space-y-2.5 mt-2">
          {field.fields.map((inner) => renderField(inner))}
        </div>
      ) : null}
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[11px] uppercase tracking-wide text-[var(--color-muted-fg)] font-medium mb-1">
      {children}
    </div>
  );
}

function parseList(v: string | null): string[] {
  if (!v) return [];
  return v
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function KeywordInput({
  id,
  field,
  value,
  onCommit,
  className,
  dismissOnEnter = false,
}: {
  id: string;
  field: Extract<FilterField, { type: "search" }>;
  value: string;
  onCommit: (v: string) => void;
  className: string;
  /** Enter also puts the on-screen keyboard away, to show what was found. */
  dismissOnEnter?: boolean;
}) {
  const { m } = useI18n();
  // Don't navigate on the romaji an IME emits while composing — see
  // `useComposition`. The composed word is scheduled from onCompositionEnd
  // below, where the flag has already been cleared.
  const ime = useComposition();
  const q = useDebouncedField({
    value: { q: value },
    delay: 300,
    onCommit: (v) => onCommit(v.q),
    composing: () => ime.composingRef.current,
    clean: (v) => v.trim(),
  });
  const local = q.local.q;

  return (
    <div className="relative">
      <Input
        id={id}
        name={field.key}
        aria-label={field.label}
        enterKeyHint="search"
        placeholder={field.placeholder}
        value={local}
        onChange={(e) => q.set({ q: e.target.value })}
        {...ime.bind}
        onCompositionEnd={(e) => {
          // Order matters: clear the composing flag first, then schedule —
          // `set` refuses to start the timer while the flag is up. Browsers
          // disagree about whether the last `input` lands before or after
          // this, so take the value from the element.
          ime.bind.onCompositionEnd(e);
          q.set({ q: (e.currentTarget as HTMLInputElement).value });
        }}
        onKeyDown={(e) => {
          // Enter while composing is the IME accepting a candidate, not the
          // user submitting — `isComposing` is the only reliable signal,
          // since some IMEs report keyCode 229 and others don't.
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            q.flush();
            if (dismissOnEnter) e.currentTarget.blur();
          }
        }}
        // Room for the × only while there is one: the placeholder needs it.
        className={`${className} ${local ? "pr-7" : ""}`}
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        autoComplete="off"
      />
      {local ? (
        <button
          type="button"
          onClick={() => q.flush({ q: "" })}
          className="absolute right-1 top-1/2 -translate-y-1/2 w-5 h-5 rounded hover:bg-[var(--color-muted)] text-[var(--color-muted-fg)] text-xs cursor-pointer flex items-center justify-center"
          aria-label={m.filters.clear}
        >
          ×
        </button>
      ) : null}
    </div>
  );
}

function SearchField({
  field,
  value,
  onCommit,
  wide,
  onWide,
}: {
  field: Extract<FilterField, { type: "search" }>;
  wide: boolean;
  onWide: (on: boolean) => void;
  value: string;
  onCommit: (v: string) => void;
}) {
  const { m } = useI18n();
  return (
    <div>
      {/* Hidden where the top bar has it — see `.search-bar`. */}
      <div className="sheet-keyword">
        <FieldLabel>{field.label}</FieldLabel>
        <KeywordInput
          id={field.key}
          field={field}
          value={value}
          onCommit={onCommit}
          className="h-8 text-xs"
        />
      </div>

      {field.wideKey ? (
        <label className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[var(--color-muted-fg)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={wide}
            onChange={(e) => onWide(e.target.checked)}
            className="accent-[var(--color-accent)]"
          />
          {field.wideLabel ?? m.filters.searchEffectText}
        </label>
      ) : null}
    </div>
  );
}

function MultiField({
  field,
  selected,
  onToggle,
}: {
  field: Extract<FilterField, { type: "multi" }>;
  selected: string[];
  onToggle: (v: string) => void;
}) {
  const { m } = useI18n();
  return (
    <div>
      <FieldLabel>
        {field.label}
        {field.maxSelect != null ? (
          <span className="ml-1 normal-case text-[var(--color-muted-fg)]">
            {m.filters.maxIntersect(field.maxSelect)}
          </span>
        ) : null}
      </FieldLabel>
      <div className="flex flex-wrap gap-1">
        {field.options.map((o) => {
          const active = selected.includes(o);
          return (
            <button
              key={o}
              type="button"
              onClick={() => onToggle(o)}
              className={`px-1.5 py-0.5 text-[11px] rounded border flex items-center gap-1 transition-colors leading-tight cursor-pointer ${
                active
                  ? "bg-[var(--color-accent)] text-[var(--color-accent-fg)] border-[var(--color-accent)]"
                  : "bg-[var(--color-card)] border-[var(--color-border)] text-[var(--color-muted-fg)] hover:text-[var(--color-fg)] hover:border-[var(--color-fg)]"
              }`}
            >
              {field.colorChips ? (
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ background: colorHex(o) }}
                />
              ) : null}
              {o}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MultiScrollField({
  field,
  selected,
  onToggle,
}: {
  field: Extract<FilterField, { type: "multi-scroll" }>;
  selected: string[];
  onToggle: (v: string) => void;
}) {
  const { m } = useI18n();
  const [query, setQuery] = useState("");
  const filtered = query
    ? field.options.filter((o) =>
        o.toLowerCase().includes(query.toLowerCase()),
      )
    : field.options;

  return (
    <div>
      <FieldLabel>
        {field.label}
        {selected.length > 0 ? (
          <span className="ml-1 inline-flex items-center justify-center min-w-[1.25rem] h-4 px-1 rounded-full bg-[var(--color-accent)] text-[var(--color-accent-fg)] text-[10px] font-bold normal-case">
            {selected.length}
          </span>
        ) : null}
      </FieldLabel>
      <Input
        placeholder={m.filters.searchWithin(field.options.length)}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="h-7 text-xs mb-1"
        spellCheck={false}
        autoCorrect="off"
        autoCapitalize="off"
        autoComplete="off"
      />
      <div className="border border-[var(--color-border)] rounded-md bg-[var(--color-card)] max-h-36 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="p-2 text-[11px] text-[var(--color-muted-fg)] text-center">
            {m.filters.noMatch}
          </div>
        ) : (
          filtered.map((o) => (
            <label
              key={o}
              className="flex items-center gap-1.5 px-1.5 py-1 text-[11px] cursor-pointer hover:bg-[var(--color-muted)] select-none"
            >
              <input
                type="checkbox"
                checked={selected.includes(o)}
                onChange={() => onToggle(o)}
                className="cursor-pointer w-3 h-3"
              />
              <span className="truncate">{o}</span>
            </label>
          ))
        )}
      </div>
    </div>
  );
}

function RangeField({
  field,
  minValue,
  maxValue,
  onCommit,
}: {
  field: Extract<FilterField, { type: "range" }>;
  minValue: string;
  maxValue: string;
  onCommit: (min: string, max: string) => void;
}) {
  if (field.options && field.options.length > 0) {
    return (
      <RangeSelect
        field={field}
        minValue={minValue}
        maxValue={maxValue}
        onCommit={onCommit}
      />
    );
  }
  return (
    <RangeInputs
      field={field}
      minValue={minValue}
      maxValue={maxValue}
      onCommit={onCommit}
    />
  );
}

function RangeSelect({
  field,
  minValue,
  maxValue,
  onCommit,
}: {
  field: Extract<FilterField, { type: "range" }>;
  minValue: string;
  maxValue: string;
  onCommit: (min: string, max: string) => void;
}) {
  const { m } = useI18n();
  // Normalize options into {value, label}[]
  const opts: { value: number; label: string }[] = (field.options ?? []).map(
    (o) =>
      typeof o === "number"
        ? { value: o, label: String(o) }
        : { value: o.value, label: o.label },
  );
  const maxNum = maxValue ? Number(maxValue) : undefined;
  const minNum = minValue ? Number(minValue) : undefined;
  const minOpts = opts.filter((o) => maxNum === undefined || o.value <= maxNum);
  const maxOpts = opts.filter((o) => minNum === undefined || o.value >= minNum);

  return (
    <div className="flex items-center gap-1.5">
      <FieldLabel>{field.label}</FieldLabel>
      <div className="flex items-center gap-1 flex-1">
        <Select
          value={minValue}
          onChange={(e) => onCommit(e.target.value, maxValue)}
          className="h-7 text-xs px-1.5 flex-1 min-w-0"
          aria-label={m.filters.min(field.label)}
        >
          <option value="">—</option>
          {minOpts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        <span className="text-[var(--color-muted-fg)] text-[10px]">–</span>
        <Select
          value={maxValue}
          onChange={(e) => onCommit(minValue, e.target.value)}
          className="h-7 text-xs px-1.5 flex-1 min-w-0"
          aria-label={m.filters.max(field.label)}
        >
          <option value="">—</option>
          {maxOpts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}

function RangeInputs({
  field,
  minValue,
  maxValue,
  onCommit,
}: {
  field: Extract<FilterField, { type: "range" }>;
  minValue: string;
  maxValue: string;
  onCommit: (min: string, max: string) => void;
}) {
  // Both ends share one timer: typing a min and then a max is one intent, and
  // committing each separately would navigate twice.
  const range = useDebouncedField({
    value: { min: minValue, max: maxValue },
    delay: 350,
    onCommit: (v) => onCommit(v.min, v.max),
  });

  return (
    <div className="flex items-center gap-1.5">
      <FieldLabel>{field.label}</FieldLabel>
      <div className="flex items-center gap-1 flex-1">
        <Input
          type="number"
          inputMode="numeric"
          placeholder="—"
          min={field.min}
          max={field.max}
          value={range.local.min}
          onChange={(e) => range.set({ min: e.target.value })}
          className="h-7 text-xs px-1.5 flex-1 min-w-0 text-center"
        />
        <span className="text-[var(--color-muted-fg)] text-[10px]">–</span>
        <Input
          type="number"
          inputMode="numeric"
          placeholder="—"
          min={field.min}
          max={field.max}
          value={range.local.max}
          onChange={(e) => range.set({ max: e.target.value })}
          className="h-7 text-xs px-1.5 flex-1 min-w-0 text-center"
        />
      </div>
    </div>
  );
}
