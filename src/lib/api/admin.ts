/**
 * The website's maintenance panels as the native API answers them, worded in
 * `lang`. Every route that uses this has been through `requireAdmin`.
 */

import { backupView, ntfyView } from "@/lib/admin/settings";
import { readSchedule } from "@/lib/admin/schedule";
import { refreshStatus } from "@/lib/admin/refresh";
import { readBackupStatus } from "@/lib/backup-store";
import type { CardLang } from "@/lib/card-lang";
import { listRefreshChanges, listRefreshRuns } from "@/lib/db/digimon";
import { MESSAGES } from "@/lib/i18n/messages";
import { TIMEZONE_CHOICES } from "@/lib/refresh-schedule";
import { REFRESH_STAGE_IDS } from "@/lib/refresh-stages";
import { ApiError } from "./errors";

const words = (lang: CardLang) => MESSAGES[lang].admin;

const stageChoices = (lang: CardLang) =>
  REFRESH_STAGE_IDS.map((id) => ({
    id,
    label: words(lang).stageLabel[id],
    hint: words(lang).stageHint[id],
  }));

/** The progress files leave a script's extension off, the stage list not. */
const scriptLabel = (lang: CardLang, script: string) =>
  words(lang).scriptLabel[script] ??
  words(lang).scriptLabel[`${script}.ts`] ??
  script;

export function refreshView(lang: CardLang) {
  const s = refreshStatus();
  const queue = (s.stages ?? "").split(" ").filter(Boolean);
  return {
    state: s.state,
    running: s.running,
    /** The stages of this run, or of the last one, in order. */
    queue,
    current: s.running && queue.includes(s.message ?? "") ? s.message! : null,
    message: s.running ? null : (s.message ?? null),
    updated_at: s.updatedAt ?? null,
    stages: stageChoices(lang),
    progress: s.progress
      .filter((p) => p.total > 0)
      .map((p) => ({
        label: scriptLabel(lang, p.script),
        done: p.done,
        total: p.total,
        note: p.note ?? null,
      })),
    failures: (s.failures ?? []).map((f) => ({
      label: scriptLabel(lang, f.script),
      reason: f.reason,
    })),
    shrunk: s.health
      .filter((h) => h.level !== "ok")
      .map((h) => ({ source: h.source, count: h.ok, baseline: h.baseline })),
  };
}

export function scheduleView(lang: CardLang) {
  const { schedule, state } = readSchedule();
  return {
    schedule,
    stages: stageChoices(lang),
    timezones: TIMEZONE_CHOICES.map((value) => ({
      value,
      label: words(lang).timezones[value] ?? value,
    })),
    next_run_at: state.nextRunAt ?? null,
    last_run_at: state.lastStartedAt ?? null,
    checked_at: state.checkedAt ?? null,
  };
}

/** A banlist move can invalidate a deck you already built; the rest can't. */
const isBanlist = (kind: string) =>
  kind.startsWith("restriction") || kind.startsWith("pair");

export function changeRuns(lang: CardLang) {
  return {
    items: listRefreshRuns(5).map((r) => ({
      run_at: r.run_at,
      total: r.total,
      counts: Object.entries(r.counts).map(([kind, count]) => ({
        kind,
        label: words(lang).kindLabel[kind] ?? kind,
        banlist: isBanlist(kind),
        count,
      })),
    })),
  };
}

export function runChanges(runAt: string, lang: CardLang) {
  const m = words(lang);
  return {
    items: listRefreshChanges(runAt, lang).map((c) => ({
      kind: c.kind,
      label: m.kindLabel[c.kind] ?? c.kind,
      banlist: isBanlist(c.kind),
      code: c.code,
      name: c.name ?? null,
      field: c.field && (m.fieldLabel[c.field] ?? c.field),
      lang: c.lang && (m.langLabel[c.lang] ?? c.lang),
      before: c.before,
      after: c.after,
    })),
  };
}

export function ntfySettings(v = ntfyView()) {
  return {
    enabled: v.enabled,
    url: v.url,
    topic: v.topic,
    token_set: v.tokenSet,
    token_hint: v.tokenHint,
    ready: v.ready,
    price_drops: v.priceDrops,
    price_drop_min: v.priceDropMin,
    site_url: v.siteUrl,
  };
}

/** As `scripts/backup-daemon.ts` writes it. */
type DaemonStatus = {
  state: string;
  message: string;
  target: string;
  replicaLatest: string | null;
  snapshotLatest: string | null;
  snapshotCount: number;
  lastError: { at: string; text: string } | null;
  lastDrill: { at: string; ok: boolean; message: string } | null;
};

export function backupSettings({ r2 } = backupView()) {
  const s = readBackupStatus() as DaemonStatus | null;
  return {
    r2: {
      enabled: r2.enabled,
      endpoint: r2.endpoint,
      bucket: r2.bucket,
      prefix: r2.prefix,
      access_key_id: r2.accessKeyId,
      secret_set: r2.secretSet,
      secret_hint: r2.secretHint,
      ready: r2.ready,
    },
    status: s && {
      state: s.state,
      message: s.message,
      target: s.target || null,
      replica_latest: s.replicaLatest ?? null,
      snapshot_latest: s.snapshotLatest ?? null,
      snapshot_count: s.snapshotCount ?? 0,
      last_error: s.lastError
        ? { at: s.lastError.at, text: s.lastError.text }
        : null,
      last_drill: s.lastDrill
        ? {
            at: s.lastDrill.at,
            ok: s.lastDrill.ok,
            message: s.lastDrill.message,
          }
        : null,
    },
  };
}

/** What a save was refused for, in `lang`. */
export function adminRefusal(
  reason:
    | "refreshInProgress"
    | "cannotWriteRequest"
    | "cannotWriteSchedule"
    | "cannotWriteConfig"
    | "badSiteUrl",
  lang: CardLang,
): ApiError {
  const code =
    reason === "refreshInProgress"
      ? "REFRESH_IN_PROGRESS"
      : reason === "badSiteUrl"
        ? "INVALID_INPUT"
        : "SERVER_ERROR";
  return new ApiError(code, words(lang)[reason]);
}
