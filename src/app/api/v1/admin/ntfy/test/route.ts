/**
 * `/api/v1/admin/ntfy/test` — send one test push with the SAVED settings.
 *
 * 200 either way: that the push service refused is the answer, not a failure
 * of this one.
 */

import { requireAdmin } from "@/lib/api/auth";
import { api, json } from "@/lib/api/handler";
import { readNtfyConfig } from "@/lib/ntfy-store";
import {
  adminLink,
  buildTestNotification,
  sendNtfy,
} from "@/lib/refresh-notify";

export const dynamic = "force-dynamic";

export const POST = api(async (req) => {
  await requireAdmin(req);
  const cfg = readNtfyConfig();
  const r = await sendNtfy(cfg, buildTestNotification(adminLink(cfg.siteUrl)));
  return json({ sent: r.ok, error: r.ok ? null : r.error });
});
