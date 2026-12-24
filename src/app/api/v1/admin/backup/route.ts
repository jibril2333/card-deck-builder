/** `/api/v1/admin/backup` — the off-site replica, and whether it is running. */

import { saveBackup } from "@/lib/admin/settings";
import { adminRefusal, backupSettings } from "@/lib/api/admin";
import { requireAdmin } from "@/lib/api/auth";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await requireAdmin(req);
  return json(backupSettings());
});

/** An empty or absent `secret_access_key` keeps the one that is saved. */
export const PUT = api(async (req) => {
  await requireAdmin(req);
  const body = await readJson(req);
  const saved = saveBackup({
    r2: {
      enabled: body.enabled,
      endpoint: body.endpoint,
      bucket: body.bucket,
      prefix: body.prefix,
      accessKeyId: body.access_key_id,
      secretAccessKey: body.secret_access_key,
    },
  });
  if (!saved.ok) {
    throw adminRefusal(saved.reason, langPair(new URL(req.url)).lang);
  }
  return json(backupSettings(saved.config));
});
