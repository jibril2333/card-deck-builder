/**
 * The push-notification and backup settings as a client may see and set them.
 *
 * The secrets are write-only across this boundary: a view says whether one is
 * set and shows a few characters of it, never the value. A saved secret that a
 * browser can read back is one XSS away from being someone else's.
 *
 * An empty secret in a save means "leave the saved one alone". No form can
 * show it, so none can send it back, and treating blank as "erase it" would
 * wipe it every time someone fixed a typo in the field beside it.
 */

import {
  maskSecret,
  parseBackupConfig,
  r2Ready,
  type BackupConfig,
} from "@/lib/backup-config";
import { readBackupConfig, writeBackupConfig } from "@/lib/backup-store";
import {
  maskToken,
  ntfyReady,
  parseNtfyConfig,
  type NtfyConfig,
} from "@/lib/ntfy-config";
import { readNtfyConfig, writeNtfyConfig } from "@/lib/ntfy-store";

export function ntfyView(c: NtfyConfig = readNtfyConfig()) {
  return {
    enabled: c.enabled,
    url: c.url,
    topic: c.topic,
    tokenSet: c.token !== "",
    tokenHint: maskToken(c.token),
    ready: ntfyReady(c),
    priceDrops: c.priceDrops,
    priceDropMin: c.priceDropMin,
    siteUrl: c.siteUrl ?? null,
  };
}

export function saveNtfy(
  raw: unknown,
):
  | { ok: true; config: ReturnType<typeof ntfyView> }
  | { ok: false; reason: "badSiteUrl" | "cannotWriteConfig" } {
  const incoming = parseNtfyConfig(raw);
  if (incoming.siteUrl && !URL.canParse(incoming.siteUrl)) {
    return { ok: false, reason: "badSiteUrl" };
  }
  const current = readNtfyConfig();
  const next: NtfyConfig = {
    ...incoming,
    token: incoming.token || current.token,
    siteUrl: incoming.siteUrl ?? current.siteUrl,
    appUntil: current.appUntil,
  };
  const saved = keepNtfy(next);
  return saved.ok ? { ok: true, config: ntfyView(next) } : saved;
}

/** The app calls this each time it opens; mostly there is nothing to write. */
export function saveAppUntil(appUntil: string): ReturnType<typeof keepNtfy> {
  const current = readNtfyConfig();
  if (current.appUntil === appUntil) return { ok: true };
  return keepNtfy({ ...current, appUntil });
}

function keepNtfy(
  next: NtfyConfig,
): { ok: true } | { ok: false; reason: "cannotWriteConfig" } {
  try {
    writeNtfyConfig(next);
    return { ok: true };
  } catch (err) {
    console.error("[admin/ntfy] write failed:", err);
    return { ok: false, reason: "cannotWriteConfig" };
  }
}

export function backupView(c: BackupConfig = readBackupConfig()) {
  return {
    r2: {
      enabled: c.r2.enabled,
      endpoint: c.r2.endpoint,
      bucket: c.r2.bucket,
      prefix: c.r2.prefix,
      accessKeyId: c.r2.accessKeyId,
      secretSet: c.r2.secretAccessKey !== "",
      secretHint: maskSecret(c.r2.secretAccessKey),
      ready: r2Ready(c),
    },
  };
}

export function saveBackup(
  raw: unknown,
):
  | { ok: true; config: ReturnType<typeof backupView> }
  | { ok: false; reason: "cannotWriteConfig" } {
  const incoming = parseBackupConfig(raw);
  const current = readBackupConfig();
  const next: BackupConfig = {
    r2: {
      ...incoming.r2,
      secretAccessKey:
        incoming.r2.secretAccessKey || current.r2.secretAccessKey,
    },
  };
  try {
    writeBackupConfig(next);
  } catch (err) {
    console.error("[admin/backup] write failed:", err);
    return { ok: false, reason: "cannotWriteConfig" };
  }
  return { ok: true, config: backupView(next) };
}
