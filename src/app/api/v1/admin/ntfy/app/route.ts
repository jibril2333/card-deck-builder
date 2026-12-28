/**
 * `/api/v1/admin/ntfy/app` — the phone that gets the notifications has the
 * app, and it runs until `opens_until`. Until then a tap opens the app.
 *
 * The app says so whenever it comes to the front. An app signed with a free
 * account runs for seven days, and nobody hears when it is removed.
 */

import { saveAppUntil } from "@/lib/admin/settings";
import { adminRefusal } from "@/lib/api/admin";
import { requireAdmin } from "@/lib/api/auth";
import { ApiError } from "@/lib/api/errors";
import { api, noContent, readJson } from "@/lib/api/handler";
import { langPair } from "@/lib/api/params";

export const dynamic = "force-dynamic";

export const PUT = api(async (req) => {
  await requireAdmin(req);
  const { opens_until: until } = await readJson(req);
  const at = typeof until === "string" ? Date.parse(until) : NaN;
  if (Number.isNaN(at)) {
    throw new ApiError("INVALID_INPUT", "opens_until 必须是日期时间。");
  }
  const saved = saveAppUntil(new Date(at).toISOString());
  if (!saved.ok) {
    throw adminRefusal(saved.reason, langPair(new URL(req.url)).lang);
  }
  return noContent();
});
