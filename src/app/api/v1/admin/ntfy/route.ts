/** `/api/v1/admin/ntfy` — push-notification settings. */

import { saveNtfy } from "@/lib/admin/settings";
import { adminRefusal, ntfySettings } from "@/lib/api/admin";
import { requireAdmin } from "@/lib/api/auth";
import { api, json, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";

export const dynamic = "force-dynamic";

export const GET = api(async (req) => {
  await requireAdmin(req);
  return json(ntfySettings());
});

/** An empty or absent `token` keeps the one that is saved. */
export const PUT = api(async (req) => {
  await requireAdmin(req);
  const body = await readJson(req);
  const saved = saveNtfy({
    enabled: body.enabled,
    url: body.url,
    topic: body.topic,
    token: body.token,
    priceDrops: body.price_drops,
    priceDropMin: body.price_drop_min,
    siteUrl: body.site_url ?? undefined,
  });
  if (!saved.ok) {
    throw adminRefusal(saved.reason, langPair(new URL(req.url)).lang);
  }
  return json(ntfySettings(saved.config));
});
